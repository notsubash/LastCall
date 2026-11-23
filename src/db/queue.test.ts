import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { applyPosts, upsertChannels, type QueuePost } from './queue';

const NOW = new Date('2026-10-30T12:00:00.000Z');

describe('applyPosts link index', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)`).run(NOW.toISOString());
  });
  afterEach(() => db.close());

  const post = (url: string): QueuePost => ({
    id: 'p1',
    dueAt: '2026-11-10T12:00:00.000Z',
    textHash: 'h',
    assets: [],
    linkKeys: [],
    channelId: 'c1',
    status: 'scheduled',
    shareMode: 'customScheduled',
    excerpt: 'x',
    tagIds: [],
    links: [{ url, source: 'text' }],
  });

  it('re-routes a link stored with an older routing table on the next sync', () => {
    const url = 'https://blog.example/post';
    db.prepare(`INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'unrouted', ?)`).run(
      url,
      url,
      NOW.toISOString(),
    );
    applyPosts(db, 1, 'o1', [post(url)], 'sync-1', NOW);
    expect(db.prepare('SELECT checker_id FROM links WHERE match_key = ?').get(url)).toEqual({ checker_id: 'page' });
  });

  describe('a synced post wakes its link in time for Last call (FR-D4)', () => {
    const url = 'https://shop.example/products/tee';
    const nextCheck = () => (db.prepare('SELECT next_check_at AS t FROM links WHERE match_key = ?').get(url) as { t: string }).t;
    const linkDueAt = (at: Date) =>
      db.prepare(`INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify-feed', ?)`).run(url, url, at.toISOString());
    const minutes = (n: number) => new Date(NOW.getTime() + n * 60_000);

    it('a link on the hourly cadence is brought forward to the new post’s pre-flight', () => {
      linkDueAt(minutes(60));
      applyPosts(db, 1, 'o1', [{ ...post(url), dueAt: minutes(40).toISOString() }], 'sync-1', NOW);
      expect(nextCheck()).toBe(minutes(20).toISOString());
    });

    it('a post already inside its pre-flight makes the link due now', () => {
      linkDueAt(minutes(60));
      applyPosts(db, 1, 'o1', [{ ...post(url), dueAt: minutes(12).toISOString() }], 'sync-1', NOW);
      expect(nextCheck()).toBe(NOW.toISOString());
    });

    it('a check already due sooner is never pushed later', () => {
      linkDueAt(minutes(5));
      applyPosts(db, 1, 'o1', [{ ...post(url), dueAt: minutes(300).toISOString() }], 'sync-1', NOW);
      expect(nextCheck()).toBe(minutes(5).toISOString());
    });
  });

  it('§8.5-11 a post edited in Buffer to remove its link drops that link on the next sync', () => {
    const url = 'https://shop.example/products/tee';
    applyPosts(db, 1, 'o1', [post(url)], 'sync-1', NOW);
    expect(db.prepare('SELECT match_key FROM post_links WHERE user_id = 1').all()).toEqual([{ match_key: url }]);

    applyPosts(db, 1, 'o1', [{ ...post(url), links: [] }], 'sync-2', NOW);
    expect(db.prepare('SELECT match_key FROM post_links WHERE user_id = 1').all()).toEqual([]);
  });
});

