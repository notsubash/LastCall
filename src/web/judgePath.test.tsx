import type { Database } from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Config } from '../config';
import { open } from '../auth/seal';
import { challengeFor } from '../auth/pkce';
import { createTokenOwner } from '../auth/tokenOwner';
import { openDb } from '../db/db';
import type { FetchResult } from '../fetcher/fetcher';
import { createMockBuffer, type MockChannel } from '../../test/support/mockBuffer';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { createApp } from './app';
import { copyCode } from '../demo/toggles';
import { csrfToken } from './session';

// FR-I3, P4-03: the whole judge path on a fresh account with one channel, from sign-in to "Delete sample posts", in
// exactly 8 Buffer requests. The demo shop is the app's own, answered in process.

const config = {
  clientId: 'client-test-id',
  clientSecret: 'client-secret-test',
  redirectUri: 'https://lastcall.example.com/auth/callback',
  appBaseUrl: 'https://lastcall.example.com',
  sessionSecret: 'session-secret-for-tests-0123456789abcdef',
  tokenKey: Buffer.alloc(32, 7),
  shopHost: 'shop.example.com',
} as Config;
const BASE = config.appBaseUrl;
const ORG = 'org_fake_0001';
const channel: MockChannel = { id: 'chan_fake_0001', orgId: ORG, name: 'judge.bsky.social', service: 'bluesky', timezone: 'UTC', isDisconnected: false };

describe('the judge path (P4-03)', () => {
  let db: Database;
  let buffer: ReturnType<typeof createMockBuffer>;
  let tokens: ReturnType<typeof createMockTokenServer>;
  let app: ReturnType<typeof createApp>;
  let demoChecks: Promise<void>[];
  const clock = new Date('2026-11-07T12:00:00Z');

  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  /** The demo shop, answered by the app on its own host, as the polite fetcher would see it. */
  const fetchPage = async (url: string): Promise<FetchResult> => {
    const res = await app.request(url, { headers: { host: config.shopHost } });
    return { ok: true, status: res.status, url, finalUrl: url, redirects: [], contentType: res.headers.get('content-type') ?? '', body: await res.text() };
  };

  beforeEach(() => {
    db = openDb(':memory:');
    tokens = createMockTokenServer();
    buffer = createMockBuffer(tokens);
    buffer.state.organizations = [{ id: ORG, name: 'Judge Org' }];
    buffer.state.channels = [{ ...channel }];
    demoChecks = [];
    const sleep = async () => {};
    const owner = createTokenOwner({ db, fetch: buffer.fetch, now: () => clock, tokenKey: config.tokenKey, config, sleep, ownerId: 'test' });
    app = createApp({
      config,
      db,
      fetch: buffer.fetch,
      now: () => clock,
      tokens: owner,
      sleep,
      fetchPage,
      autoHoldAllowed: () => true,
      onDemoChecked: (job) => void demoChecks.push(job),
    });
  });
  afterEach(() => db.close());

  it('sign in, sample, sold out → Held, back in stock, Restore now, delete: 8 Buffer requests', async () => {
    const cost: Record<string, number> = {};
    let mark = 0;
    const step = (name: string) => {
      cost[name] = ledger() - mark;
      mark = ledger();
    };

    // 1–2. Sign in: the account read, then channels and the first sync in one document.
    const login = await app.request(`${BASE}/auth/login`);
    const oauthCookie = login.headers.getSetCookie().find((l) => l.startsWith('lc_oauth='))!.split(';')[0]!;
    const { state, verifier } = JSON.parse(open(decodeURIComponent(oauthCookie.slice('lc_oauth='.length)), config.tokenKey)) as { state: string; verifier: string };
    const code = tokens.issueCode(challengeFor(verifier));
    const callback = await app.request(`${BASE}/auth/callback?${new URLSearchParams({ code, state })}`, { headers: { cookie: oauthCookie } });
    expect(callback.status).toBe(302);
    const cookie = callback.headers.getSetCookie().find((l) => l.startsWith('lc_session='))!.split(';')[0]!;
    const userId = (db.prepare('SELECT id FROM users').get() as { id: number }).id;
    const csrf = csrfToken(config.sessionSecret, userId, 0);
    const get = (path: string) => app.request(`${BASE}${path}`, { headers: { cookie } });
    const post = (path: string, form: Record<string, string>) =>
      app.request(`${BASE}${path}`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ csrf, ...form }).toString(),
      });
    // The sample links this user's own copy of the tee; the shared tee is anyone's
    const copy = `lastcall-tee~${copyCode(config.sessionSecret, userId)}`;
    const toggle = async (state: string, item = copy) => {
      const res = await app.request(`http://${config.shopHost}/demo/toggle/${item}`, {
        method: 'POST',
        headers: { host: config.shopHost, 'content-type': 'application/x-www-form-urlencoded' },
        body: `state=${state}`,
      });
      expect(res.status).toBe(303);
      await Promise.all(demoChecks);
    };
    const home = await (await get('/')).text();
    expect(home).toContain('Your queue has no upcoming posts');
    expect(home).toContain('href="/try"');
    step('sign in');

    // 3. The sample post and its held tag.
    expect((await post('/samples', { channelId: channel.id, item: 'lastcall-tee', autoHold: '1' })).status).toBe(303);
    step('sample');
    const sample = buffer.state.posts[0]!;
    const { text, dueAt } = sample;
    expect(text).toContain(`https://${config.shopHost}/products/${copy}`);

    // Another visitor marks the shared tee sold out: this user's sample isn't touched, and nothing is sent to Buffer
    const beforeShared = ledger();
    await toggle('sold_out', 'lastcall-tee');
    expect(sample.status).toBe('scheduled');
    expect(ledger()).toBe(beforeShared);

    // 4. Sold out → the toggle's check → held at once.
    await toggle('sold_out');
    expect(sample.status).toBe('draft');
    expect(await (await get('/?live=1')).text()).toContain('Held: sold out');
    step('hold');

    // 5. Back in stock: no automatic restore yet (§8.4 needs two checks 5 minutes apart).
    await toggle('in_stock');
    expect(sample.status).toBe('draft');
    step('back in stock');

    // 6. Restore now (D11).
    const holdId = (db.prepare("SELECT id FROM holds WHERE state = 'held'").get() as { id: number }).id;
    expect((await post(`/holds/${holdId}/restore`, {})).status).toBe(303);
    expect(sample).toMatchObject({ status: 'scheduled', dueAt, text });
    step('restore');

    // 7. Delete sample posts.
    expect((await post('/samples/delete', {})).status).toBe(303);
    expect(buffer.state.posts).toEqual([]);
    step('delete');

    expect(cost).toEqual({ 'sign in': 2, sample: 1, hold: 2, 'back in stock': 0, restore: 2, delete: 1 });
    expect(ledger()).toBe(8);
    expect(JSON.stringify(buffer.requests)).not.toMatch(/shareNow|shareNext/);
  });
});
