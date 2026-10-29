import { timingSafeEqual } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie, setSignedCookie } from 'hono/cookie';
import type { Config } from '../config';
import { authorizeUrl, exchangeCode } from '../auth/oauth';
import { challengeFor, createState, createVerifier } from '../auth/pkce';
import { open, seal } from '../auth/seal';
import { ACCOUNT } from '../buffer/documents';
import { request } from '../buffer/gateway';
import { attachGrant, deleteGrant, getUser, insertPendingGrant, type TokenPair } from '../db/accounts';

export type AppDeps = {
  config: Config;
  db: Database;
  fetch: typeof fetch;
  now: () => Date;
};

const OAUTH_COOKIE = 'lc_oauth';
const OAUTH_COOKIE_OPTS = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/auth' } as const;
const SESSION_COOKIE = 'lc_session';
const SESSION_MAX_AGE = 2_592_000; // 30 days

const SIGN_IN_EXPIRED = 'Sign-in expired, try again';
const SIGN_IN_CANCELLED = 'Sign-in cancelled';
const SIGN_IN_FAILED = 'Sign-in failed, try again';

/** Opens the sealed `{state, verifier}`; undefined if missing, tampered or malformed. */
function readOAuthCookie(raw: string | undefined, key: Buffer): { state: string; verifier: string } | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(open(raw, key)) as unknown;
    if (typeof value !== 'object' || value === null) return undefined;
    const { state, verifier } = value as Record<string, unknown>;
    if (typeof state !== 'string' || typeof verifier !== 'string' || !state || !verifier) return undefined;
    return { state, verifier };
  } catch {
    return undefined;
  }
}

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.get('/health', (c) => c.json({ ok: true }));

  app.get('/auth/login', (c) => {
    const { config } = deps;
    const state = createState();
    const verifier = createVerifier();
    setCookie(c, OAUTH_COOKIE, seal(JSON.stringify({ state, verifier }), config.tokenKey), {
      ...OAUTH_COOKIE_OPTS,
      maxAge: 600,
    });
    return c.redirect(authorizeUrl(config, state, challengeFor(verifier)), 302);
  });

  app.get('/auth/callback', async (c) => {
    const { config, db, now } = deps;

    // 1. Read, open and clear the state cookie: it is good for one callback, whatever happens next.
    const oauth = readOAuthCookie(getCookie(c, OAUTH_COOKIE), config.tokenKey);
    deleteCookie(c, OAUTH_COOKIE, OAUTH_COOKIE_OPTS);

    // 2. No cookie, a bad cookie or a state mismatch.
    const state = c.req.query('state');
    if (!oauth || !state || !sameString(state, oauth.state)) return c.text(SIGN_IN_EXPIRED, 400);

    // 3. The user declined at Buffer.
    if (c.req.query('error') !== undefined) return c.text(SIGN_IN_CANCELLED, 400);
    const code = c.req.query('code');
    if (!code) return c.text(SIGN_IN_EXPIRED, 400);

    // 4. Code exchange. Nothing is stored if it fails.
    let pair: TokenPair;
    try {
      pair = await exchangeCode(config, deps.fetch, code, oauth.verifier);
    } catch (err) {
      console.error(`Sign-in failed at code exchange: ${errorLabel(err)}`);
      return c.text(SIGN_IN_FAILED, 502);
    }

    // 5. Commit the sealed pair before first use.
    const grantId = insertPendingGrant(db, pair, config.tokenKey, now());

    // 6–7. Read the account through the gateway, then attach the grant. Any failure drops the pending grant.
    let userId: number;
    try {
      const data = await request<{ account?: { id?: unknown; email?: unknown } }>(
        { db, fetch: deps.fetch, now, tokenKey: config.tokenKey },
        grantId,
        ACCOUNT,
        {},
        'sign-in',
      );
      const id = data?.account?.id;
      const email = data?.account?.email;
      if (typeof id !== 'string' || !id || typeof email !== 'string') throw new Error('account response is malformed');
      userId = attachGrant(db, grantId, { id, email }, now());
    } catch (err) {
      deleteGrant(db, grantId);
      console.error(`Sign-in failed at account read: ${errorLabel(err)}`);
      return c.text(SIGN_IN_FAILED, 502);
    }

    // 8. Signed session cookie.
    const user = getUser(db, userId)!;
    await setSignedCookie(c, SESSION_COOKIE, `${user.id}.${user.sessionEpoch}`, config.sessionSecret, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_MAX_AGE,
    });

    // 9.
    return c.redirect('/', 302);
  });

  return app;
}

/** Error name plus, for our own error types, their message. Never a token, code or response body. */
function errorLabel(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown error';
  if (err.name === 'OAuthError' || err.name === 'SignInAgainError') return err.message;
  if (err.name === 'BufferError') return `${err.name} HTTP ${(err as Error & { status: number }).status}`;
  return err.name;
}
