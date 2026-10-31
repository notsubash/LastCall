import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import { setSignedCookie } from 'hono/cookie';
import type { Config } from '../config';
import { createShopApp } from '../demo/shop';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { openDb } from '../db/db';
import type { FetchResult } from '../fetcher/fetcher';
import { createApp, type AppDeps } from './app';
import { csrfToken } from './session';

const SECRET = 'session-secret-for-tests-0123456789abcdef';
const BASE = 'https://lastcall.example.com';
const NOW = new Date('2026-10-30T12:00:00Z');
const LATER = '2026-10-31T00:00:00.000Z';
const SHOP_LINK = 'https://shop.example.com/products/lastcall-tee';
const OTHER_LINK = 'https://other.example.org/products/mug';

const baseConfig = {
  appBaseUrl: BASE,
  sessionSecret: SECRET,
  tokenKey: Buffer.alloc(32, 7),
  shopHost: 'shop.example.com',
  operatorAccountId: 'acct-operator',
} as Config;

/** A user with an attached grant; returns the user ID. */
function addUser(db: Database, accountId: string): number {
  const grantId = insertPendingGrant(db, { access_token: 'a', refresh_token: 'r', expires_in: 3600 }, baseConfig.tokenKey, NOW);
  return attachGrant(db, grantId, { id: accountId, email: `${accountId}@example.com` }, NOW);
}

/** The `lc_session` cookie header the app would have set for this user at epoch 0. */
async function sessionCookie(userId: number): Promise<string> {
  const signer = new Hono().get('/', async (c) => {
    await setSignedCookie(c, 'lc_session', `${userId}.0`, SECRET);
    return c.text('');
  });
  const line = (await signer.request('/')).headers.getSetCookie()[0]!;
  return line.split(';')[0]!;
}

/** A queued post carrying both links, so both are due for a check. */
function addLinks(db: Database, userId: number) {
  db.prepare(
    `INSERT INTO posts (user_id, id, org_id, channel_id, status, text_excerpt, text_hash, updated_at)
     VALUES (?, 'p1', 'o1', 'c1', 'scheduled', 'tee', 'h', ?)`,
  ).run(userId, NOW.toISOString());
  for (const url of [SHOP_LINK, OTHER_LINK]) {
    db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify-feed', ?)").run(
      url,
      url,
      LATER,
    );
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, 'p1', ?, 'text')").run(userId, url);
  }
}

const nextCheckAt = (db: Database, matchKey: string) =>
  (db.prepare('SELECT next_check_at AS t FROM links WHERE match_key = ?').get(matchKey) as { t: string }).t;
const demoState = (db: Database) =>
  (db.prepare("SELECT state FROM demo_items WHERE id = 'lastcall-tee'").get() as { state: string }).state;

