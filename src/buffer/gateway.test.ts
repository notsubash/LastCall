import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { createTokenOwner, type TokenOwner } from '../auth/tokenOwner';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { ACCOUNT, channelsDocument, DELETE_POST, EDIT_POST } from './documents';
import { BufferError, RateLimitedError, request, SignInAgainError, toResult } from './gateway';
import { UnsafeRequestError } from './guards';

const accountFixture = readFileSync(new URL('../../test/fixtures/buffer/account.json', import.meta.url), 'utf8');
const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const issuedAt = new Date('2026-10-29T12:00:00Z');
const pair = { access_token: 'AT-plain', refresh_token: 'RT-plain', expires_in: 3600 };
/** A mutation the guard lets through: no dueAt, no publish mode, not a delete. */
const HOLD = { input: { id: 'p1', text: 'hello', saveToDraft: true } };
const headers = { 'content-type': 'application/json', RateLimit: 'limit=100, remaining=99, reset=900', 'RateLimit-Policy': '100;w=900' };

type Call = { url: string; init: RequestInit | undefined };

function fakeFetch(respond: (n: number) => Response, onCall?: () => void) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    onCall?.();
    calls.push({ url: String(input), init });
    return respond(calls.length);
  }) as typeof fetch;
  return { fn, calls };
}

/** Answers each Buffer request in turn with the next scripted response. */
function scripted(...responses: (() => Response)[]) {
  return fakeFetch((n) => {
    const next = responses[n - 1];
    if (!next) throw new Error(`unexpected Buffer request ${n}`);
    return next();
  });
}

const status = (code: number, extra: Record<string, string> = {}) => () =>
  new Response('{"errors":[{"message":"no"}]}', { status: code, headers: { ...headers, ...extra } });
const bearer = (call: Call | undefined) => new Headers(call?.init?.headers).get('authorization');

const ok = () => new Response(accountFixture, { status: 200, headers });
const ledgerCount = (db: Database) => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;

