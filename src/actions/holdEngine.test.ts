import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { listActivity } from '../db/activity';
import { saveOrganizations, upsertChannels } from '../db/queue';
import { createTokenOwner } from '../auth/tokenOwner';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { createMockBuffer, type MockChannel, type MockPost } from '../../test/support/mockBuffer';
import { syncUser } from '../sync/sync';
import { hold as holdPosts, reconcile, restore as restoreHolds, swapLink, type HoldDeps } from './holdEngine';

/** One post through the batch API: most tests here are about a single post. */
const hold = async (deps: HoldDeps, userId: number, postId: string) => (await holdPosts(deps, userId, [postId], 'manual'))[0]!;
const restore = async (deps: HoldDeps, userId: number, holdId: number) => (await restoreHolds(deps, userId, [holdId], 'manual'))[0]!;

const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ORG = 'org_fake_0001';
const URL_A = 'https://shop.example.com/products/tee';
const channel: MockChannel = {
  id: 'chan_fake_0001',
  orgId: ORG,
  name: 'fake.bsky.social',
  service: 'bluesky',
  timezone: 'Europe/London',
  isDisconnected: false,
};
const USER_TAG = { id: 'tag_user_1', name: 'promo' };
const METADATA = { __typename: 'BlueskyPostMetadata', linkAttachment: { url: URL_A, title: 'Tee' } };
const ASSETS = [{ __typename: 'ImageAsset', source: 'https://img.example.com/tee.png', image: { altText: 'A tee' } }];

