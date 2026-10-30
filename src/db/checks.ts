import type { Database } from 'better-sqlite3';
import type { Evidence } from '../core/evidence';
import type { CheckerId } from '../core/url/links';
import type { Verdict, VerdictValue } from '../core/verdict/decide';

// Links, evidence and verdicts are shared tables: one check of a link serves every user whose post carries it.

export type DueLink = { matchKey: string; displayUrl: string; checkerId: CheckerId };

/** Routed links due for a check that are on at least one post still in the queue, oldest due first. */
export function dueLinks(db: Database, now: Date, limit: number): DueLink[] {
  const rows = db
    .prepare(
      `SELECT l.match_key, l.display_url, l.checker_id FROM links l
       WHERE l.next_check_at <= ? AND l.checker_id <> 'unrouted'
         AND EXISTS (SELECT 1 FROM post_links pl JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
                     WHERE pl.match_key = l.match_key AND p.left_queue_at IS NULL)
       ORDER BY l.next_check_at, l.match_key
       LIMIT ?`,
    )
    .all(now.toISOString(), limit) as { match_key: string; display_url: string; checker_id: CheckerId }[];
  return rows.map((row) => ({ matchKey: row.match_key, displayUrl: row.display_url, checkerId: row.checker_id }));
}

/**
 * One transaction: stores the evidence and the verdict that cites it. `changed` means the verdict value differs
 * from the previous one, or there was none; a new reason alone is not a change.
 */
export function saveCheck(
  db: Database,
  matchKey: string,
  evidence: Evidence[],
  verdict: Verdict,
  now: Date,
): { changed: boolean; previous?: Verdict } {
  const insertEvidence = db.prepare(
    `INSERT INTO evidence (match_key, tier, source, says, reason, notice, detail, raw_excerpt, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertVerdict = db.prepare(
    'INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  return db.transaction(() => {
    const latest = latestVerdict(db, matchKey);
    const ids = evidence.map((e) =>
      Number(
        insertEvidence
          .run(matchKey, e.tier, e.source, e.says, e.reason ?? null, e.notice ?? null, e.detail, e.rawExcerpt, e.fetchedAt.toISOString())
          .lastInsertRowid,
      ),
    );
    insertVerdict.run(matchKey, verdict.verdict, verdict.reason, verdict.tierUsed, JSON.stringify(ids), now.toISOString());
    if (!latest) return { changed: true };
    const previous: Verdict = { verdict: latest.verdict, reason: latest.reason, tierUsed: latest.tierUsed };
    return { changed: previous.verdict !== verdict.verdict, previous };
  })();
}

export function latestVerdict(db: Database, matchKey: string): (Verdict & { decidedAt: Date }) | undefined {
  const row = db
    .prepare('SELECT verdict, reason, tier_used, decided_at FROM verdicts WHERE match_key = ? ORDER BY decided_at DESC, id DESC LIMIT 1')
    .get(matchKey) as { verdict: VerdictValue; reason: string | null; tier_used: number | null; decided_at: string } | undefined;
  if (!row) return undefined;
  return { verdict: row.verdict, reason: row.reason ?? '', tierUsed: row.tier_used, decidedAt: new Date(row.decided_at) };
}

/** Users with a post still in the queue that carries this link. */
export function usersLinkedTo(db: Database, matchKey: string): number[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT pl.user_id FROM post_links pl JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
       WHERE pl.match_key = ? AND p.left_queue_at IS NULL ORDER BY pl.user_id`,
    )
    .all(matchKey) as { user_id: number }[];
  return rows.map((row) => row.user_id);
}
