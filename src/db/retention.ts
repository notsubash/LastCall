import type { Database } from 'better-sqlite3';

// What Lastcall forgets, and when (the Privacy page says the same). Run hourly by the scheduler's housekeeping.

const DAY_MS = 86_400_000;
/** Insights draws 31 days of checks; past 5 weeks only the changes and each link's latest two are kept. */
const CHECK_DAYS = 35;
/** A post that left the queue (published, deleted or moved out of the window) is forgotten after this. */
const POST_DAYS = 30;
/** The budget's longest window is Buffer's 30 days; a day more covers its edge. */
const LEDGER_DAYS = 31;

/** Evidence a hold cites stays: the hold's record points at it. */
const HOLD_EVIDENCE = 'SELECT evidence_id FROM holds WHERE evidence_id IS NOT NULL';

export function pruneOld(db: Database, now: Date): void {
  const checksBefore = new Date(now.getTime() - CHECK_DAYS * DAY_MS).toISOString();
  const postsBefore = new Date(now.getTime() - POST_DAYS * DAY_MS).toISOString();
  db.transaction(() => {
    // A verdict that repeats the one before it, older than 5 weeks. Every change stays, so the start of a Stale streak
    // (which decides whether a post was already held or released, staleCandidates) never moves; so do the latest two,
    // which the restore rule reads.
    db.prepare(
      `DELETE FROM verdicts WHERE id IN (
         SELECT id FROM (
           SELECT id, decided_at, verdict,
             lag(verdict) OVER (PARTITION BY match_key ORDER BY decided_at, id) AS previous,
             row_number() OVER (PARTITION BY match_key ORDER BY decided_at DESC, id DESC) AS newest
           FROM verdicts)
         WHERE decided_at < ? AND newest > 2 AND previous = verdict)`,
    ).run(checksBefore);
    db.prepare(
      `DELETE FROM evidence WHERE fetched_at < ?
         AND id NOT IN (SELECT value FROM verdicts, json_each(verdicts.evidence_ids))
         AND id NOT IN (${HOLD_EVIDENCE})`,
    ).run(checksBefore);

    const gone = 'SELECT id FROM posts WHERE user_id = ? AND left_queue_at IS NOT NULL AND left_queue_at < ?';
    for (const { user_id: userId } of db.prepare('SELECT DISTINCT user_id FROM posts WHERE left_queue_at < ?').all(postsBefore) as { user_id: number }[]) {
      db.prepare(`DELETE FROM post_links WHERE user_id = ? AND post_id IN (${gone})`).run(userId, userId, postsBefore);
      db.prepare(`DELETE FROM post_assets WHERE user_id = ? AND post_id IN (${gone})`).run(userId, userId, postsBefore);
      db.prepare('DELETE FROM posts WHERE user_id = ? AND left_queue_at IS NOT NULL AND left_queue_at < ?').run(userId, postsBefore);
    }
    dropOrphanLinks(db);
    db.prepare('DELETE FROM buffer_requests WHERE at < ?').run(new Date(now.getTime() - LEDGER_DAYS * DAY_MS).toISOString());
  })();
}

/**
 * Links no post of anyone's points at, with their checks: after the last post carrying a link is forgotten, or its
 * last user deletes their data, nothing about it stays. Evidence a hold cites stays until that hold goes.
 */
export function dropOrphanLinks(db: Database): void {
  const orphans = 'SELECT match_key FROM links WHERE match_key NOT IN (SELECT match_key FROM post_links)';
  db.prepare(`DELETE FROM verdicts WHERE match_key IN (${orphans})`).run();
  db.prepare(`DELETE FROM evidence WHERE match_key IN (${orphans}) AND id NOT IN (${HOLD_EVIDENCE})`).run();
  db.prepare(`DELETE FROM links WHERE match_key IN (${orphans})`).run();
}
