import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { createTokenOwner } from '../auth/tokenOwner';
import { holdEdit, restoreEdit } from '../core/edits/edits';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { createMockBuffer, type MockPost } from '../../test/support/mockBuffer';
import { CREATE_TAG, editPostsDocument, readPostsDocument } from './documents';
import { BufferError, type GatewayDeps } from './gateway';
import { createPosts, createTag, deletePosts, editPosts, readPosts } from './client';
import { UnsafeRequestError } from './guards';

const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const ORG = 'org_fake_0001';
const DUE = '2027-06-01T09:00:00.000Z';

describe('write documents', () => {
  it('reads each post under its own alias, without metadata', () => {
    const doc = readPostsDocument(2);
    expect(doc).toMatch(/^query ReadPosts\(\$p0: PostId!, \$p1: PostId!\)/);
    expect(doc).toContain('p0: post(input: { id: $p0 }) { id status dueAt text shareMode tags { id } }');
    expect(doc).toContain('p1: post(input: { id: $p1 })');
    expect(doc).not.toContain('metadata');
  });

  it('edits each post under its own alias and selects the full union', () => {
    const doc = editPostsDocument(2);
    expect(doc).toMatch(/^mutation EditPosts\(\$e0: EditPostInput!, \$e1: EditPostInput!\)/);
    expect(doc).toContain(
      'e1: editPost(input: $e1) { __typename ... on PostActionSuccess { post { id status dueAt tags { id } } } ... on MutationError { message } ... on InvalidInputError { message } }',
    );
  });

  it('creates a tag selecting the full CreateTagPayload union', () => {
    expect(CREATE_TAG).toMatch(/^mutation CreateTag\(\$org: OrganizationId!, \$name: String!, \$color: String!\)/);
    expect(CREATE_TAG).toContain('__typename ... on TagActionSuccess { tag { id name } } ... on MutationError { message }');
  });

  it.each([
    ['readPostsDocument', readPostsDocument],
    ['editPostsDocument', editPostsDocument],
  ])('%s refuses more than 30 aliases', (_, build) => {
    expect(() => build(30)).not.toThrow();
    expect(() => build(31)).toThrow(/30 aliases/);
  });
});

