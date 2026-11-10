import type { Database } from 'better-sqlite3';
import type { VerdictValue } from '../core/verdict/decide';

// The user-facing activity log (P1-12). Messages are shown to the user; refs carry IDs, never tokens or post text.

export type ActivityRow = { at: string; kind: string; message: string; refs: Record<string, unknown> | null };

export function logActivity(
  db: Database,
  userId: number,
  kind: string,
  message: string,
  refs?: Record<string, unknown>,
  now: Date = new Date(),
): void {
  db.prepare('INSERT INTO activity_log (user_id, at, kind, message, refs) VALUES (?, ?, ?, ?, ?)').run(
    userId,
    now.toISOString(),
    kind,
    message,
    refs === undefined ? null : JSON.stringify(refs),
  );
}

/** Newest first. */
export function listActivity(db: Database, userId: number, limit: number): ActivityRow[] {
  const rows = db
    .prepare('SELECT at, kind, message, refs FROM activity_log WHERE user_id = ? ORDER BY at DESC, id DESC LIMIT ?')
    .all(userId, limit) as { at: string; kind: string; message: string; refs: string | null }[];
  return rows.map((row) => ({ ...row, refs: row.refs === null ? null : (JSON.parse(row.refs) as Record<string, unknown>) }));
}

/** Shared housekeeping (P1-12): deletes every user's rows older than `before`. Returns the count deleted. */
export function pruneActivity(db: Database, before: Date): number {
  return db.prepare('DELETE FROM activity_log WHERE at < ?').run(before.toISOString()).changes;
}

export type LinkCheck = { verdict: VerdictValue; reason: string; decidedAt: Date };
/** A link Lastcall watches for the user: on one of their queued posts, routed to a checker and not ignored. */
export type WatchedLink = { matchKey: string; posts: number; current?: LinkCheck; checks: LinkCheck[] };
/** A link the user ignored, still on a queued post, so Activity can offer to watch it again. */
export type IgnoredLink = { matchKey: string; posts: number };

/**
 * The user's watched links with every verdict since `since`, oldest first, and the current verdict (which may be
 * older). Verdicts are shared; the links are chosen through the user's own post_links and posts only.
 */
export function linkHistory(db: Database, userId: number, since: Date, channelId?: string): WatchedLink[] {
  const links = db
    .prepare(
      `SELECT pl.match_key, count(DISTINCT pl.post_id) AS posts
       FROM post_links pl
       JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
       JOIN links l ON l.match_key = pl.match_key
       WHERE pl.user_id = ? AND p.left_queue_at IS NULL AND pl.ignored = 0 AND l.checker_id <> 'unrouted' AND (? IS NULL OR p.channel_id = ?)
       GROUP BY pl.match_key ORDER BY pl.match_key`,
    )
    .all(userId, channelId ?? null, channelId ?? null) as { match_key: string; posts: number }[];
  const inWindow = db.prepare('SELECT verdict, reason, decided_at FROM verdicts WHERE match_key = ? AND decided_at >= ? ORDER BY decided_at, id');
  const latest = db.prepare('SELECT verdict, reason, decided_at FROM verdicts WHERE match_key = ? ORDER BY decided_at DESC, id DESC LIMIT 1');
  type Row = { verdict: VerdictValue; reason: string | null; decided_at: string };
  const toCheck = (row: Row): LinkCheck => ({ verdict: row.verdict, reason: row.reason ?? '', decidedAt: new Date(row.decided_at) });
  return links.map((link) => {
    const current = latest.get(link.match_key) as Row | undefined;
    return {
      matchKey: link.match_key,
      posts: link.posts,
      ...(current && { current: toCheck(current) }),
      checks: (inWindow.all(link.match_key, since.toISOString()) as Row[]).map(toCheck),
    };
  });
}

/** Ignored links still on a queued post, one row per link. */
export function listIgnoredLinks(db: Database, userId: number): IgnoredLink[] {
  return db
    .prepare(
      `SELECT pl.match_key AS matchKey, count(DISTINCT pl.post_id) AS posts
       FROM post_links pl
       JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
       WHERE pl.user_id = ? AND pl.ignored = 1 AND p.left_queue_at IS NULL
       GROUP BY pl.match_key ORDER BY pl.match_key`,
    )
    .all(userId) as IgnoredLink[];
}
