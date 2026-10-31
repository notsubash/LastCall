import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { evidenceForPost, latestVerdict, makeShopLinksDue, nextCheckAt, saveCheck } from './checks';

const NOW = new Date('2026-10-30T12:00:00.000Z');

describe('verdict storage', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
  });
  afterEach(() => db.close());

  it('round-trips a Checking verdict with its confirmation time, conflicts and notice, and cites its evidence', () => {
    const evidence = [
      { tier: 3 as const, source: 'http', says: 'gone' as const, reason: 'page gone' as const, detail: 'HTTP 404', rawExcerpt: '', fetchedAt: NOW },
    ];
    saveCheck(db, 'https://s.test/p', evidence, {
      verdict: 'checking',
      reason: 'page gone',
      tierUsed: 3,
      conflicts: ['page-hints: sold out'],
      notice: 'event postponed',
      needsConfirmation: NOW,
    }, NOW);

    expect(latestVerdict(db, 'https://s.test/p')).toEqual({
      verdict: 'checking',
      reason: 'page gone',
      tierUsed: 3,
      conflicts: ['page-hints: sold out'],
      notice: 'event postponed',
      needsConfirmation: NOW,
      decidedAt: NOW,
    });
    const { evidence_ids } = db.prepare('SELECT evidence_ids FROM verdicts').get() as { evidence_ids: string };
    expect(JSON.parse(evidence_ids)).toHaveLength(1);
  });

  it('verdicts has the v1 columns', () => {
    const columns = (db.prepare('PRAGMA table_info(verdicts)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(expect.arrayContaining(['conflicts', 'notice', 'needs_confirmation', 'evidence_ids', 'decided_at']));
  });

  describe('evidence drawer data', () => {
    const KEY = 'https://s.test/products/tee';
    const addUser = (id: number) =>
      db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (?, ?, 'x@example.com', ?)`).run(id, `a${id}`, NOW.toISOString());
    const addPost = (userId: number, postId: string, key: string, left = false) => {
      db.prepare(
        `INSERT INTO posts (user_id, id, org_id, channel_id, status, text_excerpt, text_hash, updated_at, left_queue_at)
         VALUES (?, ?, 'o', 'c', 'scheduled', 'x', 'h', ?, ?)`,
      ).run(userId, postId, NOW.toISOString(), left ? NOW.toISOString() : null);
      db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, ?, ?, 'text')").run(userId, postId, key);
    };
    const feed = (says: 'available' | 'unavailable') => ({
      tier: 1 as const, source: 'shopify-feed', says, detail: says === 'available' ? 'in stock' : 'sold out', rawExcerpt: 'available=x', fetchedAt: NOW,
    });

    beforeEach(() => {
      addUser(1);
      addUser(2);
      db.prepare(`INSERT INTO links (match_key, display_url, checker_id, next_check_at, resolved_url) VALUES (?, ?, 'shortener', ?, ?)`).run(
        KEY, `${KEY}?utm_campaign=secret-launch&mc_eid=subscriber-123`, '2026-10-30T12:15:00.000Z', 'https://s.test/en-gb/products/tee',
      );
      addPost(1, 'p1', KEY);
    });

    it('lists each link with only the evidence its latest verdict cites', () => {
      saveCheck(db, KEY, [feed('available')], { verdict: 'fresh', reason: 'in stock', tierUsed: 1, conflicts: [] }, NOW);
      const later = new Date(NOW.getTime() + 60_000);
      saveCheck(db, KEY, [feed('unavailable')], { verdict: 'stale', reason: 'sold out', tierUsed: 1, conflicts: ['jsonld: in stock'] }, later);

      const [link] = evidenceForPost(db, 1, 'p1');
      expect(link).toMatchObject({
        displayUrl: KEY,
        resolvedUrl: 'https://s.test/en-gb/products/tee',
        verdict: { verdict: 'stale', conflicts: ['jsonld: in stock'], decidedAt: later },
      });
      expect(link!.evidence).toEqual([expect.objectContaining({ tier: 1, source: 'shopify-feed', says: 'unavailable', detail: 'sold out', rawExcerpt: 'available=x', fetchedAt: NOW })]);
    });

    it('an unchecked link has no verdict and no evidence', () => {
      expect(evidenceForPost(db, 1, 'p1')).toEqual([{ displayUrl: KEY, resolvedUrl: 'https://s.test/en-gb/products/tee', evidence: [], ignored: false }]);
    });

    it("shows the shared match key, never the first poster's tracking parameters", () => {
      expect(JSON.stringify(evidenceForPost(db, 1, 'p1'))).not.toMatch(/secret-launch|subscriber-123/);
    });

    it("another user's post is never returned", () => {
      expect(evidenceForPost(db, 2, 'p1')).toEqual([]);
    });

    it("nextCheckAt is the earliest due check among the user's queued links", () => {
      const other = 'https://s.test/products/mug';
      db.prepare(`INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'page', ?)`).run(other, other, '2026-10-30T12:05:00.000Z');
      addPost(1, 'p2', other, true);
      expect(nextCheckAt(db, 1)).toEqual(new Date('2026-10-30T12:15:00.000Z'));
      expect(nextCheckAt(db, 2)).toBeUndefined();
    });
  });
});

describe('makeShopLinksDue', () => {
  let db: Database;
  const LATER = '2026-10-31T00:00:00.000Z';
  const due = (key: string) => (db.prepare('SELECT next_check_at AS t FROM links WHERE match_key = ?').get(key) as { t: string }).t;
  beforeEach(() => {
    db = openDb(':memory:');
    for (const url of [
      'https://shop.test/products/lastcall-tee',
      'https://shop.test/products/lastcall-tee?variant=1',
      'https://shop.test/products/lastcall-tee-two',
      'https://www.shop.test/products/lastcall-tee/',
      'https://other.test/products/lastcall-tee',
    ]) {
      db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify-feed', ?)").run(url, url, LATER);
    }
  });
  afterEach(() => db.close());

  it("makes due now only the shop host's links to that page, variants and www. included", () => {
    expect(makeShopLinksDue(db, 'shop.test', '/products/lastcall-tee', NOW).sort()).toEqual([
      'https://shop.test/products/lastcall-tee',
      'https://shop.test/products/lastcall-tee?variant=1',
      'https://www.shop.test/products/lastcall-tee/',
    ]);
    expect(due('https://shop.test/products/lastcall-tee?variant=1')).toBe(NOW.toISOString());
    expect(due('https://shop.test/products/lastcall-tee-two')).toBe(LATER);
    expect(due('https://other.test/products/lastcall-tee')).toBe(LATER);
  });
});
