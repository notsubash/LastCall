import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { saveCheck } from './checks';
import { getPostForHold } from './holds';
import { listActivity, listIgnoredLinks } from './activity';
import { ignoreLink, ignoreLinks, listTimeline, watchLink, watchLinks } from './queue';
import { listRules, setRule } from './rules';

const NOW = new Date('2026-10-30T12:00:00.000Z');
const KEY = 'https://s.test/products/tee';

describe('getPostForHold', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)`).run(NOW.toISOString());
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'p1', 'o', 'c', 'scheduled', '2026-11-20T12:00:00.000Z', 'x', 'h', ?)`,
    ).run(NOW.toISOString());
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'p1', ?, 'text')").run(KEY);
  });
  afterEach(() => db.close());

  it('cites the evidence that decided the Stale verdict, not the first one stored', () => {
    const at = NOW;
    saveCheck(
      db,
      KEY,
      [
        { tier: 1, source: 'shopify-feed', says: 'none', detail: 'no feed', rawExcerpt: '', fetchedAt: at },
        { tier: 2, source: 'jsonld', says: 'unavailable', reason: 'sold out', detail: 'sold out', rawExcerpt: '', fetchedAt: at },
        { tier: 3, source: 'http', says: 'available', detail: 'page loads', rawExcerpt: '', fetchedAt: at },
      ],
      { verdict: 'stale', reason: 'sold out', tierUsed: 2, conflicts: [] },
      at,
    );
    const decidingId = (db.prepare("SELECT id FROM evidence WHERE source = 'jsonld'").get() as { id: number }).id;
    expect(getPostForHold(db, 1, 'p1')!.stale).toEqual({ reason: 'sold out', tier: 2, evidenceId: decidingId });
  });

  it('P3-16 an ignored Stale link no longer makes the post Stale, and the drawer still shows it as ignored', () => {
    const KEY2 = 'https://s.test/products/other';
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'p1', ?, 'text')").run(KEY2);
    for (const key of [KEY, KEY2]) {
      db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify', ?)").run(key, key, NOW.toISOString());
    }
    const stale = { verdict: 'stale' as const, reason: 'sold out', tierUsed: 1 as const, conflicts: [] };
    const fresh = { verdict: 'fresh' as const, reason: 'in stock', tierUsed: 1 as const, conflicts: [] };
    const e = { tier: 1 as const, source: 'shopify-feed', detail: '', rawExcerpt: '', fetchedAt: NOW };
    saveCheck(db, KEY, [{ ...e, says: 'unavailable', reason: 'sold out' }], stale, NOW);
    saveCheck(db, KEY2, [{ ...e, says: 'available' }], fresh, NOW);
    expect(getPostForHold(db, 1, 'p1')!.verdict).toBe('stale');

    expect(ignoreLink(db, 1, 'p1', KEY, NOW)).toBe(true);

    expect(getPostForHold(db, 1, 'p1')!.verdict).toBe('fresh');
    const [row] = listTimeline(db, 1);
    expect(row!.linkVerdicts).toEqual(['fresh']);
    expect(row!.links!.map((l) => [l.displayUrl, l.ignored])).toEqual([
      [KEY2, false],
      [KEY, true],
    ].sort());
    expect(listActivity(db, 1, 10)).toMatchObject([{ kind: 'link_ignored', message: 'Ignored a link: s.test' }]);

    expect(watchLink(db, 1, 'p1', KEY, NOW)).toBe(true);
    expect(getPostForHold(db, 1, 'p1')!.verdict).toBe('stale');
    expect(listTimeline(db, 1)[0]!.links!.find((l) => l.displayUrl === KEY)!.ignored).toBe(false);
    expect(listActivity(db, 1, 10)[0]).toMatchObject({ kind: 'link_watched', message: 'Watching a link again: s.test' });
    expect(watchLink(db, 2, 'p1', KEY, NOW)).toBe(false);
    expect(watchLink(db, 1, 'p1', KEY, NOW)).toBe(false);

    expect(ignoreLinks(db, 1, KEY, NOW)).toBe(true);
    expect(listIgnoredLinks(db, 1)).toEqual([{ matchKey: KEY, posts: 1 }]);
    expect(watchLinks(db, 1, KEY, NOW)).toBe(true);
    expect(listIgnoredLinks(db, 1)).toEqual([]);
    expect(ignoreLinks(db, 2, KEY, NOW)).toBe(false);
  });

  it('Watch again makes the link due now, so no action rests on a verdict from while it was ignored', () => {
    const later = new Date(NOW.getTime() + 86_400_000);
    const nextCheck = () => (db.prepare('SELECT next_check_at AS t FROM links WHERE match_key = ?').get(KEY) as { t: string }).t;
    db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify', ?)").run(KEY, KEY, NOW.toISOString());
    ignoreLink(db, 1, 'p1', KEY, NOW);
    db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ?').run(new Date(later.getTime() + 3_600_000).toISOString(), KEY);
    watchLink(db, 1, 'p1', KEY, later);
    expect(nextCheck()).toBe(later.toISOString());

    ignoreLinks(db, 1, KEY, later);
    db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ?').run(new Date(later.getTime() + 3_600_000).toISOString(), KEY);
    watchLinks(db, 1, KEY, later);
    expect(nextCheck()).toBe(later.toISOString());
  });

  it("ignoreLink and listRules don't cross users", () => {
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (2, 'b', 'b@example.com', ?)`).run(NOW.toISOString());
    setRule(db, 1, 'sold out', 'hold');

    expect(ignoreLink(db, 2, 'p1', KEY, NOW)).toBe(false);
    expect(listRules(db, 2)).toEqual([]);
    expect(listRules(db, 1)).toEqual([{ reason: 'sold out', scopeHost: '', action: 'hold' }]);
    expect(db.prepare('SELECT ignored FROM post_links WHERE user_id = 1').get()).toEqual({ ignored: 0 });
  });
});
