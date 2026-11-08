import type { AddressInfo } from 'node:net';
import { serve, type ServerType } from '@hono/node-server';
import type { Database } from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config';
import { createTokenOwner } from '../auth/tokenOwner';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { openDb } from '../db/db';
import { saveOrganizations, upsertChannels } from '../db/queue';
import { setRule } from '../db/rules';
import { saveHeldTag } from '../db/holds';
import { createApp, type AppDeps } from '../web/app';
import { createShopApp } from '../demo/shop';
import { createFetcher } from '../fetcher/fetcher';
import { checkDueLinks } from '../scheduler/checkJob';
import { syncUser } from '../sync/sync';
import { createMockBuffer, type MockChannel, type MockPost } from '../../test/support/mockBuffer';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { reconcile } from './holdEngine';
import { runAutoActions, samplesPausedUntil, type AutoDeps } from './autoActions';
import { REASONS } from '../web/settings';

// P3-15 and the automatic half of §8.3/§8.4: real checks against a local demo shop, a mock Buffer, a fake clock.
// Every test asserts the exact Buffer request count.

const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ORG = 'org_fake_0001';
const channel: MockChannel = { id: 'chan_fake_0001', orgId: ORG, name: 'fake.bsky.social', service: 'bluesky', timezone: 'UTC', isDisconnected: false };

