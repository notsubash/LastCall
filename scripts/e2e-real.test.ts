import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../src/config';
import { createTokenOwner } from '../src/auth/tokenOwner';
import { attachGrant, insertPendingGrant } from '../src/db/accounts';
import { openDb } from '../src/db/db';
import { saveOrganizations, upsertChannels } from '../src/db/queue';
import { createMockBuffer, type MockChannel } from '../test/support/mockBuffer';
import { createMockTokenServer } from '../test/support/mockTokenServer';
import { main, type E2EDeps } from './e2e-real';

const tokenKey = Buffer.alloc(32, 5);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const ORG = 'org_fake_0001';
const channel: MockChannel = { id: 'chan_bsky_test', orgId: ORG, name: 'test.bsky.social', service: 'bluesky', timezone: 'UTC', isDisconnected: false };

describe('the real end-to-end script, against the mock Buffer (P3-12)', () => {
  let db: Database;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: E2EDeps;
  let lines: string[];

  beforeEach(() => {
    db = openDb(':memory:');
    const now = () => new Date('2026-10-31T12:00:00Z');
    const server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    const userId = attachGrant(db, insertPendingGrant(db, server.seedGrant(), tokenKey, now()), buffer.state.account, now());
    buffer.state.organizations = [{ id: ORG, name: 'Test Org' }];
    buffer.state.channels = [{ ...channel }];
    saveOrganizations(db, userId, buffer.state.organizations, now());
    upsertChannels(db, userId, ORG, [channel], now());
    lines = [];
    deps = {
      db,
      fetch: buffer.fetch,
      now,
      tokens,
      sleep: async () => {},
      channelId: channel.id,
      shopOrigin: 'https://shop.e2e.test',
      imageUrl: 'https://img.e2e.test/tee.png',
      appBaseUrl: 'https://app.e2e.test',
      log: (line) => lines.push(line),
    };
  });
  afterEach(() => db.close());

  it('holds exactly B and C, restores them, deletes all three, within 11 requests', async () => {
    const edited: string[] = [];
    buffer.onRequest((operation, variables) => {
      if (operation === 'EditPosts') edited.push(...Object.values(variables).map((v) => (v as { id: string }).id));
    });

    const ok = await main(deps);

    expect(lines.filter((l) => l.startsWith('FAIL'))).toEqual([]);
    expect(ok).toBe(true);
    const created = buffer.requests.find((r) => r.operation === 'CreatePosts')!;
    expect(Object.keys(created.variables)).toEqual(['c0', 'c1', 'c2']);
    // B and C, each once to hold and once to restore. A (the control) is never edited.
    expect(edited.sort()).toEqual(['post_fake_created_2', 'post_fake_created_2', 'post_fake_created_3', 'post_fake_created_3']);
    expect(buffer.state.posts).toEqual([]);
    const count = Number(/Buffer requests this run: (\d+)/.exec(lines.at(-1)!)![1]);
    expect(count).toBeLessThanOrEqual(11);
    expect(count).toBe(buffer.requests.length);
    expect(db.prepare("SELECT count(*) AS n FROM rules").get()).toEqual({ n: 0 });
  });

  it("never acts on the user's other posts, even a Stale one under a global hold rule, and leaves no rows behind", async () => {
    const realDue = '2026-11-20T12:00:00.000Z';
    buffer.state.posts.push({
      id: 'real_post',
      orgId: ORG,
      channelId: channel.id,
      status: 'scheduled',
      dueAt: realDue,
      shareMode: 'customScheduled',
      text: 'Our real launch https://real.example/products/thing',
      tags: [],
      metadata: null,
      assets: [],
      updatedAt: '2026-10-31T12:00:00Z',
    });
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'real_post', ?, ?, 'scheduled', ?, 'Our real launch', 'h', '2026-10-31T12:00:00Z')`,
    ).run(ORG, channel.id, realDue);
    const key = 'https://real.example/products/thing';
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'real_post', ?, 'text')").run(key);
    db.prepare("INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'stale', 'sold out', 1, '[]', '2026-10-31T11:00:00Z')").run(key);
    db.prepare("INSERT INTO rules (user_id, reason, scope_host, action) VALUES (1, 'sold out', '', 'hold')").run();

    expect(await main(deps)).toBe(true);

    expect(buffer.requests.flatMap((r) => Object.values(r.variables)).some((v) => JSON.stringify(v).includes('real_post'))).toBe(false);
    expect(buffer.state.posts.map((p) => [p.id, p.status])).toEqual([['real_post', 'scheduled']]);
    expect(db.prepare("SELECT count(*) AS n FROM holds WHERE post_id != 'real_post'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) AS n FROM notifications WHERE post_id != 'real_post'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) AS n FROM buffer_writes WHERE post_id IS NOT NULL").get()).toEqual({ n: 0 });
    // The user's own rule is left as it was.
    expect(db.prepare('SELECT reason, scope_host, action FROM rules').all()).toEqual([{ reason: 'sold out', scope_host: '', action: 'hold' }]);
  });

  it("fails when a hold drops B's image, and still deletes the posts", async () => {
    buffer.onRequest((operation, variables) => {
      if (operation !== 'EditPosts') return;
      for (const input of Object.values(variables) as { id: string; saveToDraft: boolean }[]) {
        const post = buffer.state.posts.find((p) => p.id === input.id);
        if (post && input.saveToDraft) post.assets = [];
      }
    });

    expect(await main(deps)).toBe(false);

    expect(lines).toContainEqual(expect.stringMatching(/^FAIL {2}4d\. content identical after hold/));
    expect(buffer.state.posts).toEqual([]);
  });

  it('refuses to run, with 0 requests, when other cached posts already link the shop', async () => {
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'real_post', ?, ?, 'scheduled', '2026-11-20T12:00:00.000Z', 'x', 'h', '2026-10-31T12:00:00Z')`,
    ).run(ORG, channel.id);
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'real_post', 'https://shop.e2e.test/products/lastcall-tee', 'text')").run();

    expect(await main(deps)).toBe(false);

    expect(buffer.requests).toEqual([]);
  });
});
