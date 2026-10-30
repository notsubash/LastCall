import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { listActivity } from '../db/activity';
import { latestVerdict, usersLinkedTo } from '../db/checks';
import type { FetchResult } from '../fetcher/fetcher';
import type { CheckerId } from '../core/url/links';
import { checkDueLinks, checkLink, type CheckDeps } from './checkJob';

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

    it('logs to every user whose queued post carries the link', async () => {
      addPost(bob, 'p9', [TEE]);
      pages.set(TEE_FEED, fixture('sold-out'));
      await checkLink(deps, link(TEE));

      expect(usersLinkedTo(db, TEE)).toEqual([alice, bob]);
      expect(kinds(alice)).toEqual(['check']);
      expect(kinds(bob)).toEqual(['check']);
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
