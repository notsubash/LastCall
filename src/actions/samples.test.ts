import type { Database } from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config';
import { createTokenOwner } from '../auth/tokenOwner';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { openDb } from '../db/db';
import { saveHeldTag } from '../db/holds';
import { listRules } from '../db/rules';
import { saveOrganizations, upsertChannels } from '../db/queue';
import { createMockBuffer, type MockChannel } from '../../test/support/mockBuffer';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { createSample, deleteSamples, MAX_SAMPLES, type SampleDeps } from './samples';

// FR-I2: a sample post (and its held tag, on first use) in one Buffer request, cached from the mutation's answer.

const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const ORG = 'org_fake_0001';
const SHOP = 'shop.example.com';
const DAY = 86_400_000;
const channel: MockChannel = { id: 'chan_fake_0001', orgId: ORG, name: 'fake.bsky.social', service: 'bluesky', timezone: 'UTC', isDisconnected: false };

describe('createSample', () => {
  let db: Database;
  let clock: Date;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: SampleDeps;
  let userId: number;

  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const writes = () => db.prepare('SELECT kind, result FROM buffer_writes ORDER BY id').all() as { kind: string; result: string | null }[];
  const tee = { channelId: channel.id, item: 'lastcall-tee', autoHold: false };

  beforeEach(() => {
    db = openDb(':memory:');
    clock = new Date('2026-11-07T12:00:00Z');
    const now = () => clock;
    const tokens = createMockTokenServer();
    buffer = createMockBuffer(tokens);
    const owner = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    userId = attachGrant(db, insertPendingGrant(db, tokens.seedGrant(), tokenKey, clock), buffer.state.account, clock);
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens: owner, sleep: async () => {} }, now, shopHost: SHOP };
    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    saveOrganizations(db, userId, buffer.state.organizations, clock);
    upsertChannels(db, userId, ORG, [channel], clock);
  });
  afterEach(() => db.close());

  it('a fresh organization → the held tag and the post in exactly 1 request, the post cached and tracked', async () => {
    const result = await createSample(deps, userId, tee);

    expect(result).toEqual({ kind: 'created', postId: expect.any(String) });
    expect(ledger()).toBe(1);
    expect(buffer.requests.map((r) => r.operation)).toEqual(['CreateSample']);
    expect(db.prepare('SELECT name FROM held_tags').all()).toEqual([{ name: 'held: sold out' }]);
    const postId = (result as { postId: string }).postId;
    expect(db.prepare('SELECT post_id FROM sample_posts WHERE user_id = ?').all(userId)).toEqual([{ post_id: postId }]);
    const row = db.prepare('SELECT org_id, status, due_at, text_excerpt, left_queue_at FROM posts WHERE id = ?').get(postId);
    expect(row).toEqual({
      org_id: ORG,
      status: 'scheduled',
      due_at: new Date(clock.getTime() + 183 * DAY).toISOString(),
      // The excerpt is the first 80 characters.
      text_excerpt: 'Lastcall test post. Safe to delete. https://shop.example.com/products/lastcall-t',
      left_queue_at: null,
    });
    expect(db.prepare('SELECT match_key FROM post_links WHERE post_id = ?').all(postId)).toEqual([
      { match_key: 'https://shop.example.com/products/lastcall-tee' },
    ]);
    expect(writes()).toEqual([
      { kind: 'createTag', result: expect.stringMatching(/^ok:/) },
      { kind: 'createPost', result: expect.stringMatching(/^ok:/) },
    ]);
  });

  it('sends exactly the post fields a sample needs: no assets, no metadata', async () => {
    await createSample(deps, userId, tee);

    const post = buffer.requests[0]!.variables.post as Record<string, unknown>;
    expect(Object.keys(post).sort()).toEqual(['channelId', 'dueAt', 'mode', 'schedulingType', 'text']);
    expect(post).toMatchObject({ schedulingType: 'automatic', mode: 'customScheduled', text: 'Lastcall test post. Safe to delete. https://shop.example.com/products/lastcall-tee' });
  });

  it('the held tag already cached → no tag alias, still 1 request', async () => {
    saveHeldTag(db, userId, ORG, 'held: sold out', 'tag_known');

    await createSample(deps, userId, tee);

    expect(ledger()).toBe(1);
    expect(buffer.requests[0]!.variables).not.toHaveProperty('name');
  });

  it('the tag exists in Buffer but not in the cache → one findTag follows (2 requests) and the found tag is cached', async () => {
    buffer.state.tags.push({ id: 'tag_old', orgId: ORG, name: 'held: sold out' });

    const result = await createSample(deps, userId, tee);

    expect(result.kind).toBe('created');
    expect(buffer.requests.map((r) => r.operation)).toEqual(['CreateSample', 'HeldTags']);
    expect(db.prepare('SELECT tag_id FROM held_tags').all()).toEqual([{ tag_id: 'tag_old' }]);
    expect(writes()[0]).toEqual({ kind: 'createTag', result: expect.stringMatching(/^failed:/) });
  });

  it('a GraphQL error on the tag alias alone still reads the created post, and tracks it', async () => {
    buffer.errorNext('t0', { message: 'Only organization admins can create tags', path: ['t0'] });

    const result = await createSample(deps, userId, tee);

    expect(result.kind).toBe('created');
    expect(db.prepare('SELECT count(*) AS n FROM sample_posts').get()).toEqual({ n: 1 });
  });

  it('a lost answer after Buffer created the post → one recovery read finds it and tracks it as a sample', async () => {
    buffer.failAfterApply('CreateSample');

    const result = await createSample(deps, userId, tee);

    expect(result).toEqual({ kind: 'created', postId: buffer.state.posts[0]!.id });
    expect(buffer.requests.map((r) => r.operation)).toEqual(['CreateSample', 'Sync']);
    expect(db.prepare('SELECT post_id FROM sample_posts').all()).toEqual([{ post_id: buffer.state.posts[0]!.id }]);
    expect(db.prepare('SELECT left_queue_at FROM posts WHERE id = ?').get(buffer.state.posts[0]!.id)).toEqual({ left_queue_at: null });
  });

  it('the sample is dated to the whole minute, 183 days ahead', async () => {
    clock = new Date('2026-11-07T12:00:30.123Z');

    const result = await createSample(deps, userId, tee);

    const row = db.prepare('SELECT due_at FROM posts WHERE id = ?').get((result as { postId: string }).postId);
    expect(row).toEqual({ due_at: new Date(Date.parse('2026-11-07T12:00:00Z') + 183 * DAY).toISOString() });
  });

  it('a lost answer → recovery still finds the post when Buffer stored another second and rewrote the link, and settles its write', async () => {
    buffer.failAfterApply('CreateSample');
    buffer.onRequest((operation) => {
      if (operation !== 'Sync') return;
      const stored = buffer.state.posts[0]!;
      stored.dueAt = new Date(Date.parse(stored.dueAt) + 59_000).toISOString();
      stored.text = 'Lastcall test post. Safe to delete. https://buff.ly/abc123';
    });

    const result = await createSample(deps, userId, tee);

    expect(result).toEqual({ kind: 'created', postId: buffer.state.posts[0]!.id });
    expect(writes().find((w) => w.kind === 'createPost')).toEqual({ kind: 'createPost', result: `ok:${buffer.state.posts[0]!.id} (recovered)` });
  });

  it('a lost answer → recovery ignores a post on the channel that is not a Lastcall sample', async () => {
    buffer.failAfterApply('CreateSample');
    buffer.onRequest((operation) => {
      if (operation === 'Sync') buffer.state.posts[0]!.text = 'My own post at the same minute';
    });

    await expect(createSample(deps, userId, tee)).rejects.toThrow();
    expect(db.prepare('SELECT count(*) AS n FROM sample_posts').get()).toEqual({ n: 0 });
  });

  it('a lost answer when Buffer made nothing → the error stands, and nothing is tracked', async () => {
    buffer.failAfterApply('CreateSample');
    buffer.onRequest((operation) => {
      if (operation === 'Sync') buffer.state.posts.length = 0;
    });

    await expect(createSample(deps, userId, tee)).rejects.toThrow();
    expect(db.prepare('SELECT count(*) AS n FROM sample_posts').get()).toEqual({ n: 0 });
  });

  it('Buffer refuses the post → failed with its message; nothing cached or tracked', async () => {
    buffer.failNext('c0', 'InvalidInputError', 'Channel is paused');

    const result = await createSample(deps, userId, tee);

    expect(result).toEqual({ kind: 'failed', message: 'Channel is paused' });
    expect(db.prepare('SELECT count(*) AS n FROM sample_posts').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM posts').get()).toEqual({ n: 0 });
    expect(writes()[1]).toEqual({ kind: 'createPost', result: 'failed: Channel is paused' });
  });

  it('logs every write before the request is sent', async () => {
    let atSend: { kind: string; result: string | null }[] = [];
    buffer.onRequest(() => (atSend = writes()));

    await createSample(deps, userId, tee);

    expect(atSend).toEqual([
      { kind: 'createTag', result: null },
      { kind: 'createPost', result: null },
    ]);
  });

  it.each([
    { item: 'lastcall-tee', reasons: ['sold out'] },
    { item: 'lastcall-live', reasons: ['event cancelled', 'event sold out'] },
    { item: 'barista', reasons: ['job closed'] },
    { item: 'lastcall-cap', reasons: ['page gone'] },
  ])('D3: auto-hold ticked for $item → hold rules scoped to the shop host only', async ({ item, reasons }) => {
    await createSample(deps, userId, { ...tee, item, autoHold: true });

    expect(listRules(db, userId)).toEqual(reasons.map((reason) => ({ reason, scopeHost: SHOP, action: 'hold' })));
  });

  it('auto-hold not ticked → notify rules scoped to the shop host, so a general hold rule never holds the sample', async () => {
    await createSample(deps, userId, tee);
    expect(listRules(db, userId)).toEqual([{ reason: 'sold out', scopeHost: SHOP, action: 'notify' }]);
  });

  it('ticked for one sample, then not for the next → the shop rule is notify again (the box is never ignored)', async () => {
    await createSample(deps, userId, { ...tee, autoHold: true });
    await createSample(deps, userId, tee);
    expect(listRules(db, userId)).toEqual([{ reason: 'sold out', scopeHost: SHOP, action: 'notify' }]);
  });

  it(`refuses a ${MAX_SAMPLES + 1}th live sample, with 0 requests`, async () => {
    for (let i = 0; i < MAX_SAMPLES; i++) await createSample(deps, userId, tee);
    const before = ledger();

    expect(await createSample(deps, userId, tee)).toEqual({ kind: 'refused', why: 'limit' });
    expect(ledger()).toBe(before);
  });

  it('two submits at once with 2 live samples: one is created, the other refused', async () => {
    for (let i = 0; i < MAX_SAMPLES - 1; i++) await createSample(deps, userId, tee);

    const outcomes = await Promise.all([createSample(deps, userId, tee), createSample(deps, userId, tee)]);

    expect(outcomes.map((o) => o.kind).sort()).toEqual(['created', 'refused']);
  });

  it.each([
    { name: 'a disconnected channel', setup: () => upsertChannels(db, userId, ORG, [{ ...channel, isDisconnected: true }], clock), input: tee, why: 'disconnected' },
    { name: 'an unknown channel', setup: () => {}, input: { ...tee, channelId: 'chan_someone_else' }, why: 'unknown channel' },
    { name: 'an unknown item', setup: () => {}, input: { ...tee, item: 'sold-out-tee' }, why: 'unknown item' },
  ])('refuses $name, with 0 requests', async ({ setup, input, why }) => {
    setup();

    expect(await createSample(deps, userId, input)).toEqual({ kind: 'refused', why });
    expect(ledger()).toBe(0);
  });
});

