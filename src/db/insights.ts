import type { Database } from 'better-sqlite3';

/** What Lastcall did for one user since `since`: Stale verdicts it caught, posts it held and restored, and for how long. */
export type HoldStats = { staleCaught: number; held: number; restored: number; medianHeldMs?: number };

/**
 * Scoped to the user's own activity and holds. A Stale verdict caught is a logged change to Stale on one of the
 * user's links (checkJob logs "<host> changed from <old> to Stale (<reason>)"). A post held is a hold that reached
 * Buffer's drafts; the time held is from the hold to its restore.
 */
export function holdStats(db: Database, userId: number, since: Date): HoldStats {
  const at = since.toISOString();
  const { staleCaught } = db
    .prepare("SELECT count(*) AS staleCaught FROM activity_log WHERE user_id = ? AND at >= ? AND kind = 'verdict_changed' AND message LIKE '% to Stale (%'")
    .get(userId, at) as { staleCaught: number };
  const { held } = db
    .prepare("SELECT count(*) AS held FROM holds WHERE user_id = ? AND held_at >= ? AND state IN ('held', 'restoring', 'restored', 'released')")
    .get(userId, at) as { held: number };
  const restored = db
    .prepare("SELECT held_at, updated_at FROM holds WHERE user_id = ? AND state = 'restored' AND updated_at >= ?")
    .all(userId, at) as { held_at: string; updated_at: string }[];
  const spans = restored.map((h) => Date.parse(h.updated_at) - Date.parse(h.held_at)).sort((a, b) => a - b);
  const mid = Math.floor(spans.length / 2);
  const median = spans.length === 0 ? undefined : spans.length % 2 ? spans[mid]! : (spans[mid - 1]! + spans[mid]!) / 2;
  return { staleCaught, held, restored: spans.length, ...(median !== undefined && { medianHeldMs: median }) };
}
