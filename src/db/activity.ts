import type { Database } from 'better-sqlite3';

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
