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
import { createSample, MAX_SAMPLES, type SampleDeps } from './samples';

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
    { item: 'harbour-gig', reasons: ['event cancelled', 'event sold out'] },
    { item: 'barista', reasons: ['job closed'] },
    { item: 'tidewater-cap', reasons: ['page gone'] },
  ])('D3: auto-hold ticked for $item → hold rules scoped to the shop host only', async ({ item, reasons }) => {
    await createSample(deps, userId, { ...tee, item, autoHold: true });

    expect(listRules(db, userId)).toEqual(reasons.map((reason) => ({ reason, scopeHost: SHOP, action: 'hold' })));
  });

  it('auto-hold not ticked → no rule', async () => {
    await createSample(deps, userId, tee);
    expect(listRules(db, userId)).toEqual([]);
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