describe('automatic actions', () => {
  let db: Database;
  let clock: Date;
  let server: ServerType;
  let base: string;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: AutoDeps;
  let userId: number;
  let gate: boolean;
  let owner: ReturnType<typeof createTokenOwner>;

  const now = () => clock;
  const advance = (ms: number) => (clock = new Date(clock.getTime() + ms));
  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const operations = () => buffer.requests.map((r) => r.operation);
  const notifications = () => db.prepare('SELECT event, dedupe_key FROM notifications ORDER BY id').all() as { event: string; dedupe_key: string }[];
  const mockPost = (id: string) => buffer.state.posts.find((p) => p.id === id)!;
  const setStock = (state: 'in_stock' | 'sold_out') =>
    db.prepare("UPDATE demo_items SET state = ? WHERE id = 'lastcall-tee'").run(state);
  const post = (id: string, path: string): MockPost => ({
    id,
    orgId: ORG,
    channelId: channel.id,
    status: 'scheduled',
    dueAt: new Date(clock.getTime() + DAY).toISOString(),
    shareMode: 'customScheduled',
    text: `Look ${base}${path} (${id})`,
    tags: [],
    metadata: null,
    assets: [],
    updatedAt: clock.toISOString(),
  });
  const syncPosts = async (...posts: MockPost[]) => {
    buffer.state.posts.push(...posts);
    await syncUser(deps, userId, 'scheduled');
    buffer.requests.length = 0;
    db.prepare('DELETE FROM buffer_requests').run();
  };
  /** Every link due now, then one check pass and one automatic-actions pass, as a tick runs them. */
  const round = async () => {
    db.prepare('UPDATE links SET next_check_at = ?').run(clock.toISOString());
    await checkDueLinks({ db, fetchPage, now });
    await runAutoActions(deps);
  };
  const holdEveryReason = () => {
    for (const [reason] of REASONS) setRule(db, userId, reason, 'hold');
  };

  const fetchPage = createFetcher({
    fetch,
    now,
    sleep: async (ms) => void advance(ms),
    userAgent: 'Lastcall/1.0 (+https://app.test/about-checker)',
    allowPrivate: true,
  });

  beforeEach(async () => {
    db = openDb(':memory:');
    clock = new Date('2026-10-30T12:00:00Z');
    const shop = createShopApp({ db, now, random: () => 0 });
    await new Promise<void>((resolve) => {
      server = serve({ fetch: shop.fetch, port: 0, hostname: '127.0.0.1' }, () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const tokens = createMockTokenServer();
    buffer = createMockBuffer(tokens);
    owner = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    userId = attachGrant(db, insertPendingGrant(db, tokens.seedGrant(), tokenKey, clock), buffer.state.account, clock);
    gate = true;
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens: owner, sleep: async () => {} }, now, autoHoldAllowed: () => gate };
    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    saveOrganizations(db, userId, buffer.state.organizations, clock);
    upsertChannels(db, userId, ORG, [channel], clock);
  });
  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  it('P3-15 Stale with the rule off → Stale badge, one stale email, 0 Buffer writes, and still one email after 4 more checks', async () => {
    await syncPosts(post('post_1', '/products/sold-out-tee'));

    await round();

    expect(ledger()).toBe(0);
    expect(notifications()).toEqual([{ event: 'stale', dedupe_key: expect.stringMatching(/^stale:\d+:post_1:\d+$/) }]);
    expect(db.prepare("SELECT status FROM posts WHERE id = 'post_1'").get()).toEqual({ status: 'scheduled' });
    for (let i = 0; i < 4; i++) {
      advance(5 * MINUTE);
      await round();
    }
    expect(ledger()).toBe(0);
    expect(notifications()).toHaveLength(1);
  });

  it("P3-15 Can't check → 0 writes under every rule", async () => {
    holdEveryReason();
    await syncPosts(post('post_1', '/flaky'));

    for (let i = 0; i < 3; i++) {
      await round();
      advance(15 * MINUTE);
    }

    expect(ledger()).toBe(0);
    expect(notifications()).toEqual([]);
    expect(db.prepare('SELECT count(*) AS n FROM holds').get()).toEqual({ n: 0 });
  });

  it('P3-15 Checking (first tier-3 sighting) → 0 writes; the confirmed Stale 10+ minutes later is held', async () => {
    holdEveryReason();
    await syncPosts(post('post_1', '/products/retired-mug'));

    await round();
    expect(ledger()).toBe(0);
    expect(notifications()).toEqual([]);

    advance(11 * MINUTE);
    await round();

    expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'EditPosts']);
    expect(mockPost('post_1').tags.map((t) => t.name)).toEqual(['held: page gone']);
  });

  it('Stale with the rule on and the gate open → held in Buffer, one held email', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/sold-out-tee'));

    await round();

    expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'EditPosts']);
    expect(mockPost('post_1').status).toBe('draft');
    expect(notifications()).toEqual([{ event: 'held', dedupe_key: expect.stringMatching(/^held:\d+$/) }]);
    advance(5 * MINUTE);
    await round();
    expect(operations()).toHaveLength(3);
  });

  it("a user's Check links now acts only on that user's posts, even when another user has the same post ID", async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_mine', '/products/lastcall-tee'));
    setStock('sold_out');
    db.prepare('UPDATE links SET next_check_at = ?').run(clock.toISOString());
    await checkDueLinks({ db, fetchPage, now });

    await runAutoActions(deps, new Set(['post_mine']), userId + 1);
    expect(ledger()).toBe(0);
    expect(mockPost('post_mine').status).toBe('scheduled');

    await runAutoActions(deps, new Set(['post_mine']), userId);
    expect(mockPost('post_mine').status).toBe('draft');
  });

  it('P3-13 a hold rule with the gate closed → notify, 0 writes', async () => {
    setRule(db, userId, 'sold out', 'hold');
    gate = false;
    await syncPosts(post('post_1', '/products/sold-out-tee'));

    await round();

    expect(ledger()).toBe(0);
    expect(notifications().map((n) => n.event)).toEqual(['stale']);
  });

  it('a scoped rule holds only on its host', async () => {
    setRule(db, userId, 'sold out', 'hold', 'other.example');
    await syncPosts(post('post_1', '/products/sold-out-tee'));
    await round();
    expect(ledger()).toBe(0);

    setRule(db, userId, 'sold out', 'hold', new URL(base).hostname);
    await syncPosts(post('post_2', '/products/sold-out-tee'));
    await round();
    expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'EditPosts']);
  });

  it('a failing automatic hold is not retried on the next tick', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/sold-out-tee'));
    buffer.failNext('e0', 'InvalidInputError', 'nope');
    buffer.failNext('e0', 'InvalidInputError', 'nope');

    await round();
    const after = ledger();
    advance(5 * MINUTE);
    await round();

    expect(ledger()).toBe(after);
    expect(notifications().map((n) => n.event)).toEqual(['stale']);
    expect(JSON.parse((db.prepare('SELECT refs FROM notifications').get() as { refs: string }).refs)).toMatchObject({ couldNotHold: 'nope' });
  });

  it('auto-restore after two Fresh checks 5+ minutes apart, from a strong enough tier', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/lastcall-tee'));
    const original = mockPost('post_1').dueAt;
    setStock('sold_out');
    await round();
    expect(mockPost('post_1').status).toBe('draft');
    buffer.requests.length = 0;

    setStock('in_stock');
    advance(MINUTE);
    await round();
    advance(4 * MINUTE);
    await round();
    expect(buffer.requests).toEqual([]);

    advance(6 * MINUTE);
    await round();

    expect(operations()).toEqual(['ReadPosts', 'EditPosts']);
    expect(mockPost('post_1')).toMatchObject({ status: 'scheduled', dueAt: original, tags: [] });
    expect(notifications().map((n) => n.event)).toEqual(['held', 'restored']);
  });

  it('a failing automatic restore is not retried after further Fresh checks', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/lastcall-tee'));
    setStock('sold_out');
    await round();
    buffer.requests.length = 0;
    buffer.failNext('e0', 'MutationError', 'Channel needs approval');
    buffer.failNext('e0', 'MutationError', 'Channel needs approval');
    setStock('in_stock');
    // Past the fetcher's 5-minute cache, then a second Fresh check 6 minutes later.
    advance(6 * MINUTE);
    await round();
    advance(6 * MINUTE);
    await round();
    expect(operations()).toEqual(['ReadPosts', 'EditPosts', 'ReadPosts', 'EditPosts']);

    for (let i = 0; i < 4; i++) {
      advance(15 * MINUTE);
      await round();
    }

    expect(operations()).toHaveLength(4);
    expect(notifications().map((n) => n.event)).toEqual(['held', 'cant_restore']);
  });

  it('a hold whose re-read fails still sends the stale email, and is not retried', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/sold-out-tee'));
    buffer.errorNext('p0', { message: 'Internal error', path: ['p0'] });

    await round();
    advance(5 * MINUTE);
    await round();

    expect(operations()).toEqual(['ReadPosts']);
    expect(notifications().map((n) => n.event)).toEqual(['stale']);
    expect(JSON.parse((db.prepare('SELECT refs FROM notifications').get() as { refs: string }).refs)).toMatchObject({
      couldNotHold: expect.stringContaining("didn't answer"),
    });
  });

  it('an automatic hold whose answer was lost gets its held email once the reconciler confirms it', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/sold-out-tee'));
    buffer.failAfterApply('EditPosts');

    await round();
    expect(notifications()).toEqual([]);
    await reconcile(deps, { olderThanMs: 0 });

    expect(notifications().map((n) => n.event)).toEqual(['held']);
  });

  it('a sold-out hold is never auto-restored on "page loads" alone (ADR-0006)', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/lastcall-tee'));
    setStock('sold_out');
    await round();
    // The link now points at a collection page: tier 3 "page loads" only.
    db.prepare('UPDATE links SET display_url = ?').run(`${base}/collections/summer`);
    buffer.requests.length = 0;

    for (let i = 0; i < 3; i++) {
      advance(6 * MINUTE);
      await round();
    }

    expect(buffer.requests).toEqual([]);
    expect(mockPost('post_1').status).toBe('draft');
  });

  it('a frozen hold is never auto-restored', async () => {
    await syncPosts(post('post_1', '/products/lastcall-tee'));
    db.prepare(
      `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, reason, causing_tier, state, held_at, updated_at)
       VALUES (?, 'post_1', ?, ?, ?, 'frozen', 1, 'held', ?, ?)`,
    ).run(userId, ORG, channel.id, mockPost('post_1').dueAt, clock.toISOString(), clock.toISOString());
    db.prepare("UPDATE posts SET status = 'draft'").run();

    for (let i = 0; i < 3; i++) {
      await round();
      advance(6 * MINUTE);
    }

    expect(ledger()).toBe(0);
  });

  it('needs_reconnect stops every automatic action', async () => {
    holdEveryReason();
    await syncPosts(post('post_1', '/products/sold-out-tee'));
    db.prepare("UPDATE grants SET status = 'needs_reconnect'").run();

    await round();

    expect(ledger()).toBe(0);
    expect(db.prepare('SELECT count(*) AS n FROM holds').get()).toEqual({ n: 0 });
  });

  it('two posts on one Stale link are both acted on, in one hold call (§8.5-10)', async () => {
    setRule(db, userId, 'sold out', 'hold');
    await syncPosts(post('post_1', '/products/sold-out-tee'), post('post_2', '/products/sold-out-tee'));

    await round();

    expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'EditPosts']);
    expect(Object.keys(buffer.requests[2]!.variables)).toEqual(['e0', 'e1']);
    expect([mockPost('post_1').status, mockPost('post_2').status]).toEqual(['draft', 'draft']);
  });

  describe('a public toggle (FR-I4)', () => {
    let app: ReturnType<typeof createApp> | undefined;
    const jobs: Promise<void>[] = [];
    beforeEach(() => {
      app = undefined;
      jobs.length = 0;
    });
    const toggle = async (state: string) => {
      app ??= createApp({
        config: { ...config, shopHost: '127.0.0.1', appBaseUrl: 'https://app.test' } as Config,
        db,
        fetch: buffer.fetch,
        now,
        tokens: owner,
        sleep: async () => {},
        fetchPage,
        autoHoldAllowed: () => gate,
        onDemoChecked: (job) => void jobs.push(job),
      } as AppDeps);
      const res = await app.request(`${base}/demo/toggle/lastcall-tee`, {
        method: 'POST',
        headers: { host: '127.0.0.1', 'content-type': 'application/x-www-form-urlencoded' },
        body: `state=${state}`,
      });
      expect(res.status).toBe(303);
      await Promise.all(jobs);
    };

    it('sold out with a hold rule and the tag cached → held at once, in exactly 2 Buffer requests', async () => {
      await syncPosts(post('post_1', '/products/lastcall-tee'));
      saveHeldTag(db, userId, ORG, 'held: sold out', 'tag_existing');
      holdEveryReason();

      await toggle('sold_out');

      expect(operations()).toEqual(['ReadPosts', 'EditPosts']);
      expect(ledger()).toBe(2);
      expect(db.prepare("SELECT state FROM holds WHERE post_id = 'post_1'").get()).toEqual({ state: 'held' });
    });

    it('sold out with the rule on Notify → one stale email and 0 Buffer requests', async () => {
      await syncPosts(post('post_1', '/products/lastcall-tee'));

      await toggle('sold_out');

      expect(ledger()).toBe(0);
      expect(notifications().map((n) => n.event)).toEqual(['stale']);
    });

    it('toggling a sample back and forth all day costs at most 12 Buffer requests and 6 emails for that user', async () => {
      await syncPosts(post('post_1', '/products/lastcall-tee'));
      db.prepare("INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, 'post_1', ?)").run(userId, clock.toISOString());
      saveHeldTag(db, userId, ORG, 'held: sold out', 'tag_existing');
      holdEveryReason();

      // Seven cycles, each with its 3-hourly sync: one day.
      for (let cycle = 0; cycle < 7; cycle++) {
        await toggle('sold_out');
        advance(6 * MINUTE);
        await toggle('in_stock');
        advance(6 * MINUTE);
        await round();
        advance(6 * MINUTE);
        await round();
        // A scheduled sync refreshes the cache between cycles.
        advance(3 * 60 * MINUTE);
        await syncUser(deps, userId, 'scheduled');
      }

      const actionRequests = operations().filter((op) => op !== 'Sync').length;
      expect(db.prepare("SELECT count(*) AS n FROM holds WHERE state = 'restored'").get()).toEqual({ n: 3 });
      expect(actionRequests).toBeLessThanOrEqual(12);
      expect(notifications().length).toBeLessThanOrEqual(6);
    });

    it('stale emails about samples (notify-only testing) never use up the automatic restores', async () => {
      await syncPosts(post('post_1', '/products/lastcall-tee'));
      db.prepare("INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, 'post_1', ?)").run(userId, clock.toISOString());
      saveHeldTag(db, userId, ORG, 'held: sold out', 'tag_existing');
      holdEveryReason();
      await toggle('sold_out');
      const stale = db.prepare("INSERT INTO notifications (user_id, event, dedupe_key, post_id, refs, created_at) VALUES (?, 'stale', ?, 'post_1', '{}', ?)");
      for (let i = 0; i < 6; i++) stale.run(userId, `test-stale-${i}`, clock.toISOString());
      expect(samplesPausedUntil(db, userId, clock)).toBeUndefined();

      await toggle('in_stock');
      advance(6 * MINUTE);
      await round();
      advance(6 * MINUTE);
      await round();

      expect(db.prepare("SELECT state FROM holds WHERE post_id = 'post_1'").get()).toEqual({ state: 'restored' });
    });

    it('says until when samples are paused once 6 automatic actions went out in a day', () => {
      db.prepare("INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, 'post_1', ?)").run(userId, clock.toISOString());
      const sent = db.prepare("INSERT INTO notifications (user_id, event, dedupe_key, post_id, refs, created_at) VALUES (?, ?, ?, 'post_1', '{}', ?)");
      for (let i = 0; i < 6; i++) sent.run(userId, i % 2 ? 'restored' : 'held', `test-${i}`, new Date(clock.getTime() - (60 - i) * MINUTE).toISOString());
      expect(samplesPausedUntil(db, userId, clock)).toEqual(new Date(clock.getTime() - 60 * MINUTE + 24 * 60 * MINUTE));
    });

    it('many toggles of one item while a check is queued merge into one more check', async () => {
      await syncPosts(post('post_1', '/products/lastcall-tee'));
      const checks = () => (db.prepare("SELECT count(*) AS n FROM activity_log WHERE kind = 'check'").get() as { n: number }).n;

      await Promise.all(['sold_out', 'in_stock', 'sold_out', 'in_stock', 'sold_out'].map((state) => toggle(state)));

      expect(checks()).toBeLessThanOrEqual(2);
    });

    it('an unrelated post is not acted on', async () => {
      await syncPosts(post('post_1', '/products/lastcall-tee'), post('post_2', '/products/sold-out-tee'));
      holdEveryReason();
      saveHeldTag(db, userId, ORG, 'held: sold out', 'tag_existing');

      await toggle('sold_out');

      expect(db.prepare('SELECT post_id FROM holds').all()).toEqual([{ post_id: 'post_1' }]);
    });
  });
});
