import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { listActivity } from '../db/activity';
import { channelForRestore, saveOrganizations, upsertChannels, upsertPosts } from '../db/queue';
import { createTokenOwner } from '../auth/tokenOwner';
import { BufferError, SignInAgainError } from '../buffer/gateway';
import { PAGE_SIZE, syncDocument } from '../buffer/documents';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { createMockBuffer, type MockChannel, type MockPost } from '../../test/support/mockBuffer';
import { syncUser, toQueuePost, type SyncDeps } from './sync';

const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const HOUR = 3_600_000;
const ORG = 'org_fake_0001';
const channel: MockChannel = {
  id: 'chan_fake_0001',
  orgId: ORG,
  name: 'fake.bsky.social',
  service: 'bluesky',
  timezone: 'Europe/London',
  isDisconnected: false,
};
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

describe('syncUser', () => {
  let db: Database;
  let clock: Date;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: SyncDeps;
  let userId: number;

  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const inDays = (days: number) => new Date(clock.getTime() + days * 24 * HOUR).toISOString();
  const post = (id: string, over: Partial<MockPost> = {}): MockPost => ({
    id,
    orgId: ORG,
    channelId: channel.id,
    status: 'scheduled',
    dueAt: inDays(1),
    shareMode: 'customScheduled',
    text: `Post ${id}`,
    tags: [],
    metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null },
    assets: [],
    updatedAt: clock.toISOString(),
    ...over,
  });
  const postRow = (id: string) =>
    db.prepare('SELECT * FROM posts WHERE user_id = ? AND id = ?').get(userId, id) as Record<string, unknown>;
  const kinds = () => listActivity(db, userId, 100).map((row) => row.kind).reverse();
  const advance = (ms: number) => (clock = new Date(clock.getTime() + ms));

  beforeEach(() => {
    db = openDb(':memory:');
    clock = new Date('2026-10-30T12:00:00Z');
    const now = () => clock;
    const server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    const grantId = insertPendingGrant(db, server.seedGrant(), tokenKey, clock);
    userId = attachGrant(db, grantId, buffer.state.account, clock);
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens, sleep: async () => {} }, now };

    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    // Sign-in saved the organizations; channels were fetched an hour ago.
    saveOrganizations(db, userId, buffer.state.organizations, clock);
    upsertChannels(db, userId, ORG, [channel], new Date(clock.getTime() - HOUR));
  });
  afterEach(() => db.close());

  describe('steady-state cost (P1-02)', () => {
    it('syncs a full page of posts in 1 request', async () => {
      buffer.state.posts = Array.from({ length: PAGE_SIZE }, (_, i) => post(`p${i}`, { dueAt: inDays(1 + (i % 29)) }));

      const result = await syncUser(deps, userId, 'scheduled');

      expect(ledger()).toBe(1);
      expect(result.requests).toBe(1);
      expect(buffer.requests.map((r) => r.operation)).toEqual(['Sync']);
      expect(db.prepare('SELECT count(*) AS n FROM posts').get()).toEqual({ n: PAGE_SIZE });
    });

    it('FR-C4 indexes each asset URL at 0 extra requests, and keeps a check across syncs', async () => {
      const source = 'https://cdn.test/a.png';
      buffer.state.posts = [post('p1', { assets: [{ source }, { source: 'https://cdn.test/b.png' }] })];
      await syncUser(deps, userId, 'scheduled');
      expect(ledger()).toBe(1);
      expect(db.prepare('SELECT url FROM post_assets ORDER BY url').all()).toEqual([{ url: source }, { url: 'https://cdn.test/b.png' }]);

      db.prepare("UPDATE post_assets SET checked_at = 'then' WHERE url = ?").run(source);
      buffer.state.posts[0]!.assets = [{ source }];
      advance(6 * 3_600_000);
      await syncUser(deps, userId, 'scheduled');

      expect(db.prepare('SELECT url, checked_at FROM post_assets').all()).toEqual([{ url: source, checked_at: 'then' }]);
    });

    it('FR-C4 a post leaving the queue takes its asset URLs with it: a signed URL is not kept', async () => {
      buffer.state.posts = [post('p1', { assets: [{ source: 'https://cdn.test/a.png?X-Amz-Expires=60' }] })];
      await syncUser(deps, userId, 'scheduled');

      buffer.state.posts = [];
      advance(6 * 3_600_000);
      await syncUser(deps, userId, 'scheduled');

      expect(db.prepare('SELECT count(*) AS n FROM post_assets').get()).toEqual({ n: 0 });
    });

    it('pages only while there is a next page', async () => {
      buffer.state.posts = Array.from({ length: PAGE_SIZE + 20 }, (_, i) => post(`p${i}`));

      await syncUser(deps, userId, 'scheduled');

      expect(ledger()).toBe(2);
      expect(buffer.requests[1]!.variables.after).toBe(`p${PAGE_SIZE - 1}`);
      expect(db.prepare('SELECT count(*) AS n FROM posts').get()).toEqual({ n: PAGE_SIZE + 20 });
    });

    it('fetches stale channels in the same request', async () => {
      upsertChannels(db, userId, ORG, [channel], new Date(clock.getTime() - 25 * HOUR));
      buffer.state.channels = [{ ...channel, timezone: 'Asia/Kathmandu' }];

      await syncUser(deps, userId, 'scheduled');

      expect(ledger()).toBe(1);
      const row = db.prepare('SELECT timezone, fetched_at FROM channels WHERE user_id = ?').get(userId);
      expect(row).toEqual({ timezone: 'Asia/Kathmandu', fetched_at: clock.toISOString() });
    });

    it("caches the channel's posting schedule for restores", async () => {
      upsertChannels(db, userId, ORG, [channel], new Date(clock.getTime() - 25 * HOUR));
      const postingSchedule = [{ day: 'mon' as const, paused: false, times: ['09:00'] }];
      buffer.state.channels = [{ ...channel, postingSchedule }];

      await syncUser(deps, userId, 'scheduled');

      expect(channelForRestore(db, userId, channel.id)).toEqual({ timeZone: 'Europe/London', schedule: postingSchedule });
      expect(channelForRestore(db, userId + 1, channel.id)).toBeUndefined();
    });

    it('leaves channels out while they are fresh', async () => {
      await syncUser(deps, userId, 'scheduled');
      expect(buffer.requests).toHaveLength(1);
      expect(db.prepare('SELECT fetched_at FROM channels').get()).toEqual({
        fetched_at: new Date(clock.getTime() - HOUR).toISOString(),
      });
    });

    it('re-reads organizations after 24 hours and syncs each one', async () => {
      advance(25 * HOUR);
      upsertChannels(db, userId, ORG, [channel], clock);
      buffer.state.organizations.push({ id: 'org_fake_0002', name: 'Fake Org Two' });
      buffer.state.channels.push({ ...channel, id: 'chan_fake_0002', orgId: 'org_fake_0002' });

      await syncUser(deps, userId, 'scheduled');

      expect(buffer.requests.map((r) => [r.operation, r.variables.org])).toEqual([
        ['Account', undefined],
        ['Sync', ORG],
        ['Sync', 'org_fake_0002'],
      ]);
      expect(db.prepare('SELECT orgs_synced_at FROM users WHERE id = ?').get(userId)).toEqual({
        orgs_synced_at: clock.toISOString(),
      });
    });
  });

  it('asks for the window now to now + 30 days', async () => {
    await syncUser(deps, userId, 'scheduled');
    expect(buffer.requests[0]!.variables).toMatchObject({ org: ORG, start: clock.toISOString(), end: inDays(30), first: PAGE_SIZE });
  });

  it('stores a first sync: excerpts, links from text and metadata, links due now', async () => {
    buffer.state.posts = [
      post('p1', { text: 'Good morning, no link today.' }),
      post('p2', { text: 'Tickets: https://shop.example.com/products/tee?utm_source=x' }),
      post('p3', {
        text: 'Our new drop is out',
        metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: { url: 'https://shop.example.com/products/hoodie' } },
      }),
    ];

    const result = await syncUser(deps, userId, 'sign-in');

    expect(result.changes).toBe(3);
    const posts = db.prepare('SELECT id, status, text_excerpt, text_hash, left_queue_at FROM posts ORDER BY id').all();
    expect(posts).toEqual([
      { id: 'p1', status: 'scheduled', text_excerpt: 'Good morning, no link today.', text_hash: sha256('Good morning, no link today.'), left_queue_at: null },
      { id: 'p2', status: 'scheduled', text_excerpt: 'Tickets: https://shop.example.com/products/tee?utm_source=x', text_hash: expect.any(String), left_queue_at: null },
      { id: 'p3', status: 'scheduled', text_excerpt: 'Our new drop is out', text_hash: expect.any(String), left_queue_at: null },
    ]);
    expect(db.prepare('SELECT post_id, match_key, source FROM post_links ORDER BY post_id').all()).toEqual([
      { post_id: 'p2', match_key: 'https://shop.example.com/products/tee', source: 'text' },
      { post_id: 'p3', match_key: 'https://shop.example.com/products/hoodie', source: 'metadata' },
    ]);
    expect(db.prepare('SELECT match_key, display_url, checker_id, next_check_at FROM links ORDER BY match_key').all()).toEqual([
      {
        match_key: 'https://shop.example.com/products/hoodie',
        display_url: 'https://shop.example.com/products/hoodie',
        checker_id: 'shopify-feed',
        next_check_at: clock.toISOString(),
      },
      {
        match_key: 'https://shop.example.com/products/tee',
        display_url: 'https://shop.example.com/products/tee?utm_source=x',
        checker_id: 'shopify-feed',
        next_check_at: clock.toISOString(),
      },
    ]);
    expect(kinds()).toEqual(['sync_started', 'post_new', 'post_new', 'post_new', 'sync_finished']);
  });

  it('never stores the full text: the excerpt is the first 80 characters', async () => {
    const long = 'a'.repeat(100) + 'b'.repeat(200);
    const emoji = '\u{1F525}'.repeat(100);
    buffer.state.posts = [post('long', { text: long }), post('emoji', { text: emoji })];

    await syncUser(deps, userId, 'scheduled');

    expect(postRow('long')).toMatchObject({ text_excerpt: 'a'.repeat(80), text_hash: sha256(long) });
    expect(postRow('emoji')).toMatchObject({ text_excerpt: '\u{1F525}'.repeat(80) });
  });

  it('stores a media-only post with an empty excerpt', async () => {
    buffer.state.posts = [post('media', { text: null })];
    await syncUser(deps, userId, 'scheduled');
    expect(postRow('media')).toMatchObject({ text_excerpt: '', text_hash: sha256('') });
  });

  it('applies changes: edited, links changed, due moved, left the queue, channel disconnected', async () => {
    buffer.state.posts = [post('p1'), post('p2'), post('p3')];
    await syncUser(deps, userId, 'scheduled');

    advance(3 * HOUR);
    buffer.state.posts[0]!.text = 'Now with a link https://example.com/new';
    buffer.state.posts[1]!.dueAt = inDays(5);
    buffer.state.posts.splice(2, 1);
    buffer.state.channels[0]!.isDisconnected = true;
    upsertChannels(db, userId, ORG, [channel], new Date(clock.getTime() - 25 * HOUR));
    const result = await syncUser(deps, userId, 'scheduled');

    const changes = listActivity(db, userId, 100)
      .filter((row) => row.at === clock.toISOString() && /^(post|channel)_/.test(row.kind))
      .map((row) => [row.kind, row.refs])
      .reverse();
    expect(changes).toEqual([
      ['post_edited', { postId: 'p1' }],
      ['post_links_changed', { postId: 'p1' }],
      ['post_due_moved', { postId: 'p2' }],
      ['post_left_queue', { postId: 'p3' }],
      ['channel_disconnected', { channelId: channel.id }],
    ]);
    expect(result.changes).toBe(5);
    expect(postRow('p3').left_queue_at).toBe(clock.toISOString());
    expect(postRow('p1').left_queue_at).toBeNull();
    expect(postRow('p2').due_at).toBe(inDays(5));
    expect(db.prepare("SELECT match_key FROM post_links WHERE post_id = 'p1'").all()).toEqual([
      { match_key: 'https://example.com/new' },
    ]);
  });

  it('logs a post that left the queue once', async () => {
    buffer.state.posts = [post('p1')];
    await syncUser(deps, userId, 'scheduled');
    buffer.state.posts = [];
    await syncUser(deps, userId, 'scheduled');
    await syncUser(deps, userId, 'scheduled');
    expect(kinds().filter((k) => k === 'post_left_queue')).toHaveLength(1);
  });

  describe('held drafts', () => {
    const HELD_TAG = { id: 'tag_held_0001', name: 'held: sold out' };

    it('reads held drafts through the held alias and keeps them in the queue', async () => {
      buffer.state.posts = [post('p1')];
      await syncUser(deps, userId, 'scheduled');

      db.prepare('INSERT INTO held_tags (user_id, org_id, name, tag_id) VALUES (?, ?, ?, ?)').run(userId, ORG, HELD_TAG.name, HELD_TAG.id);
      Object.assign(buffer.state.posts[0]!, { status: 'draft', tags: [HELD_TAG] });
      await syncUser(deps, userId, 'scheduled');

      expect(buffer.requests[1]!.variables.heldTags).toEqual([HELD_TAG.id]);
      expect(postRow('p1')).toMatchObject({ status: 'draft', left_queue_at: null, tag_ids: JSON.stringify([HELD_TAG.id]) });
      expect(kinds()).not.toContain('post_left_queue');
    });

    it('sends no held alias without a held tag', async () => {
      await syncUser(deps, userId, 'scheduled');
      expect(buffer.requests[0]!.variables).not.toHaveProperty('heldTags');
      expect(db.prepare('SELECT count(*) AS n FROM buffer_requests').get()).toEqual({ n: 1 });
    });

    it('never marks a post with a live hold as left the queue', async () => {
      buffer.state.posts = [post('p1')];
      await syncUser(deps, userId, 'scheduled');
      db.prepare(
        `INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, state, held_at, updated_at)
         VALUES (?, 'p1', ?, ?, 'sold out', 'held', ?, ?)`,
      ).run(userId, ORG, channel.id, clock.toISOString(), clock.toISOString());

      buffer.state.posts = [];
      await syncUser(deps, userId, 'scheduled');

      expect(postRow('p1').left_queue_at).toBeNull();
      expect(kinds()).not.toContain('post_left_queue');
    });
  });

  describe('sample posts (dated 6 months ahead, outside the window)', () => {
    /** A sample in Buffer, cached and tracked as Lastcall's sample creation leaves it. */
    const addSample = (id: string, orgId = ORG, channelId = channel.id) => {
      const p = post(id, { orgId, channelId, dueAt: inDays(183), text: `Lastcall test post. Safe to delete. https://shop.test/products/lastcall-tee` });
      buffer.state.posts.push(p);
      const { text, dueAt, shareMode, metadata } = p;
      upsertPosts(db, userId, orgId, [toQueuePost({ id, channelId, status: 'scheduled', dueAt, shareMode, text: text ?? '', tagIds: [], metadata })], 'created', clock);
      db.prepare('INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(userId, id, clock.toISOString());
      return p;
    };

    it('re-reads a tracked sample in the same request, and keeps it in the queue', async () => {
      addSample('s1');

      await syncUser(deps, userId, 'scheduled');

      expect(ledger()).toBe(1);
      expect(buffer.requests[0]!.variables.s0).toBe('s1');
      expect(postRow('s1').left_queue_at).toBeNull();
      expect(kinds()).not.toContain('post_left_queue');
    });

    it('sends no sample alias without a tracked sample', async () => {
      await syncUser(deps, userId, 'scheduled');
      expect(buffer.requests[0]!.variables).not.toHaveProperty('s0');
    });

    it('the sync document reads samples by ID, on the first page only', () => {
      expect(syncDocument({ channels: false, held: false, samples: 2 })).toContain('$s0: PostId!, $s1: PostId!');
      expect(syncDocument({ channels: false, held: false, samples: 2 })).toMatch(/s1: post\(input: \{ id: \$s1 \}\) \{ id status/);
      expect(syncDocument({ channels: false, held: false, samples: 0 })).not.toContain('$s0');
    });

    it('a sample deleted in Buffer leaves the queue', async () => {
      addSample('s1');
      buffer.state.posts = [];

      await syncUser(deps, userId, 'scheduled');

      expect(postRow('s1').left_queue_at).not.toBeNull();
      expect(kinds()).toContain('post_left_queue');
    });

    it('a sample that is no longer scheduled or a draft (sent) leaves the queue', async () => {
      addSample('s1').status = 'sent';

      await syncUser(deps, userId, 'scheduled');

      expect(postRow('s1').left_queue_at).not.toBeNull();
    });

    it('a held sample read through both the held and sample aliases is cached once', async () => {
      const HELD_TAG = { id: 'tag_held_0001', name: 'held: sold out' };
      Object.assign(addSample('s1'), { status: 'draft', tags: [HELD_TAG] });
      db.prepare('INSERT INTO held_tags (user_id, org_id, name, tag_id) VALUES (?, ?, ?, ?)').run(userId, ORG, HELD_TAG.name, HELD_TAG.id);

      await syncUser(deps, userId, 'scheduled');

      expect(postRow('s1')).toMatchObject({ status: 'draft', left_queue_at: null });
      expect(kinds().filter((k) => k === 'post_new')).toHaveLength(0);
    });

    it("never sends another organization's sample", async () => {
      const ORG_B = 'org_fake_0002';
      const channelB: MockChannel = { ...channel, id: 'chan_fake_0002', orgId: ORG_B };
      buffer.state.organizations.push({ id: ORG_B, name: 'Fake Org Two' });
      buffer.state.channels.push(channelB);
      saveOrganizations(db, userId, buffer.state.organizations, clock);
      upsertChannels(db, userId, ORG_B, [channelB], new Date(clock.getTime() - HOUR));
      addSample('sB', ORG_B, channelB.id);

      await syncUser(deps, userId, 'scheduled');

      const [a, b] = buffer.requests;
      expect(a!.variables.org).toBe(ORG);
      expect(a!.variables).not.toHaveProperty('s0');
      expect(b!.variables).toMatchObject({ org: ORG_B, s0: 'sB' });
      expect(postRow('sB').left_queue_at).toBeNull();
    });
  });

  it('logs sync_started and sync_finished with the request count, and sets last_sync_at', async () => {
    advance(25 * HOUR);
    await syncUser(deps, userId, 'app-open');

    const rows = listActivity(db, userId, 10).reverse();
    expect(rows[0]).toMatchObject({ kind: 'sync_started', refs: { trigger: 'app-open' } });
    expect(rows.at(-1)).toMatchObject({ kind: 'sync_finished', refs: { requests: 2 } });
    expect(db.prepare('SELECT last_sync_at FROM users WHERE id = ?').get(userId)).toEqual({ last_sync_at: clock.toISOString() });
  });

  it('runs one sync per user at a time', async () => {
    const first = syncUser(deps, userId, 'scheduled');
    const second = syncUser(deps, userId, 'app-open');
    expect(second).toBe(first);
    await first;
    expect(ledger()).toBe(1);

    await syncUser(deps, userId, 'scheduled');
    expect(ledger()).toBe(2);
  });

  it('logs sync_failed and rethrows a Buffer error', async () => {
    // A malformed node: a numeric ID.
    buffer.state.posts = [post(5 as unknown as string)];

    await expect(syncUser(deps, userId, 'scheduled')).rejects.toBeInstanceOf(BufferError);
    expect(kinds()).toEqual(['sync_started', 'sync_failed']);
    expect(db.prepare('SELECT last_sync_at FROM users WHERE id = ?').get(userId)).toEqual({ last_sync_at: null });
  });

  it('caps the Buffer part of a sync_failed message at 200 characters', async () => {
    const longMessage = 'x'.repeat(500);
    const working = buffer.fetch;
    deps.gateway.fetch = (async (input, init) =>
      String(input) === 'https://api.buffer.com'
        ? new Response(JSON.stringify({ errors: [{ message: longMessage }] }), { status: 200, headers: { 'content-type': 'application/json' } })
        : working(input, init)) as typeof fetch;

    await expect(syncUser(deps, userId, 'scheduled')).rejects.toBeInstanceOf(BufferError);
    const message = (db.prepare("SELECT message FROM activity_log WHERE kind = 'sync_failed'").get() as { message: string }).message;
    expect(message.length).toBeLessThanOrEqual('Sync failed: '.length + 200);
    expect(message).not.toContain('x'.repeat(201));
  });

  it('rethrows SignInAgainError when the grant is gone', async () => {
    db.prepare('DELETE FROM grants').run();
    await expect(syncUser(deps, userId, 'scheduled')).rejects.toBeInstanceOf(SignInAgainError);
    expect(kinds()).not.toContain('sync_failed');
  });
});
