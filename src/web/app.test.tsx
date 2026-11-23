import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { open } from '../auth/seal';
import { challengeFor } from '../auth/pkce';
import { createTokenOwner } from '../auth/tokenOwner';
import { createMockTokenServer, MOCK_ACCESS_PREFIX, MOCK_REFRESH_PREFIX } from '../../test/support/mockTokenServer';
import { Hono } from 'hono';
import { setSignedCookie } from 'hono/cookie';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { saveOrganizations } from '../db/queue';
import { matchKey } from '../core/url/links';
import { createMockBuffer, type MockChannel, type MockPost } from '../../test/support/mockBuffer';
import { createApp, type AppDeps } from './app';
import { csrfToken } from './session';
import { CONTACT_EMAIL, Layout, UI_SCRIPT } from './pages';
import { checkerUserAgent } from '../fetcher/fetcher';

/** The page without the app's own enhancement script (tooltips, the rail's fold), which every page carries. */
const withoutUi = (html: string) => html.replace(`<script>${UI_SCRIPT}</script>`, '');

describe('GET /health', () => {
  it('returns 200 and { ok: true }', async () => {
    const app = createApp({ config } as AppDeps);

    const res = await app.request('/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

describe('design assets and error pages', () => {
  it('serves the font with a long cache, and nothing else from /fonts', async () => {
    const app = createApp({ config } as AppDeps);

    const font = await app.request('/fonts/sofia-sans.woff2');

    expect(font.status).toBe(200);
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect(font.headers.get('cache-control')).toContain('immutable');
    expect((await app.request('/fonts/OFL.txt')).status).toBe(404);
    expect((await app.request('/fonts/..%2Fapp.tsx')).status).toBe(404);
  });

  it('serves the chat avatar Discord messages point at, as a real PNG Slack also accepts as an app icon', async () => {
    const app = createApp({ config } as AppDeps);

    const res = await app.request('/brand/lastcall-avatar-1024.png');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    const png = new Uint8Array(await res.arrayBuffer());
    expect([...png.slice(1, 4)].map((b) => String.fromCharCode(b)).join('')).toBe('PNG');
    // Slack app icons must be 512–2000 px square: width and height are big-endian at bytes 16 and 20
    const view = new DataView(png.buffer);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([1024, 1024]);
  });

  it('answers an unexpected error with the designed 500, and logs only the error type', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    const signer = new Hono().get('/', async (c) => {
      await setSignedCookie(c, 'lc_session', '1.0', config.sessionSecret);
      return c.text('');
    });
    const cookie = (await signer.request('/')).headers.getSetCookie()[0]!.split(';')[0]!;

    // No database behind a valid session, so the handler throws.
    const res = await createApp({ config } as AppDeps).request('/', { headers: { cookie } });

    expect(res.status).toBe(500);
    expect(await res.text()).toContain('Something went wrong');
    expect(log.mock.calls.flat().join(' ')).toMatch(/^Request failed: \w+$/);
    log.mockRestore();
  });

  it('refuses a request body over 64 KB before reading it, on the app and on the demo shop', async () => {
    const app = createApp({ config } as AppDeps);
    const big = `theme=light&back=${'a'.repeat(70_000)}`;
    const form = { 'content-type': 'application/x-www-form-urlencoded' };

    const res = await app.request('/theme', { method: 'POST', headers: form, body: big });
    const shop = await app.request('/demo/toggle/tee', { method: 'POST', headers: { ...form, host: config.shopHost }, body: big });

    expect(res.status).toBe(413);
    expect(shop.status).toBe(413);
    // A normal form still goes through
    expect((await app.request('/theme', { method: 'POST', headers: form, body: 'theme=light' })).status).toBe(303);
  });

  it('answers an unknown path with a designed 404 that has a way back', async () => {
    const res = await createApp({ config } as AppDeps).request('/no-such-page');

    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain('Nothing here');
    expect(html).toContain('href="/"');
  });
});

const accountFixture = readFileSync(new URL('../../test/fixtures/buffer/account.json', import.meta.url), 'utf8');
/** A Sync answer with no posts and no channels. */
const EMPTY_SYNC_PAGE = JSON.stringify({
  data: { channels: [], upcoming: { edges: [], pageInfo: { hasNextPage: false, endCursor: null } } },
});

const config: Config = {
  clientId: 'client-test-id',
  clientSecret: 'client-secret-SHOULD-NEVER-LEAK',
  redirectUri: 'https://localhost:3443/auth/callback',
  appBaseUrl: 'https://localhost:3443',
  port: 3443,
  sessionSecret: 'session-secret-for-tests-0123456789abcdef',
  tokenKey: Buffer.alloc(32, 7),
  databasePath: ':memory:',
  shopHost: 'shop.example.com',
  operatorAccountId: undefined,
  resendApiKey: undefined,
  emailFrom: undefined,
};
const now = new Date('2026-10-29T12:00:00Z');
const BASE = 'https://localhost:3443';

/** Full app deps around one fetch: the token owner and the gateway share it, as in server.ts. */
function appDeps(db: Database, fetch: typeof globalThis.fetch, clock: () => Date): AppDeps {
  const sleep = async () => {};
  const tokens = createTokenOwner({ db, fetch, now: clock, tokenKey: config.tokenKey, config, sleep, ownerId: 'test-owner' });
  return { config, db, fetch, now: clock, tokens, sleep, fetchPage: async () => ({ ok: false, error: 'network', redirects: [] }) };
}

/** The cookies a browser would hold: applies each Set-Cookie (Max-Age=0 deletes). Paths are ignored; every cookie here is sent to /auth/*. */
class CookieJar {
  private cookies = new Map<string, string>();
  apply(res: Response) {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';');
      const eq = pair!.indexOf('=');
      const name = pair!.slice(0, eq);
      if (/;\s*Max-Age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, pair!.slice(eq + 1));
    }
  }
  has(name: string) {
    return this.cookies.has(name);
  }
  header() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

const setCookieFor = (res: Response, name: string) => res.headers.getSetCookie().find((l) => l.startsWith(`${name}=`));
const count = (db: Database, table: string) =>
  (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
/** A page's text as a reader hears it: tags gone, spaces collapsed. */
const words = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');

describe('OAuth sign-in and pages', () => {
  let db: Database;
  let accountStatus: number;
  let syncStatus: number;
  let accountBody: string;
  let bufferCalls: number;
  let clock: Date;
  let tokenServer: ReturnType<typeof createMockTokenServer>;
  let app: ReturnType<typeof createApp>;
  let issuedCodes: string[];
  let consoleLines: string[];

  beforeEach(() => {
    db = openDb(':memory:');
    accountStatus = 200;
    syncStatus = 200;
    accountBody = accountFixture;
    bufferCalls = 0;
    clock = now;
    issuedCodes = [];
    consoleLines = [];
    for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        consoleLines.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message} ${a.stack}` : String(a))).join(' '));
      });
    }
    const bufferFake = (async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input) !== 'https://api.buffer.com') throw new Error(`unexpected ${String(input)}`);
      bufferCalls += 1;
      const { query } = JSON.parse(String(init?.body)) as { query: string };
      const [status, body] = query.startsWith('query Account')
        ? [accountStatus, accountBody]
        : query.startsWith('query Sync')
          ? [syncStatus, EMPTY_SYNC_PAGE]
          : [400, '{"errors":[{"message":"unknown document"}]}'];
      return status === 200
        ? new Response(body, { status: 200, headers: { 'content-type': 'application/json' } })
        : new Response('{"errors":[{"message":"boom"}]}', { status });
    }) as typeof fetch;
    tokenServer = createMockTokenServer(bufferFake);
    app = createApp(appDeps(db, tokenServer.fetch, () => clock));
  });

  afterEach(() => {
    try {
      // No secrets in output, on every path.
      for (const line of consoleLines) {
        expect(line).not.toContain(config.clientSecret);
        expect(line).not.toContain(MOCK_ACCESS_PREFIX);
        expect(line).not.toContain(MOCK_REFRESH_PREFIX);
        for (const code of issuedCodes) expect(line).not.toContain(code);
      }
    } finally {
      vi.restoreAllMocks();
      db.close();
    }
  });

  /** Runs /auth/login and returns the jar plus the state and verifier sealed in lc_oauth. */
  async function login() {
    const jar = new CookieJar();
    const res = await app.request(`${BASE}/auth/login`);
    jar.apply(res);
    const raw = decodeURIComponent(setCookieFor(res, 'lc_oauth')!.split(';')[0]!.slice('lc_oauth='.length));
    const { state, verifier } = JSON.parse(open(raw, config.tokenKey)) as { state: string; verifier: string };
    return { res, jar, raw, state, verifier };
  }

  function callback(jar: CookieJar | undefined, params: Record<string, string>) {
    const headers: Record<string, string> = {};
    if (jar?.header()) headers.cookie = jar.header();
    return app.request(`${BASE}/auth/callback?${new URLSearchParams(params)}`, { headers });
  }

  function issue(challenge: string) {
    const code = tokenServer.issueCode(challenge);
    issuedCodes.push(code);
    return code;
  }

  function expectNothingStored() {
    expect(count(db, 'grants')).toBe(0);
    expect(count(db, 'users')).toBe(0);
  }

  it('/auth/login redirects to Buffer with PKCE and a sealed state cookie', async () => {
    const { res, raw, state, verifier } = await login();

    expect(res.status).toBe(302);
    const cookie = setCookieFor(res, 'lc_oauth')!;
    expect(cookie).toMatch(/;\s*HttpOnly/);
    expect(cookie).toMatch(/;\s*Secure/);
    expect(cookie).toMatch(/;\s*SameSite=Lax/);
    expect(cookie).toMatch(/;\s*Max-Age=600/);
    expect(cookie).toMatch(/;\s*Path=\/auth(;|$)/);
    expect(raw).not.toContain(verifier);
    expect(raw).not.toContain(state);

    const location = new URL(res.headers.get('location')!);
    expect(`${location.origin}${location.pathname}`).toBe('https://auth.buffer.com/auth');
    expect(location.searchParams.get('code_challenge')).toBe(challengeFor(verifier));
    expect(location.searchParams.get('state')).toBe(state);
  });

  it('/auth/login on another host → 302 to the same path on the REDIRECT_URI host, no state cookie', async () => {
    const res = await app.request('https://127.0.0.1:3443/auth/login');

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://localhost:3443/auth/login');
    expect(setCookieFor(res, 'lc_oauth')).toBeUndefined();
  });

  it('wrong state → 400 and nothing stored', async () => {
    const { jar, verifier } = await login();
    const code = issue(challengeFor(verifier));

    const res = await callback(jar, { code, state: 'not-the-state' });

    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Sign-in expired, try again');
    expectNothingStored();
    expect(tokenServer.calls).toBe(0);
    expect(setCookieFor(res, 'lc_oauth')).toMatch(/Max-Age=0/);
  });

  it('missing cookie → 400 and nothing stored', async () => {
    const { state, verifier } = await login();
    const code = issue(challengeFor(verifier));

    const res = await callback(undefined, { code, state });

    expect(res.status).toBe(400);
    expect(await res.text()).toContain('Sign-in expired, try again');
    expectNothingStored();
    expect(tokenServer.calls).toBe(0);
  });

  it('tampered cookie → 400 and nothing stored', async () => {
    const { state, verifier } = await login();
    const code = issue(challengeFor(verifier));

    const res = await app.request(`${BASE}/auth/callback?${new URLSearchParams({ code, state })}`, {
      headers: { cookie: 'lc_oauth=v1.AAAA.BBBB.CCCC' },
    });

    expect(res.status).toBe(400);
    expectNothingStored();
    expect(tokenServer.calls).toBe(0);
  });

  it('error param with a valid state → 400 "Sign-in cancelled", nothing stored', async () => {
    const { jar, state } = await login();

    const res = await callback(jar, { error: 'access_denied', state });

    expect(res.status).toBe(400);
    // A designed page with a way on, not a bare line of text: a judge who cancels at Buffer can start again
    expect(res.headers.get('content-type')).toMatch(/^text\/html/);
    const html = await res.text();
    expect(html).toContain('Sign-in cancelled');
    expect(html).toContain('href="/auth/login"');
    expectNothingStored();
    expect(tokenServer.calls).toBe(0);
    expect(setCookieFor(res, 'lc_oauth')).toMatch(/Max-Age=0/);
  });

  it('token endpoint invalid_grant → 502, nothing stored, body not echoed', async () => {
    const { jar, state } = await login();
    const code = issue(challengeFor('some-other-verifier'));

    const res = await callback(jar, { code, state });

    expect(res.status).toBe(502);
    const body = await res.text();
    expect(body).toContain('Sign-in failed, try again');
    expect(body).not.toContain('invalid_grant');
    expect(body).not.toContain(code);
    expectNothingStored();
    expect(tokenServer.calls).toBe(1);
  });

  it('token endpoint unreachable → 502, nothing stored, logged by error name only', async () => {
    const { jar, state, verifier } = await login();
    const code = issue(challengeFor(verifier));
    const offline = createApp(
      appDeps(
        db,
        (async () => {
          throw new TypeError(`fetch failed for ${code}`);
        }) as typeof fetch,
        () => clock,
      ),
    );

    const res = await offline.request(`${BASE}/auth/callback?${new URLSearchParams({ code, state })}`, {
      headers: { cookie: jar.header() },
    });

    expect(res.status).toBe(502);
    expect(await res.text()).toContain('Sign-in failed, try again');
    expectNothingStored();
    expect(count(db, 'buffer_requests')).toBe(0);
    expect(consoleLines).toContain('Sign-in failed at code exchange: TypeError');
  });

  it('success → session, one attached grant, ledger row, state cookie cleared', async () => {
    const { jar, state, verifier } = await login();
    const code = issue(challengeFor(verifier));

    const res = await callback(jar, { code, state });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(tokenServer.calls).toBe(1);

    const users = db.prepare('SELECT id, buffer_account_id, email FROM users').all() as { id: number }[];
    expect(users).toEqual([{ id: users[0]!.id, buffer_account_id: 'acct_fake_0001', email: 'user@example.com' }]);
    const grants = db.prepare('SELECT user_id, version, access_enc, refresh_enc FROM grants').all() as {
      user_id: number;
      version: number;
      access_enc: string;
      refresh_enc: string;
    }[];
    expect(grants).toHaveLength(1);
    expect(grants[0]!.user_id).toBe(users[0]!.id);
    expect(grants[0]!.version).toBe(1);
    expect(grants[0]!.access_enc).not.toContain(MOCK_ACCESS_PREFIX);
    expect(open(grants[0]!.access_enc, config.tokenKey)).toMatch(new RegExp(`^${MOCK_ACCESS_PREFIX}`));
    expect(open(grants[0]!.refresh_enc, config.tokenKey)).toMatch(new RegExp(`^${MOCK_REFRESH_PREFIX}`));

    // The account read, then the first sync: one Sync per organization in the fixture.
    expect(db.prepare('SELECT purpose, status FROM buffer_requests ORDER BY id').all()).toEqual([
      { purpose: 'sign-in', status: 200 },
      { purpose: 'sync', status: 200 },
      { purpose: 'sync', status: 200 },
    ]);

    const cleared = setCookieFor(res, 'lc_oauth')!;
    expect(cleared).toMatch(/Max-Age=0/);
    expect(cleared).toMatch(/Path=\/auth(;|$)/);
    const session = setCookieFor(res, 'lc_session')!;
    expect(decodeURIComponent(session)).toMatch(new RegExp(`^lc_session=${users[0]!.id}\\.0\\.`));
    expect(session).toMatch(/;\s*HttpOnly/);
    expect(session).toMatch(/;\s*Secure/);
    expect(session).toMatch(/;\s*SameSite=Lax/);
    expect(session).toMatch(/;\s*Path=\/(;|$)/);
    expect(session).toMatch(/;\s*Max-Age=2592000/);
  });

  it('the first sign-in queues one welcome email; signing in again queues no second', async () => {
    const welcomes = () => db.prepare("SELECT user_id, sent_at FROM notifications WHERE event = 'welcome'").all();
    for (let i = 0; i < 2; i++) {
      const { jar, state, verifier } = await login();
      expect((await callback(jar, { code: issue(challengeFor(verifier)), state })).status).toBe(302);
    }
    const [user] = db.prepare('SELECT id FROM users').all() as { id: number }[];
    expect(welcomes()).toEqual([{ user_id: user!.id, sent_at: null }]);
  });

  it('replaying the callback after success → 400, no second token exchange', async () => {
    const { jar, state, verifier } = await login();
    const code = issue(challengeFor(verifier));
    const first = await callback(jar, { code, state });
    expect(first.status).toBe(302);
    jar.apply(first);
    expect(jar.has('lc_oauth')).toBe(false);
    expect(jar.has('lc_session')).toBe(true);

    const replay = await callback(jar, { code, state });

    expect(replay.status).toBe(400);
    expect(tokenServer.calls).toBe(1);
    expect(count(db, 'grants')).toBe(1);
  });

  it('sign-in saves organizations from the account read and runs the first sync', async () => {
    const { jar, state, verifier } = await login();

    const res = await callback(jar, { code: issue(challengeFor(verifier)), state });

    expect(res.status).toBe(302);
    expect(db.prepare('SELECT id, name FROM organizations ORDER BY id').all()).toEqual([
      { id: 'org_fake_0001', name: 'Fake Org One' },
      { id: 'org_fake_0002', name: 'Fake Org Two' },
    ]);
    expect(db.prepare('SELECT orgs_synced_at, last_sync_at FROM users').get()).toEqual({
      orgs_synced_at: now.toISOString(),
      last_sync_at: now.toISOString(),
    });
    const activity = db.prepare('SELECT kind, refs FROM activity_log ORDER BY id').all();
    expect(activity[0]).toEqual({ kind: 'sync_started', refs: JSON.stringify({ trigger: 'sign-in' }) });
    expect(activity.at(-1)).toMatchObject({ kind: 'sync_finished' });
  });

  it('a failed first sync still signs in and redirects to /', async () => {
    syncStatus = 500;
    const { jar, state, verifier } = await login();

    const res = await callback(jar, { code: issue(challengeFor(verifier)), state });

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    expect(setCookieFor(res, 'lc_session')).toBeDefined();
    expect(count(db, 'grants')).toBe(1);
    expect(db.prepare('SELECT kind FROM activity_log ORDER BY id').all()).toEqual([
      { kind: 'sync_started' },
      { kind: 'sync_failed' },
    ]);
    expect(consoleLines).toContain('First sync failed: BufferError HTTP 500');
  });

  it('Buffer account read fails → 502 and the pending grant is deleted', async () => {
    accountStatus = 500;
    const { jar, state, verifier } = await login();
    const code = issue(challengeFor(verifier));

    const res = await callback(jar, { code, state });

    expect(res.status).toBe(502);
    expect(await res.text()).toContain('Sign-in failed, try again');
    expectNothingStored();
    expect(tokenServer.calls).toBe(1);
    expect(setCookieFor(res, 'lc_session')).toBeUndefined();
    expect(consoleLines).toContain('Sign-in failed at account read: BufferError HTTP 500');
  });
  /** Signs in through the full OAuth flow and returns the jar holding lc_session. */
  async function signIn() {
    const { jar, state, verifier } = await login();
    const res = await callback(jar, { code: issue(challengeFor(verifier)), state });
    expect(res.status).toBe(302);
    jar.apply(res);
    return jar;
  }

  const home = (cookie?: string) => app.request(`${BASE}/`, cookie ? { headers: { cookie } } : {});

  const expectSignedOut = async (res: Response) => {
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="/auth/login"');
    expect(html).toContain('Sign in with Buffer');
    expect(html).not.toContain('user@example.com');
  };

  describe('usage counts (no cookies, no trackers)', () => {
    const views = () => db.prepare('SELECT page, views FROM page_views ORDER BY page').all();

    it('counts a signed-out view of a public page, and of the demo shop, by page only', async () => {
      await home();
      await app.request(`${BASE}/privacy`);
      await app.request('/collections/summer', { headers: { host: config.shopHost } });
      expect(views()).toEqual([
        { page: 'home', views: 1 },
        { page: 'privacy', views: 1 },
        { page: 'shop', views: 1 },
      ]);
    });

    it('never counts a page that does not exist, so a scan cannot fill the table', async () => {
      await app.request(`${BASE}/wp-admin/setup.php`);
      expect(views()).toEqual([]);
    });

    it('a signed-in visit stamps when the user was last seen, and is not a public view', async () => {
      const jar = await signIn();
      db.prepare('UPDATE users SET last_seen_at = NULL').run();
      db.prepare('DELETE FROM page_views').run();
      await home(jar.header());
      expect(db.prepare('SELECT last_seen_at FROM users').get()).toEqual({ last_seen_at: expect.any(String) });
      expect(views()).toEqual([]);
    });
  });

  describe('GET /', () => {
    it('signed out → sign-in link and no Buffer request', async () => {
      await expectSignedOut(await home());
      expect(bufferCalls).toBe(0);
      expect(count(db, 'buffer_requests')).toBe(0);
    });

    it('signed out → the demo poster in the page, then its versioned script and styles, cached for good', async () => {
      const html = await (await home()).text();
      expect(html).toMatch(/role="img" aria-label="A demo of Lastcall\./);
      expect(html).toContain('class="demo-poster demo-poster-wide"');
      expect(html).toContain('2 posts held, and nothing needs you');
      expect(html).toContain('Held automatically: job closed');
      const assets = [...html.matchAll(/(?:src|href)="(\/(?:demo\.js|demo\.css|kit\/stageshow\.css)\?v=[0-9a-f]{10})"/g)].map((m) => m[1]!);
      expect(assets).toHaveLength(3);
      for (const url of assets) {
        const res = await app.request(`${BASE}${url}`);
        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
        expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(1000);
      }
      expect(bufferCalls).toBe(0);
    });

    it('signed in → the timeline from the DB, with no Buffer request right after sign-in', async () => {
      const jar = await signIn();
      const callsBefore = bufferCalls;

      const res = await home(jar.header());

      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html.startsWith('<!doctype html>')).toBe(true);
      expect(html).toContain('user@example.com');
      expect(html).toContain('Your queue has no upcoming posts');
      expect(bufferCalls).toBe(callsBefore);
    });

    it('Sign out sits in the rail, clears the session cookie and lands on the signed-out page, with no Buffer request', async () => {
      const jar = await signIn();
      expect(await (await home(jar.header())).text()).toContain('action="/auth/logout"');
      const callsBefore = bufferCalls;

      const res = await app.request(`${BASE}/auth/logout`, { method: 'POST', headers: { cookie: jar.header() } });

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/?signed_out=1');
      expect(res.headers.get('set-cookie')).toMatch(/lc_session=;.*Max-Age=0/);
      await expectSignedOut(await home());
      // The landing says it happened, and that nothing was lost
      expect(await (await app.request(`${BASE}/?signed_out=1`)).text()).toContain('<b>You’re signed out.</b> Your settings and held posts are kept.');
      expect(bufferCalls).toBe(callsBefore);
    });

    it('Sign out ends the session on the server: a copy of the cookie taken before no longer signs anyone in', async () => {
      const jar = await signIn();
      const copied = jar.header();
      const before = await home(copied);
      expect(await before.text()).toContain('action="/auth/logout"');

      await app.request(`${BASE}/auth/logout`, { method: 'POST', headers: { cookie: copied } });

      await expectSignedOut(await home(copied));
    });

    it('a sign-out posted from another origin, even the shop on the same site, leaves the session alone', async () => {
      const jar = await signIn();
      const epoch = () => (db.prepare('SELECT session_epoch AS e FROM users').get() as { e: number }).e;
      const before = epoch();

      await app.request(`${BASE}/auth/logout`, { method: 'POST', headers: { cookie: jar.header(), origin: `https://${config.shopHost}` } });
      expect(epoch()).toBe(before);
      expect(await (await home(jar.header())).text()).toContain('action="/auth/logout"');

      // Without a session there is nothing to end
      await app.request(`${BASE}/auth/logout`, { method: 'POST', headers: { origin: BASE } });
      expect(epoch()).toBe(before);
      // From the app itself it does
      await app.request(`${BASE}/auth/logout`, { method: 'POST', headers: { cookie: jar.header(), origin: BASE } });
      expect(epoch()).toBe(before + 1);
    });

    it('a grant that needs reconnecting → "Sign in again" and no Buffer request', async () => {
      const jar = await signIn();
      const callsBefore = bufferCalls;
      db.prepare("UPDATE grants SET status = 'needs_reconnect'").run();

      const res = await home(jar.header());

      expect(await res.text()).toMatch(/<a [^>]*href="\/auth\/login"[^>]*>\s*Sign in again\s*<\/a>/);
      expect(bufferCalls).toBe(callsBefore);
    });

    it('a failed app-open sync still renders the timeline, marked "last sync failed"', async () => {
      const jar = await signIn();
      clock = new Date(now.getTime() + 6 * 60_000);
      syncStatus = 500;

      const res = await home(jar.header());

      expect(res.status).toBe(200);
      expect(await res.text()).toContain('Couldn’t reach Buffer on the last sync.');
    });

    it('expired grant whose refresh is refused → "Sign in again" and no Buffer request', async () => {
      const jar = await signIn();
      const before = count(db, 'buffer_requests');
      const callsBefore = bufferCalls;
      clock = new Date(now.getTime() + 2 * 3600 * 1000);
      tokenServer.failNext('invalid_grant');

      const res = await home(jar.header());

      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('Lastcall lost its access to Buffer');
      expect(html).toMatch(/<a [^>]*href="\/auth\/login"[^>]*>\s*Sign in again\s*<\/a>/);
      expect(count(db, 'buffer_requests')).toBe(before);
      expect(bufferCalls).toBe(callsBefore);
    });

    it('tampered lc_session → signed-out view', async () => {
      const jar = await signIn();
      const forged = jar.header().replace(/lc_session=(\d+)/, (_, id: string) => `lc_session=${Number(id) + 1}`);
      expect(forged).not.toBe(jar.header());
      const callsBefore = bufferCalls;

      await expectSignedOut(await home(forged));
      await expectSignedOut(await home('lc_session=1.0'));
      expect(bufferCalls).toBe(callsBefore);
    });

    it('session epoch no longer matches → signed-out view', async () => {
      const jar = await signIn();
      db.prepare('UPDATE users SET session_epoch = session_epoch + 1').run();
      const callsBefore = bufferCalls;

      await expectSignedOut(await home(jar.header()));
      expect(bufferCalls).toBe(callsBefore);
    });

    it('user without a grant → signed-out view', async () => {
      const jar = await signIn();
      db.prepare('DELETE FROM grants').run();
      const callsBefore = bufferCalls;

      await expectSignedOut(await home(jar.header()));
      expect(bufferCalls).toBe(callsBefore);
    });
  });
});

describe('static pages', () => {
  const app = createApp({ config } as AppDeps);

  it('/privacy → 200 and says what is stored', async () => {
    const res = await app.request('/privacy');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('encrypted');
    expect(html).toContain('No trackers');
    expect(html).toContain('80 characters');
    expect(html).toContain('30 days');
  });

  it('/about-checker → 200 and names Lastcall and Retry-After', async () => {
    const res = await app.request('/about-checker');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Lastcall');
    expect(html).toContain('Retry-After');
  });

  it('/about-checker gives a site owner the exact User-Agent, a way to reach a person and the guide', async () => {
    const html = await (await app.request('/about-checker')).text();

    expect(html).toContain(checkerUserAgent(config.appBaseUrl));
    expect(html).toContain(`href="mailto:${CONTACT_EMAIL}"`);
    expect(html).toContain('href="/docs/site-owners"');
  });

  it('a pasted Lastcall link gets a preview: description, Open Graph and Twitter tags with an absolute image', async () => {
    const html = await (await app.request('/about')).text();

    expect(html).toMatch(/<meta name="description" content="[^"]{40,}"/);
    expect(html).toContain('<meta property="og:title" content="About · Lastcall"');
    expect(html).toContain('<meta property="og:site_name" content="Lastcall"');
    expect(html).toContain(`<meta property="og:image" content="${config.appBaseUrl}/brand/lastcall-avatar-1024.png"`);
    expect(html).toContain('<meta name="twitter:card" content="summary"');
    // The image it names is served
    expect((await app.request('/brand/lastcall-avatar-1024.png')).status).toBe(200);
  });

  it('/robots.txt lets crawlers read the public pages and keeps them out of sign-in, settings and actions', async () => {
    const res = await app.request('/robots.txt');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    const body = await res.text();
    expect(body).toContain('User-agent: *');
    for (const path of ['/auth/', '/try', '/settings', '/account/', '/confirm', '/activity', '/insights', '/operator']) expect(body).toContain(`Disallow: ${path}`);
    expect(body).not.toMatch(/^Disallow: \/$/m);
  });

  it('a signed-in page carries the shortcut list, opened from the rail and not the footer; a public page has neither', async () => {
    const signedIn = String(await (<Layout title="t" nav="timeline" email="a@b.c" />).toString());
    expect(signedIn).toMatch(/<div id="keys" popover="auto" class="dialog keys"[^>]*role="dialog"/);
    const footer = signedIn.slice(signedIn.indexOf('<footer'), signedIn.indexOf('</footer>'));
    expect(footer).not.toContain('Keyboard shortcuts');
    const list = signedIn.slice(signedIn.indexOf('id="keys"'));
    // A sequence reads "G then T", a pair "J / K"
    expect(list).toContain('<kbd class="cap">G</kbd><span class="keys-join">then</span><kbd class="cap">T</kbd>');
    expect(list).toContain('<kbd class="cap">G</kbd><span class="keys-join">then</span><kbd class="cap">P</kbd></dt><dd>Try it</dd>');
    expect(list).toContain('<kbd class="cap">J</kbd><span class="keys-join">/</span><kbd class="cap">K</kbd>');
    for (const key of ['?', 'V', '[', ']', 'Enter', 'Esc']) expect(list).toContain(`<kbd class="cap">${key}</kbd>`);
    const publicPage = await (await app.request('/privacy')).text();
    expect(publicPage).not.toContain('id="keys"');
  });

  it('the keys are shown where they act: each rail place shows its keys on hover and in its tip, and the rail opens the list', async () => {
    const signedIn = String(await (<Layout title="t" nav="timeline" email="a@b.c" />).toString());
    const rail = signedIn.slice(signedIn.indexOf('class="rail"'), signedIn.indexOf('</aside>'));

    for (const [href, key] of [['/', 'T'], ['/try', 'P'], ['/insights', 'I'], ['/activity', 'A'], ['/settings', 'S']] as const) {
      const link = rail.slice(rail.indexOf(`<a href="${href}"`), rail.indexOf('</a>', rail.indexOf(`<a href="${href}"`)) + 4);
      expect(link).toContain(`data-tip-keys="G ${key}"`);
      expect(link).toContain(`<span class="nav-keys" aria-hidden="true"><kbd class="cap">G</kbd><kbd class="cap">${key}</kbd></span></a>`);
    }
    expect(rail).toMatch(/<button type="button"[^>]*popovertarget="keys"[^>]*data-tip-keys="\?"[^>]*>[\s\S]*?Shortcuts[\s\S]*?<kbd class="cap">\?<\/kbd><\/button>/);
  });

  it('sends a Content Security Policy: only this site’s files, and only the inline scripts the pages really carry', async () => {
    const policy = (await app.request('/privacy')).headers.get('content-security-policy')!;
    const directives = Object.fromEntries(policy.split(/;\s*/).map((d) => [d.split(' ')[0], d.split(' ').slice(1)]));

    expect(directives['default-src']).toEqual(["'self'"]);
    expect(directives['object-src']).toEqual(["'none'"]);
    expect(directives['base-uri']).toEqual(["'none'"]);
    expect(directives['frame-ancestors']).toEqual(["'none'"]);
    expect(directives['form-action']).toEqual(["'self'", 'https://auth.buffer.com']);
    expect(directives['script-src']).not.toContain("'unsafe-inline'");
    // Every inline script a page can carry (a live page has both) is allowed by its exact hash, whitespace and all
    const page = String(await (<Layout title="t" nav="timeline" email="a@b.c" refresh="15;url=/?live=1" />).toString());
    const inline = [...page.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    expect(inline).toHaveLength(2);
    for (const body of inline) expect(directives['script-src']).toContain(`'sha256-${createHash('sha256').update(body).digest('base64')}'`);
    // Every response carries it, not only pages
    expect((await app.request('/health')).headers.get('content-security-policy')).toBe(policy);
  });

  it('the demo shop gets a stricter policy: no script at all', async () => {
    const res = await app.request('/no-such-page', { headers: { host: config.shopHost } });

    const policy = res.headers.get('content-security-policy')!;
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain('script-src');
  });

  it('every page footer, signed in or out, and the privacy and terms pages give the contact address', async () => {
    for (const path of ['/privacy', '/terms', '/about', '/docs/getting-started']) {
      expect(await (await app.request(path)).text()).toContain(`href="mailto:${CONTACT_EMAIL}"`);
    }
    const signedIn = String(await (<Layout title="t" nav="timeline" email="a@b.c" />).toString());
    expect(signedIn).toContain(`href="mailto:${CONTACT_EMAIL}"`);
  });
});

describe('timeline, hold and restore', () => {
  const ORG = 'org_fake_0001';
  const SHOP_URL = 'https://shop.example.com/products/lastcall-tee';
  const channel: MockChannel = {
    id: 'chan_fake_0001',
    orgId: ORG,
    name: 'fake.bsky.social',
    service: 'bluesky',
    timezone: 'America/New_York',
    isDisconnected: false,
  };
  const DUE = '2026-11-02T03:30:00.000Z'; // 1 November, 22:30 in New York
  let db: Database;
  let clock: Date;
  let buffer: ReturnType<typeof createMockBuffer>;
  let app: ReturnType<typeof createApp>;
  let userId: number;
  let cookie: string;
  let gateOpen: boolean;
  let freezeRuns: Promise<void>[];
  let fetched: string[];
  /** Messages posted to a Discord webhook, and the status the fake answers with. */
  let chat: { url: string; body: Record<string, unknown> }[];
  let chatStatus: number;

  const ledger = () => count(db, 'buffer_requests');
  const mockPost = (id: string) => buffer.state.posts.find((p) => p.id === id)!;
  const post = (id: string, text: string, over: Partial<MockPost> = {}): MockPost => ({
    id,
    orgId: ORG,
    channelId: channel.id,
    status: 'scheduled',
    dueAt: DUE,
    shareMode: 'customScheduled',
    text,
    tags: [],
    metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null },
    assets: [],
    updatedAt: clock.toISOString(),
    ...over,
  });
  const home = (path = '/') => app.request(`${BASE}${path}`, { headers: { cookie } });
  const submit = (path: string, form: Record<string, string>) =>
    app.request(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', cookie },
      body: new URLSearchParams(form).toString(),
    });
  const csrf = () => csrfToken(config.sessionSecret, userId, 0);
  const seedStale = () => {
    db.prepare(
      `INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at)
       VALUES (?, 'stale', 'sold out', 1, '[]', ?)`,
    ).run(matchKey(SHOP_URL), clock.toISOString());
  };

  beforeEach(async () => {
    db = openDb(':memory:');
    clock = new Date('2026-10-30T12:00:00Z');
    const server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const sleep = async () => {};
    const { tokenKey } = config;
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now: () => clock, tokenKey, config, sleep, ownerId: 'test' });
    userId = attachGrant(db, insertPendingGrant(db, server.seedGrant(), config.tokenKey, clock), buffer.state.account, clock);
    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    buffer.state.posts = [
      post('post_stale', `Last few tees left ${SHOP_URL}`),
      post('post_plain', 'Thanks for coming <script>alert(1)</script>', { dueAt: '2026-11-03T15:00:00.000Z' }),
    ];
    saveOrganizations(db, userId, buffer.state.organizations, clock);
    fetched = [];
    const fetchPage = async (url: string) => {
      fetched.push(url);
      return { ok: false as const, error: 'network' as const, redirects: [] };
    };
    gateOpen = false;
    freezeRuns = [];
    chat = [];
    chatStatus = 204;
    const routed = (async (url: string | URL | Request, init?: RequestInit) => {
      if (!/^https:\/\/(discord\.com|hooks\.slack\.com)\//.test(String(url))) return buffer.fetch(url, init);
      chat.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(null, { status: chatStatus });
    }) as typeof fetch;
    app = createApp({ config, db, fetch: routed, now: () => clock, tokens, sleep, fetchPage, autoHoldAllowed: () => gateOpen, onFreezeRun: (job) => freezeRuns.push(job) });
    cookie = await sessionCookie(userId);
  });
  afterEach(() => db.close());

  describe('try it with a sample post (FR-I2)', () => {
    const create = (over: Record<string, string> = {}) =>
      submit('/samples', { csrf: csrf(), channelId: channel.id, item: 'lastcall-tee', autoHold: '1', ...over });

    it('opens the practice run from Try it, and keeps the real trial on its own page', async () => {
      await home();
      const tryHtml = await (await home('/try')).text();
      expect(tryHtml).toContain('id="practice"');
      expect(tryHtml).toContain('href="/try/practice"');
      expect(tryHtml).toContain('href="/try/real"');
      expect(tryHtml).not.toContain('action="/samples"');
      expect(tryHtml).not.toContain('Choose what trial to do.');

      const practiceHtml = await (await home('/try/practice')).text();
      expect(practiceHtml).toContain('id="practice"');
      expect(practiceHtml).not.toContain('action="/samples"');
      expect(practiceHtml).toContain('href="/try/real"');

      const realHtml = await (await home('/try/real')).text();
      expect(realHtml).toContain('action="/samples"');
      expect(realHtml).not.toContain('id="practice"');
      expect(realHtml).toContain('href="/try/practice"');
      // Samples sit 6 months out, so the real trial says why your own posts show up only within 30 days
      expect(realHtml).toContain('Your real posts are read only once they’re due in the next 30 days');
      expect(practiceHtml).not.toContain('due in the next 30 days');

      expect(await (await home('/try?part=practice')).text()).toContain('id="practice"');
      expect(await (await home('/try?part=real')).text()).toContain('action="/samples"');
    });

    it('lists connected channels, the four demo items with shop links, and the pre-ticked auto-hold box, at 0 requests', async () => {
      buffer.state.channels.push({ ...channel, id: 'chan_off', name: 'off.bsky.social', isDisconnected: true });
      await home();
      const before = ledger();

      const html = await (await home('/try/real')).text();

      expect(ledger()).toBe(before);
      expect(html).toContain(`value="${channel.id}"`);
      expect(html).toMatch(/value="chan_off"[^>]*disabled/);
      expect(html).toContain('Reconnect it in Buffer');
      // Each link opens this user's own copy of the item, so their toggles never hold anyone else's sample
      for (const path of ['/products/lastcall-tee', '/events/lastcall-live', '/jobs/barista', '/products/lastcall-cap']) {
        expect(html).toMatch(new RegExp(`href="https://shop\\.example\\.com${path}~[a-z0-9]{6}"`));
      }
      expect(html).toMatch(/name="autoHold" value="1" checked/);
      expect(html).toContain('Untick to be told only. This covers demo shop links; your other rules don’t change.');
    });

    it('creates a sample (1 request) and lands on the timeline with a notice; the post is labelled Sample', async () => {
      await home();
      const before = ledger();

      const res = await create();

      expect(res.status).toBe(303);
      // It lands on the new post, where its Open demo shop link is
      const sampleId = (db.prepare('SELECT post_id FROM sample_posts').get() as { post_id: string }).post_id;
      expect(res.headers.get('location')).toBe(`/?notice=sample_created#live-post-${sampleId}`);
      expect(ledger() - before).toBe(1);
      const html = await (await home('/?notice=sample_created')).text();
      expect(html).toContain('<b>Sample post created.</b> Press Open demo shop on the post');
      expect(html).toContain('Lastcall test post. Safe to delete.');
      expect(html).toContain('>Sample<');
    });

    it('the real trial lists each sample with its status, its demo shop item and the way to it on the timeline', async () => {
      await home();
      await create();
      const sampleId = (db.prepare('SELECT post_id FROM sample_posts').get() as { post_id: string }).post_id;

      const html = await (await home('/try/real')).text();

      expect(html).toContain('Your sample posts');
      expect(html).toMatch(/<a class="button small primary" href="https:\/\/shop\.example\.com\/products\/lastcall-tee~[a-z0-9]{6}" target="_blank" rel="noopener">[\s\S]*?Open Lastcall Tee in the demo shop/);
      expect(html).toContain(`href="/#live-post-${sampleId}"`);
      expect(html).toContain('At the bottom of the item’s page');
    });

    it('a refused sample shows the try page with the reason', async () => {
      await home();
      const res = await create({ item: 'no-such-item' });
      expect(res.status).toBe(400);
      expect(await res.text()).toContain('Pick one of the demo items.');
    });

    it('at 3 live samples the create button gives way to a note', async () => {
      await home();
      for (let i = 0; i < 3; i++) await create();

      const html = await (await home('/try/real')).text();

      expect(html).toContain('You have 3 sample posts. Delete them to make another.');
      expect(html).not.toContain('action="/samples"');
    });

    it('delete sample posts → 1 request, then the timeline with a notice', async () => {
      await home();
      await create();
      const before = ledger();

      const res = await submit('/samples/delete', { csrf: csrf() });

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/?notice=samples_deleted');
      expect(ledger() - before).toBe(1);
      expect(buffer.state.posts.some((p) => p.text?.startsWith('Lastcall test post'))).toBe(false);
    });

    it('without a CSRF token → 403 and no request', async () => {
      await home();
      const before = ledger();
      expect((await submit('/samples', { channelId: channel.id, item: 'lastcall-tee' })).status).toBe(403);
      expect((await submit('/samples/delete', {})).status).toBe(403);
      expect(ledger()).toBe(before);
    });

    it('signed out → the signed-out page', async () => {
      const html = await (await app.request(`${BASE}/try`)).text();
      expect(html).toContain('Sign in with Buffer');
    });

    it('a live reload (/?live=1) never syncs, even past the 5-minute debounce', async () => {
      await home();
      clock = new Date(clock.getTime() + 6 * 60_000);
      const before = ledger();

      expect((await home('/?live=1')).status).toBe(200);
      expect(ledger()).toBe(before);
      await home();
      expect(ledger()).toBe(before + 1);
    });

    it('Buffer rate-limits an app-open sync → the cached timeline with the wait, in minutes', async () => {
      await home();
      clock = new Date(clock.getTime() + 6 * 60_000);
      buffer.rateLimitNext(240);

      const html = await (await home()).text();

      expect(html).toContain('Buffer asked Lastcall to slow down.</b> Lastcall syncs again in about 4 minutes.');
      expect(html).toContain('class="headline"');
    });

    it('Buffer rate-limits a sample → a page with the wait and a way back', async () => {
      await home();
      buffer.rateLimitNext(90);

      const res = await create();

      expect(res.status).toBe(503);
      const html = await res.text();
      expect(html).toContain('Buffer asked Lastcall to slow down. Try again in about 2 minutes.');
      expect(html).not.toContain('Nothing changed');
      expect(html).toContain('href="/"');
    });

    it('a demo-shop link that timed out → a banner on the timeline and the real trial', async () => {
      await home();
      await create();
      const key = 'https://shop.example.com/products/lastcall-tee';
      db.prepare("INSERT INTO evidence (match_key, tier, source, says, detail, raw_excerpt, fetched_at) VALUES (?, 1, 'shopify-feed', 'none', 'timeout', '', ?)").run(key, clock.toISOString());
      const evidenceId = (db.prepare('SELECT max(id) AS id FROM evidence').get() as { id: number }).id;
      db.prepare("INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'cant_check', 'timeout', 1, ?, ?)").run(key, `[${evidenceId}]`, clock.toISOString());

      for (const path of ['/?live=1', '/try/real']) {
        expect(await (await home(path)).text()).toContain('The demo shop isn’t answering right now.');
      }
    });

    it('needs reconnect says what to do and what is kept', async () => {
      db.prepare("UPDATE grants SET status = 'needs_reconnect'").run();
      const html = await (await home()).text();
      expect(html).toMatch(/<a [^>]*href="\/auth\/login"[^>]*>\s*Sign in again\s*<\/a>/);
      expect(html).toContain('Your settings and held posts are kept.');
    });

    it('the timeline links to the try page', async () => {
      expect(await (await home()).text()).toContain('href="/try"');
    });
  });

  it('W5.6 the first-scan summary links to Insights, which lists the host; the old coverage address redirects', async () => {
    expect(await (await home()).text()).toContain('href="/insights"');
    const html = await (await home('/insights')).text();
    expect(html).toContain(new URL(SHOP_URL).hostname);
    expect(html).toContain('Lastcall reads stock or status for 1 of 1 link.');
    const old = await home('/coverage');
    expect(old.status).toBe(301);
    expect(old.headers.get('location')).toBe('/insights');
  });

  it('docs and info pages keep the app’s rail when signed in, with Docs lit, instead of the signed-out masthead', async () => {
    await home();
    const docs = await (await home('/docs/holds')).text();
    expect(docs).toContain('<aside class="rail" id="rail">');
    const docsLink = (html: string) => /<a class="button ghost small rail-docs[^>]*>/.exec(html)![0];
    expect(docsLink(docs)).toContain('aria-current="page"');
    expect(docs).not.toContain('class="button solid small" href="/auth/login"');
    const privacy = await (await home('/privacy')).text();
    expect(privacy).toContain('<aside class="rail" id="rail">');
    expect(docsLink(privacy)).not.toContain('aria-current');
  });

  it('Insights filters by channel and period, as links that work without script; an unknown channel shows all', async () => {
    buffer.state.channels.push({ ...channel, id: 'chan_two', name: 'two.bsky.social' });
    await home();
    const all = await (await home('/insights')).text();
    expect(all).toMatch(/<nav[^>]*class="ins-filters"[^>]*data-keep-place/);
    expect(all).toMatch(/href="\/insights" aria-current="true"[^>]*>[\s\S]*?All channels/);
    expect(all).toContain('href="/insights?channel=chan_two"');
    expect(all).toContain('Lastcall reads stock or status for 1 of 1 link.');

    const two = await (await home('/insights?channel=chan_two&days=7')).text();
    expect(two).toMatch(/href="\/insights\?channel=chan_two&amp;days=7" aria-current="true"/);
    expect(two).toContain('Your next 7 days on two.bsky.social, and what Lastcall did in the last 7.');
    expect(two).toContain('No links in your queue yet.');
    expect(two).toContain('href="/insights"');

    expect(await (await home('/insights?channel=nope&days=12')).text()).toContain('Lastcall reads stock or status for 1 of 1 link.');
  });

  describe('check links now', () => {
    const OTHER_URL = 'https://other.example.org/products/mug';
    const seedOtherUser = () => {
      db.prepare("INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (99, 'acct_other', 'o@example.com', ?)").run(clock.toISOString());
      db.prepare(
        `INSERT INTO posts (user_id, id, org_id, channel_id, status, text_excerpt, text_hash, updated_at)
         VALUES (99, 'post_other', 'o', 'c', 'scheduled', 'x', 'h', ?)`,
      ).run(clock.toISOString());
      db.prepare('INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, ?, ?)').run(matchKey(OTHER_URL), OTHER_URL, 'shopify-feed', clock.toISOString());
      db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source, ignored) VALUES (99, 'post_other', ?, 'text', 0)").run(matchKey(OTHER_URL));
    };

    it("checks only the user's own links, with 0 Buffer requests, and says how many", async () => {
      await home();
      seedOtherUser();
      const before = ledger();
      const res = await submit('/check', { csrf: csrf() });
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/?notice=checked&n=1');
      expect(fetched.length).toBeGreaterThan(0);
      expect(fetched.every((url) => url.includes('shop.example.com'))).toBe(true);
      expect(ledger()).toBe(before);
      expect(await (await home('/?notice=checked&n=1')).text()).toContain('Checked 1 link.');
    });

    it('from the calendar, comes back to the calendar', async () => {
      await home();
      expect(await (await home('/?view=calendar')).text()).toMatch(/action="\/check"[\s\S]*?name="view" value="calendar"/);
      const res = await submit('/check', { csrf: csrf(), view: 'calendar' });
      expect(res.headers.get('location')).toBe('/?view=calendar&notice=checked&n=1');
    });

    it('runs at most once every 5 minutes per user, and the button shows the wait', async () => {
      await home();
      await submit('/check', { csrf: csrf() });
      const checks = fetched.length;
      const again = await submit('/check', { csrf: csrf() });
      expect(again.headers.get('location')).toBe('/?notice=check_wait');
      expect(fetched.length).toBe(checks);
      expect(await (await home()).text()).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*?Check again in 5 min/);
      clock = new Date(clock.getTime() + 5 * 60_000);
      expect((await submit('/check', { csrf: csrf() })).headers.get('location')).toBe('/?notice=checked&n=1');
      expect(fetched.length).toBeGreaterThan(checks);
    });

    it('needs the CSRF token', async () => {
      await home();
      expect((await submit('/check', {})).status).toBe(403);
      expect(fetched).toEqual([]);
    });
  });

  describe('sync with Buffer now', () => {
    it('reads the queue from Buffer, once per organization, and the page after costs nothing', async () => {
      await home();
      clock = new Date(clock.getTime() + 6 * 60_000);
      buffer.state.posts.push(post('post_new', 'Just scheduled', { dueAt: '2026-11-04T15:00:00.000Z' }));
      const before = ledger();

      const res = await submit('/sync', { csrf: csrf() });

      expect(res.headers.get('location')).toBe('/?notice=synced');
      expect(ledger()).toBe(before + 1);
      const html = await (await home('/?notice=synced')).text();
      expect(html).toContain('Synced with Buffer.');
      expect(html).toContain('Just scheduled');
      expect(ledger()).toBe(before + 1);
      expect(db.prepare("SELECT refs FROM activity_log WHERE kind = 'sync_started' ORDER BY id DESC LIMIT 1").get()).toEqual({ refs: '{"trigger":"manual"}' });
    });

    it('shares the 5-minute pause with opening the page, and says so', async () => {
      await home();
      const before = ledger();
      const res = await submit('/sync', { csrf: csrf(), view: 'calendar' });
      expect(res.headers.get('location')).toBe('/?view=calendar&notice=sync_wait');
      expect(ledger()).toBe(before);
      expect(await (await home()).text()).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*?Sync again in 5 min/);
    });

    it('needs the CSRF token', async () => {
      await home();
      const before = ledger();
      clock = new Date(clock.getTime() + 6 * 60_000);
      expect((await submit('/sync', {})).status).toBe(403);
      expect(ledger()).toBe(before);
    });
  });

  describe('freeze (FR-F6)', () => {
    const start = async (path: string) => {
      const res = await submit(path, { csrf: csrf(), org: ORG });
      await Promise.all(freezeRuns);
      return res;
    };

    it('the settings page lists each organization with what a hush would hold, and carries no script', async () => {
      await home();
      const html = await (await home('/settings')).text();
      expect(html).toContain('id="freeze"');
      expect(words(html)).toContain('Fake Org One');
      expect(words(html)).toContain('2 posts upcoming · 0 hushed');
      expect(words(html)).toContain('Hush Fake Org One');
      expect(words(html)).not.toContain('Unhush Fake Org One');
      expect(withoutUi(html)).not.toContain('<script');
    });

    it('Hush asks first, and for how long: the popover offers 24 hours, 72 hours or everything, each with its count', async () => {
      await home();
      const html = await (await home('/settings')).text();
      const opener = /<button type="button"[^>]*popovertarget="([^"]+)"[^>]*>(?:(?!<\/button>)[\s\S])*Hush Fake Org One/.exec(html);
      expect(opener).not.toBeNull();
      const pop = new RegExp(`<div id="${opener![1]}" popover="auto"[\\s\\S]*?</form>\\s*</div>`).exec(html)?.[0] ?? '';
      expect(words(pop)).toContain('Hush Fake Org One?');
      expect(pop).toContain('popovertargetaction="hide"');
      expect(pop).toMatch(/<form method="post" action="\/freeze"/);
      expect(pop).toContain(`name="csrf" value="${csrf()}"`);
      expect(pop).toContain(`name="org" value="${ORG}"`);
      expect([...pop.matchAll(/name="window" value="(\w+)"/g)].map((m) => m[1])).toEqual(['24', '72', 'all']);
      expect(words(pop)).toContain('Next 24 hours0 postsNext 72 hours1 postEverything, 30 days2 posts');
      // The 24-hour window is empty here, so the 72-hour one is chosen, never a disabled radio.
      expect(pop).toMatch(/value="24" disabled/);
      expect(pop).toMatch(/value="72" checked/);
    });

    it('POST /freeze with window=24 hushes only the posts due in the next 24 hours', async () => {
      await home();
      const cutoff = new Date(clock.getTime() + 24 * 3_600_000).toISOString();

      await submit('/freeze', { csrf: csrf(), org: ORG, window: '24' });
      await Promise.all(freezeRuns);

      for (const p of buffer.state.posts) expect(p.status).toBe(p.dueAt <= cutoff ? 'draft' : 'scheduled');
    });

    it('GET /freeze moves to the freeze section of settings', async () => {
      const res = await home('/freeze');
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe('/settings#freeze');
    });

    it('POST /freeze holds the organization, reports it, and the timeline points to Unhush', async () => {
      await home();

      const res = await start('/freeze');

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/settings#freeze');
      expect(buffer.state.posts.every((p) => p.status === 'draft')).toBe(true);
      const page = await (await home('/settings')).text();
      expect(page).toContain('2 of 2 posts held.');
      expect(words(page)).toContain('Unhush Fake Org One');
      expect(await (await home()).text()).toContain('2 posts are hushed in your Buffer drafts.');
    });

    it('polling the settings page during a run costs no Buffer requests', async () => {
      await home();
      const before = buffer.requests.length;

      await home('/settings');
      await home('/settings');

      expect(buffer.requests).toHaveLength(before);
    });

    it('FR-F6 a post added in Buffer a minute after the last sync is frozen too', async () => {
      await home();
      buffer.state.posts.push(post('post_new', 'Added in Buffer just now'));
      clock = new Date(clock.getTime() + 60_000);

      await start('/freeze');

      expect(buffer.state.posts.find((p) => p.id === 'post_new')!.status).toBe('draft');
    });

    it('POST /unfreeze puts them back', async () => {
      await home();
      await start('/freeze');
      freezeRuns = [];

      await start('/unfreeze');

      expect(buffer.state.posts.every((p) => p.status === 'scheduled')).toBe(true);
      expect(await (await home('/settings')).text()).toContain('2 of 2 posts restored.');
    });

    it('while a run is active the page reloads itself, offers Cancel and disables a second run', async () => {
      await home();
      let release = () => {};
      const gate = new Promise<void>((resolve) => (release = resolve));
      const realFetch = buffer.fetch;
      app = createApp({
        config,
        db,
        fetch: async (...args) => {
          if (String(args[1]?.body).includes('ReadPosts')) await gate;
          return realFetch(...args);
        },
        now: () => clock,
        tokens: createTokenOwner({ db, fetch: realFetch, now: () => clock, tokenKey: config.tokenKey, config, sleep: async () => {}, ownerId: 'test2' }),
        sleep: async () => {},
        fetchPage: async () => ({ ok: false as const, error: 'network' as const, redirects: [] }),
        onFreezeRun: (job) => freezeRuns.push(job),
      });
      const blocked = async () => {
        await submit('/freeze', { csrf: csrf(), org: ORG });
        const html = await (await home('/settings')).text();
        release();
        await Promise.all(freezeRuns);
        return html;
      };

      const html = await blocked();

      expect(html).toContain('http-equiv="refresh" content="2;url=/settings"');
      expect(html).toContain('Hushing: 0 of 2 held.');
      expect(html).toContain('action="/freeze/cancel"');
      expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>)[\s\S])*Hush Fake Org One/);
      expect(words(html)).toContain('Cancel hush');
    });

    it('a post added since the last sync is frozen too: POST /freeze syncs first', async () => {
      await home();
      buffer.state.posts.push(post('post_new', 'Added in Buffer just now'));
      clock = new Date(clock.getTime() + 6 * 60_000);

      await start('/freeze');

      expect(mockPost('post_new').status).toBe('draft');
    });

    it('deleting an account during a run stops the run first', async () => {
      await home();
      await submit('/freeze', { csrf: csrf(), org: ORG });

      const res = await submit('/account/delete', { csrf: csrf(), restoreFirst: '0' });

      expect(res.status).toBe(200);
      await expect(Promise.all(freezeRuns)).resolves.toBeDefined();
      expect(count(db, 'users')).toBe(0);
    });

    it('POST /freeze/cancel with nothing running changes nothing', async () => {
      await home();
      const res = await submit('/freeze/cancel', { csrf: csrf() });
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/settings#freeze');
      expect(buffer.state.posts.every((p) => p.status === 'scheduled')).toBe(true);
    });

    it("another user's organization is a 404, and nothing is held", async () => {
      await home();
      const res = await submit('/freeze', { csrf: csrf(), org: 'org_someone_else' });
      expect(res.status).toBe(404);
      expect(freezeRuns).toEqual([]);
    });

    it('POST /freeze without CSRF → 403', async () => {
      await home();
      expect((await submit('/freeze', { org: ORG })).status).toBe(403);
      expect((await submit('/unfreeze', { org: ORG })).status).toBe(403);
      expect((await submit('/freeze/cancel', {})).status).toBe(403);
      expect(buffer.state.posts.every((p) => p.status === 'scheduled')).toBe(true);
    });
  });

  describe('settings (FR-F5, P3-13)', () => {
    it('P3-13 settings toggles are disabled while the gate is closed, and a POST saves nothing', async () => {
      const html = await (await home('/settings')).text();
      const boxes = html.match(/<input[^>]*type="checkbox" name="hold:[^>]*>/g) ?? [];
      expect(boxes).toHaveLength(7);
      for (const box of boxes) expect(box).toContain('disabled');
      expect(html).toMatch(/<button type="submit" class="primary" disabled="">Save hold rules<\/button>/);
      expect(html).toContain('Automatic holds are off until');

      const res = await submit('/settings', { csrf: csrf(), 'hold:sold out': '1' });

      expect(res.status).toBe(409);
      expect(count(db, 'rules')).toBe(0);
    });

    it('P5-04 each box explains itself in one sentence, tied to the box for screen readers', async () => {
      const html = await (await home('/settings')).text();
      const boxes = html.match(/<input[^>]*type="checkbox" name="hold:[^>]*>/g) ?? [];
      const ids = boxes.map((box) => /aria-describedby="([^"]+)"/.exec(box)?.[1]);
      expect(new Set(ids).size).toBe(7);
      for (const id of ids) {
        expect(id).not.toContain(' ');
        expect(html).toMatch(new RegExp(`<small class="aside" id="${id}">[^<]+\\.</small>`));
      }
    });

    it('P5-04 every rule starts off: a new user has no hold rule and no box ticked', async () => {
      gateOpen = true;
      expect(count(db, 'rules')).toBe(0);
      expect(await (await home('/settings')).text()).not.toMatch(/<input[^>]*type="checkbox"[^>]*checked/);
    });

    it('with the gate open, ticking sold out stores a hold rule and the page shows it ticked', async () => {
      gateOpen = true;

      const res = await submit('/settings', { csrf: csrf(), 'hold:sold out': '1' });

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/settings?saved=holds#holds');
      expect(db.prepare("SELECT reason, scope_host, action FROM rules WHERE action = 'hold'").all()).toEqual([
        { reason: 'sold out', scope_host: '', action: 'hold' },
      ]);
      const html = await (await home('/settings?saved=holds')).text();
      expect(html).toMatch(/<input[^>]*name="hold:sold out"[^>]*checked/);
      expect(html).toMatch(/role="status"[^>]*>(?:(?!<\/form>)[\s\S])*Saved/);
      expect(html).not.toMatch(/<input[^>]*name="hold:job closed"[^>]*checked/);
    });

    it('hold for every reason: one switch stores a hold rule for all seven, and shows ticked', async () => {
      gateOpen = true;
      let html = await (await home('/settings')).text();
      expect(html).toMatch(/<input[^>]*name="holdAll"[^>]*data-all="hold-reasons"/);
      expect(html).not.toMatch(/<input[^>]*name="holdAll"[^>]*checked/);

      await submit('/settings', { csrf: csrf(), holdAll: '1' });

      expect(db.prepare("SELECT COUNT(*) AS n FROM rules WHERE action = 'hold'").get()).toEqual({ n: 7 });
      html = await (await home('/settings')).text();
      expect(html).toMatch(/<input[^>]*name="holdAll"[^>]*checked/);
    });

    it('preferences: your time zone saves, and Activity shows its times in it; an unknown zone is refused', async () => {
      expect((await submit('/settings/prefs', { csrf: csrf(), timezone: 'Mars/Olympus' })).status).toBe(400);
      const res = await submit('/settings/prefs', { csrf: csrf(), timezone: 'Asia/Kathmandu' });

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/settings?saved=prefs#prefs');
      expect(db.prepare('SELECT time_zone FROM users WHERE id = ?').get(userId)).toEqual({ time_zone: 'Asia/Kathmandu' });
      const html = await (await home('/settings?saved=prefs')).text();
      expect(html).toMatch(/<form[^>]*action="\/settings\/prefs"[\s\S]*?<option[^>]*value="Asia\/Kathmandu"[^>]*selected/);
      await home();
      expect(await (await home('/activity?show=all')).text()).toContain('Times are in Asia/Kathmandu');
    });

    it('FR-G3 the digest choice saves, shows, and works while the accuracy gate is closed', async () => {
      const res = await submit('/settings/email', { csrf: csrf(), digest: '1', timezone: 'Asia/Kathmandu' });

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/settings?saved=emails#emails');
      expect(db.prepare('SELECT digest_timezone FROM users WHERE id = ?').get(userId)).toEqual({ digest_timezone: 'Asia/Kathmandu' });
      const html = await (await home('/settings?saved=emails')).text();
      expect(html).toMatch(/<input[^>]*value="1"[^>]*checked/);
      expect(html).toMatch(/<option[^>]*value="Asia\/Kathmandu"[^>]*selected/);
    });

    it('FR-G3 going back to per-change emails clears the zone', async () => {
      await submit('/settings/email', { csrf: csrf(), digest: '1', timezone: 'Asia/Kathmandu' });
      await submit('/settings/email', { csrf: csrf(), digest: '0', timezone: 'Asia/Kathmandu' });
      expect(db.prepare('SELECT digest_timezone FROM users WHERE id = ?').get(userId)).toEqual({ digest_timezone: null });
    });

    describe('team alerts (ADR-0012)', () => {
      const HOOK = 'https://discord.com/api/webhooks/123456/secret-token';
      const SLACK = 'https://hooks.slack.com/services/T000/B0001/slacksecret';
      const stored = (kind = 'discord') =>
        (db.prepare('SELECT sealed FROM team_webhooks WHERE user_id = ? AND kind = ?').get(userId, kind) as { sealed: string } | undefined)?.sealed;
      const connect = (kind: string, url: string) => submit('/settings/webhook', { csrf: csrf(), kind, url });

      it('connecting Discord sends a test message first, then keeps it sealed and shows it masked in its own row', async () => {
        const res = await connect('discord', HOOK);

        expect(res.status).toBe(303);
        expect(res.headers.get('location')).toBe('/settings?alerts=connected&to=discord#alerts-discord');
        expect(chat).toHaveLength(1);
        expect(chat[0]!.body.content).toContain('Lastcall is connected');
        expect(stored()).toMatch(/^v1\./);
        expect(stored()).not.toContain('secret-token');
        expect(open(stored()!, config.tokenKey)).toBe(HOOK);
        const html = await (await home('/settings?alerts=connected&to=discord')).text();
        expect(html).toContain('Connected. Check the channel for the test message.');
        expect(html).toContain('Discord webhook …3456');
        expect(html).not.toContain('secret-token');
        // Slack is still offered beside it
        expect(html).toMatch(/name="kind" value="slack"[\s\S]*?Connect/);
      });

      it('the preview shows the same avatar the channel gets, in either theme, and Slack setup links the icon to upload', async () => {
        const html = await (await home('/settings')).text();
        const preview = html.slice(html.indexOf('class="alerts-preview"'));
        expect(preview).toMatch(/<span class="alerts-avatar"><img src="\/brand\/lastcall-avatar-1024\.png"/);
        expect(html).toMatch(/href="\/brand\/lastcall-avatar-1024\.png" download/);
      });

      it('Discord and Slack can both be connected, and each disconnects on its own', async () => {
        await connect('discord', HOOK);
        clock = new Date(clock.getTime() + 31_000);
        const slackSaved = await submit('/settings/webhook', { csrf: csrf(), kind: 'slack', url: SLACK });
        expect(slackSaved.headers.get('location')).toBe('/settings?alerts=connected&to=slack#alerts-slack');
        expect(stored('discord')).toBeDefined();
        expect(stored('slack')).toBeDefined();
        const html = await (await home('/settings')).text();
        expect(html).toContain('Discord webhook …3456');
        expect(html).toContain('Slack webhook …0001');

        await submit('/settings/webhook/remove', { csrf: csrf(), kind: 'slack' });
        expect(stored('slack')).toBeUndefined();
        expect(stored('discord')).toBeDefined();
      });

      it('a Slack address pasted under Discord is pointed to the Slack row, and nothing is sent', async () => {
        const res = await connect('discord', SLACK);
        expect(res.status).toBe(400);
        expect(await res.text()).toContain('That’s a Slack webhook URL. Paste it under Slack instead.');
        expect(chat).toEqual([]);
        expect(stored('slack')).toBeUndefined();
      });

      it('Send a test posts to that service’s webhook, and a webhook that can no longer be read still shows so it can be removed', async () => {
        await connect('discord', HOOK);
        clock = new Date(clock.getTime() + 31_000);
        const res = await submit('/settings/webhook/test', { csrf: csrf(), kind: 'discord' });
        expect(res.headers.get('location')).toBe('/settings?alerts=tested&to=discord#alerts-discord');
        expect(chat).toHaveLength(2);
        db.prepare("UPDATE team_webhooks SET sealed = 'v1.AAAAAAAAAAAAAAAA.AAAA.AAAAAAAAAAAAAAAAAAAAAA' WHERE user_id = ?").run(userId);
        const page = await home('/settings');
        expect(page.status).toBe(200);
        expect(await page.text()).toContain('Lastcall can’t read this webhook any more');
      });

      it('refuses anything but that service’s webhook, an empty field included, with no request sent', async () => {
        for (const url of ['https://evil.example/api/webhooks/1/x', '']) {
          const res = await connect('discord', url);
          expect(res.status).toBe(400);
          expect(await res.text()).toContain('Paste your Discord webhook URL. It starts with https://discord.com/api/webhooks/');
        }
        expect((await submit('/settings/webhook', { csrf: csrf(), kind: 'teams', url: HOOK })).status).toBe(400);
        expect(chat).toEqual([]);
        expect(stored()).toBeUndefined();
      });

      it("keeps nothing when the test message doesn't arrive", async () => {
        chatStatus = 404;
        const res = await connect('discord', HOOK);
        expect(res.status).toBe(400);
        expect(await res.text()).toContain('Discord didn’t take the test message');
        expect(stored()).toBeUndefined();
      });

      it('email can be turned off only with a chat webhook connected, and comes back on when the last one is disconnected', async () => {
        const off = () => (db.prepare('SELECT email_off FROM users WHERE id = ?').get(userId) as { email_off: number }).email_off;
        let html = await (await home('/settings')).text();
        expect(html).toMatch(/<input[^>]*name="off"[^>]*disabled/);
        expect(html).toContain('Connect Discord or Slack first');
        expect(html).toContain('still emails you if it loses access to Buffer');
        expect(html).not.toMatch(/<fieldset[^>]*class="email-when"[^>]*disabled/);

        const refused = await submit('/settings/email', { csrf: csrf(), digest: '0', off: '1' });
        expect(refused.status).toBe(400);
        expect(off()).toBe(0);

        await connect('discord', HOOK);
        await submit('/settings/email', { csrf: csrf(), digest: '1', timezone: 'Asia/Kathmandu' });
        // A disabled fieldset sends nothing: email off keeps the digest choice for when email comes back on
        const saved = await submit('/settings/email', { csrf: csrf(), off: '1' });
        expect(saved.headers.get('location')).toBe('/settings?saved=emails#emails');
        expect(off()).toBe(1);
        expect(db.prepare('SELECT digest_timezone FROM users WHERE id = ?').get(userId)).toEqual({ digest_timezone: 'Asia/Kathmandu' });
        html = await (await home('/settings')).text();
        expect(html).toMatch(/<input[^>]*name="off"[^>]*checked/);
        expect(html).not.toMatch(/<input[^>]*name="off"[^>]*disabled/);
        // Email off, the email choices show as off too
        expect(html).toMatch(/<fieldset[^>]*class="email-when"[^>]*disabled/);
        expect(html).toContain('Emails are off. Changes go to Discord or Slack instead.');

        await submit('/settings/webhook/remove', { csrf: csrf(), kind: 'discord' });
        expect(off()).toBe(0);
      });

      it('sends at most one test every 30 seconds, and Disconnect forgets it; CSRF is required', async () => {
        await connect('discord', HOOK);
        expect((await connect('discord', HOOK)).status).toBe(429);
        expect(chat).toHaveLength(1);
        expect((await submit('/settings/webhook/remove', { kind: 'discord' })).status).toBe(403);
        const removed = await submit('/settings/webhook/remove', { csrf: csrf(), kind: 'discord' });
        expect(removed.headers.get('location')).toBe('/settings?alerts=removed&to=discord#alerts-discord');
        expect(stored()).toBeUndefined();
      });
    });

    it('FR-G3 an unknown zone is refused, and CSRF is required', async () => {
      expect((await submit('/settings/email', { csrf: csrf(), digest: '1', timezone: 'Mars/Olympus' })).status).toBe(400);
      expect((await submit('/settings/email', { digest: '1', timezone: 'UTC' })).status).toBe(403);
      expect(db.prepare('SELECT digest_timezone FROM users WHERE id = ?').get(userId)).toEqual({ digest_timezone: null });
    });

    it('POST /settings without CSRF → 403', async () => {
      gateOpen = true;
      expect((await submit('/settings', { 'hold:sold out': '1' })).status).toBe(403);
      expect(count(db, 'rules')).toBe(0);
    });

    it('the timeline links to settings', async () => {
      expect(await (await home()).text()).toContain('href="/settings"');
    });
  });

  it('GET / syncs on open, then lists the synced posts by day with text badges and no script', async () => {
    const res = await home();

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(withoutUi(html)).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Sunday 1 November');
    expect(html).toContain('22:30');
    expect(html).toContain('Last few tees left');
    expect(html).toContain('>Not checked yet<');
    expect(html).toContain('>No link<');
    expect(html).toContain('href="/activity"');
    expect(buffer.requests.map((r) => r.operation)).toEqual(['Sync']);
  });

  it('a reload within 5 minutes adds 0 ledger rows', async () => {
    await home();
    const before = ledger();
    clock = new Date(clock.getTime() + 4 * 60_000);

    const res = await home();

    expect(res.status).toBe(200);
    expect(ledger()).toBe(before);
  });

  it('Hold on a Stale row → held notice and a draft in Buffer; Restore → restored at the original time', async () => {
    await home();
    seedStale();
    const page = await (await home()).text();
    expect(page).toContain('>Stale: sold out<');
    expect(page).toContain('action="/posts/post_stale/hold"');

    const held = await submit('/posts/post_stale/hold', { csrf: csrf() });

    expect(held.status).toBe(303);
    expect(held.headers.get('location')).toMatch(/^\/\?notice=held#live-post-[\w-]+$/);
    expect(mockPost('post_stale').status).toBe('draft');
    const after = await (await home('/?notice=held')).text();
    expect(after).toContain('<b>Held.</b> It’s in your Buffer drafts and won’t publish.');
    expect(after).toMatch(/>Held: sold out, was 1 Nov, 22:30</);
    const holdId = /action="\/holds\/(\d+)\/restore"/.exec(after)![1]!;

    const restored = await submit(`/holds/${holdId}/restore`, { csrf: csrf() });

    expect(restored.status).toBe(303);
    expect(restored.headers.get('location')).toMatch(/^\/\?notice=restored#live-post-[\w-]+$/);
    expect(mockPost('post_stale')).toMatchObject({ status: 'scheduled', dueAt: DUE });
  });

  it('remembers the view you picked: back on the Timeline from another page, the calendar stays the calendar', async () => {
    await home();
    const pick = await home('/?view=calendar');
    const remembered = pick.headers.getSetCookie().find((c) => c.startsWith('lc_view='))!;
    expect(remembered).toMatch(/^lc_view=calendar;.*Max-Age=31536000/);
    const opened = await app.request(`${BASE}/`, { headers: { cookie: `${cookie}; lc_view=calendar` } });
    expect(await opened.text()).toMatch(/href="\/\?view=calendar" aria-current="page"/);
    // Picking the list forgets it
    const list = await home('/?view=list');
    expect(list.headers.getSetCookie().find((c) => c.startsWith('lc_view='))).toMatch(/Max-Age=0/);
    expect(await list.text()).toMatch(/href="\/\?view=list" aria-current="page"/);
  });

  it('the live refresh and month swaps only read the view: one landing after you switched never switches you back', async () => {
    await home();
    for (const path of ['/?live=1&view=calendar', '/?live=1&view=calendar&month=2026-12', '/?live=1&view=list']) {
      const res = await home(path);
      expect(res.headers.getSetCookie().find((c) => c.startsWith('lc_view=')), path).toBeUndefined();
    }
  });

  it('an action taken on the calendar comes back to the calendar', async () => {
    await home();
    seedStale();
    const page = await (await home('/?view=calendar')).text();
    expect(page).toMatch(/action="\/posts\/post_stale\/hold"[\s\S]*?name="view" value="calendar"/);

    const held = await submit('/posts/post_stale/hold', { csrf: csrf(), view: 'calendar' });
    expect(held.headers.get('location')).toMatch(/^\/\?view=calendar&notice=held#live-post-[\w-]+$/);
    // Anything but the calendar is the list, as before
    const holdId = /action="\/holds\/(\d+)\/restore"/.exec(await (await home()).text())![1]!;
    const restored = await submit(`/holds/${holdId}/restore`, { csrf: csrf(), view: '//evil.example' });
    expect(restored.headers.get('location')).toMatch(/^\/\?notice=restored#/);
  });

  describe('disconnect and delete my data (FR-A5, P3-10)', () => {
    const holdStale = async () => {
      await home();
      seedStale();
      await submit('/posts/post_stale/hold', { csrf: csrf() });
      buffer.requests.length = 0;
    };

    it('the delete page lists held posts and offers to restore them first', async () => {
      await holdStale();

      const html = await (await home('/account/delete')).text();

      expect(html).toContain('Last few tees left');
      expect(html).toContain('name="restoreFirst" value="1"');
      expect(html).toContain('name="restoreFirst" value="0"');
      // The way in lives in Settings, under Account.
      expect(await (await home('/settings')).text()).toContain('href="/account/delete"');
    });

    it('no page carries an inline event handler, which the Content Security Policy would block', async () => {
      await holdStale();
      for (const path of ['/', '/?view=calendar', '/settings', '/try/real', '/activity', '/insights', '/account/delete']) {
        const html = withoutUi(await (await home(path)).text());
        expect(html, path).not.toMatch(/<[^>]+\son[a-z]+=/);
      }
      expect(await (await home('/settings')).text()).toContain('data-wait');
    });

    it('P3-10 restore first, then delete: the held post is back in the queue and every row is gone', async () => {
      await holdStale();

      const res = await submit('/account/delete', { csrf: csrf(), restoreFirst: '1' });

      expect(res.status).toBe(200);
      expect(await res.text()).toContain('Your Lastcall data is deleted');
      expect(buffer.requests.map((r) => r.operation)).toEqual(['ReadPosts', 'EditPosts']);
      expect(mockPost('post_stale')).toMatchObject({ status: 'scheduled', dueAt: DUE });
      expect(count(db, 'users')).toBe(0);
      expect(count(db, 'holds')).toBe(0);
    });

    it('a post held while the restore runs is still listed as left in Drafts', async () => {
      await holdStale();
      // An automatic hold that lands between the restore and the delete (deferred 3.29).
      buffer.onRequest((operation) => {
        if (operation !== 'EditPosts') return;
        db.prepare(
          `INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, state, held_at, updated_at)
           VALUES (?, 'post_plain', ?, ?, 'sold out', 'held', ?, ?)`,
        ).run(userId, ORG, channel.id, clock.toISOString(), clock.toISOString());
      });

      const html = await (await submit('/account/delete', { csrf: csrf(), restoreFirst: '1' })).text();

      expect(html).toContain('Thanks for coming');
      expect(html).not.toContain('Last few tees left');
    });

    it('delete my data deletes the sample posts in Buffer first', async () => {
      await home();
      await submit('/samples', { csrf: csrf(), channelId: channel.id, item: 'lastcall-tee', autoHold: '1' });

      const html = await (await submit('/account/delete', { csrf: csrf(), restoreFirst: '0' })).text();

      expect(buffer.state.posts.some((p) => p.text?.startsWith('Lastcall test post'))).toBe(false);
      expect(html).not.toContain('sample post');
      expect(count(db, 'users')).toBe(0);
    });

    it('if the samples could not be deleted, the page says they are still scheduled', async () => {
      await home();
      await submit('/samples', { csrf: csrf(), channelId: channel.id, item: 'lastcall-tee', autoHold: '1' });
      buffer.rateLimitNext(120);

      const html = await (await submit('/account/delete', { csrf: csrf(), restoreFirst: '0' })).text();

      expect(html).toContain('1 Lastcall sample post is still scheduled in Buffer');
      expect(count(db, 'users')).toBe(0);
    });

    it('a held sample is deleted, not restored first: restoring it would spend 2 requests on nothing', async () => {
      await holdStale();
      db.prepare("INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, 'post_stale', ?)").run(userId, clock.toISOString());

      await submit('/account/delete', { csrf: csrf(), restoreFirst: '1' });

      expect(buffer.requests.map((r) => r.operation)).toEqual(['DeletePosts']);
      expect(mockPost('post_stale')).toBeUndefined();
    });

    it('delete without restoring leaves the held post in Drafts and says so', async () => {
      await holdStale();

      const html = await (await submit('/account/delete', { csrf: csrf(), restoreFirst: '0' })).text();

      expect(buffer.requests).toEqual([]);
      expect(mockPost('post_stale').status).toBe('draft');
      expect(html).toContain('Last few tees left');
      expect(count(db, 'users')).toBe(0);
    });

    it('without CSRF → 403 and nothing deleted', async () => {
      await home();
      expect((await submit('/account/delete', { restoreFirst: '0' })).status).toBe(403);
      expect(count(db, 'users')).toBe(1);
    });

    it('after deletion the old session cookie is signed out', async () => {
      await home();
      await submit('/account/delete', { csrf: csrf(), restoreFirst: '0' });

      expect(await (await home()).text()).toContain('Sign in with Buffer');
    });
  });

  describe('email action links and ignore (P3-16)', () => {
    const anonymous = (path: string) => app.request(`${BASE}${path}`);

    it('P3-16 email link while signed out shows sign-in, not a form', async () => {
      const html = await (await anonymous('/confirm?action=hold&post=post_stale')).text();
      expect(html).toContain('href="/auth/login"');
      // The only forms are the theme switches.
      expect(html.match(/<form[^>]*action="[^"]*"/g)?.every((f) => f.includes('action="/theme"'))).toBe(true);
    });

    it('P3-16 email link while signed in shows a POST form with CSRF, and changes nothing', async () => {
      await home();
      const before = ledger();

      const hold = await (await home('/confirm?action=hold&post=post_stale')).text();
      expect(hold).toContain('moves this post to your Buffer drafts');
      expect(words(hold)).toContain('Hold this post');
      const ignore = await (await home(`/confirm?action=ignore&post=post_stale&link=${encodeURIComponent(matchKey(SHOP_URL))}`)).text();

      expect(hold).toMatch(/<form method="post" action="\/posts\/post_stale\/hold"[^>]*>/);
      expect(hold).toContain(`name="csrf" value="${csrf()}"`);
      expect(hold).toContain('Last few tees left');
      expect(ignore).toMatch(/<form method="post" action="\/posts\/post_stale\/ignore"[^>]*>/);
      expect(ignore).toContain(`name="matchKey" value="${matchKey(SHOP_URL)}"`);
      expect(ledger()).toBe(before);
      expect(count(db, 'holds')).toBe(0);
    });

    it('P3-16 the restore link confirms with a POST to the hold', async () => {
      await home();
      seedStale();
      await submit('/posts/post_stale/hold', { csrf: csrf() });
      const holdId = (db.prepare('SELECT id FROM holds').get() as { id: number }).id;

      const html = await (await home(`/confirm?action=restore&hold=${holdId}`)).text();

      expect(html).toMatch(new RegExp(`<form method="post" action="/holds/${holdId}/restore"[^>]*>`));
      expect(words(html)).toContain('Restore this post');
    });

    it("an unknown action, post, link or another user's hold on /confirm → 404", async () => {
      await home();
      expect((await home('/confirm?action=publish&post=post_stale')).status).toBe(404);
      expect((await home('/confirm?action=hold&post=nope')).status).toBe(404);
      expect((await home('/confirm?action=restore&hold=999')).status).toBe(404);
      expect((await home('/confirm?action=ignore&post=post_stale&link=https%3A%2F%2Fnope.example')).status).toBe(404);
    });

    it('P3-16 ignore removes the link from the post verdict and logs it, with 0 requests', async () => {
      await home();
      seedStale();
      const before = ledger();

      const res = await submit('/posts/post_stale/ignore', { csrf: csrf(), matchKey: matchKey(SHOP_URL) });

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toMatch(/^\/\?notice=ignored#live-post-[\w-]+$/);
      const page = await (await home('/?notice=ignored')).text();
      expect(page).toContain('<b>Link ignored.</b>');
      expect(page).not.toContain('>Stale: sold out<');
      expect(page).toContain('>Ignored<');
      expect(ledger()).toBe(before);
      expect(db.prepare("SELECT message FROM activity_log WHERE kind = 'link_ignored'").get()).toEqual({ message: 'Ignored a link: shop.example.com' });
    });

    it('P3-16 the drawer offers Ignore for each link it still counts', async () => {
      await home();
      seedStale();
      const page = await (await home()).text();
      expect(page).toMatch(/<form method="post" action="\/posts\/post_stale\/ignore">/);
    });

    it('watching an ignored link counts it again, with 0 requests', async () => {
      await home();
      seedStale();
      await submit('/posts/post_stale/ignore', { csrf: csrf(), matchKey: matchKey(SHOP_URL) });
      const before = ledger();

      const res = await submit('/posts/post_stale/watch', { csrf: csrf(), matchKey: matchKey(SHOP_URL) });

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toMatch(/^\/\?notice=watching#live-post-[\w-]+$/);
      const page = await (await home('/?notice=watching')).text();
      expect(page).toContain('<b>Watching this link again.</b>');
      expect(page).toContain('>Stale: sold out<');
      expect(ledger()).toBe(before);
      expect(db.prepare('SELECT ignored FROM post_links').get()).toEqual({ ignored: 0 });
    });

    it('activity can ignore a watched link and watch it again, with 0 requests', async () => {
      await home();
      seedStale();
      const before = ledger();
      expect(await (await home('/activity')).text()).toContain('action="/links/ignore"');

      const ignored = await submit('/links/ignore', { csrf: csrf(), matchKey: matchKey(SHOP_URL) });
      expect(ignored.status).toBe(303);
      expect(ignored.headers.get('location')).toBe('/activity?notice=ignored');
      const page = await (await home('/activity?notice=ignored')).text();
      expect(page).toContain('<b>Link ignored.</b>');
      expect(page).toContain('action="/links/watch"');
      expect(db.prepare('SELECT ignored FROM post_links').get()).toEqual({ ignored: 1 });

      const watching = await submit('/links/watch', { csrf: csrf(), matchKey: matchKey(SHOP_URL) });
      expect(watching.headers.get('location')).toBe('/activity?notice=watching');
      expect(db.prepare('SELECT ignored FROM post_links').get()).toEqual({ ignored: 0 });
      expect(ledger()).toBe(before);
    });

    it('ignoring a link from activity without CSRF → 403; an unknown link → 404', async () => {
      await home();
      seedStale();
      expect((await submit('/links/ignore', { matchKey: matchKey(SHOP_URL) })).status).toBe(403);
      expect((await submit('/links/ignore', { csrf: csrf(), matchKey: 'https://nope.example' })).status).toBe(404);
    });

    it('watch without CSRF → 403; an unknown link → 404', async () => {
      await home();
      seedStale();
      expect((await submit('/posts/post_stale/watch', { matchKey: matchKey(SHOP_URL) })).status).toBe(403);
      expect((await submit('/posts/post_stale/watch', { csrf: csrf(), matchKey: 'https://nope.example' })).status).toBe(404);
    });

    it('ignore without CSRF → 403; an unknown link → 404', async () => {
      await home();
      expect((await submit('/posts/post_stale/ignore', { matchKey: matchKey(SHOP_URL) })).status).toBe(403);
      expect((await submit('/posts/post_stale/ignore', { csrf: csrf(), matchKey: 'https://nope.example' })).status).toBe(404);
    });

    it('P3-11 a tagless hold says so on the timeline', async () => {
      await home();
      seedStale();
      buffer.failNext('createTag', 'UnauthorizedError', 'Only organization admins can create tags');
      await submit('/posts/post_stale/hold', { csrf: csrf() });

      const page = await (await home()).text();

      expect(page).toMatch(/Held without a tag: Buffer didn(&#39;|'|’)t let Lastcall add one\./);
    });
  });

  it('Restore when the original time has passed and the channel has no slot → cant_restore, 0 edits', async () => {
    await home();
    seedStale();
    await submit('/posts/post_stale/hold', { csrf: csrf() });
    const holdId = (db.prepare('SELECT id FROM holds').get() as { id: number }).id;
    clock = new Date('2026-11-02T03:25:00Z');
    const before = ledger();

    const res = await submit(`/holds/${holdId}/restore`, { csrf: csrf() });

    expect(res.headers.get('location')).toMatch(/^\/\?notice=cant_restore#live-post-[\w-]+$/);
    // One re-read (FR-F7), no edit.
    expect(ledger()).toBe(before + 1);
    expect(mockPost('post_stale').status).toBe('draft');
  });

  it.each<{ name: string; form: Record<string, string> }>([
    { name: 'missing', form: {} },
    { name: 'wrong', form: { csrf: 'not-the-token' } },
  ])('$name CSRF → 403 and 0 requests', async ({ form }) => {
    await home();
    seedStale();
    const before = ledger();

    expect((await submit('/posts/post_stale/hold', form)).status).toBe(403);
    expect((await submit('/holds/1/restore', form)).status).toBe(403);
    // A forged swap would rewrite a post's words; a forged webhook would send alerts to someone else's channel
    expect((await submit('/holds/1/swap', { ...form, oldUrl: SHOP_URL, newUrl: 'https://example.com/new' })).status).toBe(403);
    expect((await submit('/settings/webhook', { ...form, kind: 'discord', url: 'https://discord.com/api/webhooks/123456/forged' })).status).toBe(403);
    expect((await submit('/settings/webhook/test', { ...form, kind: 'discord' })).status).toBe(403);
    expect(ledger()).toBe(before);
    expect(mockPost('post_stale').status).toBe('scheduled');
  });

  it('no session → 403', async () => {
    const res = await app.request(`${BASE}/posts/post_stale/hold`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ csrf: csrf() }).toString(),
    });

    expect(res.status).toBe(403);
  });

  it('an unknown post or hold → 404 and 0 requests', async () => {
    await home();
    const before = ledger();

    expect((await submit('/posts/nope/hold', { csrf: csrf() })).status).toBe(404);
    expect((await submit('/holds/999/restore', { csrf: csrf() })).status).toBe(404);
    expect(ledger()).toBe(before);
  });

  it('Hold on a post that is not Stale → "Only Stale posts can be held." and 0 requests', async () => {
    await home();
    const before = ledger();

    const res = await submit('/posts/post_plain/hold', { csrf: csrf() });

    expect(res.headers.get('location')).toMatch(/^\/\?notice=not_stale#live-post-[\w-]+$/);
    expect(await (await home('/?notice=not_stale')).text()).toContain('<b>Nothing to hold.</b> Only Stale posts can be held');
    expect(ledger()).toBe(before);
  });

  it("a second Hold → already held; a second Restore → isn't held any more", async () => {
    await home();
    seedStale();
    await submit('/posts/post_stale/hold', { csrf: csrf() });
    const again = await submit('/posts/post_stale/hold', { csrf: csrf() });
    expect(again.headers.get('location')).toMatch(/^\/\?notice=already_held#live-post-[\w-]+$/);
    expect(await (await home('/?notice=already_held')).text()).toContain('<b>Already held.</b>');

    const holdId = (db.prepare('SELECT id FROM holds').get() as { id: number }).id;
    await submit(`/holds/${holdId}/restore`, { csrf: csrf() });
    const twice = await submit(`/holds/${holdId}/restore`, { csrf: csrf() });

    expect(twice.headers.get('location')).toMatch(/^\/\?notice=not_held#live-post-[\w-]+$/);
    expect(await (await home('/?notice=not_held')).text()).toContain('<b>Not held any more.</b>');
  });

  it('GET /activity?show=all lists the whole activity log, newest first; plain /activity leaves routine syncs out', async () => {
    await home();

    const res = await home('/activity?show=all');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html.indexOf('Sync finished')).toBeGreaterThan(-1);
    expect(html.indexOf('Sync finished')).toBeLessThan(html.indexOf('Sync started'));
    expect(await (await home('/activity')).text()).not.toContain('Sync finished');
  });

  it('GET /activity signed out → signed-out page', async () => {
    const html = await (await app.request(`${BASE}/activity`)).text();

    expect(html).toContain('Sign in with Buffer');
    expect(html).not.toContain('Sync started');
  });
});

/** The `lc_session` cookie header the app would have set for this user at epoch 0. */
async function sessionCookie(userId: number): Promise<string> {
  const signer = new Hono().get('/', async (c) => {
    await setSignedCookie(c, 'lc_session', `${userId}.0`, config.sessionSecret);
    return c.text('');
  });
  return (await signer.request('/')).headers.getSetCookie()[0]!.split(';')[0]!;
}

describe('about and policies', () => {
  it('serves About, Terms, Cookies and AI transparency, linked from the footer; the cookie list matches the cookies the app sets', async () => {
    const app = createApp({ config } as AppDeps);
    for (const [path, heading] of [['/about', 'About Lastcall'], ['/terms', 'Terms of use'], ['/cookies', 'Cookies'], ['/ai-transparency', 'AI transparency']]) {
      const res = await app.request(path!);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(`<h1>${heading}</h1>`);
    }
    const footer = await (await app.request('/privacy')).text();
    for (const path of ['/about', '/terms', '/cookies', '/ai-transparency']) expect(footer).toContain(`href="${path}"`);
    const cookies = await (await app.request('/cookies')).text();
    for (const name of ['lc_session', 'lc_oauth', 'lc_theme', 'lc_rail', 'lc_view']) expect(cookies).toContain(`<code>${name}</code>`);
    const source = readFileSync(new URL('./app.tsx', import.meta.url), 'utf8') + readFileSync(new URL('./pages.tsx', import.meta.url), 'utf8');
    const named = [...source.matchAll(/COOKIE = '(lc_[a-z]+)'/g)].map((m) => m[1]);
    for (const name of named) expect(cookies).toContain(`<code>${name}</code>`);
  });
});

describe('docs', () => {
  it('/docs opens the first page; each page lists every page and links the next; an unknown page is a 404', async () => {
    const app = createApp({ config } as AppDeps);
    expect((await app.request('/docs')).headers.get('location')).toBe('/docs/getting-started');
    const page = await app.request('/docs/team-alerts');
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain('<h1>Team alerts</h1>');
    expect(html).toContain('href="/docs/team-alerts" aria-current="page"');
    expect(html).toContain('href="/docs/coverage"');
    expect((await app.request('/docs/nope')).status).toBe(404);
    expect(await (await app.request('/privacy')).text()).toContain('href="/docs/getting-started"');
  });

  it('/docs/site-owners tells a site owner what Lastcall reads, last in the list, with a prompt to copy', async () => {
    const app = createApp({ config } as AppDeps);
    const html = await (await app.request('/docs/site-owners')).text();

    expect(html).toContain('<h1>Make your site checkable</h1>');
    // The field names the parsers read (src/core/parse/jsonld.ts, http.ts)
    for (const name of ['availability', 'eventStatus', 'EventCancelled', 'validThrough', 'OutOfStock', '410', checkerUserAgent(config.appBaseUrl)]) expect(html).toContain(name);
    // The prompt sits in a read-only field a button copies, so it works by hand without script too
    expect(html).toMatch(/<textarea[^>]*id="owner-prompt"[^>]*readonly/);
    expect(html).toContain('data-copy="owner-prompt"');
    expect(html).toContain(`mailto:${CONTACT_EMAIL}`);
    const nav = html.slice(html.indexOf('docs-nav'), html.indexOf('</nav>', html.indexOf('docs-nav')));
    expect(nav.trim().endsWith('</a></li></ul>')).toBe(true);
    expect(nav.lastIndexOf('/docs/site-owners')).toBeGreaterThan(nav.lastIndexOf('/docs/safety'));
  });
});

describe('theme', () => {
  it('is dark by default; picking light is kept in a cookie and stamped on every page, and picking dark clears it', async () => {
    const app = createApp({ config } as AppDeps);

    const pick = await app.request('/theme', { method: 'POST', body: new URLSearchParams({ theme: 'light', back: '/privacy' }) });
    expect(pick.status).toBe(303);
    expect(pick.headers.get('location')).toBe('/privacy');
    const cookie = pick.headers.getSetCookie()[0]!.split(';')[0]!;
    expect(cookie).toBe('lc_theme=light');

    expect(await (await app.request('/privacy', { headers: { cookie } })).text()).toContain('<html lang="en" data-theme="light">');
    expect(await (await app.request('/privacy')).text()).toContain('<html lang="en">');

    const dark = await app.request('/theme', { method: 'POST', body: new URLSearchParams({ theme: 'dark' }) });
    expect(dark.headers.getSetCookie()[0]).toMatch(/^lc_theme=;.*Max-Age=0/);
  });

  it('without script, sends you back to the very page you were on, query and all', async () => {
    const app = createApp({ config } as AppDeps);
    const from = (referer: string, back = '/') =>
      app.request('/theme', { method: 'POST', headers: { host: 'localhost', referer }, body: new URLSearchParams({ theme: 'light', back }) });
    expect((await from('https://localhost/?view=calendar')).headers.get('location')).toBe('/?view=calendar');
    expect((await from('https://localhost/activity?show=all', '/activity')).headers.get('location')).toBe('/activity?show=all');
    // Another site's page is never a way back
    expect((await from('https://evil.example/x', '/privacy')).headers.get('location')).toBe('/privacy');
    const rail = await app.request('/rail', { method: 'POST', headers: { host: 'localhost', referer: 'https://localhost/?view=calendar' }, body: new URLSearchParams({ back: '/' }) });
    expect(rail.headers.get('location')).toBe('/?view=calendar');
  });

  it('only sends you back within Lastcall', async () => {
    const app = createApp({ config } as AppDeps);
    // Browsers drop tabs and newlines from a URL, so "/\t/evil.example" would land on //evil.example.
    for (const back of ['//evil.example', 'https://evil.example', String.raw`/\evil.example`, '/\t/evil.example', '/\r\n/evil.example', '/ /evil.example']) {
      const res = await app.request('/theme', { method: 'POST', body: new URLSearchParams({ theme: 'light', back }) });
      expect(res.headers.get('location')).toBe('/');
    }
  });

  it('serves the icon sprite with a long cache', async () => {
    const res = await createApp({ config } as AppDeps).request('/icons.svg');
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(await res.text()).toContain('<symbol id="check-circle"');
  });
});