describe('gateway request', () => {
  let db: Database;
  let grantId: number;
  let server: ReturnType<typeof createMockTokenServer>;
  let tokens: TokenOwner;
  let sleeps: number[];
  beforeEach(() => {
    db = openDb(':memory:');
    server = createMockTokenServer();
    tokens = createTokenOwner({
      db,
      fetch: server.fetch,
      now: () => issuedAt,
      tokenKey,
      config,
      sleep: async () => {},
      ownerId: 'test-owner',
    });
    sleeps = [];
    grantId = insertPendingGrant(db, pair, tokenKey, issuedAt);
  });
  afterEach(() => db.close());

  const deps = (fetch: typeof globalThis.fetch) => ({
    db,
    fetch,
    now: () => issuedAt,
    tokens,
    sleep: async (ms: number) => {
      sleeps.push(ms);
    },
  });
  /** A grant the mock token server issued, so a refresh rotates it for real. */
  const seededGrant = () => insertPendingGrant(db, server.seedGrant(), tokenKey, issuedAt);

  it('writes the ledger row before sending and reconciles it after', async () => {
    let seenInFlight: unknown[] = [];
    const fake = fakeFetch(ok, () => {
      seenInFlight = db.prepare('SELECT status FROM buffer_requests').all();
    });

    const data = await request<{ account: { email: string } }>(deps(fake.fn), grantId, ACCOUNT, {}, 'sign-in account');

    expect(seenInFlight).toEqual([{ status: null }]);
    expect(data.account.email).toBe('user@example.com');
    expect(db.prepare('SELECT user_id, grant_id, purpose, status, ratelimit, ratelimit_policy, at FROM buffer_requests').all()).toEqual([
      {
        user_id: null,
        grant_id: grantId,
        purpose: 'sign-in account',
        status: 200,
        ratelimit: 'limit=100, remaining=99, reset=900',
        ratelimit_policy: '100;w=900',
        at: '2026-10-29T12:00:00.000Z',
      },
    ]);
  });

  it('POSTs to exactly https://api.buffer.com with the bearer token and JSON body', async () => {
    const fake = fakeFetch(ok);

    await request(deps(fake.fn), grantId, ACCOUNT, { a: 1 }, 'sign-in account');

    expect(fake.calls).toHaveLength(1);
    const [call] = fake.calls;
    expect(call!.url).toBe('https://api.buffer.com');
    expect(call!.init?.method).toBe('POST');
    const sent = new Headers(call!.init?.headers);
    expect(sent.get('authorization')).toBe('Bearer AT-plain');
    expect(sent.get('content-type')).toBe('application/json');
    expect(JSON.parse(String(call!.init?.body))).toEqual({ query: ACCOUNT, variables: { a: 1 } });
  });

  it('rejects a publish mode before fetching or logging', async () => {
    const fake = fakeFetch(ok);

    await expect(
      request(deps(fake.fn), grantId, 'mutation M($i: X!) { m(input: $i) }', { i: { mode: 'shareNow' } }, 'bad'),
    ).rejects.toBeInstanceOf(UnsafeRequestError);
    expect(fake.calls).toHaveLength(0);
    expect(ledgerCount(db)).toBe(0);
  });

  it('asks to sign in again when the grant is not active', async () => {
    db.prepare("UPDATE grants SET status = 'needs_reconnect' WHERE id = ?").run(grantId);
    const fake = fakeFetch(ok);

    await expect(request(deps(fake.fn), grantId, ACCOUNT, {}, 'x')).rejects.toBeInstanceOf(SignInAgainError);
    expect(fake.calls).toHaveLength(0);
    expect(ledgerCount(db)).toBe(0);
  });

  it('asks to sign in again when the grant does not exist', async () => {
    const fake = fakeFetch(ok);

    await expect(request(deps(fake.fn), 999, ACCOUNT, {}, 'x')).rejects.toBeInstanceOf(SignInAgainError);
    expect(fake.calls).toHaveLength(0);
    expect(ledgerCount(db)).toBe(0);
  });

  it('a grant that will not decrypt throws before logging or fetching', async () => {
    const otherId = insertPendingGrant(db, pair, Buffer.alloc(32, 1), issuedAt);
    const fake = fakeFetch(ok);

    await expect(request(deps(fake.fn), otherId, ACCOUNT, {}, 'x')).rejects.toThrow();
    expect(fake.calls).toHaveLength(0);
    expect(ledgerCount(db)).toBe(0);
  });

  it('a fetch that throws → BufferError(0) without the original message, ledger status 0, with a 10 s timeout', async () => {
    let signal: AbortSignal | null | undefined;
    const throwing = (async (_input: string | URL | Request, init?: RequestInit) => {
      signal = init?.signal;
      throw new TypeError('Invalid header value: Bearer AT-plain');
    }) as typeof fetch;

    const err = await request(deps(throwing), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BufferError);
    expect((err as BufferError).status).toBe(0);
    expect((err as BufferError).message).toBe('network error');
    expect((err as BufferError).message).not.toContain('AT-plain');
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(db.prepare('SELECT status FROM buffer_requests').all()).toEqual([{ status: 0 }]);
  });

  it('a 200 with a non-JSON body → BufferError "invalid JSON"', async () => {
    const fake = fakeFetch(() => new Response('<html>Bearer AT-plain</html>', { status: 200, headers }));

    const err = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BufferError);
    expect((err as BufferError).status).toBe(200);
    expect((err as BufferError).message).toBe('invalid JSON');
  });

  it.each(['TimeoutError', 'AbortError'] as const)(
    'a %s while reading the body → BufferError(0) network error, ledger status 0',
    async (name) => {
      const fake = fakeFetch(() => {
        const res = new Response(accountFixture, { status: 200, headers });
        res.json = async () => {
          throw new DOMException('The operation was aborted due to timeout', name);
        };
        return res;
      });

      const err = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BufferError);
      expect((err as BufferError).status).toBe(0);
      expect((err as BufferError).message).toBe('network error');
      expect(db.prepare('SELECT status FROM buffer_requests').all()).toEqual([{ status: 0 }]);
    },
  );

  it('a 200 JSON body without data → BufferError "no data"', async () => {
    const fake = fakeFetch(() => new Response('{}', { status: 200, headers }));

    const err = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BufferError);
    expect((err as BufferError).message).toBe('no data');
  });

  it('throws BufferError on a GraphQL errors array, without the token in the message', async () => {
    const body = JSON.stringify({ errors: [{ message: 'Not authorized' }], data: null });
    const fake = fakeFetch(() => new Response(body, { status: 200, headers }));

    const err = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BufferError);
    expect((err as BufferError).status).toBe(200);
    expect((err as BufferError).message).toContain('Not authorized');
    expect((err as BufferError).message).not.toContain('AT-plain');
  });

  it('throws BufferError on HTTP 500, without the token in the message, and logs the status', async () => {
    const fake = fakeFetch(() => new Response('upstream echoed Bearer AT-plain', { status: 500, headers }));

    const err = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BufferError);
    expect((err as BufferError).status).toBe(500);
    expect((err as BufferError).message).not.toContain('AT-plain');
    expect(db.prepare('SELECT status FROM buffer_requests').all()).toEqual([{ status: 500 }]);
  });

  it('attachGrant backfills user_id on the ledger rows of that grant only', async () => {
    const otherGrant = insertPendingGrant(db, pair, tokenKey, issuedAt);
    await request(deps(fakeFetch(ok).fn), grantId, ACCOUNT, {}, 'sign-in');
    await request(deps(fakeFetch(ok).fn), otherGrant, ACCOUNT, {}, 'sign-in');

    const userId = attachGrant(db, grantId, { id: 'acct_1', email: 'user@example.com' }, issuedAt);

    expect(db.prepare('SELECT grant_id, user_id FROM buffer_requests ORDER BY id').all()).toEqual([
      { grant_id: grantId, user_id: userId },
      { grant_id: otherGrant, user_id: null },
    ]);
  });

  describe('429', () => {
    it('a query with Retry-After: 3 sleeps 3 s once, retries with a new ledger row and returns the data', async () => {
      const fake = scripted(status(429, { 'Retry-After': '3' }), ok);

      const data = await request<{ account: { email: string } }>(deps(fake.fn), grantId, ACCOUNT, {}, 'x');

      expect(data.account.email).toBe('user@example.com');
      expect(sleeps).toEqual([3000]);
      expect(fake.calls).toHaveLength(2);
      expect(db.prepare('SELECT status FROM buffer_requests ORDER BY id').all()).toEqual([{ status: 429 }, { status: 200 }]);
    });

    it('a query with Retry-After: 30 → RateLimitedError(30), 1 row, no sleep', async () => {
      const fake = scripted(status(429, { 'Retry-After': '30' }));

      const err = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

      expect(err).toBeInstanceOf(RateLimitedError);
      expect((err as RateLimitedError).retryAfterSec).toBe(30);
      expect(sleeps).toEqual([]);
      expect(ledgerCount(db)).toBe(1);
    });

    it('a mutation with Retry-After: 1 → RateLimitedError, 1 row, no sleep', async () => {
      const fake = scripted(status(429, { 'Retry-After': '1' }));

      const err = await request(deps(fake.fn), grantId, EDIT_POST, HOLD, 'hold').catch((e: unknown) => e);

      expect(err).toBeInstanceOf(RateLimitedError);
      expect((err as RateLimitedError).retryAfterSec).toBe(1);
      expect(sleeps).toEqual([]);
      expect(ledgerCount(db)).toBe(1);
    });

    it('a second 429 after the retry → RateLimitedError, 2 rows, one sleep', async () => {
      const fake = scripted(status(429, { 'Retry-After': '2' }), status(429, { 'Retry-After': '4' }));

      const err = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x').catch((e: unknown) => e);

      expect(err).toBeInstanceOf(RateLimitedError);
      expect((err as RateLimitedError).retryAfterSec).toBe(4);
      expect(sleeps).toEqual([2000]);
      expect(ledgerCount(db)).toBe(2);
    });

    it.each([
      ['missing', undefined],
      ['not a number of seconds', 'Wed, 21 Oct 2026 07:28:00 GMT'],
    ])('a query with Retry-After %s → RateLimitedError, no sleep, no retry', async (_label, value) => {
      const fake = scripted(status(429, value === undefined ? {} : { 'Retry-After': value }));

      await expect(request(deps(fake.fn), grantId, ACCOUNT, {}, 'x')).rejects.toBeInstanceOf(RateLimitedError);
      expect(sleeps).toEqual([]);
      expect(ledgerCount(db)).toBe(1);
    });
  });

  describe('401', () => {
    it('a query: reports the version used, retries once with the refreshed token, 2 rows, returns data', async () => {
      const seeded = seededGrant();
      const report = vi.spyOn(tokens, 'reportUnauthorized');
      const fake = scripted(status(401), ok);

      const data = await request<{ account: { email: string } }>(deps(fake.fn), seeded, ACCOUNT, {}, 'x');

      expect(data.account.email).toBe('user@example.com');
      expect(report).toHaveBeenCalledExactlyOnceWith(seeded, 1);
      expect(server.refreshCalls).toBe(1);
      expect(bearer(fake.calls[1])).not.toBe(bearer(fake.calls[0]));
      expect(server.isAccessTokenValid(bearer(fake.calls[1])!.slice('Bearer '.length))).toBe(true);
      expect(db.prepare('SELECT status FROM buffer_requests ORDER BY id').all()).toEqual([{ status: 401 }, { status: 200 }]);
    });

    it('a query: 401 again after the refresh → needs_reconnect and SignInAgainError, 2 rows', async () => {
      const seeded = seededGrant();
      const fake = scripted(status(401), status(401));

      await expect(request(deps(fake.fn), seeded, ACCOUNT, {}, 'x')).rejects.toBeInstanceOf(SignInAgainError);
      expect(db.prepare('SELECT status FROM grants WHERE id = ?').get(seeded)).toEqual({ status: 'needs_reconnect' });
      expect(ledgerCount(db)).toBe(2);
    });

    it('a mutation: reports the 401, then SignInAgainError, 1 row, never retried', async () => {
      const seeded = seededGrant();
      const report = vi.spyOn(tokens, 'reportUnauthorized');
      const fake = scripted(status(401));

      await expect(request(deps(fake.fn), seeded, EDIT_POST, HOLD, 'hold')).rejects.toBeInstanceOf(SignInAgainError);
      expect(report).toHaveBeenCalledExactlyOnceWith(seeded, 1);
      expect(fake.calls).toHaveLength(1);
      expect(ledgerCount(db)).toBe(1);
    });
  });

  describe('partial', () => {
    const body = JSON.stringify({
      data: { p0: null, p1: { id: 'post_1' } },
      errors: [{ message: 'Post not found', path: ['p0'] }],
    });

    it('an error on one alias returns every alias, that one as null', async () => {
      const fake = scripted(() => new Response(body, { status: 200, headers }));

      const data = await request<Record<string, unknown>>(deps(fake.fn), grantId, ACCOUNT, {}, 'x', { partial: true });

      expect(data).toEqual({ p0: null, p1: { id: 'post_1' } });
    });

    it('without partial the same answer throws', async () => {
      const fake = scripted(() => new Response(body, { status: 200, headers }));

      await expect(request(deps(fake.fn), grantId, ACCOUNT, {}, 'x')).rejects.toBeInstanceOf(BufferError);
    });

    const answer = (error: Record<string, unknown>) => () =>
      new Response(JSON.stringify({ data: { p0: null, p1: { id: 'post_1' } }, errors: [error] }), { status: 200, headers });

    it.each([
      ['a NOT_FOUND code', { message: 'Resource missing', path: ['p0'], extensions: { code: 'NOT_FOUND' } }],
      ['a "not found" message', { message: 'Post Not Found', path: ['p0'] }],
    ])('only a recognised not-found nulls the alias: %s', async (_, error) => {
      const fake = scripted(answer(error));

      const data = await request<Record<string, unknown>>(deps(fake.fn), grantId, ACCOUNT, {}, 'x', { partial: true });

      expect(data).toEqual({ p0: null, p1: { id: 'post_1' } });
    });

    it.each([
      ['an internal error', { message: 'Internal error', path: ['p0'] }],
      ['a permission error', { message: 'Forbidden', path: ['p0'], extensions: { code: 'FORBIDDEN' } }],
      ['a not-found on a nested field', { message: 'Post not found', path: ['p0', 'tags', 0], extensions: { code: 'NOT_FOUND' } }],
      ['a not-found for another entity', { message: 'Organization not found', path: ['p0'] }],
      ['a code that only contains NOT_FOUND', { message: 'Channel missing', path: ['p0'], extensions: { code: 'CHANNEL_NOT_FOUND' } }],
    ])('any other alias error throws, naming the alias but not the message: %s', async (_, error) => {
      const fake = scripted(answer(error));

      const thrown = await request(deps(fake.fn), grantId, ACCOUNT, {}, 'x', { partial: true }).catch((err: unknown) => err);

      expect(thrown).toBeInstanceOf(BufferError);
      expect((thrown as BufferError).status).toBe(200);
      expect((thrown as BufferError).message).toContain('p0');
      expect((thrown as BufferError).message).not.toContain(error.message);
    });

    it('an error without a path still throws', async () => {
      const noPath = JSON.stringify({ data: { p1: { id: 'post_1' } }, errors: [{ message: 'boom' }] });
      const fake = scripted(() => new Response(noPath, { status: 200, headers }));

      await expect(request(deps(fake.fn), grantId, ACCOUNT, {}, 'x', { partial: true })).rejects.toBeInstanceOf(BufferError);
    });
  });

  describe('deletePost', () => {
    const deleted = () =>
      new Response(JSON.stringify({ data: { deletePost: { __typename: 'DeletePostSuccess', id: 'p1' } } }), {
        status: 200,
        headers,
      });
    const sample = (userId: number, postId: string) =>
      db.prepare('INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(userId, postId, issuedAt.toISOString());

    it('sends a deletePost for a post this user sampled, and logs it', async () => {
      sample(attachGrant(db, grantId, { id: 'acct_1', email: 'user@example.com' }, issuedAt), 'p1');
      const fake = fakeFetch(deleted);

      await request(deps(fake.fn), grantId, DELETE_POST, { id: 'p1' }, 'cleanup');

      expect(fake.calls).toHaveLength(1);
      expect(ledgerCount(db)).toBe(1);
    });

    it('refuses a deletePost for any other post, before fetching or logging', async () => {
      sample(attachGrant(db, grantId, { id: 'acct_1', email: 'user@example.com' }, issuedAt), 'p1');
      const fake = fakeFetch(deleted);

      await expect(request(deps(fake.fn), grantId, DELETE_POST, { id: 'p2' }, 'cleanup')).rejects.toBeInstanceOf(UnsafeRequestError);
      expect(fake.calls).toHaveLength(0);
      expect(ledgerCount(db)).toBe(0);
    });

    it('does not let a user delete a post another user sampled', async () => {
      const otherGrant = insertPendingGrant(db, pair, tokenKey, issuedAt);
      sample(attachGrant(db, otherGrant, { id: 'acct_2', email: 'other@example.com' }, issuedAt), 'p1');
      attachGrant(db, grantId, { id: 'acct_1', email: 'user@example.com' }, issuedAt);
      const fake = fakeFetch(deleted);

      await expect(request(deps(fake.fn), grantId, DELETE_POST, { id: 'p1' }, 'cleanup')).rejects.toBeInstanceOf(UnsafeRequestError);
      expect(fake.calls).toHaveLength(0);
      expect(ledgerCount(db)).toBe(0);
    });
  });
});

