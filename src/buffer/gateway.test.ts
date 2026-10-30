import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { ACCOUNT, channelsDocument, DELETE_POST } from './documents';
import { BufferError, request, SignInAgainError } from './gateway';
import { UnsafeRequestError } from './guards';

const accountFixture = readFileSync(new URL('../../test/fixtures/buffer/account.json', import.meta.url), 'utf8');
const tokenKey = Buffer.alloc(32, 9);
const issuedAt = new Date('2026-10-29T12:00:00Z');
const pair = { access_token: 'AT-plain', refresh_token: 'RT-plain', expires_in: 3600 };
const headers = { 'content-type': 'application/json', RateLimit: 'limit=100, remaining=99, reset=900', 'RateLimit-Policy': '100;w=900' };

type Call = { url: string; init: RequestInit | undefined };

function fakeFetch(respond: () => Response, onCall?: () => void) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    onCall?.();
    calls.push({ url: String(input), init });
    return respond();
  }) as typeof fetch;
  return { fn, calls };
}

const ok = () => new Response(accountFixture, { status: 200, headers });
const ledgerCount = (db: Database) => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;

describe('gateway request', () => {
  let db: Database;
  let grantId: number;
  beforeEach(() => {
    db = openDb(':memory:');
    grantId = insertPendingGrant(db, pair, tokenKey, issuedAt);
  });
  afterEach(() => db.close());

  const deps = (fetch: typeof globalThis.fetch, now = issuedAt) => ({ db, fetch, now: () => now, tokenKey });

  it('writes the ledger row before sending and reconciles it after', async () => {
    let seenInFlight: unknown[] = [];
    const fake = fakeFetch(ok, () => {
      seenInFlight = db.prepare('SELECT status FROM buffer_requests').all();
    });

    const data = await request<{ account: { email: string } }>(deps(fake.fn), grantId, ACCOUNT, {}, 'sign-in account');

    expect(seenInFlight).toEqual([{ status: null }]);
    expect(data.account.email).toBe('user@example.com');
    expect(db.prepare('SELECT user_id, purpose, status, ratelimit, ratelimit_policy, at FROM buffer_requests').all()).toEqual([
      {
        user_id: null,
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

  it('asks to sign in again when the grant has expired, without fetching or logging', async () => {
    const fake = fakeFetch(ok);

    await expect(
      request(deps(fake.fn, new Date('2026-10-29T12:59:00.000Z')), grantId, ACCOUNT, {}, 'sign-in account'),
    ).rejects.toBeInstanceOf(SignInAgainError);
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

  it('HTTP 401 → SignInAgainError, ledger status 401', async () => {
    const fake = fakeFetch(() => new Response('{"errors":[{"message":"Unauthorized"}]}', { status: 401, headers }));

    await expect(request(deps(fake.fn), grantId, ACCOUNT, {}, 'x')).rejects.toBeInstanceOf(SignInAgainError);
    expect(db.prepare('SELECT status FROM buffer_requests').all()).toEqual([{ status: 401 }]);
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
