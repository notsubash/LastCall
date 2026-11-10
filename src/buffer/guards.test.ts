import { describe, expect, it } from 'vitest';
import { ACCOUNT, DELETE_POST } from './documents';
import { assertSafe, UnsafeRequestError } from './guards';

const MIN = 60_000;
const now = new Date('2026-10-29T12:00:00.000Z');
const ctx = { now, deletableIds: new Set<string>() };
const sampleCtx = { now, deletableIds: new Set(['p1']) };
const EDIT = 'mutation EditPost($input: EditPostInput!) { editPost(input: $input) { __typename } }';
const QUERY = 'query Posts($f: PostsFilter!) { posts(filter: $f) { edges { node { id } } } }';

describe('assertSafe: publish modes', () => {
  it('rejects shareNow in the document text', () => {
    const doc = 'mutation { createPost(input: { mode: shareNow }) { __typename } }';
    expect(() => assertSafe(doc, {}, ctx)).toThrow(UnsafeRequestError);
  });

  it('rejects shareNext nested in variables', () => {
    expect(() => assertSafe('mutation M($input: X!) { m(input: $input) }', { input: { mode: 'shareNext' } }, ctx)).toThrow(
      UnsafeRequestError,
    );
  });

  it('rejects publish modes inside arrays', () => {
    expect(() => assertSafe('query Q { a }', { list: [{ m: ['x', 'shareNow'] }] }, ctx)).toThrow(UnsafeRequestError);
  });

  it('allows customScheduled and the ACCOUNT document', () => {
    expect(() => assertSafe('mutation { m(input: { mode: customScheduled }) }', { mode: 'customScheduled' }, ctx)).not.toThrow();
    expect(() => assertSafe(ACCOUNT, {}, ctx)).not.toThrow();
  });

  it('pinned false positive: refuses a post text containing the word shareNow (documented, not fixed)', () => {
    expect(() => assertSafe(EDIT, { input: { text: 'Ship it, shareNow is coming' } }, ctx)).toThrow(UnsafeRequestError);
  });
});

describe('assertSafe: dueAt on a mutation', () => {
  it.each([
    ['9 min 59 s ahead', new Date(now.getTime() + 10 * MIN - 1000).toISOString()],
    ['in the past', new Date(now.getTime() - MIN).toISOString()],
    ['an unparseable string', 'not a date'],
    ['null', null],
  ])('refuses dueAt %s', (_name, dueAt) => {
    expect(() => assertSafe(EDIT, { input: { id: 'p1', dueAt } }, ctx)).toThrow(UnsafeRequestError);
  });

  it('allows dueAt exactly 10 min ahead', () => {
    const dueAt = new Date(now.getTime() + 10 * MIN).toISOString();
    expect(() => assertSafe(EDIT, { input: { id: 'p1', dueAt } }, ctx)).not.toThrow();
  });

  it('checks dueAt nested in aliased variables', () => {
    const early = new Date(now.getTime() + MIN).toISOString();
    const later = new Date(now.getTime() + 11 * MIN).toISOString();
    expect(() => assertSafe(EDIT, { e0: { dueAt: later }, e1: { dueAt: early } }, ctx)).toThrow(UnsafeRequestError);
    expect(() => assertSafe(EDIT, { e0: { dueAt: later } }, ctx)).not.toThrow();
  });

  it('does not apply the dueAt rule to a query (the sync filter)', () => {
    expect(() => assertSafe(QUERY, { f: { dueAt: { start: now.toISOString() } } }, ctx)).not.toThrow();
  });
});

describe('assertSafe: deletePost', () => {
  it('refuses a post id that is not in deletableIds', () => {
    expect(() => assertSafe(DELETE_POST, { id: 'p1' }, ctx)).toThrow(UnsafeRequestError);
  });

  it('allows a post id in deletableIds', () => {
    expect(() => assertSafe(DELETE_POST, { id: 'p1' }, sampleCtx)).not.toThrow();
  });

  it('refuses an id that is not in deletableIds even when another id in the same request is', () => {
    expect(() => assertSafe(DELETE_POST, { id: 'p2' }, sampleCtx)).toThrow(UnsafeRequestError);
    // A batched delete carrying one sample and one of the user's own posts is refused whole
    expect(() => assertSafe(DELETE_POST, { a: 'p1', b: 'p2' }, sampleCtx)).toThrow(UnsafeRequestError);
    expect(() => assertSafe(DELETE_POST, { ids: ['p1', 'p2'] }, sampleCtx)).toThrow(UnsafeRequestError);
  });

  it('refuses a deletePost with no id at all', () => {
    expect(() => assertSafe(DELETE_POST, {}, sampleCtx)).toThrow(UnsafeRequestError);
  });

  it('refuses a non-string id, which GraphQL ID would coerce to a string', () => {
    expect(() => assertSafe(DELETE_POST, { id: 1 }, { now, deletableIds: new Set(['1']) })).toThrow(UnsafeRequestError);
  });
});
