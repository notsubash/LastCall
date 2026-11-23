import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import { setSignedCookie } from 'hono/cookie';
import type { Config } from '../config';
import { openDb } from './db';
import { attachGrant, deleteUserData, insertPendingGrant } from './accounts';
import { setRule } from './rules';
import { enqueue } from '../notify/outbox';
import { listActivity } from './activity';
import { getPostForHold, liveHold } from './holds';
import { cachedPosts, heldTagIds, listTimeline, saveOrganizations, upsertChannels } from './queue';
import { matchKey } from '../core/url/links';
import { createTokenOwner } from '../auth/tokenOwner';
import { hold, type HoldDeps } from '../actions/holdEngine';
import { syncUser } from '../sync/sync';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { createMockBuffer, type MockChannel, type MockPost } from '../../test/support/mockBuffer';
import { createApp } from '../web/app';
import { csrfToken } from '../web/session';

const ORG = 'org_fake_0001';
const SHOP_URL = 'https://shop.example.com/products/lastcall-tee';
const BASE = 'https://localhost:3443';
const DAY = 24 * 60 * 60_000;
const channel: MockChannel = {
  id: 'chan_fake_0001',
  orgId: ORG,
  name: 'fake.bsky.social',
  service: 'bluesky',
  timezone: 'Europe/London',
  isDisconnected: false,
};
const config: Config = {
  clientId: 'client-test-id',
  clientSecret: 'client-secret-test',
  redirectUri: 'https://localhost:3443/auth/callback',
  appBaseUrl: BASE,
  port: 3443,
  sessionSecret: 'session-secret-for-tests-0123456789abcdef',
  tokenKey: Buffer.alloc(32, 7),
  databasePath: ':memory:',
  shopHost: 'shop.example.com',
  operatorAccountId: undefined,
  resendApiKey: undefined,
  emailFrom: undefined,
};

