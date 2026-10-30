import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { open } from '../auth/seal';
import { challengeFor } from '../auth/pkce';
import { createTokenOwner } from '../auth/tokenOwner';
import { createMockTokenServer, MOCK_ACCESS_PREFIX, MOCK_REFRESH_PREFIX } from '../../test/support/mockTokenServer';
import { createApp, type AppDeps } from './app';

describe('GET /health', () => {
  it('returns 200 and { ok: true }', async () => {
    const app = createApp({ config } as AppDeps);

    const res = await app.request('/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

const accountFixture = readFileSync(new URL('../../test/fixtures/buffer/account.json', import.meta.url), 'utf8');
const channelsFixture = readFileSync(new URL('../../test/fixtures/buffer/channels.json', import.meta.url), 'utf8');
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
};
const now = new Date('2026-10-29T12:00:00Z');
const BASE = 'https://localhost:3443';

/** Full app deps around one fetch: the token owner and the gateway share it, as in server.ts. */
function appDeps(db: Database, fetch: typeof globalThis.fetch, clock: () => Date): AppDeps {
  const sleep = async () => {};
  const tokens = createTokenOwner({ db, fetch, now: clock, tokenKey: config.tokenKey, config, sleep, ownerId: 'test-owner' });
  return { config, db, fetch, now: clock, tokens, sleep, fetchPage: async () => ({ ok: false, error: 'network' }) };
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

describe('OAuth sign-in and pages', () => {
  let db: Database;
  let accountStatus: number;
  let channelsStatus: number;
  let syncStatus: number;
  let accountBody: string;
  let channelsBody: string;
  let bufferCalls: number;
  let clock: Date;
  let tokenServer: ReturnType<typeof createMockTokenServer>;
  let app: ReturnType<typeof createApp>;
  let issuedCodes: string[];
  let consoleLines: string[];

  beforeEach(() => {
    db = openDb(':memory:');
    accountStatus = 200;
    channelsStatus = 200;
    syncStatus = 200;
    accountBody = accountFixture;
    channelsBody = channelsFixture;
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
        : query.startsWith('query Channels')
          ? [channelsStatus, channelsBody]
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

  describe('GET /', () => {
    it('signed out → sign-in link and no Buffer request', async () => {
      await expectSignedOut(await home());
      expect(bufferCalls).toBe(0);
      expect(count(db, 'buffer_requests')).toBe(0);
    });

    it('signed in → email, organizations and channels in exactly 2 requests', async () => {
      const jar = await signIn();
      const before = count(db, 'buffer_requests');
      const callsBefore = bufferCalls;

      const res = await home(jar.header());

      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('user@example.com');
      expect(html).toContain('Fake Org One');
      expect(html).toContain('Fake Org Two');
      expect(html).toContain('fake.bsky.social · bluesky');
      expect(html).toContain('fake-two.bsky.social · bluesky');
      expect(html).toMatch(/fake@mastodon\.example · mastodon[^<]*disconnected/);
      expect(html).not.toMatch(/fake\.bsky\.social · bluesky[^<]*disconnected/);
      expect(count(db, 'buffer_requests') - before).toBe(2);
      expect(bufferCalls - callsBefore).toBe(2);
      // Sign-in (account read and a Sync per organization), then this page's two reads.
      expect(db.prepare('SELECT status FROM buffer_requests ORDER BY id').all()).toEqual(Array(5).fill({ status: 200 }));
    });

    it('two loads within 5 minutes → 2 Buffer requests in total', async () => {
      const jar = await signIn();
      const callsBefore = bufferCalls;

      const first = await home(jar.header());
      clock = new Date(now.getTime() + 4 * 60_000);
      const second = await home(jar.header());

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(await second.text()).toContain('Fake Org Two');
      expect(bufferCalls - callsBefore).toBe(2);
    });

    it('a load after 5 minutes fetches again → 4 Buffer requests in total', async () => {
      const jar = await signIn();
      const callsBefore = bufferCalls;

      await home(jar.header());
      clock = new Date(now.getTime() + 5 * 60_000 + 1);
      const res = await home(jar.header());

      expect(res.status).toBe(200);
      expect(bufferCalls - callsBefore).toBe(4);
    });

    it('the cache does not hide a lost grant', async () => {
      const jar = await signIn();
      expect((await home(jar.header())).status).toBe(200);
      const callsBefore = bufferCalls;
      db.prepare("UPDATE grants SET status = 'needs_reconnect'").run(); // cache still fresh

      const res = await home(jar.header());

      expect(await res.text()).toMatch(/<a href="\/auth\/login">Sign in again<\/a>/);
      expect(bufferCalls).toBe(callsBefore);
    });

    it('does not cache an error', async () => {
      const jar = await signIn();
      channelsStatus = 500;
      expect((await home(jar.header())).status).toBe(502);
      channelsStatus = 200;
      const callsBefore = bufferCalls;

      const res = await home(jar.header());

      expect(res.status).toBe(200);
      expect(bufferCalls - callsBefore).toBe(2);
    });

    it('escapes channel names from Buffer', async () => {
      const jar = await signIn();
      const data = JSON.parse(channelsFixture) as { data: { o0: { name: string }[] } };
      data.data.o0[0]!.name = '<script>alert(1)</script>';
      channelsBody = JSON.stringify(data);

      const html = await (await home(jar.header())).text();

      expect(html).toContain('&lt;script&gt;');
      expect(html).not.toContain('<script>alert');
    });

    it('zero organizations → "No organizations" and only the account request', async () => {
      const jar = await signIn();
      accountBody = JSON.stringify({ data: { account: { id: 'acct_fake_0001', email: 'user@example.com', organizations: [] } } });
      const before = count(db, 'buffer_requests');

      const res = await home(jar.header());

      expect(res.status).toBe(200);
      expect(await res.text()).toContain('No organizations');
      expect(count(db, 'buffer_requests') - before).toBe(1);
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
      expect(html).toContain('Your Buffer session expired.');
      expect(html).toMatch(/<a href="\/auth\/login">Sign in again<\/a>/);
      expect(count(db, 'buffer_requests')).toBe(before);
      expect(bufferCalls).toBe(callsBefore);
    });

    it('Buffer error → 502, logged by name and status only', async () => {
      const jar = await signIn();
      channelsStatus = 500;

      const res = await home(jar.header());

      expect(res.status).toBe(502);
      expect(await res.text()).toMatch(/Couldn(&#39;|')t reach Buffer, try again in a minute/);
      expect(consoleLines).toContain('Account page failed: BufferError HTTP 500');
      expect(consoleLines.join('\n')).not.toContain('Buffer API returned');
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
  });

  it('/about-checker → 200 and names Lastcall and Retry-After', async () => {
    const res = await app.request('/about-checker');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Lastcall');
    expect(html).toContain('Retry-After');
  });
});