describe('hold engine', () => {
  let db: Database;
  let clock: Date;
  let server: ReturnType<typeof createMockTokenServer>;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: HoldDeps;
  let userId: number;

  const post = (id: string, over: Partial<MockPost> = {}): MockPost => ({
    id,
    orgId: ORG,
    channelId: channel.id,
    status: 'scheduled',
    dueAt: new Date(clock.getTime() + DAY).toISOString(),
    shareMode: 'customScheduled',
    text: `Last few tees left ${URL_A} (post ${id})`,
    tags: [{ ...USER_TAG }],
    metadata: structuredClone(METADATA),
    assets: structuredClone(ASSETS),
    updatedAt: clock.toISOString(),
    ...over,
  });
  const mockPost = (id: string) => buffer.state.posts.find((p) => p.id === id)!;
  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const operations = () => buffer.requests.map((r) => r.operation);
  const edits = () => buffer.requests.filter((r) => r.operation === 'EditPosts');
  const holdRow = (id: number) => db.prepare('SELECT * FROM holds WHERE id = ?').get(id) as Record<string, unknown>;
  const writes = () =>
    db.prepare("SELECT * FROM buffer_writes WHERE kind IN ('hold', 'restore') ORDER BY id").all() as Record<string, unknown>[];
  const tagWrites = () => db.prepare("SELECT * FROM buffer_writes WHERE kind = 'createTag' ORDER BY id").all() as Record<string, unknown>[];
  const messages = () => listActivity(db, userId, 100).map((row) => row.message);
  const matchKeys = (postId: string) =>
    (db.prepare('SELECT match_key FROM post_links WHERE post_id = ?').all(postId) as { match_key: string }[]).map((r) => r.match_key);

  /** The latest verdict for every link of `postId`; a stale one cites one evidence row. */
  const seedVerdict = (postId: string, verdict: 'fresh' | 'stale' | 'cant_check', reason = 'sold out') => {
    for (const key of matchKeys(postId)) {
      const evidenceId = db
        .prepare(
          `INSERT INTO evidence (match_key, tier, source, says, reason, detail, raw_excerpt, fetched_at)
           VALUES (?, 1, 'shopify-feed', 'unavailable', ?, 'available: false', '{}', ?)`,
        )
        .run(key, reason, clock.toISOString()).lastInsertRowid;
      db.prepare('INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        key,
        verdict,
        reason,
        verdict === 'stale' ? 1 : null,
        JSON.stringify([Number(evidenceId)]),
        clock.toISOString(),
      );
    }
  };

  /** Syncs the posts into the cache through the mock, then forgets those requests. */
  const syncPosts = async (...posts: MockPost[]) => {
    buffer.state.posts.push(...posts);
    await syncUser(deps, userId, 'scheduled');
    buffer.requests.length = 0;
    db.prepare('DELETE FROM buffer_requests').run();
  };

  const heldPost = async (id = 'post_1') => {
    await syncPosts(post(id));
    seedVerdict(id, 'stale');
    const outcome = await hold(deps, userId, id);
    if (outcome.kind !== 'held') throw new Error(`setup: hold returned ${outcome.kind}`);
    buffer.requests.length = 0;
    db.prepare('DELETE FROM buffer_requests').run();
    return outcome.holdId;
  };

  beforeEach(() => {
    db = openDb(':memory:');
    clock = new Date('2026-10-30T12:00:00Z');
    const now = () => clock;
    server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    const grantId = insertPendingGrant(db, server.seedGrant(), tokenKey, clock);
    userId = attachGrant(db, grantId, buffer.state.account, clock);
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens, sleep: async () => {} }, now };

    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    buffer.state.tags = [{ ...USER_TAG, orgId: ORG }];
    saveOrganizations(db, userId, buffer.state.organizations, clock);
    upsertChannels(db, userId, ORG, [channel], clock);
  });
  afterEach(() => db.close());

  describe('hold', () => {
    it('logs a createTag write before sending it, then its result and an activity row', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      let duringSend: Record<string, unknown>[] = [];
      buffer.onRequest((operation) => {
        if (operation === 'CreateTag') duringSend = tagWrites();
      });

      await hold(deps, userId, 'post_1');

      expect(duringSend).toHaveLength(1);
      expect(duringSend[0]).toMatchObject({ user_id: userId, kind: 'createTag', post_id: null, reconciled_at: null });
      expect(duringSend[0]!.sent_at).not.toBeNull();
      expect(tagWrites()[0]!.result).toMatch(/^ok:tag_fake_/);
      expect(tagWrites()[0]!.reconciled_at).toBe(clock.toISOString());
      expect(messages()).toContain('Created the Buffer tag held: sold out');
    });

    it('writes the hold row and the WAL row before the edit is sent', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      let seen: { holds: unknown[]; writes: unknown[] } | undefined;
      buffer.onRequest((operation) => {
        if (operation !== 'EditPosts') return;
        seen = {
          holds: db.prepare('SELECT state FROM holds').all(),
          writes: db.prepare('SELECT kind, sent_at, reconciled_at FROM buffer_writes WHERE kind = ?').all('hold'),
        };
      });

      const outcome = await hold(deps, userId, 'post_1');

      expect(outcome).toMatchObject({ kind: 'held', tagless: false });
      expect(seen).toEqual({
        holds: [{ state: 'holding' }],
        writes: [{ kind: 'hold', sent_at: clock.toISOString(), reconciled_at: null }],
      });
      expect(writes()[0]).toMatchObject({ result: 'ok', reconciled_at: clock.toISOString() });
    });

    it('resends exactly the just-read text and no content fields, and leaves the content unchanged', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      const before = structuredClone(mockPost('post_1'));

      const outcome = await hold(deps, userId, 'post_1');

      expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'EditPosts']);
      const input = edits()[0]!.variables.e0 as Record<string, unknown>;
      expect(input.text).toBe(before.text);
      expect(input).not.toHaveProperty('assets');
      expect(input).not.toHaveProperty('metadata');
      const after = mockPost('post_1');
      expect(after.text).toBe(before.text);
      expect(after.metadata).toEqual(before.metadata);
      expect(after.assets).toEqual(before.assets);
      expect(after.status).toBe('draft');
      expect(after.dueAt).toBe(before.dueAt);
      expect(after.tags.map((t) => t.name)).toEqual(['promo', 'held: sold out']);

      if (outcome.kind !== 'held') throw new Error('not held');
      expect(holdRow(outcome.holdId)).toMatchObject({
        state: 'held',
        reason: 'sold out',
        causing_tier: 1,
        original_due_at: before.dueAt,
        original_share_mode: 'customScheduled',
        tag_ids_before: JSON.stringify([USER_TAG.id]),
        tagless: 0,
      });
      expect(holdRow(outcome.holdId).evidence_id).toEqual(expect.any(Number));
      expect(db.prepare("SELECT status FROM posts WHERE id = 'post_1'").get()).toEqual({ status: 'draft' });
      expect(db.prepare('SELECT org_id, name FROM held_tags').all()).toEqual([{ org_id: ORG, name: 'held: sold out' }]);
      expect(ledger()).toBe(3);
    });

    it('stores a text fingerprint in the WAL, never the post text', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');

      await hold(deps, userId, 'post_1');

      const body = String(writes()[0]!.request_body);
      expect(body).toMatch(/"text":"sha256:[0-9a-f]{64}"/);
      expect(body).not.toContain('Last few tees');
    });

    describe('a post changed in Buffer since the last sync is not held', () => {
      const cases: [string, (p: MockPost) => void][] = [
        ['status', (p) => (p.status = 'draft')],
        ['dueAt', (p) => (p.dueAt = new Date(Date.parse(p.dueAt) + 60 * MINUTE).toISOString())],
        ['text', (p) => (p.text = `${p.text} edited`)],
      ];
      it.each(cases)('%s changed', async (_, change) => {
        await syncPosts(post('post_1'));
        seedVerdict('post_1', 'stale');
        change(mockPost('post_1'));

        const outcome = await hold(deps, userId, 'post_1');

        expect(outcome).toEqual({ postId: 'post_1', kind: 'skipped', why: 'changed' });
        expect(operations()).toEqual(['ReadPosts']);
        expect(db.prepare('SELECT count(*) AS n FROM holds').get()).toEqual({ n: 0 });
        expect(writes()).toEqual([]);
        expect(messages().some((m) => m.includes('changed in Buffer since the last sync'))).toBe(true);
      });
    });

    it.each(['fresh', 'cant_check'] as const)('skips a %s post with 0 requests', async (verdict) => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', verdict);

      expect(await hold(deps, userId, 'post_1')).toEqual({ postId: 'post_1', kind: 'skipped', why: 'not stale' });
      expect(ledger()).toBe(0);
    });

    it('skips a post that is already held with 0 requests', async () => {
      await heldPost();

      expect(await hold(deps, userId, 'post_1')).toEqual({ postId: 'post_1', kind: 'skipped', why: 'already held' });
      expect(ledger()).toBe(0);
    });

    it('skips an unknown post with 0 requests', async () => {
      expect(await hold(deps, userId, 'post_nope')).toEqual({ postId: 'post_nope', kind: 'skipped', why: 'not found' });
      expect(ledger()).toBe(0);
    });

    it('holds without a tag when the tag cannot be created', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failNext('createTag', 'UnauthorizedError', 'Only organization admins can create tags');

      const outcome = await hold(deps, userId, 'post_1');

      expect(outcome).toMatchObject({ kind: 'held', tagless: true });
      expect((edits()[0]!.variables.e0 as { tagIds: string[] }).tagIds).toEqual([USER_TAG.id]);
      expect(mockPost('post_1').status).toBe('draft');
      expect(db.prepare('SELECT count(*) AS n FROM held_tags').get()).toEqual({ n: 0 });
      if (outcome.kind !== 'held') throw new Error('not held');
      expect(holdRow(outcome.holdId).tagless).toBe(1);
    });

    it('uses a held tag that already exists in Buffer but not in the local cache', async () => {
      // Left behind by an earlier install or a deleted account: Buffer refuses a second tag with the same name.
      buffer.state.tags.push({ id: 'tag_existing_sold_out', orgId: ORG, name: 'held: sold out' });
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');

      const outcome = await hold(deps, userId, 'post_1');

      expect(outcome).toMatchObject({ kind: 'held', tagless: false });
      expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'HeldTags', 'EditPosts']);
      expect(mockPost('post_1').tags.map((t) => t.id)).toEqual([USER_TAG.id, 'tag_existing_sold_out']);
      expect(db.prepare('SELECT name, tag_id FROM held_tags').all()).toEqual([{ name: 'held: sold out', tag_id: 'tag_existing_sold_out' }]);
    });

    it('stays tagless when the tag can neither be created nor found', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failNext('createTag', 'UnauthorizedError', 'Only organization admins can create tags');

      expect(await hold(deps, userId, 'post_1')).toMatchObject({ kind: 'held', tagless: true });
      expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'HeldTags', 'EditPosts']);
    });

    it('reuses a cached held tag', async () => {
      await heldPost('post_1');
      await syncPosts(post('post_2'));
      seedVerdict('post_2', 'stale');

      await hold(deps, userId, 'post_2');

      expect(operations()).toEqual(['ReadPosts', 'EditPosts']);
    });

    it('leaves the hold failed, not held, when the alias fails', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failNext('e0', 'InvalidInputError', 'Post must have either text or media');
      buffer.failNext('e0', 'InvalidInputError', 'Post must have either text or media');

      const outcome = await hold(deps, userId, 'post_1');

      expect(outcome).toMatchObject({ kind: 'failed', message: 'Post must have either text or media' });
      if (outcome.kind !== 'failed') throw new Error('not failed');
      expect(holdRow(outcome.holdId)).toMatchObject({ state: 'failed', last_error: 'Post must have either text or media' });
      expect(writes()[0]!.reconciled_at).toBe(clock.toISOString());
      expect(db.prepare("SELECT status FROM posts WHERE id = 'post_1'").get()).toEqual({ status: 'scheduled' });
    });

    it('stores at most 200 characters of a Buffer failure message', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failNext('e0', 'InvalidInputError', 'x'.repeat(500));
      buffer.failNext('e0', 'InvalidInputError', 'x'.repeat(500));

      const outcome = await hold(deps, userId, 'post_1');

      if (outcome.kind !== 'failed') throw new Error('not failed');
      expect(holdRow(outcome.holdId).last_error).toBe('x'.repeat(200));
      expect(messages().find((m) => m.startsWith('Hold failed'))).toBe(`Hold failed: ${'x'.repeat(200)}`);
    });

    describe('batches (P3-01, P3-06)', () => {
      const staleSync = async (...ids: string[]) => {
        await syncPosts(...ids.map((id) => post(id)));
        for (const id of ids) seedVerdict(id, 'stale');
      };
      const aliasCount = (r: { variables: Record<string, unknown> }) => Object.keys(r.variables).length;
      const shape = () => buffer.requests.map((r) => [r.operation, r.operation === 'CreateTag' ? 1 : aliasCount(r)]);

      it('P3-01 one read, one tag, one edit document for 3 posts, hold rows first', async () => {
        await staleSync('post_1', 'post_2', 'post_3');
        let holdsAtEdit: unknown[] = [];
        buffer.onRequest((operation) => {
          if (operation === 'EditPosts') holdsAtEdit = db.prepare('SELECT post_id, state FROM holds ORDER BY id').all();
        });

        const outcomes = await holdPosts(deps, userId, ['post_1', 'post_2', 'post_3'], 'auto');

        expect(outcomes.map((o) => [o.postId, o.kind])).toEqual([
          ['post_1', 'held'],
          ['post_2', 'held'],
          ['post_3', 'held'],
        ]);
        expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'EditPosts']);
        expect(Object.keys(edits()[0]!.variables)).toEqual(['e0', 'e1', 'e2']);
        expect(holdsAtEdit).toEqual(['post_1', 'post_2', 'post_3'].map((post_id) => ({ post_id, state: 'holding' })));
        expect(ledger()).toBe(3);
      });

      it('P3-01 35 posts → two chunks of 30 and 5', async () => {
        const ids = Array.from({ length: 35 }, (_, i) => `post_${i + 1}`);
        await staleSync(...ids);

        const outcomes = await holdPosts(deps, userId, ids, 'auto');

        expect(outcomes.every((o) => o.kind === 'held')).toBe(true);
        expect(shape()).toEqual([
          ['ReadPosts', 30],
          ['CreateTag', 1],
          ['EditPosts', 30],
          ['ReadPosts', 5],
          ['EditPosts', 5],
        ]);
      });

      it('P3-01 a post changed since the verdict is skipped, the others held', async () => {
        await staleSync('post_1', 'post_2', 'post_3');
        mockPost('post_2').text = 'edited in Buffer';

        const outcomes = await holdPosts(deps, userId, ['post_1', 'post_2', 'post_3'], 'auto');

        expect(outcomes.map((o) => o.kind)).toEqual(['held', 'skipped', 'held']);
        expect(outcomes[1]).toMatchObject({ why: 'changed' });
        expect(Object.keys(edits()[0]!.variables)).toHaveLength(2);
      });

      it('P3-06 re-running a hold on held posts makes 0 requests', async () => {
        await staleSync('post_1', 'post_2');
        await holdPosts(deps, userId, ['post_1', 'post_2'], 'auto');
        const before = ledger();

        const again = await holdPosts(deps, userId, ['post_1', 'post_2'], 'auto');

        expect(again.map((o) => o.kind === 'skipped' && o.why)).toEqual(['already held', 'already held']);
        expect(ledger()).toBe(before);
      });

      it('P3-06 1 of 3 aliases fails → re-read, retry once, the other 2 not re-sent', async () => {
        await staleSync('post_1', 'post_2', 'post_3');
        buffer.failNext('e1', 'InvalidInputError', 'nope');

        const outcomes = await holdPosts(deps, userId, ['post_1', 'post_2', 'post_3'], 'auto');

        expect(outcomes.map((o) => o.kind)).toEqual(['held', 'held', 'held']);
        expect(shape()).toEqual([
          ['ReadPosts', 3],
          ['CreateTag', 1],
          ['EditPosts', 3],
          ['ReadPosts', 1],
          ['EditPosts', 1],
        ]);
        expect(buffer.requests[3]!.variables).toEqual({ p0: 'post_2' });
        expect((edits()[1]!.variables.e0 as { id: string }).id).toBe('post_2');
      });

      it('P3-06 a second failure is reported, and the others stay held', async () => {
        await staleSync('post_1', 'post_2', 'post_3');
        buffer.failNext('e1', 'InvalidInputError', 'nope');
        let editCount = 0;
        // The retry's only alias is e0: fail it when the retry arrives, not in the first batch.
        buffer.onRequest((operation) => {
          if (operation === 'EditPosts' && ++editCount === 2) buffer.failNext('e0', 'InvalidInputError', 'nope');
        });

        const outcomes = await holdPosts(deps, userId, ['post_1', 'post_2', 'post_3'], 'auto');

        expect(outcomes.map((o) => o.kind)).toEqual(['held', 'failed', 'held']);
        expect(editCount).toBe(2);
        const failed = outcomes[1]!;
        if (failed.kind !== 'failed') throw new Error('not failed');
        expect(failed.message).toBe('nope');
        expect(holdRow(failed.holdId)).toMatchObject({ state: 'failed', last_error: 'nope' });
        expect(messages()).toContain('Hold failed: nope');
        expect(mockPost('post_2').status).toBe('scheduled');
      });

      it("each alias resends its own post's text, even when Buffer answers aliases out of order", async () => {
        await staleSync('post_1', 'post_2', 'post_3');
        const real = buffer.fetch;
        deps.gateway.fetch = (async (input, init) => {
          const res = await real(input, init);
          if (!String(init?.body).includes('query ReadPosts')) return res;
          const body = (await res.json()) as { data: Record<string, unknown> };
          const reversed = Object.fromEntries(Object.entries(body.data).reverse());
          return new Response(JSON.stringify({ ...body, data: reversed }), { status: 200 });
        }) as typeof fetch;

        await holdPosts(deps, userId, ['post_1', 'post_2', 'post_3'], 'auto');

        for (const input of Object.values(edits()[0]!.variables) as Record<string, unknown>[]) {
          expect(Object.keys(input).sort()).toEqual(['id', 'saveToDraft', 'tagIds', 'text']);
          expect(input.text).toBe(mockPost(String(input.id)).text);
        }
      });

      it('two organizations → one read and one edit document each, each with its own tag', async () => {
        const ORG_2 = 'org_fake_0002';
        const channel2 = { ...channel, id: 'chan_fake_0002', orgId: ORG_2 };
        buffer.state.organizations.push({ id: ORG_2, name: 'Fake Org Two' });
        buffer.state.channels.push(channel2);
        saveOrganizations(db, userId, buffer.state.organizations, clock);
        upsertChannels(db, userId, ORG_2, [channel2], clock);
        await syncPosts(post('post_1'), post('post_2', { orgId: ORG_2, channelId: channel2.id }));
        seedVerdict('post_1', 'stale');

        const outcomes = await holdPosts(deps, userId, ['post_1', 'post_2'], 'auto');

        expect(outcomes.map((o) => o.kind)).toEqual(['held', 'held']);
        expect(operations()).toEqual(['ReadPosts', 'CreateTag', 'EditPosts', 'ReadPosts', 'CreateTag', 'EditPosts']);
        const tagOrgs = buffer.requests.filter((r) => r.operation === 'CreateTag').map((r) => r.variables.org);
        expect(tagOrgs).toEqual([ORG, ORG_2]);
        expect(mockPost('post_1').tags.at(-1)!.id).not.toBe(mockPost('post_2').tags.at(-1)!.id);
      });

      it('P3-11 a createTag failure still holds every post, tagless', async () => {
        await staleSync('post_1', 'post_2');
        buffer.failNext('createTag', 'UnauthorizedError', 'Only organization admins can create tags');

        const outcomes = await holdPosts(deps, userId, ['post_1', 'post_2'], 'auto');

        expect(outcomes).toMatchObject([
          { kind: 'held', tagless: true },
          { kind: 'held', tagless: true },
        ]);
        for (const input of Object.values(edits()[0]!.variables) as { tagIds: string[] }[]) expect(input.tagIds).toEqual([USER_TAG.id]);
      });

      it('event sold out is held under the held: sold out tag', async () => {
        await syncPosts(post('post_1'));
        seedVerdict('post_1', 'stale', 'event sold out');

        await holdPosts(deps, userId, ['post_1'], 'auto');

        expect(mockPost('post_1').tags.map((t) => t.name)).toEqual(['promo', 'held: sold out']);
        expect(db.prepare("SELECT reason FROM holds WHERE post_id = 'post_1'").get()).toEqual({ reason: 'event sold out' });
      });
    });

    it('a whole-request 429 on the hold edit is reported at once: no re-read and no second mutation', async () => {
      await syncPosts(post('post_1'), post('post_2'));
      seedVerdict('post_1', 'stale');
      const real = buffer.fetch;
      let mutations = 0;
      deps.gateway.fetch = (async (input, init) => {
        if (!String(init?.body).includes('mutation EditPosts')) return real(input, init);
        mutations += 1;
        return new Response('{}', { status: 429, headers: { 'Retry-After': '30' } });
      }) as typeof fetch;

      const outcomes = await holdPosts(deps, userId, ['post_1', 'post_2'], 'manual');

      expect(outcomes.map((o) => o.kind)).toEqual(['failed', 'failed']);
      expect(mutations).toBe(1);
      expect(operations().filter((op) => op === 'ReadPosts')).toHaveLength(1);
    });

    it('records a write refused with 401 as failed, since Buffer did not apply it', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      const real = buffer.fetch;
      deps.gateway.fetch = (async (input, init) =>
        String(init?.body).includes('mutation EditPosts')
          ? new Response('{}', { status: 401 })
          : real(input, init)) as typeof fetch;

      const outcome = await hold(deps, userId, 'post_1');

      expect(outcome.kind).toBe('failed');
      if (outcome.kind !== 'failed') throw new Error('not failed');
      expect(holdRow(outcome.holdId).state).toBe('failed');
      expect(writes()[0]!.reconciled_at).not.toBeNull();
    });
  });

  describe('restore', () => {
    const cases: [string, (p: MockPost) => void][] = [
      ['moved back to scheduled', (p) => (p.status = 'scheduled')],
      ['held tag removed', (p) => (p.tags = p.tags.filter((t) => !t.name.startsWith('held:')))],
      ['deleted', (p) => buffer.state.posts.splice(buffer.state.posts.indexOf(p), 1)],
    ];
    it.each(cases)('releases a post the user changed in Buffer: %s', async (_, change) => {
      const holdId = await heldPost();
      change(mockPost('post_1'));

      expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'released' });
      expect(operations()).toEqual(['ReadPosts']);
      expect(holdRow(holdId).state).toBe('released');
      expect(messages().some((m) => m.includes('changed by you in Buffer'))).toBe(true);
    });

    it('restores at exactly the original time with the original tags and text', async () => {
      const holdId = await heldPost();
      const original = holdRow(holdId).original_due_at;
      const textBefore = mockPost('post_1').text;

      expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'restored' });

      const after = mockPost('post_1');
      expect(after).toMatchObject({ status: 'scheduled', dueAt: original, shareMode: 'customScheduled', text: textBefore });
      expect(after.tags.map((t) => t.id)).toEqual([USER_TAG.id]);
      expect(after.metadata).toEqual(METADATA);
      expect(after.assets).toEqual(ASSETS);
      expect((edits()[0]!.variables.e0 as Record<string, unknown>).text).toBe(textBefore);
      expect(holdRow(holdId).state).toBe('restored');
      expect(db.prepare("SELECT status FROM posts WHERE id = 'post_1'").get()).toEqual({ status: 'scheduled' });
      expect(writes().map((w) => [w.kind, w.result])).toEqual([
        ['hold', 'ok'],
        ['restore', 'ok'],
      ]);
    });

    it('keeps a tag the user added to the held draft, and removes only the held tag', async () => {
      const holdId = await heldPost();
      buffer.state.tags.push({ id: 'tag_user_2', orgId: ORG, name: 'later' });
      mockPost('post_1').tags.push({ id: 'tag_user_2', name: 'later' });

      expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'restored' });

      expect(mockPost('post_1').tags.map((t) => t.id)).toEqual([USER_TAG.id, 'tag_user_2']);
    });

    describe('restore time (P3-02)', () => {
      const daily = (time: string) =>
        (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => ({ day, paused: false, times: [time] }));
      const withSchedule = (postingSchedule: ReturnType<typeof daily>) =>
        upsertChannels(db, userId, ORG, [{ ...channel, timezone: 'UTC', postingSchedule }], clock);

      it('restores at the original time when it is 10+ minutes away', async () => {
        const holdId = await heldPost();
        const original = String(holdRow(holdId).original_due_at);

        expect(await restore(deps, userId, holdId)).toEqual({ holdId, kind: 'restored', at: original, slot: false });
        expect(mockPost('post_1').dueAt).toBe(original);
      });

      it('restores at the next free slot when the original time has passed', async () => {
        withSchedule(daily('09:00'));
        const holdId = await heldPost();
        // The original was yesterday 09:00; now is 08:55, so today's 09:00 is under 10 minutes away.
        db.prepare('UPDATE holds SET original_due_at = ? WHERE id = ?').run('2026-10-30T09:00:00.000Z', holdId);
        clock = new Date('2026-10-31T08:55:00Z');

        const outcome = await restore(deps, userId, holdId);

        expect(outcome).toEqual({ holdId, kind: 'restored', at: '2026-11-01T09:00:00.000Z', slot: true });
        expect(mockPost('post_1')).toMatchObject({ status: 'scheduled', dueAt: '2026-11-01T09:00:00.000Z' });
        expect((edits()[0]!.variables.e0 as { dueAt: string }).dueAt).toBe('2026-11-01T09:00:00.000Z');
        expect(db.prepare("SELECT due_at FROM posts WHERE id = 'post_1'").get()).toEqual({ due_at: '2026-11-01T09:00:00.000Z' });
      });

      it('a slot restore whose answer was lost is reconciled as restored, with the cached time set to the slot', async () => {
        withSchedule(daily('09:00'));
        const holdId = await heldPost();
        db.prepare('UPDATE holds SET original_due_at = ? WHERE id = ?').run('2026-10-30T09:00:00.000Z', holdId);
        clock = new Date('2026-10-31T08:55:00Z');
        buffer.failAfterApply('EditPosts');

        expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'uncertain' });
        expect(await reconcile(deps, { olderThanMs: 0 })).toBe(1);

        expect(holdRow(holdId).state).toBe('restored');
        expect(db.prepare("SELECT status, due_at FROM posts WHERE id = 'post_1'").get()).toEqual({
          status: 'scheduled',
          due_at: '2026-11-01T09:00:00.000Z',
        });
      });

      it('two holds on one channel never get the same slot', async () => {
        withSchedule(daily('09:00'));
        await syncPosts(post('post_1'), post('post_2'));
        seedVerdict('post_1', 'stale');
        const held = await holdPosts(deps, userId, ['post_1', 'post_2'], 'manual');
        const ids = held.map((o) => (o.kind === 'held' ? o.holdId : -1));
        db.prepare('UPDATE holds SET original_due_at = ?').run('2026-10-30T09:00:00.000Z');
        clock = new Date('2026-10-31T10:00:00Z');

        const outcomes = await restoreHolds(deps, userId, ids, 'manual');

        expect(outcomes.map((o) => o.kind === 'restored' && o.at)).toEqual(['2026-11-01T09:00:00.000Z', '2026-11-02T09:00:00.000Z']);
      });

      it('no slot on a manual restore → one re-read, cant_restore, and the post stays held (empty schedule)', async () => {
        const holdId = await heldPost();
        db.prepare('UPDATE holds SET original_due_at = ? WHERE id = ?').run('2026-10-30T09:00:00.000Z', holdId);

        const outcome = await restore(deps, userId, holdId);

        expect(outcome).toEqual({ holdId, kind: 'cant_restore', why: 'No free slot in the next 14 days' });
        expect(ledger()).toBe(1);
        expect(holdRow(holdId)).toMatchObject({ state: 'held', last_error: 'No free slot in the next 14 days' });
      });

      it('no slot on an automatic restore → cant_restore with 0 requests: it retries, so it must not spend budget', async () => {
        const holdId = await heldPost();
        db.prepare('UPDATE holds SET original_due_at = ? WHERE id = ?').run('2026-10-30T09:00:00.000Z', holdId);

        const [outcome] = await restoreHolds(deps, userId, [holdId], 'auto');

        expect(outcome).toEqual({ holdId, kind: 'cant_restore', why: 'No free slot in the next 14 days' });
        expect(ledger()).toBe(0);
      });

      it('FR-F7 no slot, but the user scheduled it by hand → released, not stuck', async () => {
        const holdId = await heldPost();
        db.prepare('UPDATE holds SET original_due_at = ? WHERE id = ?').run('2026-10-30T09:00:00.000Z', holdId);
        mockPost('post_1').status = 'scheduled';

        expect(await restore(deps, userId, holdId)).toEqual({ holdId, kind: 'released' });

        expect(holdRow(holdId)).toMatchObject({ state: 'released' });
      });

      it('no slot and a failed re-read → cant_restore, never a release: a failed read says nothing', async () => {
        const holdId = await heldPost();
        db.prepare('UPDATE holds SET original_due_at = ? WHERE id = ?').run('2026-10-30T09:00:00.000Z', holdId);
        buffer.rateLimitNext(120);

        expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'cant_restore', final: true });

        expect(holdRow(holdId)).toMatchObject({ state: 'held' });
      });

      it('a fully paused schedule is no slot either', async () => {
        withSchedule(daily('09:00').map((d) => ({ ...d, paused: true })));
        const holdId = await heldPost();
        db.prepare('UPDATE holds SET original_due_at = ? WHERE id = ?').run('2026-10-30T09:00:00.000Z', holdId);

        expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'cant_restore' });
        expect(edits()).toHaveLength(0);
      });

      it('the original time 9 minutes away is never used', async () => {
        await syncPosts(post('post_1', { dueAt: new Date(clock.getTime() + 9 * MINUTE).toISOString() }));
        seedVerdict('post_1', 'stale');
        const held = await hold(deps, userId, 'post_1');
        if (held.kind !== 'held') throw new Error('not held');
        buffer.requests.length = 0;

        expect(await restore(deps, userId, held.holdId)).toMatchObject({ kind: 'cant_restore' });
        expect(edits()).toEqual([]);
      });
    });

    it('P3-04 hold then restore leaves text, assets, metadata and tags identical', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      const before = structuredClone(mockPost('post_1'));
      const held = await hold(deps, userId, 'post_1');
      if (held.kind !== 'held') throw new Error('not held');

      expect(await restore(deps, userId, held.holdId)).toMatchObject({ kind: 'restored' });

      const { updatedAt: _a, ...after } = mockPost('post_1');
      const { updatedAt: _b, ...expected } = before;
      expect(after).toEqual(expected);
      for (const input of edits().flatMap((r) => Object.values(r.variables)) as Record<string, unknown>[]) {
        expect(input).not.toHaveProperty('assets');
        expect(input).not.toHaveProperty('metadata');
      }
    });

    it('P3-11 a tagless hold is found through the hold log and restored', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failNext('createTag', 'UnauthorizedError', 'Only organization admins can create tags');
      const held = await hold(deps, userId, 'post_1');
      if (held.kind !== 'held') throw new Error('not held');
      buffer.requests.length = 0;

      expect(await restore(deps, userId, held.holdId)).toMatchObject({ kind: 'restored' });
      expect(buffer.requests[0]).toMatchObject({ operation: 'ReadPosts', variables: { p0: 'post_1' } });
      expect(mockPost('post_1').status).toBe('scheduled');
    });

    it('3 holds → one read, one edit', async () => {
      await syncPosts(post('post_1'), post('post_2'), post('post_3'));
      seedVerdict('post_1', 'stale');
      const held = await holdPosts(deps, userId, ['post_1', 'post_2', 'post_3'], 'manual');
      buffer.requests.length = 0;
      db.prepare('DELETE FROM buffer_requests').run();

      const outcomes = await restoreHolds(deps, userId, held.map((o) => (o.kind === 'held' ? o.holdId : -1)), 'auto');

      expect(outcomes.map((o) => o.kind)).toEqual(['restored', 'restored', 'restored']);
      expect(operations()).toEqual(['ReadPosts', 'EditPosts']);
      expect(ledger()).toBe(2);
    });

    it('retries a refused alias once, then reports it as cant_restore and stays held (Q12)', async () => {
      const holdId = await heldPost();
      buffer.failNext('e0', 'MutationError', 'Channel needs approval');
      buffer.failNext('e0', 'MutationError', 'Channel needs approval');

      expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'cant_restore', why: 'Channel needs approval' });
      expect(operations()).toEqual(['ReadPosts', 'EditPosts', 'ReadPosts', 'EditPosts']);
      expect(holdRow(holdId)).toMatchObject({ state: 'held', last_error: 'Channel needs approval' });
      expect(mockPost('post_1').status).toBe('draft');
    });

    it('a refused alias that works on the retry is restored', async () => {
      const holdId = await heldPost();
      buffer.failNext('e0', 'MutationError', 'try again');

      expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'restored' });
      expect(mockPost('post_1').status).toBe('scheduled');
    });

    it.each([
      ['an internal error on the alias', ['p0']],
      ['an error on a nested field', ['p0', 'tags', 0]],
    ])('fails and stays held when the re-read has %s, with no release and 0 edits', async (_, path) => {
      const holdId = await heldPost();
      buffer.errorNext('p0', { message: 'Internal error', path });

      const outcome = await restore(deps, userId, holdId);

      expect(outcome.kind).toBe('failed');
      expect(operations()).toEqual(['ReadPosts']);
      expect(holdRow(holdId)).toMatchObject({ state: 'held', last_error: expect.any(String) });
      expect(messages().some((m) => m.includes('changed by you in Buffer'))).toBe(false);
      expect(writes().map((w) => w.kind)).toEqual(['hold']);
    });

    it('stores at most 200 characters of a Buffer failure message', async () => {
      const holdId = await heldPost();
      buffer.failNext('e0', 'MutationError', 'y'.repeat(500));
      buffer.failNext('e0', 'MutationError', 'y'.repeat(500));

      await restore(deps, userId, holdId);

      expect(holdRow(holdId).last_error).toBe('y'.repeat(200));
      expect(messages().find((m) => m.startsWith("Can't restore"))).toBe(`Can't restore: ${'y'.repeat(200)}`);
    });

    it('is not_found for a missing hold or another user’s hold, with 0 requests', async () => {
      const holdId = await heldPost();
      const other = db.prepare("INSERT INTO users (buffer_account_id, email, created_at) VALUES ('acct_2', 'b@example.com', ?) RETURNING id").get(
        clock.toISOString(),
      ) as { id: number };

      expect(await restore(deps, other.id, holdId)).toMatchObject({ kind: 'not_found' });
      expect(await restore(deps, userId, holdId + 100)).toMatchObject({ kind: 'not_found' });
      expect(ledger()).toBe(0);
    });
  });

  describe('reconcile', () => {
    it('P3-07 a crash after send and before reconcile is fixed on the next reconcile', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failAfterApply('EditPosts');
      let walDuringSend: Record<string, unknown>[] = [];
      buffer.onRequest((operation) => {
        if (operation === 'EditPosts') walDuringSend = writes();
      });

      const outcome = await hold(deps, userId, 'post_1');

      expect(outcome.kind).toBe('uncertain');
      if (outcome.kind !== 'uncertain') throw new Error('not uncertain');
      expect(holdRow(outcome.holdId).state).toBe('holding');
      expect(db.prepare("SELECT status FROM buffer_requests WHERE purpose LIKE '%hold%' ORDER BY id DESC LIMIT 1").get()).toEqual({
        status: 0,
      });
      expect(writes()[0]!.reconciled_at).toBeNull();
      expect(walDuringSend).toHaveLength(1);
      expect(walDuringSend[0]).toMatchObject({ kind: 'hold', post_id: 'post_1', reconciled_at: null });

      expect(await reconcile(deps, { olderThanMs: 0 })).toBe(1);

      expect(holdRow(outcome.holdId).state).toBe('held');
      expect(writes()[0]!.reconciled_at).toBe(clock.toISOString());
      expect(db.prepare("SELECT status FROM posts WHERE id = 'post_1'").get()).toEqual({ status: 'draft' });
    });

    it('a createTag whose answer is lost is reconciled as unknown, without a read', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failAfterApply('CreateTag');
      await hold(deps, userId, 'post_1');
      expect(tagWrites()[0]!.reconciled_at).toBeNull();
      const before = ledger();

      expect(await reconcile(deps, { olderThanMs: 0 })).toBe(1);

      expect(tagWrites()[0]).toMatchObject({ result: 'reconciled: unknown', reconciled_at: clock.toISOString() });
      expect(ledger()).toBe(before);
    });

    describe('moves each unconfirmed write to the state Buffer shows', () => {
      const stripHeldTag = (p: MockPost) => (p.tags = p.tags.filter((t) => !t.name.startsWith('held:')));
      const remove = (p: MockPost) => buffer.state.posts.splice(buffer.state.posts.indexOf(p), 1);
      type Case = {
        name: string;
        kind: 'hold' | 'restore';
        /** Whether Buffer applied the edit before the answer was lost. */
        applied: boolean;
        tagless?: boolean;
        change?: (p: MockPost) => void;
        expected: string;
      };
      const cases: Case[] = [
        { name: 'hold: draft with the tag', kind: 'hold', applied: true, expected: 'held' },
        { name: 'hold: draft, tagless hold', kind: 'hold', applied: true, tagless: true, expected: 'held' },
        { name: 'hold: draft without the tag', kind: 'hold', applied: true, change: stripHeldTag, expected: 'released' },
        { name: 'hold: still scheduled', kind: 'hold', applied: false, expected: 'failed' },
        { name: 'hold: deleted', kind: 'hold', applied: true, change: remove, expected: 'failed' },
        { name: 'restore: scheduled at the original time', kind: 'restore', applied: true, expected: 'restored' },
        { name: 'restore: still a draft with the tag', kind: 'restore', applied: false, expected: 'held' },
        { name: 'restore: draft without the tag', kind: 'restore', applied: false, change: stripHeldTag, expected: 'released' },
        { name: 'restore: deleted', kind: 'restore', applied: false, change: remove, expected: 'released' },
        {
          name: 'restore: scheduled at another time',
          kind: 'restore',
          applied: true,
          change: (p) => (p.dueAt = new Date(Date.parse(p.dueAt) + 60 * MINUTE).toISOString()),
          expected: 'released',
        },
      ];
      it.each(cases)('$name → $expected', async ({ kind, applied, tagless, change, expected }) => {
        const real = buffer.fetch;
        const loseNextEdit = () => {
          if (applied) return buffer.failAfterApply('EditPosts');
          deps.gateway.fetch = (async (input, init) => {
            if (String(init?.body).includes('mutation EditPosts')) throw new TypeError('fetch failed');
            return real(input, init);
          }) as typeof fetch;
        };
        let holdId: number;
        if (kind === 'hold') {
          await syncPosts(post('post_1'));
          seedVerdict('post_1', 'stale');
          if (tagless) buffer.failNext('createTag', 'UnauthorizedError', 'Only organization admins can create tags');
          loseNextEdit();
          const outcome = await hold(deps, userId, 'post_1');
          if (outcome.kind !== 'uncertain') throw new Error(`setup: hold returned ${outcome.kind}`);
          holdId = outcome.holdId;
        } else {
          holdId = await heldPost();
          loseNextEdit();
          expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'uncertain' });
        }
        deps.gateway.fetch = real;
        change?.(mockPost('post_1'));

        expect(await reconcile(deps, { olderThanMs: 0 })).toBe(1);

        expect(holdRow(holdId).state).toBe(expected);
        expect(writes().every((w) => w.reconciled_at !== null)).toBe(true);
        expect(messages().some((m) => m.includes('changed by you in Buffer'))).toBe(expected === 'released');
      });
    });

    it('resolves a restore whose edit was applied but whose answer was lost', async () => {
      const holdId = await heldPost();
      buffer.failAfterApply('EditPosts');

      expect(await restore(deps, userId, holdId)).toMatchObject({ kind: 'uncertain' });
      expect(holdRow(holdId).state).toBe('restoring');

      expect(await reconcile(deps, { olderThanMs: 0 })).toBe(1);

      expect(holdRow(holdId).state).toBe('restored');
      expect(writes().every((w) => w.reconciled_at !== null)).toBe(true);
    });

    it('leaves an applied hold unreconciled, not failed, when the re-read has a non-not-found alias error', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failAfterApply('EditPosts');
      const outcome = await hold(deps, userId, 'post_1');
      if (outcome.kind !== 'uncertain') throw new Error(`setup: hold returned ${outcome.kind}`);
      buffer.errorNext('p0', { message: 'Internal error', path: ['p0'] });
      const original = console.error;
      console.error = () => {};
      try {
        expect(await reconcile(deps, { olderThanMs: 0 })).toBe(0);
      } finally {
        console.error = original;
      }

      expect(holdRow(outcome.holdId).state).toBe('holding');
      expect(writes()[0]!.reconciled_at).toBeNull();
    });

    it('leaves rows younger than olderThanMs alone, and makes no request when nothing is pending', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failAfterApply('EditPosts');
      await hold(deps, userId, 'post_1');
      buffer.requests.length = 0;

      expect(await reconcile(deps, { olderThanMs: 60_000 })).toBe(0);
      expect(buffer.requests).toEqual([]);
    });

    it('logs a failing user and does not throw', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failAfterApply('EditPosts');
      await hold(deps, userId, 'post_1');
      deps.gateway.fetch = (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch;
      const errors: unknown[] = [];
      const original = console.error;
      console.error = (...args: unknown[]) => errors.push(args.join(' '));
      try {
        expect(await reconcile(deps, { olderThanMs: 0 })).toBe(0);
      } finally {
        console.error = original;
      }
      expect(errors).toEqual([`Reconcile failed for user ${userId}: BufferError`]);
      expect(writes()[0]!.reconciled_at).toBeNull();
    });
    it('backs a failing user off for 10 minutes before reading again', async () => {
      await syncPosts(post('post_1'));
      seedVerdict('post_1', 'stale');
      buffer.failAfterApply('EditPosts');
      await hold(deps, userId, 'post_1');
      const real = buffer.fetch;
      deps.gateway.fetch = (async () => {
        throw new TypeError('fetch failed');
      }) as typeof fetch;
      const reconcileLater = async (ms: number) => {
        clock = new Date(clock.getTime() + ms);
        const original = console.error;
        console.error = () => {};
        try {
          return await reconcile(deps, { olderThanMs: 60_000 });
        } finally {
          console.error = original;
        }
      };

      expect(await reconcileLater(2 * MINUTE)).toBe(0);
      const afterFailure = ledger();
      expect(await reconcileLater(9 * MINUTE)).toBe(0);
      expect(ledger()).toBe(afterFailure);

      deps.gateway.fetch = real;
      expect(await reconcileLater(2 * MINUTE)).toBe(1);
      expect(ledger()).toBe(afterFailure + 1);
    });
  });

  describe('Quick Swap (ADR-0009)', () => {
    const NEW = 'https://www.youtube.com/watch?v=fresh0001';
    const pages: Record<string, { status: number; body: string } | 'network'> = {};
    const fetchPage = async (url: string) => {
      const page = Object.entries(pages).find(([k]) => url.includes(encodeURIComponent(k)) || url.includes(k))?.[1];
      if (!page || page === 'network') return { ok: false as const, error: 'network' as const, redirects: [] };
      return { ok: true as const, status: page.status, url, finalUrl: url, redirects: [], contentType: 'application/json', body: page.body };
    };
    const swap = (holdId: number, newUrl = NEW, oldUrl = URL_A) => swapLink({ ...deps, fetchPage }, userId, holdId, oldUrl, newUrl);
    beforeEach(() => {
      for (const k of Object.keys(pages)) delete pages[k];
      pages[NEW] = { status: 200, body: '{"title":"A video"}' };
    });

    /** A held post whose link is in its words only (no link card), so it can be swapped. */
    const heldTextPost = async () => {
      await syncPosts(post('post_1', { metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null } }));
      seedVerdict('post_1', 'stale');
      const outcome = await hold(deps, userId, 'post_1');
      if (outcome.kind !== 'held') throw new Error(`setup: hold returned ${outcome.kind}`);
      buffer.requests.length = 0;
      db.prepare('DELETE FROM buffer_requests').run();
      return outcome.holdId;
    };

    it('checks the new link, then re-reads and sends one edit: the old link swapped, the rest of the text and the content unchanged, restored at its time', async () => {
      const holdId = await heldTextPost();
      const original = holdRow(holdId).original_due_at;
      const before = mockPost('post_1').text;

      expect(await swap(holdId)).toEqual({ kind: 'swapped', at: original, slot: false });

      const after = mockPost('post_1');
      expect(after.text).toBe(before!.replace(URL_A, NEW));
      expect(after).toMatchObject({ status: 'scheduled', dueAt: original });
      expect(after.tags.map((t) => t.id)).toEqual([USER_TAG.id]);
      expect(after.metadata).toEqual({ __typename: 'BlueskyPostMetadata', linkAttachment: null });
      expect(after.assets).toEqual(ASSETS);
      expect(operations()).toEqual(['ReadPosts', 'EditPosts']);
      expect(Object.keys(edits()[0]!.variables.e0 as object).sort()).toEqual(['dueAt', 'id', 'mode', 'saveToDraft', 'tagIds', 'text']);
      expect(holdRow(holdId).state).toBe('restored');
      expect(writes().map((w) => [w.kind, w.result])).toEqual([
        ['hold', 'ok'],
        ['restore', 'ok'],
      ]);
      expect(messages()[0]).toBe('Swapped the link for www.youtube.com and restored to its original time');
    });

    it.each([
      ['a new link that is Stale too', () => (pages[NEW] = { status: 404, body: '' }), 'not_fresh'],
      ['a new link Lastcall can’t check', () => (pages[NEW] = 'network'), 'cant_check'],
    ])('refuses %s with 0 Buffer requests and leaves the post held', async (_, setup, why) => {
      const holdId = await heldPost();
      setup();
      expect(await swap(holdId)).toMatchObject({ kind: 'refused', why });
      expect(ledger()).toBe(0);
      expect(holdRow(holdId).state).toBe('held');
    });

    it.each([
      ['not a web address', 'javascript:alert(1)', 'bad_url'],
      ['the same link', URL_A, 'same_url'],
    ])('refuses %s before any check', async (_, newUrl, why) => {
      const holdId = await heldPost();
      expect(await swap(holdId, newUrl)).toMatchObject({ kind: 'refused', why });
      expect(ledger()).toBe(0);
    });

    it('refuses a post that is not held', async () => {
      const holdId = await heldPost();
      await restore(deps, userId, holdId);
      buffer.requests.length = 0;
      expect(await swap(holdId)).toMatchObject({ kind: 'refused', why: 'not_held' });
      expect(operations()).toEqual([]);
    });

    it('refuses a link that is also in the link card, after the re-read and with no edit: Lastcall never sends metadata', async () => {
      const holdId = await heldPost();
      expect(await swap(holdId)).toMatchObject({ kind: 'refused', why: 'in_card' });
      expect(operations()).toEqual(['ReadPosts']);
      expect(holdRow(holdId).state).toBe('held');
    });

    it.each([
      ['not one of the post’s links (a word in its text)', 'sale', 'not_a_link'],
      ['one of its links that is not Stale', 'https://other.example.com/x', 'not_a_link'],
    ])('refuses %s with 0 Buffer requests and no fetch', async (_, oldUrl, why) => {
      const holdId = await heldTextPost();
      delete pages[NEW];
      expect(await swap(holdId, NEW, oldUrl)).toMatchObject({ kind: 'refused', why });
      expect(ledger()).toBe(0);
    });

    it('refuses while another counted link on the post is Stale too: the post would publish with a dead link', async () => {
      const holdId = await heldTextPost();
      const other = 'https://shop.example.com/products/cap';
      db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify-feed', ?)").run(other, other, clock.toISOString());
      db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'post_1', ?, 'text')").run(userId, other);
      db.prepare("INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'stale', 'sold out', 1, '[]', ?)").run(other, clock.toISOString());
      expect(await swap(holdId)).toMatchObject({ kind: 'refused', why: 'other_stale' });
      expect(ledger()).toBe(0);
    });

    it('a swap Buffer refuses leaves the post held, the write failed, the reason on the hold, and no retry', async () => {
      const holdId = await heldTextPost();
      buffer.failNext('e0', 'InvalidInputError', 'Text is too long');
      expect(await swap(holdId)).toMatchObject({ kind: 'failed' });
      expect(operations()).toEqual(['ReadPosts', 'EditPosts']);
      expect(holdRow(holdId)).toMatchObject({ state: 'held', last_error: expect.stringContaining('Swap failed') });
      expect(writes().at(-1)!.result).toMatch(/^failed/);
    });

    it('FR-F7 releases, without an edit, a post the user changed in Buffer', async () => {
      const holdId = await heldPost();
      mockPost('post_1').status = 'scheduled';
      expect(await swap(holdId)).toEqual({ kind: 'released' });
      expect(operations()).toEqual(['ReadPosts']);
      expect(holdRow(holdId).state).toBe('released');
    });

    it('refuses, after the re-read, a link that is not in the words (a link card only)', async () => {
      const holdId = await heldTextPost();
      mockPost('post_1').text = 'Last few tees left, link below';
      expect(await swap(holdId)).toMatchObject({ kind: 'refused', why: 'not_in_text' });
      expect(operations()).toEqual(['ReadPosts']);
      expect(holdRow(holdId).state).toBe('held');
    });
  });

  it('runs a hold and a restore for one user one after the other', async () => {
    const holdId = await heldPost('post_1');
    await syncPosts(post('post_2'));
    seedVerdict('post_2', 'stale');

    const [held, restored] = await Promise.all([hold(deps, userId, 'post_2'), restore(deps, userId, holdId)]);

    expect(held.kind).toBe('held');
    expect(restored).toMatchObject({ kind: 'restored' });
    const ids = buffer.requests.map((r) => [r.operation, (r.variables.p0 ?? (r.variables.e0 as { id: string }).id) as string]);
    expect(ids).toEqual([
      ['ReadPosts', 'post_2'],
      ['EditPosts', 'post_2'],
      ['ReadPosts', 'post_1'],
      ['EditPosts', 'post_1'],
    ]);
  });
});
