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
    it('the operator sees Check now with a CSRF token, and no demo toggle', async () => {
      const res = await get(await sessionCookie(operatorId));

      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).not.toContain('/operator/demo/');
      expect(html).toContain('action="/operator/check-now"');
      expect(html.split(`name="csrf" value="${csrfToken(SECRET, operatorId, 0)}"`)).toHaveLength(2);
    });

    describe('P5-08 panels', () => {
      const request = (userId: number | null, status: number | null, at: string, extra: { ratelimit?: string; policy?: string } = {}) =>
        db.prepare('INSERT INTO buffer_requests (user_id, purpose, status, ratelimit, ratelimit_policy, at) VALUES (?, ?, ?, ?, ?, ?)').run(userId, 'sync', status, extra.ratelimit ?? null, extra.policy ?? null, at);
      const page = async () => (await get(await sessionCookie(operatorId))).text();
      const HOUR_AGO = '2026-10-30T11:00:00.000Z';

      it('requests per window: the ledger, the limit for the connected users, and Buffer\'s own count', async () => {
        request(operatorId, 200, '2026-10-30T11:55:00.000Z', {
          ratelimit: '"a";r=95;t=600, "b";r=500;t=3600, "c";r=15000;t=86400',
          policy: '"a";q=120;w=900, "b";q=550;w=86400, "c";q=15200;w=2592000',
        });
        request(operatorId, 200, HOUR_AGO);

        const html = await page();

        expect(html).toContain('Requests');
        // Counts sit in right-aligned number cells, so the columns line up.
        expect(html).toMatch(/15 minutes<\/td><td class="num">1<\/td><td class="num">25<\/td><td class="num">120<\/td>/);
        expect(html).toMatch(/24 hours<\/td><td class="num">2<\/td><td class="num">50<\/td><td class="num">550<\/td>/);
        expect(html).toMatch(/30 days<\/td><td class="num">2<\/td><td class="num">200<\/td>/);
      });

      it('users: sign-up, last seen and posts Lastcall checks; and public page views over 14 days', async () => {
        db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(HOUR_AGO, otherId);
        db.prepare("INSERT INTO page_views (day, page, views) VALUES ('2026-10-30', 'home', 7), ('2026-10-29', 'shop', 2)").run();

        const html = await page();

        expect(html).toContain('<h2>Users</h2>');
        // The operator's own row: seen just now (this request), 1 post with links
        expect(html).toMatch(new RegExp(`<td>User ${operatorId}</td><td>[^<]+</td><td>[^<]+</td><td class="num">1</td>`));
        expect(html).toMatch(new RegExp(`<td>User ${otherId}</td><td>[^<]+</td><td>[^<]*11:00[^<]*</td><td class="num">0</td>`));
        expect(html).toContain('<h2>Public page views, 14 days</h2>');
        expect(html).toMatch(/<td>home<\/td><td class="num">7<\/td>/);
        expect(html).toMatch(/<td>shop<\/td><td class="num">2<\/td>/);
      });

      it('a header whose reset has passed shows no Buffer count', async () => {
        request(operatorId, 200, '2026-10-30T09:00:00.000Z', { ratelimit: '"a";r=95;t=600', policy: '"a";q=120;w=900' });
        expect(await page()).toMatch(/15 minutes<\/td><td class="num">0<\/td><td class="num">not reported<\/td>/);
      });

      it('checker success rates by host, the worst first', async () => {
        const verdict = db.prepare('INSERT INTO verdicts (match_key, verdict, decided_at) VALUES (?, ?, ?)');
        verdict.run(SHOP_LINK, 'fresh', HOUR_AGO);
        verdict.run(SHOP_LINK, 'stale', HOUR_AGO);
        verdict.run(OTHER_LINK, 'fresh', HOUR_AGO);
        verdict.run(OTHER_LINK, 'cant_check', HOUR_AGO);
        verdict.run(OTHER_LINK, 'cant_check', '2026-10-20T00:00:00.000Z');

        const html = await page();

        expect(html).toContain('Checker success by host');
        expect(html).toMatch(/other\.example\.org<\/td><td class="num">2<\/td><td class="num">50%<\/td>/);
        expect(html.indexOf('other.example.org')).toBeLessThan(html.indexOf('shop.example.com</td>'));
      });

      it('the error list shows a write the reconciler found failed', async () => {
        db.prepare("INSERT INTO buffer_writes (user_id, kind, request_body, sent_at, result, reconciled_at) VALUES (?, 'restore', '{}', ?, 'reconciled: failed', ?)").run(operatorId, HOUR_AGO, HOUR_AGO);

        expect(await page()).toContain('<td>Buffer restore failed</td>');
      });

      it('the error list: failed requests, failed writes, unconfirmed writes and failed actions', async () => {
        request(operatorId, 500, HOUR_AGO);
        db.prepare("INSERT INTO buffer_writes (user_id, kind, request_body, sent_at, result, reconciled_at) VALUES (?, 'createTag', '{}', ?, 'reconciled: unknown', ?)").run(operatorId, HOUR_AGO, HOUR_AGO);
        db.prepare("INSERT INTO buffer_writes (user_id, kind, request_body, sent_at, result, reconciled_at) VALUES (?, 'hold', '{}', ?, 'failed: Your post Summer sale cannot', ?)").run(operatorId, HOUR_AGO, HOUR_AGO);
        db.prepare("INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, ?, 'hold_failed', 'Hold failed: Your post Summer sale cannot')").run(otherId, HOUR_AGO);
        db.prepare("INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, ?, 'check', 'a normal check')").run(otherId, HOUR_AGO);

        const html = await page();

        expect(html).toContain('Errors');
        // One table row per error: time, user, what failed.
        expect(html).toContain(`<td>2026-10-30 11:00 UTC</td><td>User ${operatorId}</td><td>Buffer request failed: sync, HTTP 500</td>`);
        // In plain words, never an internal name.
        expect(html).toContain('<td>Buffer createTag not confirmed</td>');
        expect(html).toContain('<td>Buffer hold failed</td>');
        expect(html).toContain('<td>Hold failed</td>');
        expect(html).not.toContain('hold_failed');
        expect(html).not.toContain('a normal check');
        // A message Buffer wrote can quote the post, so only fixed labels show.
        expect(html).not.toContain('Summer sale');
      });

      it('a clean system says so', async () => {
        expect(await page()).toContain('No errors in the last 7 days.');
      });

      it('errors older than 7 days drop off the list', async () => {
        request(operatorId, 500, '2026-10-23T11:00:00.000Z');
        db.prepare("INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, '2026-10-23T11:00:00.000Z', 'restore_failed', 'x')").run(operatorId);
        request(operatorId, 500, '2026-10-24T12:30:00.000Z');

        const html = await page();

        expect(html).not.toContain('2026-10-23');
        expect(html).not.toContain('Restore failed');
        expect(html).toContain('2026-10-24 12:30 UTC');
      });

      it("says when Buffer's count was read, since it comes from Buffer's last reply", async () => {
        request(operatorId, 200, '2026-10-30T11:55:00.000Z', { ratelimit: '"a";r=95;t=600', policy: '"a";q=120;w=900' });
        request(operatorId, 200, HOUR_AGO);

        const html = await page();

        expect(html).toContain('count is from its last reply, at 2026-10-30 11:55 UTC');
      });

      it('per-user requests in 24 hours, flagged over the target of 12', async () => {
        for (let i = 0; i < 13; i++) request(otherId, 200, HOUR_AGO);
        request(operatorId, 200, HOUR_AGO);
        request(null, 200, HOUR_AGO);

        const html = await page();

        expect(html).toContain('Requests per user');
        expect(html).toMatch(new RegExp(`User ${otherId}</td><td class="num">13, over target</td>`));
        expect(html).toMatch(new RegExp(`User ${operatorId}</td><td class="num">1</td>`));
        expect(html).toMatch(/No user<\/td><td class="num">1<\/td>/);
      });

      it('shows no token, no email and no post text', async () => {
        request(otherId, 200, HOUR_AGO);
        const html = await page();
        expect(html).not.toContain('@example.com');
        expect(html).not.toContain('access_token');
      });
    });

    it('says so when nothing happened in the last 24 hours, instead of drawing empty tables', async () => {
      const html = await (await get(await sessionCookie(operatorId))).text();

      expect(html).toContain('No requests in the last 24 hours.');
      expect(html).toContain('No checks in the last 24 hours.');
    });

    it('TS-9 shows refreshes today per grant, with an alert over 30', async () => {
      db.prepare("UPDATE grants SET refreshes_today = 31, refreshes_day = '2026-10-30' WHERE user_id = ?").run(otherId);
      db.prepare("UPDATE grants SET refreshes_today = 9, refreshes_day = '2026-10-29' WHERE user_id = ?").run(operatorId);

      const html = await (await get(await sessionCookie(operatorId))).text();

      expect(html).toContain('Refreshes today');
      expect(html).toMatch(/Grant \d+<\/td><td class="num">31, Alert<\/td>/);
      // Yesterday's count is not today's.
      expect(html).toMatch(/Grant \d+<\/td><td class="num">0<\/td>/);
    });

    it('missing session → 404', async () => {
      expect((await get()).status).toBe(404);
    });

    it('a signed-in user who is not the operator → 404', async () => {
      const res = await get(await sessionCookie(otherId));

      expect(res.status).toBe(404);
      expect(await res.text()).toContain('Nothing here');
    });

    it('OPERATOR_BUFFER_ACCOUNT_ID unset → 404, even for that account', async () => {
      const config = { ...baseConfig, operatorAccountId: undefined };

      expect((await get(await sessionCookie(operatorId), config)).status).toBe(404);
    });
  });

  it('the demo toggle is gone from the operator page: public toggles replace it', async () => {
    const res = await post('/operator/demo/lastcall-tee', { state: 'sold_out', csrf: csrfToken(SECRET, operatorId, 0) }, await sessionCookie(operatorId));

    expect(res.status).toBe(404);
    expect(demoState(db)).toBe('in_stock');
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
