import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { listActivity } from '../db/activity';
import { latestVerdict } from '../db/checks';
import type { FetchResult } from '../fetcher/fetcher';
import type { CheckerId } from '../core/url/links';
import { checkDueLinks, checkLink, nextCheckDelayMs, type CheckDeps } from './checkJob';
import { listTimeline } from '../db/queue';
import type { VerdictValue } from '../core/verdict/decide';

const MINUTE = 60_000;
const SHOP = 'https://shop.example';
const TEE = `${SHOP}/products/tee`;
const TEE_FEED = `${SHOP}/products/tee.js`;
const IN_STOCK_VARIANT = '42146889203792';
const SOLD_OUT_VARIANT = '42146889039952';

/** Real captures from the probe, served as the fetcher would hand them over. */
function fixture(name: string): FetchResult {
  const file = JSON.parse(
    readFileSync(new URL(`../../test/fixtures/checkers/shopify/${name}.json`, import.meta.url), 'utf8'),
  );
  return { ok: true, status: file.status, url: file.source, finalUrl: file.source, redirects: [], contentType: 'application/json', body: file.body };
}

describe('link checks', () => {
  let db: Database;
  let clock: Date;
  let pages: Map<string, FetchResult>;
  let fetched: string[];
  let deps: CheckDeps;
  let alice: number;
  let bob: number;

  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  const kinds = (userId: number) => listActivity(db, userId, 100).map((row) => row.kind).reverse();
  const nextCheckAt = (key: string) =>
    (db.prepare('SELECT next_check_at FROM links WHERE match_key = ?').get(key) as { next_check_at: string }).next_check_at;

  const addUser = (n: number) =>
    Number(
      db
        .prepare('INSERT INTO users (buffer_account_id, email, created_at) VALUES (?, ?, ?)')
        .run(`acct_${n}`, `user${n}@example.com`, clock.toISOString()).lastInsertRowid,
    );
  const addPost = (userId: number, postId: string, keys: string[], leftQueue = false) => {
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, text_excerpt, text_hash, updated_at, left_queue_at)
       VALUES (?, ?, 'org', 'chan', 'scheduled', 'excerpt', 'hash', ?, ?)`,
    ).run(userId, postId, clock.toISOString(), leftQueue ? clock.toISOString() : null);
    for (const key of keys) {
      db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, ?, ?, 'text')").run(userId, postId, key);
    }
  };
  const addLink = (key: string, checkerId: CheckerId, nextCheck = clock) =>
    db
      .prepare('INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, ?, ?)')
      .run(key, key, checkerId, nextCheck.toISOString());
  const link = (key: string, checkerId: CheckerId = 'shopify-feed') => ({ matchKey: key, displayUrl: key, checkerId });

  beforeEach(() => {
    db = openDb(':memory:');
    clock = new Date('2026-10-30T12:00:00Z');
    pages = new Map();
    fetched = [];
    deps = {
      db,
      now: () => clock,
      fetchPage: async (url) => {
        fetched.push(url);
        return pages.get(url) ?? { ok: false, error: 'network', redirects: [] };
      },
    };
    alice = addUser(1);
    bob = addUser(2);
  });
  afterEach(() => db.close());

  describe('checkLink', () => {
    beforeEach(() => {
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
    });

    it('stores 1 evidence row and 1 verdict row for a sold-out product and checks again in 15 minutes', async () => {
      pages.set(TEE_FEED, fixture('sold-out'));

      const verdict = await checkLink(deps, link(TEE));

      expect(verdict).toEqual({ verdict: 'stale', reason: 'sold out', tierUsed: 1, conflicts: [] });
      expect(fetched).toEqual([TEE_FEED]);
      expect(count('evidence')).toBe(1);
      expect(count('verdicts')).toBe(1);
      expect(db.prepare('SELECT match_key, tier, source, says, reason, detail, fetched_at FROM evidence').get()).toEqual({
        match_key: TEE,
        tier: 1,
        source: 'shopify-feed',
        says: 'unavailable',
        reason: 'sold out',
        detail: 'sold out',
        fetched_at: clock.toISOString(),
      });
      const evidenceId = (db.prepare('SELECT id FROM evidence').get() as { id: number }).id;
      expect(db.prepare('SELECT evidence_ids FROM verdicts').get()).toEqual({ evidence_ids: JSON.stringify([evidenceId]) });
      expect(latestVerdict(db, TEE)).toEqual({ verdict: 'stale', reason: 'sold out', tierUsed: 1, conflicts: [], decidedAt: clock });
      expect(nextCheckAt(TEE)).toBe(new Date(clock.getTime() + 15 * MINUTE).toISOString());
      expect(kinds(alice)).toEqual(['check']);
      expect(listActivity(db, alice, 1)[0]).toMatchObject({
        message: 'Checked shop.example: Stale (sold out)',
        refs: { matchKey: TEE },
      });
      expect(ledger()).toBe(0);
    });

    it('logs no verdict change when a second check gives the same verdict, and logs one when it flips', async () => {
      pages.set(TEE_FEED, fixture('sold-out'));
      await checkLink(deps, link(TEE));
      clock = new Date(clock.getTime() + 15 * MINUTE);
      await checkLink(deps, link(TEE));

      expect(count('verdicts')).toBe(2);
      expect(kinds(alice)).toEqual(['check', 'check']);

      pages.set(TEE_FEED, fixture('in-stock'));
      clock = new Date(clock.getTime() + 15 * MINUTE);
      const verdict = await checkLink(deps, link(TEE));

      expect(verdict).toEqual({ verdict: 'fresh', reason: 'in stock', tierUsed: 1, conflicts: [] });
      expect(kinds(alice)).toEqual(['check', 'check', 'check', 'verdict_changed']);
      expect(latestVerdict(db, TEE)).toMatchObject({ verdict: 'fresh', decidedAt: clock });
      expect(ledger()).toBe(0);
    });

    it('a link back to Fresh after Stale is checked again in 5 minutes, then every 15 (a held post needs two Fresh checks)', async () => {
      pages.set(TEE_FEED, fixture('sold-out'));
      await checkLink(deps, link(TEE));
      expect(nextCheckAt(TEE)).toBe(new Date(clock.getTime() + 15 * MINUTE).toISOString());

      pages.set(TEE_FEED, fixture('in-stock'));
      clock = new Date(clock.getTime() + MINUTE);
      await checkLink(deps, link(TEE));
      expect(nextCheckAt(TEE)).toBe(new Date(clock.getTime() + 5 * MINUTE).toISOString());

      clock = new Date(clock.getTime() + 5 * MINUTE);
      await checkLink(deps, link(TEE));
      expect(nextCheckAt(TEE)).toBe(new Date(clock.getTime() + 15 * MINUTE).toISOString());
    });

    it('a site that asked Lastcall to wait is checked again only once the wait is over, even in pre-flight', async () => {
      const retryAt = new Date(clock.getTime() + 40 * MINUTE);
      pages.set(TEE_FEED, { ok: false, error: 'rate_limited', status: 429, redirects: [], retryAt });
      pages.set(TEE, { ok: false, error: 'rate_limited', redirects: [], retryAt });
      addPost(alice, 'p-wait', [TEE]);
      db.prepare("UPDATE posts SET due_at = ? WHERE id = 'p-wait'").run(new Date(clock.getTime() + 10 * MINUTE).toISOString());

      const verdict = await checkLink(deps, link(TEE));

      expect(verdict).toMatchObject({ verdict: 'cant_check', reason: 'rate_limited' });
      expect(nextCheckAt(TEE)).toBe(retryAt.toISOString());
    });

    it('logs to every user whose queued post carries the link', async () => {
      addPost(bob, 'p9', [TEE]);
      pages.set(TEE_FEED, fixture('sold-out'));
      await checkLink(deps, link(TEE));

      expect(kinds(alice)).toEqual(['check']);
      expect(kinds(bob)).toEqual(['check']);
    });

    it("a user's own check (Check links now) logs and counts only for that user, but a verdict change reaches everyone", async () => {
      addPost(bob, 'p2', [TEE]);
      pages.set(TEE_FEED, fixture('in-stock'));
      await checkLink(deps, link(TEE));
      pages.set(TEE_FEED, fixture('sold-out'));

      await checkLink(deps, link(TEE), alice);

      expect(kinds(alice)).toEqual(['check', 'check', 'verdict_changed']);
      expect(kinds(bob)).toEqual(['check', 'verdict_changed']);
    });

    it("a user's own check at that user's cap fetches nothing and leaves the link's schedule alone", async () => {
      addPost(bob, 'p2', [TEE]);
      const insert = db.prepare("INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, ?, 'check', 'x')");
      for (let i = 0; i < 2000; i++) insert.run(alice, clock.toISOString());
      const before = nextCheckAt(TEE);

      expect(await checkLink(deps, link(TEE), alice)).toBeUndefined();
      expect(fetched).toEqual([]);
      expect(nextCheckAt(TEE)).toBe(before);
    });

    it("passes the link's ?variant= through to the parser", async () => {
      const soldOutVariant = `${TEE}?variant=${SOLD_OUT_VARIANT}`;
      const inStockVariant = `${TEE}?variant=${IN_STOCK_VARIANT}`;
      addLink(soldOutVariant, 'shopify-feed');
      addLink(inStockVariant, 'shopify-feed');
      pages.set(TEE_FEED, fixture('variant-sold-out'));

      expect(await checkLink(deps, link(soldOutVariant))).toMatchObject({ verdict: 'stale', reason: 'sold out' });
      expect(await checkLink(deps, link(inStockVariant))).toMatchObject({ verdict: 'fresh' });
      expect(fetched).toEqual([TEE_FEED, TEE_FEED]);
    });

    it('keeps a locale prefix and drops a collection prefix to find the feed (§8.5-6)', async () => {
      const prefixed = `${SHOP}/en-gb/collections/summer/products/tee`;
      const localeFeed = `${SHOP}/en-gb/products/tee.js`;
      addLink(prefixed, 'shopify-feed');
      pages.set(localeFeed, fixture('sold-out'));

      expect(await checkLink(deps, link(prefixed))).toMatchObject({ verdict: 'stale' });
      expect(fetched).toEqual([localeFeed]);
    });

    it("is Can't check with the error as detail when the fetch fails", async () => {
      pages.set(TEE_FEED, { ok: false, error: 'timeout', redirects: [] });

      expect(await checkLink(deps, link(TEE))).toEqual({ verdict: 'cant_check', reason: 'timeout', tierUsed: null, conflicts: [] });
      expect(db.prepare('SELECT says, detail FROM evidence').get()).toEqual({ says: 'none', detail: 'timeout' });
      expect(nextCheckAt(TEE)).toBe(new Date(clock.getTime() + 15 * MINUTE).toISOString());
    });

    it("is Can't check, never Stale, on a non-2xx feed", async () => {
      pages.set(TEE_FEED, fixture('no-feed'));
      expect(await checkLink(deps, link(TEE))).toMatchObject({ verdict: 'cant_check' });
    });

    it("is Can't check for a walled link without fetching", async () => {
      const walled = 'https://www.etsy.com/listing/123';
      addLink(walled, 'walled');
      addPost(alice, 'p2', [walled]);

      const verdict = await checkLink(deps, link(walled, 'walled'));

      expect(verdict).toEqual({ verdict: 'cant_check', reason: "this site doesn't allow automated checks", tierUsed: null, conflicts: [] });
      expect(fetched).toEqual([]);
      expect(db.prepare('SELECT tier, source, says, detail FROM evidence').get()).toEqual({
        tier: 4,
        source: 'walled-host',
        says: 'none',
        detail: 'walled host',
      });
      expect(ledger()).toBe(0);
    });
  });

  describe('shortener resolution (P2-15)', () => {
    const SHORT = 'https://bit.ly/tee';
    const resolved = (): Extract<FetchResult, { ok: true }> => ({
      ok: true,
      status: 200,
      url: SHORT,
      finalUrl: TEE,
      redirects: ['https://bit.ly/tee/', TEE],
      contentType: 'text/html',
      body: '<html></html>',
    });

    beforeEach(() => {
      addLink(SHORT, 'shortener');
      addPost(alice, 'p1', [SHORT]);
      pages.set(SHORT, resolved());
      pages.set(TEE_FEED, fixture('sold-out'));
    });

    it('§8.5-3 a bit.ly link to a sold-out product → Stale, with the redirect chain as evidence', async () => {
      expect(await checkLink(deps, link(SHORT, 'shortener'))).toMatchObject({ verdict: 'stale', reason: 'sold out', tierUsed: 1 });
      expect(fetched).toEqual([SHORT, TEE_FEED]);
      const chain = db.prepare("SELECT tier, says, detail FROM evidence WHERE source = 'shortener'").get();
      expect(chain).toEqual({ tier: 3, says: 'none', detail: `${SHORT} → https://bit.ly/tee/ → ${TEE}` });
    });

    it('reuses the resolution for 24 hours, then resolves again', async () => {
      await checkLink(deps, link(SHORT, 'shortener'));
      clock = new Date(clock.getTime() + 23 * 60 * MINUTE);
      fetched = [];
      await checkLink(deps, link(SHORT, 'shortener'));
      expect(fetched).toEqual([TEE_FEED]);

      clock = new Date(clock.getTime() + 2 * 60 * MINUTE);
      fetched = [];
      await checkLink(deps, link(SHORT, 'shortener'));
      expect(fetched).toEqual([SHORT, TEE_FEED]);
    });

    it("a redirect loop (6 hops) → Can't check", async () => {
      pages.set(SHORT, { ok: false, error: 'too_many_redirects', redirects: ['1', '2', '3', '4', '5'] });
      expect(await checkLink(deps, link(SHORT, 'shortener'))).toMatchObject({ verdict: 'cant_check', reason: 'too_many_redirects' });
    });

    it("a shortener that resolves to another shortener, or not at all → Can't check", async () => {
      pages.set(SHORT, { ...resolved(), finalUrl: 'https://tinyurl.com/x', redirects: ['https://tinyurl.com/x'] });
      expect(await checkLink(deps, link(SHORT, 'shortener'))).toMatchObject({ verdict: 'cant_check', reason: 'shortener did not resolve' });

      clock = new Date(clock.getTime() + 25 * 60 * MINUTE);
      pages.set(SHORT, { ...resolved(), status: 404, finalUrl: SHORT, redirects: [] });
      expect(await checkLink(deps, link(SHORT, 'shortener'))).toMatchObject({ verdict: 'cant_check', reason: 'shortener did not resolve' });
    });

    it('resolves without fetching the target: a short link to a walled host never fetches that host', async () => {
      const seen: { url: string; follow?: (next: string) => boolean }[] = [];
      const ETSY = 'https://www.etsy.com/listing/1';
      deps.fetchPage = async (url, options) => {
        seen.push({ url, follow: options?.follow });
        return { ...resolved(), status: 301, finalUrl: ETSY, redirects: [ETSY], body: '' };
      };
      expect(await checkLink(deps, link(SHORT, 'shortener'))).toMatchObject({
        verdict: 'cant_check',
        reason: "this site doesn't allow automated checks",
      });
      expect(seen.map((s) => s.url)).toEqual([SHORT]);
      expect(seen[0]!.follow!(ETSY)).toBe(false);
      expect(seen[0]!.follow!('https://tinyurl.com/x')).toBe(true);
    });

    it('due shortener links are checked', async () => {
      expect(await checkDueLinks(deps)).toBe(1);
    });
  });

  describe('cadence, pre-flight, cost cap and heads-up', () => {
    const setDue = (userId: number, postId: string, dueAt: Date) =>
      db.prepare('UPDATE posts SET due_at = ? WHERE user_id = ? AND id = ?').run(dueAt.toISOString(), userId, postId);
    const minutesFromStart = (start: Date) => (at: Date) => (at.getTime() - start.getTime()) / MINUTE;

    it('P2-08 pre-flight: a post due in 18 minutes is checked at t+0, +5, +10, +15, with 0 Buffer requests', async () => {
      const start = clock;
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
      setDue(alice, 'p1', new Date(start.getTime() + 18 * MINUTE));
      pages.set(TEE_FEED, fixture('in-stock'));
      const checkedAt: Date[] = [];
      for (let minute = 0; minute <= 18; minute++) {
        clock = new Date(start.getTime() + minute * MINUTE);
        if ((await checkDueLinks(deps)) > 0) checkedAt.push(clock);
      }
      expect(checkedAt.map(minutesFromStart(start))).toEqual([0, 5, 10, 15]);
      expect(ledger()).toBe(0);
    });

    it('a check in a post’s last 15 minutes says “Last call” in Activity; an earlier one does not', async () => {
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
      pages.set(TEE_FEED, fixture('in-stock'));

      setDue(alice, 'p1', new Date(clock.getTime() + 40 * MINUTE));
      await checkLink(deps, link(TEE));
      setDue(alice, 'p1', new Date(clock.getTime() + 12 * MINUTE));
      await checkLink(deps, link(TEE));

      expect(listActivity(db, alice, 2).map((a) => a.message)).toEqual(['Last call: checked shop.example: Fresh (in stock)', 'Checked shop.example: Fresh (in stock)']);
    });

    it('§8.5-10 / P2-09 two users with the same match key → one fetch, both see the verdict', async () => {
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
      addPost(bob, 'p9', [TEE]);
      pages.set(TEE_FEED, fixture('sold-out'));

      expect(await checkDueLinks(deps)).toBe(1);
      expect(fetched).toEqual([TEE_FEED]);
      expect(listTimeline(db, alice)[0]!.linkVerdicts).toEqual(['stale']);
      expect(listTimeline(db, bob)[0]!.linkVerdicts).toEqual(['stale']);
    });

    it('P2-14 the 2,001st check for a user in a day is skipped, with one operator warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
      pages.set(TEE_FEED, fixture('in-stock'));
      const seed = db.prepare("INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, ?, 'check', 'seed')");
      db.transaction(() => {
        for (let i = 0; i < 2000; i++) seed.run(alice, clock.toISOString());
      })();

      expect(await checkDueLinks(deps)).toBe(0);
      expect(fetched).toEqual([]);
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0]![0]).toBe(`Check cap reached for user ${alice}`);

      clock = new Date(clock.getTime() + 2 * 60 * MINUTE);
      db.prepare('UPDATE links SET next_check_at = ?').run(clock.toISOString());
      expect(await checkDueLinks(deps)).toBe(0);
      expect(warn).toHaveBeenCalledOnce();

      clock = new Date('2026-10-31T00:01:00Z');
      expect(await checkDueLinks(deps)).toBe(1);
      warn.mockRestore();
    });

    it('a link shared with a user under the cap is still checked, and logged only for that user', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
      addPost(bob, 'p9', [TEE]);
      pages.set(TEE_FEED, fixture('in-stock'));
      const seed = db.prepare("INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, ?, 'check', 'seed')");
      db.transaction(() => {
        for (let i = 0; i < 2000; i++) seed.run(alice, clock.toISOString());
      })();

      expect(await checkDueLinks(deps)).toBe(1);
      expect(kinds(bob)).toEqual(['check']);
      expect(listActivity(db, alice, 5).every((row) => row.message === 'seed')).toBe(true);
      vi.restoreAllMocks();
    });

    it("rule 8 heads-up: two Can't checks in a row on a post due in 90 minutes → one notification", async () => {
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
      setDue(alice, 'p1', new Date(clock.getTime() + 90 * MINUTE));
      pages.set(TEE_FEED, { ok: false, error: 'timeout', redirects: [] });
      const headsUps = () => db.prepare("SELECT user_id, dedupe_key FROM notifications WHERE event = 'heads_up'").all();

      await checkLink(deps, link(TEE));
      expect(headsUps()).toEqual([]);
      await checkLink(deps, link(TEE));
      expect(headsUps()).toEqual([{ user_id: alice, dedupe_key: `heads-up:${alice}:p1` }]);
      await checkLink(deps, link(TEE));
      expect(headsUps()).toHaveLength(1);
    });
  });

  describe('nextCheckDelayMs', () => {
    const NOW = new Date('2026-10-30T12:00:00Z');
    const dueIn = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);
    it.each<[string, VerdictValue, Date | undefined, number]>([
      ['no queued due time', 'fresh', undefined, 15],
      ['due in 18 minutes (pre-flight)', 'fresh', dueIn(18), 5],
      ['due in 20 minutes (pre-flight edge)', 'fresh', dueIn(20), 5],
      ['due in 30 minutes: wake when the window opens', 'fresh', dueIn(30), 10],
      ['due in 22 minutes: at least 5 minutes', 'fresh', dueIn(22), 5],
      ['due in 2 hours', 'fresh', dueIn(120), 15],
      ['due in exactly 48 hours', 'fresh', dueIn(48 * 60), 15],
      ['due in 48 hours and a minute: hourly while the post is far off', 'fresh', dueIn(48 * 60 + 1), 60],
      ['due in 3 weeks', 'stale', dueIn(21 * 24 * 60), 60],
      ['checking: the confirmation check', 'checking', undefined, 10],
    ])('%s', (_name, verdict, soonest, minutes) => {
      expect(nextCheckDelayMs(verdict, soonest, NOW)).toBe(minutes * MINUTE);
    });

    it('confirms a link that has just turned Fresh again in 5 minutes, so a held post restores without a 15-minute wait', () => {
      expect(nextCheckDelayMs('fresh', undefined, NOW, true)).toBe(5 * MINUTE);
    });

    it.each<[string, Date | undefined, number]>([
      ['a wait longer than the cadence pushes the check out to it', dueIn(40), 40],
      ['a wait shorter than the cadence changes nothing', dueIn(3), 15],
      ['a wait already over changes nothing', dueIn(-1), 15],
    ])('the site asked Lastcall to wait: %s', (_name, retryAt, minutes) => {
      expect(nextCheckDelayMs('cant_check', undefined, NOW, false, retryAt)).toBe(minutes * MINUTE);
    });

    it('a wait outlasts the pre-flight cadence: a check sent before it would only be held back', () => {
      expect(nextCheckDelayMs('cant_check', dueIn(10), NOW, false, dueIn(25))).toBe(25 * MINUTE);
    });

    it.each<VerdictValue>(['fresh', 'stale', 'cant_check', 'checking'])(
      'Last call: from any first check of a %s link, one check always lands 10 to 15 minutes before the post is due',
      (verdict) => {
        for (let firstDueIn = 21; firstDueIn <= 4 * 24 * 60; firstDueIn += 7) {
          const due = dueIn(firstDueIn);
          let at = NOW;
          const minutesBefore: number[] = [];
          while (at < due) {
            minutesBefore.push((due.getTime() - at.getTime()) / MINUTE);
            at = new Date(at.getTime() + nextCheckDelayMs(verdict, due, at));
          }
          expect(minutesBefore.some((m) => m >= 10 && m <= 15), `first check ${firstDueIn} min before`).toBe(true);
        }
      },
    );
  });

  describe('checkDueLinks', () => {
    it('checks due links on queued posts and skips unrouted links, links not yet due and links only on posts that left the queue', async () => {
      const unrouted = 'https://blog.example/post';
      const notDue = `${SHOP}/products/later`;
      const gone = `${SHOP}/products/gone`;
      addLink(TEE, 'shopify-feed');
      addLink(unrouted, 'unrouted');
      addLink(notDue, 'shopify-feed', new Date(clock.getTime() + MINUTE));
      addLink(gone, 'shopify-feed');
      addPost(alice, 'p1', [TEE, unrouted, notDue]);
      addPost(alice, 'p2', [gone], true);
      pages.set(TEE_FEED, fixture('sold-out'));

      expect(await checkDueLinks(deps)).toBe(1);
      expect(fetched).toEqual([TEE_FEED]);
      expect(latestVerdict(db, unrouted)).toBeUndefined();
      expect(latestVerdict(db, gone)).toBeUndefined();
      expect(ledger()).toBe(0);
    });

    it('skips a link ignored on every queued post that carries it, and checks it while one post still watches it', async () => {
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE]);
      addPost(bob, 'p2', [TEE]);
      db.prepare('UPDATE post_links SET ignored = 1 WHERE match_key = ?').run(TEE);
      pages.set(TEE_FEED, fixture('sold-out'));

      expect(await checkDueLinks(deps)).toBe(0);
      expect(fetched).toEqual([]);

      db.prepare("UPDATE post_links SET ignored = 0 WHERE post_id = 'p2'").run();
      expect(await checkDueLinks(deps)).toBe(1);
    });

    it('checks a link shared by a left post and a queued post', async () => {
      addLink(TEE, 'shopify-feed');
      addPost(alice, 'p1', [TEE], true);
      addPost(bob, 'p2', [TEE]);
      pages.set(TEE_FEED, fixture('sold-out'));

      expect(await checkDueLinks(deps)).toBe(1);
      expect(kinds(alice)).toEqual([]);
      expect(kinds(bob)).toEqual(['check']);
    });

    it('checks at most 20 links per call', async () => {
      for (let i = 0; i < 25; i++) {
        const key = `${SHOP}/products/item-${i}`;
        addLink(key, 'shopify-feed');
        addPost(alice, `p${i}`, [key]);
      }
      expect(await checkDueLinks(deps)).toBe(20);
      expect(await checkDueLinks(deps)).toBe(5);
      expect(await checkDueLinks(deps)).toBe(0);
    });

    it('logs a failed link by error name only and carries on', async () => {
      const broken = `${SHOP}/products/broken?secret=token`;
      addLink(broken, 'shopify-feed');
      addLink(TEE, 'shopify-feed', new Date(clock.getTime() + 1));
      addPost(alice, 'p1', [broken, TEE]);
      clock = new Date(clock.getTime() + 1);
      pages.set(TEE_FEED, fixture('sold-out'));
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
      deps.fetchPage = async (url) => {
        fetched.push(url);
        if (url.includes('broken')) throw new RangeError(`bad ${url}`);
        return pages.get(url)!;
      };

      expect(await checkDueLinks(deps)).toBe(1);
      expect(latestVerdict(db, TEE)).toMatchObject({ verdict: 'stale' });
      expect(errors).toHaveBeenCalledTimes(1);
      expect(String(errors.mock.calls[0]![0])).toBe('Link check failed: RangeError');
      errors.mockRestore();
    });
  });
});
