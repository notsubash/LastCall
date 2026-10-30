import type { Database } from 'better-sqlite3';
import { open } from '../auth/seal';
import { assertSafe } from './guards';

const ENDPOINT = 'https://api.buffer.com';

export type GatewayDeps = { db: Database; fetch: typeof fetch; now: () => Date; tokenKey: Buffer };

/** The grant is expired, missing or not active: the user must sign in again. */
export class SignInAgainError extends Error {
  override name = 'SignInAgainError';
}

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

/** Posts this user's sign-in created. A pending grant (no user yet) has none. */
function sampleIds(db: Database, userId: number | null): Set<string> {
  if (userId === null) return new Set();
  const rows = db.prepare('SELECT post_id FROM sample_posts WHERE user_id = ?').all(userId) as { post_id: string }[];
  return new Set(rows.map((row) => row.post_id));
}

/** The one door for every Buffer API request: guard, grant check, ledger row before send, reconcile after. */
export async function request<T>(
  deps: GatewayDeps,
  grantId: number,
  document: string,
  variables: Record<string, unknown>,
  purpose: string,
): Promise<T> {
  const { db } = deps;
  const grant = db.prepare('SELECT user_id, access_enc, expires_at, status FROM grants WHERE id = ?').get(grantId) as
    | { user_id: number | null; access_enc: string; expires_at: string; status: string }
    | undefined;
  assertSafe(document, variables, { now: deps.now(), deletableIds: sampleIds(db, grant?.user_id ?? null) });

  if (!grant || grant.status !== 'active' || new Date(grant.expires_at).getTime() <= deps.now().getTime()) {
    throw new SignInAgainError('Sign in again');
  }

  // Decrypt before logging: a grant that will not open never costs a request or leaves a ledger row.
  const accessToken = open(grant.access_enc, deps.tokenKey);

  const ledgerId = db
    .prepare('INSERT INTO buffer_requests (user_id, purpose, at) VALUES (?, ?, ?)')
    .run(grant.user_id, purpose, deps.now().toISOString()).lastInsertRowid;

  let res: Response;
  try {
    res = await deps.fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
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

  if (res.status === 401) throw new SignInAgainError('Sign in again');
  // The body is never echoed into the error for non-2xx: it could reflect request headers.
  if (!res.ok) throw new BufferError(res.status, `Buffer API returned HTTP ${res.status} for ${purpose}`);

  let body: { data?: T | null; errors?: { message?: string }[] } | null;
  try {
    body = (await res.json()) as typeof body;
  } catch (err) {
    // AbortSignal.timeout covers the body read too. An abort is a network failure, not bad JSON.
    if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      db.prepare('UPDATE buffer_requests SET status = 0 WHERE id = ?').run(ledgerId);
      throw new BufferError(0, 'network error');
    }
    throw new BufferError(res.status, 'invalid JSON');
  }
  if (body?.errors && body.errors.length > 0) {
    const messages = body.errors.map((e) => e.message ?? 'unknown error').join('; ');
    throw new BufferError(res.status, `Buffer API error for ${purpose}: ${messages}`);
  }
  if (typeof body !== 'object' || body === null || body.data == null) throw new BufferError(res.status, 'no data');
  return body.data;
}