describe('deleteSamples (P4-06)', () => {
  let db: Database;
  let clock: Date;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: SampleDeps;
  let userId: number;
  let otherId: number;
  let tokens: ReturnType<typeof createMockTokenServer>;

  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const tee = { channelId: channel.id, item: 'lastcall-tee', autoHold: false };
  const sample = async (forUser = userId) => ((await createSample(deps, forUser, tee)) as { postId: string }).postId;
  const inQueue = (id: string) => (db.prepare('SELECT left_queue_at FROM posts WHERE id = ?').get(id) as { left_queue_at: string | null }).left_queue_at === null;
  const tracked = (forUser = userId) => (db.prepare('SELECT post_id FROM sample_posts WHERE user_id = ? ORDER BY post_id').all(forUser) as { post_id: string }[]).map((r) => r.post_id);

  beforeEach(() => {
    db = openDb(':memory:');
    clock = new Date('2026-11-07T12:00:00Z');
    const now = () => clock;
    tokens = createMockTokenServer();
    buffer = createMockBuffer(tokens);
    const owner = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    userId = attachGrant(db, insertPendingGrant(db, tokens.seedGrant(), tokenKey, clock), buffer.state.account, clock);
    otherId = attachGrant(db, insertPendingGrant(db, tokens.seedGrant(), tokenKey, clock), { id: 'acct_other', email: 'other@example.com' }, clock);
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens: owner, sleep: async () => {} }, now, shopHost: SHOP };
    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    for (const id of [userId, otherId]) {
      saveOrganizations(db, id, buffer.state.organizations, clock);
      upsertChannels(db, id, ORG, [channel], clock);
    }
  });
  afterEach(() => db.close());

  it('deletes every live sample in 1 request; a held sample is released; real posts are untouched', async () => {
    const ids = [await sample(), await sample(), await sample()];
    buffer.state.posts.push({ ...buffer.state.posts[0]!, id: 'real_post', text: 'A real post https://shop.example.com/products/lastcall-tee' });
    db.prepare(
      `INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, state, held_at, updated_at) VALUES (?, ?, ?, ?, 'sold out', 'held', ?, ?)`,
    ).run(userId, ids[0], ORG, channel.id, clock.toISOString(), clock.toISOString());
    const before = ledger();

    const outcome = await deleteSamples(deps, userId);

    expect(outcome).toEqual({ deleted: 3, failed: 0 });
    expect(ledger() - before).toBe(1);
    expect(buffer.requests.at(-1)!.operation).toBe('DeletePosts');
    expect(Object.values(buffer.requests.at(-1)!.variables).sort()).toEqual([...ids].sort());
    expect(buffer.state.posts.map((p) => p.id)).toEqual(['real_post']);
    for (const id of ids) expect(inQueue(id)).toBe(false);
    expect(tracked()).toEqual([]);
    expect(db.prepare('SELECT state FROM holds WHERE post_id = ?').get(ids[0])).toEqual({ state: 'released' });
  });

  it('one alias fails → that sample stays cached and tracked; the others go', async () => {
    const ids = [await sample(), await sample()];
    buffer.failNext('d1', 'MutationError', 'Something went wrong');

    expect(await deleteSamples(deps, userId)).toEqual({ deleted: 1, failed: 1 });
    expect(inQueue(ids[0]!)).toBe(false);
    expect(inQueue(ids[1]!)).toBe(true);
    expect(tracked()).toEqual([ids[1]]);
  });

  it.each([
    { name: 'a GraphQL not-found on its alias', setup: () => buffer.errorNext('d1', { message: 'Post not found', path: ['d1'], extensions: { code: 'NOT_FOUND' } }) },
    { name: 'a not-found result', setup: () => buffer.failNext('d1', 'NotFoundError', 'Post not found') },
  ])('a sample already deleted in Buffer ($name) counts as deleted, and the others still go', async ({ setup }) => {
    const ids = [await sample(), await sample()];
    setup();

    expect(await deleteSamples(deps, userId)).toEqual({ deleted: 2, failed: 0 });
    expect(tracked()).toEqual([]);
    for (const id of ids) expect(inQueue(id)).toBe(false);
  });

  it('no samples → 0 requests', async () => {
    expect(await deleteSamples(deps, userId)).toEqual({ deleted: 0, failed: 0 });
    expect(ledger()).toBe(0);
  });

  it("never sends another user's samples", async () => {
    const mine = await sample();
    const theirs = await sample(otherId);

    await deleteSamples(deps, userId);

    expect(Object.values(buffer.requests.at(-1)!.variables)).toEqual([mine]);
    expect(tracked(otherId)).toEqual([theirs]);
    expect(inQueue(theirs)).toBe(true);
  });
});