describe('toResult', () => {
  it.each([
    ['success', { __typename: 'PostActionSuccess', post: { id: 'p1' } }, { ok: true, value: { id: 'p1' } }],
    [
      'InvalidInputError with message',
      { __typename: 'InvalidInputError', message: 'text is required' },
      { ok: false, type: 'InvalidInputError', message: 'text is required' },
    ],
    ['missing __typename', { post: { id: 'p1' } }, { ok: false, type: 'missing', message: '' }],
    ['PostActionSuccess without post', { __typename: 'PostActionSuccess' }, { ok: false, type: 'PostActionSuccess', message: '' }],
    ['a null alias', null, { ok: false, type: 'missing', message: '' }],
  ])('%s', (_label, node, expected) => {
    expect(toResult(node, 'PostActionSuccess', 'post')).toEqual(expected);
  });
});

describe('channelsDocument', () => {
  it('aliases one channels query per organization', () => {
    const doc = channelsDocument(['a', 'b']);
    expect(doc).toContain('o0: channels');
    expect(doc).toContain('o1: channels');
    expect(doc).toContain('$o0: OrganizationId!');
    expect(doc).toContain('isDisconnected');
  });

  it('refuses more than 30 organizations', () => {
    expect(() => channelsDocument(Array.from({ length: 30 }, (_, i) => `org${i}`))).not.toThrow();
    expect(() => channelsDocument(Array.from({ length: 31 }, (_, i) => `org${i}`))).toThrow();
  });
});