describe('typed client', () => {
  let db: Database;
  let buffer: ReturnType<typeof createMockBuffer>;
  let gw: GatewayDeps;
  let grantId: number;
  let userId: number;

  const post = (id: string, over: Partial<MockPost> = {}): MockPost => ({
    id,
    orgId: ORG,
    channelId: 'chan_fake_0001',
    status: 'scheduled',
    dueAt: DUE,
    shareMode: 'customScheduled',
    text: `Sold out soon 🎉 ${id}  \n`,
    tags: [{ id: 'tag_a', name: 'promo' }],
    metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: { url: 'https://shop.example/p' } },
    assets: [{ url: 'https://img.example/a.png' }],
    updatedAt: '2026-10-30T12:00:00.000Z',
    ...over,
  });

  beforeEach(() => {
    db = openDb(':memory:');
    const clock = new Date('2026-10-30T12:00:00Z');
    const now = () => clock;
    const server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    grantId = insertPendingGrant(db, server.seedGrant(), tokenKey, clock);
    userId = attachGrant(db, grantId, buffer.state.account, clock);
    gw = { db, fetch: buffer.fetch, now, tokens, sleep: async () => {} };
    buffer.state.posts = [post('post_1'), post('post_2')];
  });
  afterEach(() => db.close());

  describe('readPosts', () => {
    it('reads every post in one request, passing the text through byte for byte', async () => {
      const result = await readPosts(gw, grantId, ['post_1', 'post_2'], 'reread');
      expect(result).toEqual([
        { id: 'post_1', status: 'scheduled', dueAt: DUE, text: 'Sold out soon 🎉 post_1  \n', shareMode: 'customScheduled', tagIds: ['tag_a'] },
        { id: 'post_2', status: 'scheduled', dueAt: DUE, text: 'Sold out soon 🎉 post_2  \n', shareMode: 'customScheduled', tagIds: ['tag_a'] },
      ]);
      expect(result[0]!.text).toBe(buffer.state.posts[0]!.text);
      expect(buffer.requests).toEqual([{ operation: 'ReadPosts', variables: { p0: 'post_1', p1: 'post_2' } }]);
    });

    it('returns null for a post deleted in Buffer', async () => {
      buffer.state.posts = [post('post_1')];
      const result = await readPosts(gw, grantId, ['post_1', 'post_gone'], 'reread');
      expect(result[0]?.id).toBe('post_1');
      expect(result[1]).toBeNull();
    });

    it('throws BufferError, never null, for an alias error that is not a recognised not-found', async () => {
      gw.fetch = (async () =>
        new Response(JSON.stringify({ data: { p0: null }, errors: [{ message: 'Internal error', path: ['p0'] }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })) as typeof fetch;
      await expect(readPosts(gw, grantId, ['post_1'], 'reread')).rejects.toBeInstanceOf(BufferError);
    });

    it('throws BufferError when a post comes back without its text', async () => {
      buffer.state.posts = [post('post_1', { text: null })];
      await expect(readPosts(gw, grantId, ['post_1'], 'reread')).rejects.toBeInstanceOf(BufferError);
    });
  });

  describe('editPosts', () => {
    it('holds and restores, changing only draft state, dueAt and tags', async () => {
      const [read1, read2] = await readPosts(gw, grantId, ['post_1', 'post_2'], 'reread');
      const later = '2027-07-01T09:00:00.000Z';
      const result = await editPosts(gw, grantId, [holdEdit(read1!, 'tag_held'), restoreEdit(read2!, [], later)], 'hold');

      expect(result).toEqual([
        { ok: true, value: { id: 'post_1', status: 'draft', dueAt: DUE, tagIds: ['tag_a', 'tag_held'] } },
        { ok: true, value: { id: 'post_2', status: 'scheduled', dueAt: later, tagIds: [] } },
      ]);
      const [p1, p2] = buffer.state.posts;
      expect(p1!.text).toBe(post('post_1').text);
      expect(p1!.metadata).toEqual(post('post_1').metadata);
      expect(p1!.assets).toEqual(post('post_1').assets);
      expect(p2!.text).toBe(post('post_2').text);
      expect(buffer.requests.at(-1)?.operation).toBe('EditPosts');
    });

    it('reports a failed alias as its union type and message, never its post fields', async () => {
      const [read1] = await readPosts(gw, grantId, ['post_1'], 'reread');
      buffer.failNext('e0', 'InvalidInputError', 'Post must have either text or media');
      const result = await editPosts(gw, grantId, [holdEdit(read1!, 'tag_held')], 'hold');
      expect(result).toEqual([{ ok: false, type: 'InvalidInputError', message: 'Post must have either text or media' }]);
      expect(buffer.state.posts[0]!.status).toBe('scheduled');
    });

    it('throws BufferError when a successful edit comes back without its post fields', async () => {
      buffer.state.posts = [post('post_1', { dueAt: undefined as unknown as string })];
      const input = { id: 'post_1', text: 'x', saveToDraft: true, tagIds: [] };
      await expect(editPosts(gw, grantId, [input], 'hold')).rejects.toBeInstanceOf(BufferError);
    });
  });

  describe('createTag', () => {
    it('creates the tag in the organization with the held colour', async () => {
      const result = await createTag(gw, grantId, ORG, 'held: sold out');
      expect(result.ok).toBe(true);
      const id = result.ok ? result.value.id : '';
      expect(buffer.state.tags).toEqual([{ id, orgId: ORG, name: 'held: sold out' }]);
      expect(buffer.requests).toEqual([
        { operation: 'CreateTag', variables: { org: ORG, name: 'held: sold out', color: '#B45309' } },
      ]);
    });

    it('reports a refused tag as a failure', async () => {
      buffer.failNext('createTag', 'Unauthorized', 'You must be an admin');
      expect(await createTag(gw, grantId, ORG, 'held: sold out')).toEqual({
        ok: false,
        type: 'Unauthorized',
        message: 'You must be an admin',
      });
      expect(buffer.state.tags).toEqual([]);
    });
  });
  describe('createPosts and deletePosts (end-to-end script, P3-17)', () => {
    const input = (n: number) => ({
      channelId: 'chan_fake_0001',
      text: `[Lastcall test] ${n}`,
      schedulingType: 'automatic' as const,
      mode: 'customScheduled' as const,
      dueAt: DUE,
    });
    const writes = () => db.prepare('SELECT kind, result, reconciled_at FROM buffer_writes ORDER BY id').all();
    const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;

    it('creates every post in one aliased request, logs the write and records each as a sample post', async () => {
      buffer.state.posts = [];
      const results = await createPosts(gw, grantId, userId, [input(1), input(2)], 'e2e create');

      expect(results.every((r) => r.ok)).toBe(true);
      expect(buffer.requests.map((r) => [r.operation, Object.keys(r.variables)])).toEqual([['CreatePosts', ['c0', 'c1']]]);
      const ids = results.map((r) => (r.ok ? r.value.id : ''));
      expect(db.prepare('SELECT post_id FROM sample_posts WHERE user_id = ? ORDER BY post_id').all(userId)).toEqual(ids.sort().map((post_id) => ({ post_id })));
      expect(writes()).toEqual([{ kind: 'createPost', result: `ok:${ids.join(',')}`, reconciled_at: expect.any(String) }]);
      expect(String((db.prepare('SELECT request_body FROM buffer_writes').get() as { request_body: string }).request_body)).not.toContain('[Lastcall test]');
    });

    it('records each created post as a sample before a bad answer for a later alias throws', async () => {
      buffer.state.posts = [];
      const real = gw.fetch;
      gw.fetch = (async (input, init) => {
        const res = await real(input, init);
        if (!String(init?.body).includes('mutation CreatePosts')) return res;
        const body = (await res.json()) as { data: Record<string, { post: Record<string, unknown> }> };
        delete body.data.c1!.post.id;
        return new Response(JSON.stringify(body), { status: 200 });
      }) as typeof fetch;

      await expect(createPosts(gw, grantId, userId, [input(1), input(2)], 'e2e create')).rejects.toThrow('without an id');

      const first = buffer.state.posts[0]!.id;
      expect(db.prepare('SELECT post_id FROM sample_posts WHERE user_id = ?').all(userId)).toEqual([{ post_id: first }]);
      expect(writes()).toEqual([{ kind: 'createPost', result: `ok:${first}; failed: 1`, reconciled_at: expect.any(String) }]);
    });

    it('deletes the posts it created in one aliased request', async () => {
      buffer.state.posts = [];
      const created = await createPosts(gw, grantId, userId, [input(1), input(2)], 'e2e create');
      const ids = created.map((r) => (r.ok ? r.value.id : ''));

      const results = await deletePosts(gw, grantId, userId, ids, 'e2e delete');

      expect(results.every((r) => r.ok)).toBe(true);
      expect(buffer.state.posts).toEqual([]);
      expect(buffer.requests.at(-1)).toEqual({ operation: 'DeletePosts', variables: { d0: ids[0], d1: ids[1] } });
    });

    it('P3-17 deletePosts refuses a post Lastcall did not create, before any request', async () => {
      await expect(deletePosts(gw, grantId, userId, ['post_1'], 'e2e delete')).rejects.toBeInstanceOf(UnsafeRequestError);

      expect(ledger()).toBe(0);
      expect(buffer.state.posts.map((p) => p.id)).toContain('post_1');
      expect(writes()).toEqual([{ kind: 'deletePost', result: expect.stringMatching(/^refused: /), reconciled_at: expect.any(String) }]);
    });
  });
});
