import type { Database } from 'better-sqlite3';

// Whether people use Lastcall, without cookies or trackers (Privacy): when each signed-in user last opened it, to the
// hour, and how many times each public page was viewed per day. No address, browser or person is stored with a view.

const HOUR_MS = 3_600_000;
const VIEW_DAYS = 14;

/** Stamps the user as seen now, unless they were seen in the last hour: one write an hour, not one per request. */
export function markSeen(db: Database, userId: number, now: Date): void {
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)').run(
    now.toISOString(),
    userId,
    new Date(now.getTime() - HOUR_MS).toISOString(),
  );
}

/** One view of a public page, added to that page's count for the UTC day. */
export function countView(db: Database, page: string, now: Date): void {
  db.prepare('INSERT INTO page_views (day, page, views) VALUES (?, ?, 1) ON CONFLICT (day, page) DO UPDATE SET views = views + 1').run(
    now.toISOString().slice(0, 10),
    page,
  );
}

/** A page's key: the demo shop as one page, else the path's first segment, `home` for the landing page. */
export function pageOf(path: string, onShop: boolean): string {
  if (onShop) return 'shop';
  return path.split('/').filter(Boolean)[0] ?? 'home';
}

export type Usage = {
  users: { userId: number; signedUp: string; lastSeen: string | null; watchedPosts: number }[];
  views: { page: string; views: number }[];
};

/** For the operator page: every user with sign-up, last seen and queued posts with a watched link; 14 days of views per page. */
export function usage(db: Database, now: Date): Usage {
  const users = db
    .prepare(
      `SELECT u.id AS userId, u.created_at AS signedUp, u.last_seen_at AS lastSeen,
         (SELECT count(DISTINCT p.id) FROM posts p JOIN post_links pl ON pl.user_id = p.user_id AND pl.post_id = p.id AND pl.ignored = 0
          WHERE p.user_id = u.id AND p.left_queue_at IS NULL) AS watchedPosts
       FROM users u ORDER BY u.id`,
    )
    .all() as Usage['users'];
  const since = new Date(now.getTime() - (VIEW_DAYS - 1) * 24 * HOUR_MS).toISOString().slice(0, 10);
  const views = db.prepare('SELECT page, sum(views) AS views FROM page_views WHERE day >= ? GROUP BY page ORDER BY views DESC, page').all(since) as Usage['views'];
  return { users, views };
}
