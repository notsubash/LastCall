import type { Database } from 'better-sqlite3';

/** What Lastcall did for one user since `since`: Stale verdicts it caught, posts it held and restored, and for how long. */
export type HoldStats = { staleCaught: number; held: number; restored: number; medianHeldMs?: number };

/**
 * Scoped to the user's own activity and holds. A Stale verdict caught is a logged change to Stale on one of the
 * user's links (checkJob logs "<host> changed from <old> to Stale (<reason>)"). A post held is a hold that reached
 * Buffer's drafts; the time held is from the hold to its restore. With `channelId`, only that channel's holds, and only
 * Stale verdicts on links in that channel's posts.
 */
export function holdStats(db: Database, userId: number, since: Date, channelId?: string): HoldStats {
  const at = since.toISOString();
  const channel = channelId ?? null;
  const { staleCaught } = db
    .prepare(
      `SELECT count(*) AS staleCaught FROM activity_log WHERE user_id = ? AND at >= ? AND kind = 'verdict_changed' AND message LIKE '% to Stale (%'
       AND (? IS NULL OR json_extract(refs, '$.matchKey') IN (
         SELECT pl.match_key FROM post_links pl JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id WHERE pl.user_id = ? AND p.channel_id = ?))`,
    )
    .get(userId, at, channel, userId, channel) as { staleCaught: number };
  const { held } = db
    .prepare("SELECT count(*) AS held FROM holds WHERE user_id = ? AND held_at >= ? AND state IN ('held', 'restoring', 'restored', 'released') AND (? IS NULL OR channel_id = ?)")
    .get(userId, at, channel, channel) as { held: number };
  const restored = db
    .prepare("SELECT held_at, updated_at FROM holds WHERE user_id = ? AND state = 'restored' AND updated_at >= ? AND (? IS NULL OR channel_id = ?)")
    .all(userId, at, channel, channel) as { held_at: string; updated_at: string }[];
  const spans = restored.map((h) => Date.parse(h.updated_at) - Date.parse(h.held_at)).sort((a, b) => a - b);
  const mid = Math.floor(spans.length / 2);
  const median = spans.length === 0 ? undefined : spans.length % 2 ? spans[mid]! : (spans[mid - 1]! + spans[mid]!) / 2;
  return { staleCaught, held, restored: spans.length, ...(median !== undefined && { medianHeldMs: median }) };
}
