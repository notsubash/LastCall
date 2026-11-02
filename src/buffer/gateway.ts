import type { Database } from 'better-sqlite3';
import { SignInAgainError, type TokenOwner } from '../auth/tokenOwner';
import { assertSafe } from './guards';

const ENDPOINT = 'https://api.buffer.com';
/** A read waits out a 429 only this long (seconds); anything longer is surfaced (spec §9). */
const MAX_RETRY_WAIT_SEC = 5;
/** A 429 without a usable Retry-After: assume a minute rather than retry blind. */
const UNKNOWN_RETRY_SEC = 60;

export type GatewayDeps = {
  db: Database;
  fetch: typeof fetch;
  now: () => Date;
  tokens: TokenOwner;
  sleep: (ms: number) => Promise<void>;
};

export { SignInAgainError };

/** Buffer answered with a non-2xx status or GraphQL errors. Never carries headers or tokens. */
export class BufferError extends Error {
  override name = 'BufferError';
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Buffer answered 429 and the request was not (or no longer) retried. */
export class RateLimitedError extends Error {
  override name = 'RateLimitedError';
  constructor(readonly retryAfterSec: number) {
    super(`Buffer rate limit: retry after ${retryAfterSec} s`);
  }
}

export type AliasResult<T> = { ok: true; value: T } | { ok: false; type: string; message: string };

/** One mutation alias's union: ok only for the success type with its field present. Never read fields of a failure. */
export function toResult<T>(node: unknown, successType: string, field: string): AliasResult<T> {
  const n = (typeof node === 'object' && node !== null ? node : {}) as Record<string, unknown>;
  if (n.__typename === successType && n[field] != null) return { ok: true, value: n[field] as T };
  return {
    ok: false,
    type: typeof n.__typename === 'string' ? n.__typename : 'missing',
    message: typeof n.message === 'string' ? n.message : '',
  };
}

/** Posts this user's sign-in created. A pending grant (no user yet) has none. */
function sampleIds(db: Database, userId: number | null): Set<string> {
  if (userId === null) return new Set();
  const rows = db.prepare('SELECT post_id FROM sample_posts WHERE user_id = ?').all(userId) as { post_id: string }[];
  return new Set(rows.map((row) => row.post_id));
}

/** Whole seconds from a Retry-After header; HTTP dates and garbage count as unknown. */
function retryAfterSec(res: Response): number {
  const value = res.headers.get('Retry-After')?.trim();
  return value && /^\d+$/.test(value) ? Number(value) : UNKNOWN_RETRY_SEC;
}

/**
 * The one door for every Buffer API request: guard, token from the token owner, a ledger row before each send,
 * reconcile after. A query retries once on a 401 (with the refreshed token) and once on a 429 of at most 5 s.
 * A mutation is never retried.
 */
export async function request<T>(
  deps: GatewayDeps,
  grantId: number,
  document: string,
  variables: Record<string, unknown>,
  purpose: string,
  opts: { partial?: boolean; tolerate?: string[] } = {},
): Promise<T> {
  const { db } = deps;
  const grant = db.prepare('SELECT user_id FROM grants WHERE id = ?').get(grantId) as
    | { user_id: number | null }
    | undefined;
  const userId = grant?.user_id ?? null;
  assertSafe(document, variables, { now: deps.now(), deletableIds: sampleIds(db, userId) });
  const isMutation = /^\s*mutation\b/.test(document);

  // Throws SignInAgainError for a missing or lost grant, before any ledger row or request.
  let access = await deps.tokens.getAccessToken(grantId);
  let retriedAuth = false;
  let retriedRate = false;

  for (;;) {
    const { res, ledgerId } = await send(deps, grantId, userId, access.token, document, variables, purpose);

    if (res.status === 401) {
      if (retriedAuth) {
        deps.tokens.markNeedsReconnect(grantId, '401 after refresh');
        throw new SignInAgainError('Sign in again');
      }
      // Refreshes unless someone already has, so the next request has a working token either way.
      access = await deps.tokens.reportUnauthorized(grantId, access.version);
      // A mutation is never retried: the caller re-reads, then decides.
      if (isMutation) throw new SignInAgainError('Sign in again');
      retriedAuth = true;
      continue;
    }

    if (res.status === 429) {
      const wait = retryAfterSec(res);
      if (isMutation || retriedRate || wait > MAX_RETRY_WAIT_SEC) throw new RateLimitedError(wait);
      retriedRate = true;
      await deps.sleep(wait * 1000);
      continue;
    }

    // The body is never echoed into the error for non-2xx: it could reflect request headers.
    if (!res.ok) throw new BufferError(res.status, `Buffer API returned HTTP ${res.status} for ${purpose}`);
    return readData<T>(db, res, ledgerId, purpose, opts.partial === true, opts.tolerate ?? []);
  }
}

/** One HTTP request with its own ledger row, written before sending and reconciled with the status after. */
async function send(
  deps: GatewayDeps,
  grantId: number,
  userId: number | null,
  token: string,
  document: string,
  variables: Record<string, unknown>,
  purpose: string,
): Promise<{ res: Response; ledgerId: number | bigint }> {
  const { db } = deps;
  const ledgerId = db
    .prepare('INSERT INTO buffer_requests (user_id, grant_id, purpose, at) VALUES (?, ?, ?, ?)')
    .run(userId, grantId, purpose, deps.now().toISOString()).lastInsertRowid;

  let res: Response;
  try {
    res = await deps.fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ query: document, variables }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    // Network failure, timeout or an invalid header value. The original message could carry the token.
    db.prepare('UPDATE buffer_requests SET status = 0 WHERE id = ?').run(ledgerId);
    throw new BufferError(0, 'network error');
  }

