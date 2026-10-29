import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { open } from '../auth/seal';
import { challengeFor } from '../auth/pkce';
import { createMockTokenServer, MOCK_ACCESS_PREFIX, MOCK_REFRESH_PREFIX } from '../../test/support/mockTokenServer';
import { createApp, type AppDeps } from './app';

describe('GET /health', () => {
  it('returns 200 and { ok: true }', async () => {
    const app = createApp({} as AppDeps);

    const res = await app.request('/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

const accountFixture = readFileSync(new URL('../../test/fixtures/buffer/account.json', import.meta.url), 'utf8');

const config: Config = {
  clientId: 'client-test-id',
  clientSecret: 'client-secret-SHOULD-NEVER-LEAK',
  redirectUri: 'https://localhost:3443/auth/callback',
  appBaseUrl: 'https://localhost:3443',
  port: 3443,
  sessionSecret: 'session-secret-for-tests-0123456789abcdef',
  tokenKey: Buffer.alloc(32, 7),
  databasePath: ':memory:',
};
const now = new Date('2026-10-29T12:00:00Z');
const BASE = 'https://localhost:3443';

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

describe('OAuth sign-in', () => {
  let db: Database;
  let accountStatus: number;
  let tokenServer: ReturnType<typeof createMockTokenServer>;
  let app: ReturnType<typeof createApp>;
  let issuedCodes: string[];
  let consoleLines: string[];

  beforeEach(() => {
    db = openDb(':memory:');
    accountStatus = 200;
    issuedCodes = [];
    consoleLines = [];
    for (const method of ['log', 'warn', 'error', 'info', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        consoleLines.push(args.map((a) => (a instanceof Error ? `${a.name}: ${a.message} ${a.stack}` : String(a))).join(' '));
      });
    }
    const bufferFake = (async (input: string | URL | Request) => {
      if (String(input) !== 'https://api.buffer.com') throw new Error(`unexpected ${String(input)}`);
      return accountStatus === 200
        ? new Response(accountFixture, { status: 200, headers: { 'content-type': 'application/json' } })
        : new Response('{"errors":[{"message":"boom"}]}', { status: accountStatus });
    }) as typeof fetch;
    tokenServer = createMockTokenServer(bufferFake);
    app = createApp({ config, db, fetch: tokenServer.fetch, now: () => now });
  });

  afterEach(() => {
    // No secrets in output, on every path.
    for (const line of consoleLines) {
      expect(line).not.toContain(config.clientSecret);
      expect(line).not.toContain(MOCK_ACCESS_PREFIX);
      expect(line).not.toContain(MOCK_REFRESH_PREFIX);
      for (const code of issuedCodes) expect(line).not.toContain(code);
    }
    vi.restoreAllMocks();
    db.close();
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
    expect(await res.text()).toContain('Sign-in cancelled');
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

    expect(db.prepare('SELECT purpose, status FROM buffer_requests').all()).toEqual([{ purpose: 'sign-in', status: 200 }]);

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
  });
});
