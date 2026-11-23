import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { countView, markSeen, pageOf, usage } from './usage';

const NOW = new Date('2026-11-24T10:00:00.000Z');
const MINUTE = 60_000;

describe('usage, without cookies or trackers', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
    db.prepare("INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', '2026-11-14T06:47:20.000Z')").run();
  });
  afterEach(() => db.close());

  const seen = () => (db.prepare('SELECT last_seen_at FROM users WHERE id = 1').get() as { last_seen_at: string | null }).last_seen_at;

  it('stamps when a user was last seen, at most once an hour', () => {
    markSeen(db, 1, NOW);
    expect(seen()).toBe(NOW.toISOString());
    markSeen(db, 1, new Date(NOW.getTime() + 59 * MINUTE));
    expect(seen()).toBe(NOW.toISOString());
    const later = new Date(NOW.getTime() + 61 * MINUTE);
    markSeen(db, 1, later);
    expect(seen()).toBe(later.toISOString());
  });

  it('counts views per day and page, nothing else', () => {
    countView(db, 'home', NOW);
    countView(db, 'home', NOW);
    countView(db, 'shop', NOW);
    countView(db, 'home', new Date('2026-11-25T01:00:00.000Z'));
    expect(db.prepare('SELECT day, page, views FROM page_views ORDER BY day, page').all()).toEqual([
      { day: '2026-11-24', page: 'home', views: 2 },
      { day: '2026-11-24', page: 'shop', views: 1 },
      { day: '2026-11-25', page: 'home', views: 1 },
    ]);
  });

  it.each([
    ['/', false, 'home'],
    ['/docs/how-it-decides', false, 'docs'],
    ['/privacy', false, 'privacy'],
    ['/products/lastcall-tee', true, 'shop'],
    ['/try/real', false, 'try'],
  ])('a view of %s is counted as one page key', (path, onShop, page) => {
    expect(pageOf(path, onShop)).toBe(page);
  });

  it('the summary lists each user with sign-up, last seen and posts Lastcall checks, and 14 days of views per page', () => {
    markSeen(db, 1, NOW);
    countView(db, 'home', NOW);
    countView(db, 'home', new Date(NOW.getTime() - 20 * 86_400_000));
    expect(usage(db, NOW)).toEqual({
      users: [{ userId: 1, signedUp: '2026-11-14T06:47:20.000Z', lastSeen: NOW.toISOString(), watchedPosts: 0 }],
      views: [{ page: 'home', views: 1 }],
    });
  });
});