  db.prepare('UPDATE buffer_requests SET status = ?, ratelimit = ?, ratelimit_policy = ? WHERE id = ?').run(
    res.status,
    res.headers.get('RateLimit'),
    res.headers.get('RateLimit-Policy'),
    ledgerId,
  );
  return { res, ledgerId };
}

type GqlError = { message?: string; path?: unknown[]; extensions?: { code?: unknown } };

/** Buffer's answer for a post that no longer exists: an error on the alias itself, coded or worded as not found. */
function isAliasNotFound(e: GqlError): boolean {
  if (e.path?.length !== 1 || typeof e.path[0] !== 'string') return false;
  return e.extensions?.code === 'NOT_FOUND' || /^post not found/i.test(e.message ?? '');
}

/**
 * The `data` of a 2xx answer. With `partial`, a recognised not-found on an alias (path is just the alias, code or
 * message says not found) nulls that alias. Any error scoped to a `tolerate` alias nulls it too: the caller reads
 * that alias as failed, and the other aliases still count (a sample's tag must not hide its created post). Any other
 * error throws, an alias-scoped one naming only the alias.
 */
async function readData<T>(
  db: Database,
  res: Response,
  ledgerId: number | bigint,
  purpose: string,
  partial: boolean,
  tolerate: string[],
): Promise<T> {
  type Body = { data?: Record<string, unknown> | null; errors?: GqlError[] } | null;
  let body: Body;
  try {
    body = (await res.json()) as Body;
  } catch (err) {
    // AbortSignal.timeout covers the body read too. An abort is a network failure, not bad JSON.
    if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      db.prepare('UPDATE buffer_requests SET status = 0 WHERE id = ?').run(ledgerId);
      throw new BufferError(0, 'network error');
    }
    throw new BufferError(res.status, 'invalid JSON');
  }
  if (typeof body !== 'object' || body === null) throw new BufferError(res.status, 'no data');

  const tolerated = (body.errors ?? []).filter((e) => typeof e.path?.[0] === 'string' && tolerate.includes(e.path[0]));
  const errors = (body.errors ?? []).filter((e) => !tolerated.includes(e));
  const notFound = partial ? errors.filter(isAliasNotFound) : [];
  const others = errors.filter((e) => !notFound.includes(e));
  const unscoped = partial ? others.filter((e) => typeof e.path?.[0] !== 'string') : others;
  if (unscoped.length > 0) {
    const messages = unscoped.map((e) => e.message ?? 'unknown error').join('; ');
    throw new BufferError(res.status, `Buffer API error for ${purpose}: ${messages}`);
  }
  // A transient, permission or nested-field error must never read as "deleted in Buffer". Its message is not
  // echoed: it could quote the post.
  const scoped = others[0];
  if (scoped) throw new BufferError(res.status, `Buffer API error for ${purpose} on alias ${String(scoped.path![0])}`);
  if (body.data == null) throw new BufferError(res.status, 'no data');
  const data = body.data;
  for (const error of [...notFound, ...tolerated]) data[error.path![0] as string] = null;
  return data as T;
}
