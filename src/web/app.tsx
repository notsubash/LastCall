import { timingSafeEqual } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import { deleteCookie, getCookie, getSignedCookie, setCookie, setSignedCookie } from 'hono/cookie';
import type { Config } from '../config';
import { authorizeUrl, exchangeCode, OAuthError } from '../auth/oauth';
import { challengeFor, createState, createVerifier } from '../auth/pkce';
import { open, seal } from '../auth/seal';
import type { TokenOwner } from '../auth/tokenOwner';
import { ACCOUNT, channelsDocument } from '../buffer/documents';
import { BufferError, request, SignInAgainError } from '../buffer/gateway';
import { attachGrant, deleteGrant, getGrantForUser, getUser, insertPendingGrant, type TokenPair } from '../db/accounts';
import { saveOrganizations } from '../db/queue';
import { syncUser } from '../sync/sync';
import {
  AboutCheckerPage,
  AccountPage,
  BufferUnavailablePage,
  PrivacyPage,
  SignedOutPage,
  SignInAgainPage,
  type Channel,
  type Organization,
} from './pages';

export type AppDeps = {
  config: Config;
  db: Database;
  fetch: typeof fetch;
  now: () => Date;
  tokens: TokenOwner;
  sleep: (ms: number) => Promise<void>;
};

const OAUTH_COOKIE = 'lc_oauth';
const OAUTH_COOKIE_OPTS = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/auth' } as const;
const SESSION_COOKIE = 'lc_session';
const SESSION_MAX_AGE = 2_592_000; // 30 days
const PAGE_CACHE_TTL_MS = 5 * 60_000;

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
  const gateway = { db: deps.db, fetch: deps.fetch, now: deps.now, tokens: deps.tokens, sleep: deps.sleep };
  /** Account page data per grant ID, so reloads within the TTL cost no Buffer requests. Only successes are cached. */
  const pageCache = new Map<number, { email: string; organizations: Organization[]; at: number }>();
  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/privacy', (c) => c.html(<PrivacyPage />));
  app.get('/about-checker', (c) => c.html(<AboutCheckerPage />));

  app.get('/', async (c) => {
    const { config, db, now } = deps;

    // A valid signature, a live epoch and an attached grant, or the signed-out view. No Buffer request.
    const session = await getSignedCookie(c, config.sessionSecret, SESSION_COOKIE);
    const match = typeof session === 'string' ? /^(\d+)\.(\d+)$/.exec(session) : null;
    const user = match ? getUser(db, Number(match[1])) : undefined;
    const grant = user && user.sessionEpoch === Number(match![2]) ? getGrantForUser(db, user.id) : undefined;
    if (!user || !grant) return c.html(<SignedOutPage />);

    // The cache is consulted only for a live, active grant: an expired one still shows "Sign in again".
    const at = now().getTime();
    const cached = pageCache.get(grant.id);
    if (cached && grant.status === 'active' && grant.expiresAt.getTime() > at && at - cached.at < PAGE_CACHE_TTL_MS) {
      return c.html(<AccountPage email={cached.email} organizations={cached.organizations} />);
    }

    try {
      const data = await request<{ account?: { organizations?: { id: string; name: string }[] } }>(
        gateway,
        grant.id,
        ACCOUNT,
        {},
        'account-page',
      );
      const orgs = data?.account?.organizations ?? [];
      // Zero organizations: skip the channels query (channelsDocument([]) is not valid GraphQL).
      let channels: Record<string, Channel[] | undefined> = {};
      if (orgs.length > 0) {
        const variables = Object.fromEntries(orgs.map((org, i) => [`o${i}`, org.id]));
        channels = await request(gateway, grant.id, channelsDocument(orgs.map((o) => o.id)), variables, 'account-page');
      }
      const organizations: Organization[] = orgs.map((org, i) => ({ ...org, channels: channels?.[`o${i}`] ?? [] }));
      pageCache.set(grant.id, { email: user.email, organizations, at });
      return c.html(<AccountPage email={user.email} organizations={organizations} />);
    } catch (err) {
      if (err instanceof SignInAgainError) return c.html(<SignInAgainPage />);
      if (err instanceof BufferError) {
        console.error(`Account page failed: ${err.name} HTTP ${err.status}`);
        return c.html(<BufferUnavailablePage />, 502);
      }
      throw err;
    }
  });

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
      const data = await request<{ account?: { id?: unknown; email?: unknown; organizations?: unknown } }>(
        gateway,
        grantId,
        ACCOUNT,
        {},
        'sign-in',
      );
      const id = data?.account?.id;
      const email = data?.account?.email;
      const orgs = data?.account?.organizations;
      if (typeof id !== 'string' || !id || typeof email !== 'string' || !Array.isArray(orgs)) {
        throw new Error('account response is malformed');
      }
      userId = attachGrant(db, grantId, { id, email }, now());
      // The same read stamps orgs_synced_at, so the first sync does not read the account again.
      saveOrganizations(db, userId, orgs as { id: string; name: string }[], now());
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

    // 9. First sync. A failure still lands on `/`: the timeline shows it.
    try {
      await syncUser({ db, gateway, now }, userId, 'sign-in');
    } catch (err) {
      console.error(`First sync failed: ${errorLabel(err)}`);
    }

    // 10.
    return c.redirect('/', 302);
  });

  return app;
}

/** Error name plus, for our own error types, their message. Never a token, code or response body. */
function errorLabel(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown error';
  if (err instanceof OAuthError || err instanceof SignInAgainError) return err.message;
  if (err instanceof BufferError) return `${err.name} HTTP ${err.status}`;
  return err.name;
}
