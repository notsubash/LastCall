import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { listActivity, logActivity } from '../db/activity';
import { saveOrganizations } from '../db/queue';
import { createTokenOwner } from '../auth/tokenOwner';
import { ACCOUNT, PAGE_SIZE } from '../buffer/documents';
import { request } from '../buffer/gateway';
import { syncUser } from '../sync/sync';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { createMockBuffer, type MockPost } from '../../test/support/mockBuffer';
import { currentBudget, maybeAppOpenSync, startScheduler, tick, type SchedulerDeps } from './tick';

const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ORG = 'org_fake_0001';
const CHANNEL = 'chan_fake_0001';
const MIDNIGHT = new Date('2026-11-01T00:00:00Z');
/** m15 limit for one active grant: 100 + 10 × 1. */
const M15_LIMIT = 110;

describe('scheduler', () => {
  let db: Database;
  let clock: Date;
  let server: ReturnType<typeof createMockTokenServer>;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: SchedulerDeps;
  let consoleLines: string[];

  const at = (ms: number) => (clock = new Date(MIDNIGHT.getTime() + ms));
  const userRequests = (userId: number) =>
    (db.prepare('SELECT count(*) AS n FROM buffer_requests WHERE user_id = ?').get(userId) as { n: number }).n;
  const post = (i: number): MockPost => ({
    id: `p${i}`,
    orgId: ORG,
    channelId: CHANNEL,
    status: 'scheduled',
    dueAt: new Date(MIDNIGHT.getTime() + (2 + (i % 27)) * DAY).toISOString(),
    shareMode: 'customScheduled',
    text: `Post ${i}`,
    tags: [],
    metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null },
    assets: [],
    updatedAt: MIDNIGHT.toISOString(),
  });
  /** Other users' traffic in the m15 window right now, pushing it to `ratio` of the limit. */
  const loadM15 = (ratio: number) => {
    const insert = db.prepare("INSERT INTO buffer_requests (user_id, purpose, status, at) VALUES (NULL, 'other', 200, ?)");
    for (let i = 0; i < Math.ceil(ratio * M15_LIMIT); i++) insert.run(clock.toISOString());
  };

  /** The sign-in path as the OAuth callback runs it: account read, attach, save organizations, first sync. */
  async function signIn(): Promise<number> {
    const grantId = insertPendingGrant(db, server.seedGrant(), tokenKey, clock);
    type AccountData = { account: { id: string; email: string; organizations: { id: string; name: string }[] } };
    const data = await request<AccountData>(deps.gateway, grantId, ACCOUNT, {}, 'sign-in');
    const userId = attachGrant(db, grantId, data.account, clock);
    saveOrganizations(db, userId, data.account.organizations, clock);
    await syncUser(deps, userId, 'sign-in');
    return userId;
  }

  beforeEach(() => {
    db = openDb(':memory:');
    at(0);
    const now = () => clock;
    server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const sleep = async () => {};
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep, ownerId: 'test' });
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens, sleep }, now };
    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [
      { id: CHANNEL, orgId: ORG, name: 'fake.bsky.social', service: 'bluesky', timezone: 'Europe/London', isDisconnected: false },
    ];
    buffer.state.posts = Array.from({ length: 40 }, (_, i) => post(i));
    consoleLines = [];
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void consoleLines.push(args.join(' ')));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    db.close();
  });

  it('P1-02: a simulated day at the governed cadence costs 11 requests (≤ 12)', async () => {
    expect(buffer.state.posts.length).toBeLessThanOrEqual(PAGE_SIZE); // one page per sync
    const userId = await signIn();
    const appOpens = new Set([8 * HOUR + 10 * MINUTE, 12 * HOUR + 40 * MINUTE, 12 * HOUR + 42 * MINUTE, 19 * HOUR + 5 * MINUTE]);

    for (let t = 30_000; t < DAY; t += 30_000) {
      at(t);
      await tick(deps);
      if (appOpens.has(t)) await maybeAppOpenSync(deps, userId);
    }

    // One organization, 40 posts: every sync is 1 Sync request (channels ride on the first one), and organizations
    // and channels are not re-read within 24 hours.
    //   00:00 sign-in: Account + Sync                         2
    //   scheduled every 3 h, reset by each app open:
    //   03:00, 06:00, 11:10, 15:40, 18:40, 22:05              6
    //   app opens 08:10, 12:40, 19:05 (12:42 is within 5 min) 3
    //                                                         = 11
    expect(userRequests(userId)).toBe(11);
    expect(userRequests(userId)).toBeLessThanOrEqual(12);
    expect(buffer.requests.map((r) => r.operation)).toEqual(['Account', ...Array<string>(10).fill('Sync')]);
  });

  describe('budget', () => {
    it('counts the ledger per window and ignores headers whose reset has passed', () => {
      db.prepare("INSERT INTO buffer_requests (purpose, status, at) VALUES ('x', 200, ?)").run(
        new Date(clock.getTime() - 20 * MINUTE).toISOString(),
      );
      db.prepare("INSERT INTO buffer_requests (purpose, status, at) VALUES ('x', 200, ?)").run(clock.toISOString());
      const policy = '"m"; q=110; w=900, "d"; q=525; w=86400';
      db.prepare(
        "INSERT INTO buffer_requests (purpose, status, ratelimit, ratelimit_policy, at) VALUES ('x', 200, ?, ?, ?)",
      ).run('"m"; r=10; t=60, "d"; r=25; t=3600', policy, new Date(clock.getTime() - 2 * MINUTE).toISOString());

      const budget = currentBudget(db, clock);

      // m15: the header's reset (60 s) has passed, so the ledger's 2 rows count. h24: the header says 500 of 525 used.
      expect(budget.m15).toEqual({ used: 2, limit: 100, ratio: 0.02 });
      expect(budget.h24).toEqual({ used: 500, limit: 525, ratio: 500 / 525 });
      expect(budget.d30.used).toBe(3);
    });

    it('above 70% of m15 the next scheduled sync waits 6 hours', async () => {
      const userId = await signIn();
      at(4 * HOUR);
      loadM15(0.75);

      await tick(deps);
      expect(userRequests(userId)).toBe(2); // 4 h since the last sync: due at base cadence, not at 6 h

      at(6 * HOUR);
      loadM15(0.75);
      await tick(deps);
      expect(userRequests(userId)).toBe(3);
    });

    it('a forced sync skips the debounce but never the budget', async () => {
      const userId = await signIn();
      await maybeAppOpenSync(deps, userId);
      const before = userRequests(userId);

      await maybeAppOpenSync(deps, userId, { force: true });
      const afterForce = userRequests(userId);
      loadM15(0.95);
      await maybeAppOpenSync(deps, userId, { force: true });

      expect(afterForce).toBeGreaterThan(before);
      expect(userRequests(userId)).toBe(afterForce);
    });

    it('says whether it synced, skipped a recent sync, or was paused by the budget', async () => {
      const userId = await signIn();
      expect(await maybeAppOpenSync(deps, userId)).toBe('recent');
      at(HOUR);
      expect(await maybeAppOpenSync(deps, userId, { trigger: 'manual' })).toBe('synced');
      at(12 * HOUR);
      loadM15(0.95);
      expect(await maybeAppOpenSync(deps, userId)).toBe('paused');
    });

    it('above 90% of m15 there is no scheduled sync and an app open makes no request', async () => {
      const userId = await signIn();
      at(12 * HOUR);
      loadM15(0.95);

      await tick(deps);
      await maybeAppOpenSync(deps, userId);

      expect(userRequests(userId)).toBe(2);
    });
  });

  it('never syncs a grant that needs reconnecting', async () => {
    const userId = await signIn();
    db.prepare("UPDATE grants SET status = 'needs_reconnect'").run();
    db.prepare('UPDATE users SET last_sync_at = NULL').run();
    at(DAY - MINUTE);

    await tick(deps);

    expect(userRequests(userId)).toBe(2);
  });

  it('a failed sync is not retried on the next tick', async () => {
    const userId = await signIn();
    at(3 * HOUR);
    const working = buffer.fetch;
    deps.gateway.fetch = (async (input, init) =>
      String(input) === 'https://api.buffer.com' ? new Response('{}', { status: 500 }) : working(input, init)) as typeof fetch;

    await tick(deps);
    at(3 * HOUR + 30_000);
    await tick(deps);

    expect(userRequests(userId)).toBe(3);
    expect(consoleLines).toEqual([`Scheduled sync failed for user ${userId}: BufferError`]);
    expect(listActivity(db, userId, 10).map((r) => r.kind)).toContain('sync_failed');
  });

  it('an app open within 5 minutes of a failed sync makes no request', async () => {
    const userId = await signIn();
    at(3 * HOUR);
    const working = buffer.fetch;
    deps.gateway.fetch = (async (input, init) =>
      String(input) === 'https://api.buffer.com' ? new Response('{}', { status: 500 }) : working(input, init)) as typeof fetch;
    await tick(deps);
    const before = userRequests(userId);

    at(3 * HOUR + 60_000);
    await maybeAppOpenSync(deps, userId);

    expect(userRequests(userId)).toBe(before);
  });

  describe('housekeeping', () => {
    it('prunes activity older than 30 days and orphan grants older than 10 minutes', async () => {
      const userId = await signIn();
      at(10 * DAY);
      logActivity(db, userId, 'old', 'Old', undefined, new Date(clock.getTime() - 31 * DAY));
      logActivity(db, userId, 'recent', 'Recent', undefined, new Date(clock.getTime() - 29 * DAY));
      const stale = insertPendingGrant(db, server.seedGrant(), tokenKey, new Date(clock.getTime() - 11 * MINUTE));
      const fresh = insertPendingGrant(db, server.seedGrant(), tokenKey, new Date(clock.getTime() - 9 * MINUTE));

      await tick(deps);

      const kinds = listActivity(db, userId, 100).map((r) => r.kind);
      expect(kinds).toContain('recent');
      expect(kinds).not.toContain('old');
      const ids = (db.prepare('SELECT id FROM grants WHERE user_id IS NULL').all() as { id: number }[]).map((r) => r.id);
      expect(ids).toEqual([fresh]);
      expect(ids).not.toContain(stale);
    });

    it('resets the demo shop once an hour', async () => {
      let resets = 0;
      const withReset = { ...deps, resetDemo: () => void resets++ };
      at(50 * DAY);
      await tick(withReset);
      at(50 * DAY + 59 * MINUTE);
      await tick(withReset);
      expect(resets).toBe(1);
      at(50 * DAY + HOUR);
      await tick(withReset);
      expect(resets).toBe(2);
    });

    it('runs at most once an hour', async () => {
      const userId = await signIn();
      at(40 * DAY);
      await tick(deps);
      logActivity(db, userId, 'old', 'Old', undefined, new Date(clock.getTime() - 31 * DAY));

      at(40 * DAY + 59 * MINUTE);
      await tick(deps);
      expect(listActivity(db, userId, 100).map((r) => r.kind)).toContain('old');

      at(40 * DAY + HOUR);
      await tick(deps);
      expect(listActivity(db, userId, 100).map((r) => r.kind)).not.toContain('old');
    });
  });

  it('runs checks, then automatic actions, reconcile and emails, and media last', async () => {
    const order: string[] = [];
    const step = (name: string) => async () => void order.push(name);

    await tick({ ...deps, checkDueLinks: step('checks'), autoActions: step('auto'), reconcile: step('reconcile'), sendEmails: step('emails'), checkMedia: step('media') });

    expect(order).toEqual(['checks', 'auto', 'reconcile', 'emails', 'media']);
  });

  it('queues the notice for a held post whose time has passed before the emails go out', async () => {
    const userId = await signIn();
    db.prepare(
      `INSERT INTO holds (id, user_id, post_id, org_id, channel_id, original_due_at, reason, causing_tier, state, held_at, updated_at)
       VALUES (7, ?, 'p1', ?, ?, ?, 'sold out', 1, 'held', ?, ?)`,
    ).run(userId, ORG, CHANNEL, new Date(clock.getTime() - MINUTE).toISOString(), clock.toISOString(), clock.toISOString());
    let queuedBeforeEmails: unknown;
    const sendEmails = async () => void (queuedBeforeEmails = db.prepare("SELECT dedupe_key FROM notifications WHERE event = 'past_time'").all());

    await tick({ ...deps, sendEmails });

    expect(queuedBeforeEmails).toEqual([{ dedupe_key: 'past-time:7' }]);
  });

  it('queues the first-link email for a user whose welcome had nothing to check, before the emails go out', async () => {
    const userId = await signIn();
    db.prepare("INSERT INTO notifications (user_id, event, dedupe_key, refs, created_at, sent_at) VALUES (?, 'welcome', ?, ?, ?, ?)").run(
      userId,
      `welcome:${userId}`,
      JSON.stringify({ nothingToCheck: true }),
      clock.toISOString(),
      clock.toISOString(),
    );
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'p1', 'https://shop.test/products/tee', 'text')").run(userId);
    let queuedBeforeEmails: unknown;
    const sendEmails = async () => void (queuedBeforeEmails = db.prepare("SELECT dedupe_key FROM notifications WHERE event = 'first_link'").all());

    await tick({ ...deps, sendEmails });

    expect(queuedBeforeEmails).toEqual([{ dedupe_key: `first-link:${userId}` }]);
  });

  it('hourly housekeeping forgets posts 30 days after they left the queue', async () => {
    const userId = await signIn();
    db.prepare("UPDATE posts SET left_queue_at = ? WHERE user_id = ? AND id = 'p1'").run(new Date(clock.getTime() - 31 * DAY).toISOString(), userId);

    await tick(deps);

    expect(db.prepare("SELECT id FROM posts WHERE id = 'p1'").get()).toBeUndefined();
    expect(db.prepare("SELECT id FROM posts WHERE id = 'p2'").get()).toEqual({ id: 'p2' });
  });

  it('runs link checks and reconcile on every tick', async () => {
    const checkDueLinks = vi.fn(async () => {});
    const reconcile = vi.fn(async () => {});

    await tick({ ...deps, checkDueLinks, reconcile });

    expect(checkDueLinks).toHaveBeenCalledOnce();
    expect(reconcile).toHaveBeenCalledOnce();
  });

  it('startScheduler skips a tick while the previous one runs, and stops', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const checkDueLinks = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const stop = startScheduler({ ...deps, checkDueLinks }, 30_000);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(checkDueLinks).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(30_000); // the first tick is still waiting on link checks
    expect(checkDueLinks).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(checkDueLinks).toHaveBeenCalledTimes(2);

    finish();
    stop();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(checkDueLinks).toHaveBeenCalledTimes(2);
  });
});