describe('two users whose Buffer views share post p1 and its URL', () => {
  let db: Database;
  let clock: Date;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: HoldDeps;
  let app: ReturnType<typeof createApp>;
  let aId: number;
  let bId: number;

  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const post = (id: string, text: string): MockPost => ({
    id,
    orgId: ORG,
    channelId: channel.id,
    status: 'scheduled',
    dueAt: new Date(clock.getTime() + DAY).toISOString(),
    shareMode: 'customScheduled',
    text,
    tags: [],
    metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null },
    assets: [],
    updatedAt: clock.toISOString(),
  });
  const postRow = (userId: number, id: string) =>
    db.prepare('SELECT status, due_at, text_excerpt, left_queue_at FROM posts WHERE user_id = ? AND id = ?').get(userId, id);
  const seedStale = () => {
    db.prepare(
      `INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at)
       VALUES (?, 'stale', 'sold out', 1, '[]', ?)`,
    ).run(matchKey(SHOP_URL), clock.toISOString());
  };

  /**
   * A's Buffer view has p1 and p2 (A only, so B's later sync never returns it). A holds p2. Then B's view has p1 with
   * B's own text and A's cache is left as it was.
   */
  async function syncBoth() {
    buffer.state.posts = [post('p1', `Last few tees left ${SHOP_URL} (A)`), post('p2', `Only A's post ${SHOP_URL}`)];
    await syncUser(deps, aId, 'scheduled');
    seedStale();
    expect((await hold(deps, aId, ['p2'], 'manual'))[0]).toMatchObject({ kind: 'held' });

    buffer.state.posts = [post('p1', `Last few tees left ${SHOP_URL} (B)`)];
    await syncUser(deps, bId, 'scheduled');
  }

  beforeEach(() => {
    db = openDb(':memory:');
    clock = new Date('2026-10-30T12:00:00Z');
    const now = () => clock;
    const server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey: config.tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    const grant = (accountId: string, email: string) =>
      attachGrant(db, insertPendingGrant(db, server.seedGrant(), config.tokenKey, clock), { id: accountId, email }, clock);
    aId = grant('acct_fake_a', 'a@example.com');
    bId = grant('acct_fake_b', 'b@example.com');

    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    for (const userId of [aId, bId]) {
      saveOrganizations(db, userId, buffer.state.organizations, clock);
      upsertChannels(db, userId, ORG, [channel], clock);
    }
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens, sleep: async () => {} }, now };
    app = createApp({
      config,
      db,
      fetch: buffer.fetch,
      now,
      tokens,
      sleep: async () => {},
      fetchPage: async () => ({ ok: false, error: 'network', redirects: [] }),
    });
  });
  afterEach(() => db.close());

  it('deleteUserData drops the tracking parameters a user wrote from the shared link row', async () => {
    const tracked = 'https://shop.test/products/tee?utm_source=newsletter';
    const key = 'https://shop.test/products/tee';
    await syncBoth();
    db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify-feed', ?)").run(key, tracked, clock.toISOString());
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'p1', ?, 'text')").run(aId, key);
    // B still schedules the link, so its row stays, without A's parameters
    db.prepare("INSERT OR IGNORE INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'p1', ?, 'text')").run(bId, key);

    deleteUserData(db, aId);

    expect(db.prepare('SELECT display_url FROM links WHERE match_key = ?').get(key)).toEqual({ display_url: key });
  });

  it('deleteUserData removes the check results of links only that user had, and keeps a link another user still has', async () => {
    const mine = 'https://shop.test/products/only-a';
    const shared = 'https://shop.test/products/both';
    for (const key of [mine, shared]) {
      db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'page', ?)").run(key, key, clock.toISOString());
      db.prepare("INSERT INTO evidence (match_key, tier, source, says, fetched_at) VALUES (?, 3, 'http', 'available', ?)").run(key, clock.toISOString());
      db.prepare("INSERT INTO verdicts (match_key, verdict, decided_at) VALUES (?, 'fresh', ?)").run(key, clock.toISOString());
    }
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'p1', ?, 'text')").run(aId, mine);
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'p1', ?, 'text')").run(aId, shared);
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'p2', ?, 'text')").run(bId, shared);

    deleteUserData(db, aId);

    for (const table of ['links', 'evidence', 'verdicts']) {
      expect(db.prepare(`SELECT match_key FROM ${table} WHERE match_key IN (?, ?)`).all(mine, shared)).toEqual([{ match_key: shared }]);
    }
  });

  it('P3-10 deleteUserData removes every user-scoped row of one user, in every table, and keeps the other user', async () => {
    await syncBoth();
    setRule(db, aId, 'sold out', 'hold');
    setRule(db, bId, 'sold out', 'hold');
    for (const userId of [aId, bId]) {
      enqueue(db, userId, 'stale', `stale:${userId}:p1:1`, 'p1', {}, clock);
      db.prepare('INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(userId, `sample-${userId}`, clock.toISOString());
      db.prepare("INSERT INTO held_tags (user_id, org_id, name, tag_id) VALUES (?, ?, 'held: job closed', ?)").run(userId, ORG, `tag-${userId}`);
      db.prepare("INSERT INTO post_assets (user_id, post_id, url) VALUES (?, 'p1', 'https://cdn.test/a.png')").run(userId);
      db.prepare("INSERT INTO buffer_writes (user_id, kind, request_body, sent_at) VALUES (?, 'createTag', '{}', ?)").run(userId, clock.toISOString());
      db.prepare("INSERT INTO team_webhooks (user_id, kind, sealed, connected_at) VALUES (?, 'discord', 'v1.x.y.z', ?)").run(userId, clock.toISOString());
    }
    // Every table with a user_id column, found from the schema so a new table can't slip past this test.
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[])
      .map((t) => t.name)
      .filter((name) => (db.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]).some((c) => c.name === 'user_id'));
    const rowsOf = (table: string, userId: number) =>
      (db.prepare(`SELECT count(*) AS n FROM "${table}" WHERE user_id = ?`).get(userId) as { n: number }).n;
    const before = Object.fromEntries(tables.map((t) => [t, [rowsOf(t, aId), rowsOf(t, bId)]]));
    for (const table of tables) expect(before[table]![0], `seed ${table} for user A`).toBeGreaterThan(0);
    const ledgerRows = ledger();

    deleteUserData(db, aId);

    for (const table of tables) {
      expect(rowsOf(table, aId), table).toBe(0);
      expect(rowsOf(table, bId), table).toBe(before[table]![1]);
    }
    expect(db.prepare('SELECT count(*) AS n FROM users WHERE id = ?').get(aId)).toEqual({ n: 0 });
    // The shared rate pool still counts A's requests, without the account.
    expect(ledger()).toBe(ledgerRows);
    expect((db.prepare('SELECT count(*) AS n FROM buffer_requests WHERE user_id IS NULL').get() as { n: number }).n).toBe(before.buffer_requests![0]);
  });

  it("after the newest user deletes their data, the next sign-up gets a new ID and the old cookie can't open it", async () => {
    await syncBoth();
    const oldCookie = await sessionCookie(bId);
    deleteUserData(db, bId);
    expect(db.prepare('SELECT count(*) AS n FROM buffer_requests WHERE grant_id IS NOT NULL AND user_id IS NULL').get()).toEqual({ n: 0 });

    const grantId = insertPendingGrant(db, { access_token: 'a', refresh_token: 'r', expires_in: 3600 }, config.tokenKey, clock);
    const newcomer = attachGrant(db, grantId, { id: 'acct_fake_new', email: 'new@example.com' }, clock);

    expect(newcomer).not.toBe(bId);
    const html = await (await app.request(`${BASE}/`, { headers: { cookie: oldCookie } })).text();
    expect(html).toContain('Sign in with Buffer');
    expect(html).not.toContain('new@example.com');
  });

  it('each user sees only their own rows in the timeline, cache and activity', async () => {
    await syncBoth();
    const activityA = listActivity(db, aId, 100);

    const timelineA = listTimeline(db, aId);
    expect(timelineA.map((row) => row.postId)).toEqual(['p1', 'p2']);
    expect(timelineA[0]!.excerpt).toContain('(A)');
    const timelineB = listTimeline(db, bId);
    expect(timelineB.map((row) => row.postId)).toEqual(['p1']);
    expect(timelineB[0]!.excerpt).toContain('(B)');

    expect(cachedPosts(db, aId, ORG).map((p) => p.id)).toEqual(['p1', 'p2']);
    const [cachedB] = cachedPosts(db, bId, ORG);
    expect(cachedB!.id).toBe('p1');
    expect(cachedB!.textHash).not.toBe(cachedPosts(db, aId, ORG)[0]!.textHash);

    expect(listActivity(db, bId, 100).some((row) => (row.refs as { postId?: string } | null)?.postId === 'p2')).toBe(false);
    expect(listActivity(db, aId, 100)).toEqual(activityA);
  });

  it('getPostForHold, liveHold and heldTagIds return nothing across users', async () => {
    await syncBoth();

    expect(getPostForHold(db, bId, 'p2')).toBeUndefined();
    expect(liveHold(db, bId, 'p2')).toBeUndefined();
    expect(getPostForHold(db, aId, 'p1')?.textHash).not.toBe(getPostForHold(db, bId, 'p1')?.textHash);
    expect(liveHold(db, aId, 'p2')?.state).toBe('held');
    expect(heldTagIds(db, bId, ORG)).toEqual([]);
    expect(heldTagIds(db, aId, ORG)).toHaveLength(1);
  });

  it("a hold by B acts on B's row only; A's post and hold are untouched", async () => {
    await syncBoth();
    const aTimeline = listTimeline(db, aId);
    const aActivity = listActivity(db, aId, 100);
    const aHold = liveHold(db, aId, 'p2');
    const aTags = heldTagIds(db, aId, ORG);
    const aPostBefore = postRow(aId, 'p1');
    const editsBefore = buffer.requests.filter((r) => r.operation === 'EditPosts').length;

    expect((await hold(deps, bId, ['p1'], 'manual'))[0]).toMatchObject({ kind: 'held' });

    expect(buffer.requests.filter((r) => r.operation === 'EditPosts')).toHaveLength(editsBefore + 1);
    expect(liveHold(db, bId, 'p1')?.state).toBe('held');
    expect(liveHold(db, aId, 'p2')).toEqual(aHold);
    expect(listTimeline(db, aId)).toEqual(aTimeline);
    expect(listActivity(db, aId, 100)).toEqual(aActivity);
    expect(heldTagIds(db, aId, ORG)).toEqual(aTags);
    expect(heldTagIds(db, bId, ORG)).toHaveLength(1);
    // Both users' Buffer views are one organization, which allows one tag per name: B finds and caches it itself.
    expect(heldTagIds(db, bId, ORG)[0]).toBe(aTags[0]);
    expect(postRow(aId, 'p1')).toEqual(aPostBefore);
    expect(liveHold(db, aId, 'p1')).toBeUndefined();
  });

  it("B can't hold A's post, and the attempt makes no request", async () => {
    await syncBoth();
    const before = ledger();

    expect((await hold(deps, bId, ['p2'], 'manual'))[0]).toEqual({ postId: 'p2', kind: 'skipped', why: 'not found' });

    expect(ledger()).toBe(before);
  });

  it("B's session can't restore A's hold: 404, no request, A's hold untouched", async () => {
    await syncBoth();
    const aHoldId = liveHold(db, aId, 'p2')!.id;
    const before = ledger();
    const requests = buffer.requests.length;

    const res = await app.request(`${BASE}/holds/${aHoldId}/restore`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: await sessionCookie(bId) },
      body: new URLSearchParams({ csrf: csrfToken(config.sessionSecret, bId, 0) }).toString(),
    });

    expect(res.status).toBe(404);
    expect(ledger()).toBe(before);
    expect(buffer.requests).toHaveLength(requests);
    expect(liveHold(db, aId, 'p2')?.state).toBe('held');
  });
});