describe('operator controls', () => {
  let db: Database;
  let operatorId: number;
  let otherId: number;
  let fetched: string[];

  beforeEach(() => {
    db = openDb(':memory:');
    operatorId = addUser(db, 'acct-operator');
    otherId = addUser(db, 'acct-someone-else');
    addLinks(db, operatorId);
    fetched = [];
  });

  function app(config: Config = baseConfig) {
    const shop = createShopApp({ db, now: () => NOW });
    const fetchPage = async (url: string): Promise<FetchResult> => {
      fetched.push(url);
      if (new URL(url).host !== 'shop.example.com') return { ok: false, error: 'network', redirects: [] };
      const res = await shop.request(new URL(url).pathname);
      return { ok: true, status: res.status, url, finalUrl: url, redirects: [], contentType: res.headers.get('content-type') ?? '', body: await res.text() };
    };
    return createApp({ config, db, now: () => NOW, fetchPage } as AppDeps);
  }

  const get = async (cookie?: string, config?: Config) =>
    app(config).request(`${BASE}/operator`, cookie ? { headers: { cookie } } : {});
  const post = async (path: string, form: Record<string, string>, cookie?: string) =>
    app().request(`${BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
      body: new URLSearchParams(form).toString(),
    });

  describe('GET /operator', () => {
    it('the operator sees the demo item state, the toggle and Check now, each with a CSRF token', async () => {
      const res = await get(await sessionCookie(operatorId));

      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('lastcall-tee');
      expect(html).toContain('In stock');
      expect(html).toContain('action="/operator/demo/lastcall-tee"');
      expect(html).toContain('name="state" value="sold_out"');
      expect(html).toContain('action="/operator/check-now"');
      expect(html.split(`name="csrf" value="${csrfToken(SECRET, operatorId, 0)}"`)).toHaveLength(3);
    });

    it('TS-9 shows refreshes today per grant, with an alert over 30', async () => {
      db.prepare("UPDATE grants SET refreshes_today = 31, refreshes_day = '2026-10-30' WHERE user_id = ?").run(otherId);
      db.prepare("UPDATE grants SET refreshes_today = 9, refreshes_day = '2026-10-29' WHERE user_id = ?").run(operatorId);

      const html = await (await get(await sessionCookie(operatorId))).text();

      expect(html).toContain('Refreshes today');
      expect(html).toMatch(/Grant \d+: 31 refreshes today, Alert/);
      // Yesterday's count is not today's.
      expect(html).toMatch(/Grant \d+: 0 refreshes today</);
    });

    it('missing session → 404', async () => {
      expect((await get()).status).toBe(404);
    });

    it('a signed-in user who is not the operator → 404', async () => {
      expect((await get(await sessionCookie(otherId))).status).toBe(404);
    });

    it('OPERATOR_BUFFER_ACCOUNT_ID unset → 404, even for that account', async () => {
      const config = { ...baseConfig, operatorAccountId: undefined };

      expect((await get(await sessionCookie(operatorId), config)).status).toBe(404);
    });
  });

  describe('POST /operator/demo/:id', () => {
    it('with a valid CSRF token → sets the state and makes only shop links due now', async () => {
      const res = await post(
        '/operator/demo/lastcall-tee',
        { state: 'sold_out', csrf: csrfToken(SECRET, operatorId, 0) },
        await sessionCookie(operatorId),
      );

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/operator');
      expect(demoState(db)).toBe('sold_out');
      expect(nextCheckAt(db, SHOP_LINK)).toBe(NOW.toISOString());
      expect(nextCheckAt(db, OTHER_LINK)).toBe(LATER);
    });

    it.each([
      { name: 'no CSRF token', csrf: () => undefined },
      { name: "another user's CSRF token", csrf: () => csrfToken(SECRET, otherId, 0) },
      { name: 'a CSRF token for another session epoch', csrf: () => csrfToken(SECRET, operatorId, 1) },
    ])('$name → 403 and nothing changes', async ({ csrf }) => {
      const token = csrf();
      const body: Record<string, string> = token === undefined ? { state: 'sold_out' } : { state: 'sold_out', csrf: token };

      const res = await post('/operator/demo/lastcall-tee', body, await sessionCookie(operatorId));

      expect(res.status).toBe(403);
      expect(demoState(db)).toBe('in_stock');
      expect(nextCheckAt(db, SHOP_LINK)).toBe(LATER);
    });

    it('a non-operator with their own valid CSRF token → 404', async () => {
      const res = await post(
        '/operator/demo/lastcall-tee',
        { state: 'sold_out', csrf: csrfToken(SECRET, otherId, 0) },
        await sessionCookie(otherId),
      );

      expect(res.status).toBe(404);
      expect(demoState(db)).toBe('in_stock');
    });

    it('missing session → 404', async () => {
      expect((await post('/operator/demo/lastcall-tee', { state: 'sold_out' })).status).toBe(404);
    });

    it('a job item is not toggled by the product toggle → 404, state unchanged', async () => {
      const res = await post('/operator/demo/barista', { csrf: csrfToken(SECRET, operatorId, 0), state: 'sold_out' }, await sessionCookie(operatorId));
      expect(res.status).toBe(404);
      expect(db.prepare("SELECT state FROM demo_items WHERE id = 'barista'").get()).toEqual({ state: 'open' });
    });

    it('an unknown state → 400', async () => {
      const res = await post(
        '/operator/demo/lastcall-tee',
        { state: 'gone', csrf: csrfToken(SECRET, operatorId, 0) },
        await sessionCookie(operatorId),
      );

      expect(res.status).toBe(400);
      expect(demoState(db)).toBe('in_stock');
    });

    it('an unknown demo item → 404', async () => {
      const res = await post(
        '/operator/demo/no-such-item',
        { state: 'sold_out', csrf: csrfToken(SECRET, operatorId, 0) },
        await sessionCookie(operatorId),
      );

      expect(res.status).toBe(404);
      expect(nextCheckAt(db, SHOP_LINK)).toBe(LATER);
    });
  });

  describe('POST /operator/check-now', () => {
    it('with a valid CSRF token → checks every link now', async () => {
      const res = await post(
        '/operator/check-now',
        { csrf: csrfToken(SECRET, operatorId, 0) },
        await sessionCookie(operatorId),
      );

      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/operator');
      // The mug's feed fails, so its page chain runs too (§8.5-7).
      expect(fetched.sort()).toEqual([
        'https://other.example.org/products/mug',
        'https://other.example.org/products/mug.js',
        'https://shop.example.com/products/lastcall-tee.js',
      ]);
      expect((db.prepare('SELECT count(*) AS n FROM verdicts').get() as { n: number }).n).toBe(2);
    });

    it('without a CSRF token → 403 and no check', async () => {
      const res = await post('/operator/check-now', {}, await sessionCookie(operatorId));

      expect(res.status).toBe(403);
      expect(fetched).toEqual([]);
      expect(nextCheckAt(db, SHOP_LINK)).toBe(LATER);
    });

    it('a non-operator → 404 and no check', async () => {
      const res = await post('/operator/check-now', { csrf: csrfToken(SECRET, otherId, 0) }, await sessionCookie(otherId));

      expect(res.status).toBe(404);
      expect(fetched).toEqual([]);
    });
  });
});
