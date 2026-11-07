import type { Database } from 'better-sqlite3';
import { mediaProblem } from '../core/parse/media';
import type { FetchOptions, FetchResult } from '../fetcher/fetcher';
import { enqueue } from '../notify/outbox';

// The media check (FR-C4): is each asset on an upcoming post still reachable the way Buffer needs it? Notify-only,
// 0 Buffer requests. The URL can be a signed one, so it never goes into a log, an email or the activity log.

const RECHECK_MS = 6 * 3_600_000;
const ASSETS_PER_CALL = 5;

type MediaDeps = { db: Database; fetchPage: (url: string, options?: FetchOptions) => Promise<FetchResult>; now: () => Date };
type DueAsset = { user_id: number; post_id: string; url: string; due_at: string; problem: string | null };

/** Checks up to 5 due assets. Returns how many it checked. Never throws. */
export async function checkDueMedia(deps: MediaDeps): Promise<number> {
  const { db } = deps;
  const now = deps.now();
  const due = db
    .prepare(
      `SELECT a.user_id, a.post_id, a.url, p.due_at, a.problem FROM post_assets a
       JOIN posts p ON p.user_id = a.user_id AND p.id = a.post_id
       WHERE p.left_queue_at IS NULL AND p.due_at > ? AND (a.checked_at IS NULL OR a.checked_at <= ?)
       ORDER BY a.checked_at IS NOT NULL, a.checked_at, a.user_id, a.post_id LIMIT ?`,
    )
    .all(now.toISOString(), new Date(now.getTime() - RECHECK_MS).toISOString(), ASSETS_PER_CALL) as DueAsset[];

  let checked = 0;
  for (const asset of due) {
    try {
      const res = await deps.fetchPage(asset.url, { peek: true });
      // A failed check or a busy server proves nothing, so the last finding stands, unless the URL's own expiry settles it.
      const found = mediaProblem(res, asset.url, new Date(asset.due_at));
      const answered = res.ok && res.status !== 429 && res.status < 500;
      const problem = found ?? (answered ? null : asset.problem);
      db.prepare('UPDATE post_assets SET problem = ?, checked_at = ? WHERE user_id = ? AND post_id = ? AND url = ?').run(problem, deps.now().toISOString(), asset.user_id, asset.post_id, asset.url);
      if (problem && problem !== asset.problem) {
        enqueue(db, asset.user_id, 'media', `media:${asset.user_id}:${asset.post_id}:${problem}`, asset.post_id, { why: problem }, deps.now());
      }
      checked += 1;
    } catch (err) {
      console.error(`Media check failed: ${err instanceof Error ? err.name : 'unknown error'}`);
    }
  }
  return checked;
}