describe('repository signatures (P1-07)', () => {
  /** Functions with no user to scope by. adoptLegacyWebhooks is a one-time startup move of every user's old webhook. */
  const ALLOWLIST = new Set(['unreconciledWrites', 'pruneActivity', 'staleCandidates', 'restoreCandidates', 'adoptLegacyWebhooks']);
  const FILES = ['queue.ts', 'holds.ts', 'activity.ts', 'rules.ts'];

  /** The top-level parameter declarations of the parameter list that opens at `open`, whitespace collapsed. */
  function parameters(src: string, open: number): string[] {
    const params: string[] = [];
    let depth = 0;
    let current = '';
    for (let i = open + 1; ; i++) {
      const ch = src[i];
      if (ch === undefined) throw new Error('unclosed parameter list');
      if (depth === 0 && ch === ')') {
        if (current.trim()) params.push(current.trim());
        return params.map((p) => p.replace(/\s+/g, ' '));
      }
      if ('([{<'.includes(ch)) depth++;
      else if (')]}>'.includes(ch)) depth--;
      if (depth === 0 && ch === ',') {
        params.push(current.trim());
        current = '';
      } else current += ch;
    }
  }

  it('every exported function in queue.ts, holds.ts and activity.ts takes (db, userId) first, or is allowlisted', () => {
    const names: string[] = [];
    const offenders: string[] = [];
    for (const file of FILES) {
      const src = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      for (const match of src.matchAll(/export\s+(?:async\s+)?function\s+(\w+)\s*\(/g)) {
        const name = match[1]!;
        names.push(name);
        if (ALLOWLIST.has(name)) continue;
        const params = parameters(src, match.index! + match[0].length - 1);
        if (params[0] !== 'db: Database' || params[1] !== 'userId: number') offenders.push(`${file}: ${name}`);
      }
    }

    // Guards against an empty or mis-parsed scan passing by accident.
    expect(names).toEqual(expect.arrayContaining(['listTimeline', 'getPostForHold', 'listActivity', 'startWrite']));
    expect(names.filter((name) => ALLOWLIST.has(name)).sort()).toEqual(['adoptLegacyWebhooks', 'pruneActivity', 'restoreCandidates', 'staleCandidates', 'unreconciledWrites']);
    expect(offenders).toEqual([]);
  });
});

/** The `lc_session` cookie header the app would have set for this user at epoch 0. */
async function sessionCookie(userId: number): Promise<string> {
  const signer = new Hono().get('/', async (c) => {
    await setSignedCookie(c, 'lc_session', `${userId}.0`, config.sessionSecret);
    return c.text('');
  });
  return (await signer.request('/')).headers.getSetCookie()[0]!.split(';')[0]!;
}
