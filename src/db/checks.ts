import type { Database } from 'better-sqlite3';
import type { Evidence, Notice } from '../core/evidence';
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
                     WHERE pl.match_key = l.match_key AND p.left_queue_at IS NULL AND pl.ignored = 0)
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
    `INSERT INTO verdicts (match_key, verdict, reason, tier_used, conflicts, notice, needs_confirmation, evidence_ids, decided_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    insertVerdict.run(
      matchKey,
      verdict.verdict,
      verdict.reason,
      verdict.tierUsed,
      JSON.stringify(verdict.conflicts),
      verdict.notice ?? null,
      verdict.needsConfirmation?.toISOString() ?? null,
      JSON.stringify(ids),
      now.toISOString(),
    );
    if (!latest) return { changed: true };
    const { decidedAt: _, ...previous } = latest;
    return { changed: previous.verdict !== verdict.verdict, previous };
  })();
}

type VerdictRow = {
  verdict: VerdictValue;
  reason: string | null;
  tier_used: Verdict['tierUsed'];
  conflicts: string | null;
  notice: Notice | null;
  needs_confirmation: string | null;
  decided_at: string;
};

export function latestVerdict(db: Database, matchKey: string): (Verdict & { decidedAt: Date }) | undefined {
  const row = db
    .prepare(
      `SELECT verdict, reason, tier_used, conflicts, notice, needs_confirmation, decided_at FROM verdicts
       WHERE match_key = ? ORDER BY decided_at DESC, id DESC LIMIT 1`,
    )
    .get(matchKey) as VerdictRow | undefined;
  if (!row) return undefined;
  const verdict: Verdict & { decidedAt: Date } = {
    verdict: row.verdict,
    reason: row.reason ?? '',
    tierUsed: row.tier_used,
    conflicts: row.conflicts ? (JSON.parse(row.conflicts) as string[]) : [],
    decidedAt: new Date(row.decided_at),
  };
  if (row.notice) verdict.notice = row.notice;
  if (row.needs_confirmation) verdict.needsConfirmation = new Date(row.needs_confirmation);
  return verdict;
}

/** Where a shortened link last resolved to: its hops (the short URL first) and when. */
export function linkResolution(db: Database, matchKey: string): { chain: string[]; at: Date } | undefined {
  const row = db.prepare('SELECT resolved_chain, resolved_at FROM links WHERE match_key = ?').get(matchKey) as
    | { resolved_chain: string | null; resolved_at: string | null }
    | undefined;
  if (!row?.resolved_chain || !row.resolved_at) return undefined;
  return { chain: JSON.parse(row.resolved_chain) as string[], at: new Date(row.resolved_at) };
}

export function saveResolution(db: Database, matchKey: string, chain: string[], now: Date): void {
  db.prepare('UPDATE links SET resolved_url = ?, resolved_chain = ?, resolved_at = ? WHERE match_key = ?').run(
    chain[chain.length - 1],
    JSON.stringify(chain),
    now.toISOString(),
    matchKey,
  );
}

/** One link on a post, for the evidence drawer (FR-H2). */
export type LinkEvidence = {
  displayUrl: string;
  resolvedUrl?: string;
  verdict?: Verdict & { decidedAt: Date };
  evidence: (Evidence & { id: number })[];
  /** The user chose "Ignore this link": it no longer counts toward the post verdict. */
  ignored: boolean;
};

/** The post's links with their latest verdict and the evidence that verdict cites. Scoped to the user's post. */
export function evidenceForPost(db: Database, userId: number, postId: string): LinkEvidence[] {
  const links = db
    .prepare(
      `SELECT l.match_key, l.resolved_url, pl.ignored FROM post_links pl JOIN links l ON l.match_key = pl.match_key
       WHERE pl.user_id = ? AND pl.post_id = ? ORDER BY pl.match_key`,
    )
    .all(userId, postId) as { match_key: string; resolved_url: string | null; ignored: number }[];
  const cited = db.prepare(
    `SELECT id, tier, source, says, reason, notice, detail, raw_excerpt, fetched_at FROM evidence
     WHERE id IN (SELECT value FROM json_each(
       (SELECT evidence_ids FROM verdicts WHERE match_key = ? ORDER BY decided_at DESC, id DESC LIMIT 1)))
     ORDER BY id`,
  );
  type Row = Pick<Evidence, 'tier' | 'source' | 'says' | 'detail'> & {
    id: number;
    reason: Evidence['reason'] | null;
    notice: Notice | null;
    raw_excerpt: string | null;
    fetched_at: string;
  };
  return links.map((link) => {
    const entry: LinkEvidence = {
      // The shared match key, not `display_url`: that is the first poster's URL, tracking parameters included.
      displayUrl: link.match_key,
      ignored: link.ignored === 1,
      evidence: (cited.all(link.match_key) as Row[]).map((row) => {
        const e: Evidence & { id: number } = {
          id: row.id,
          tier: row.tier,
          source: row.source,
          says: row.says,
          detail: row.detail,
          rawExcerpt: row.raw_excerpt ?? '',
          fetchedAt: new Date(row.fetched_at),
        };
        if (row.reason) e.reason = row.reason;
        if (row.notice) e.notice = row.notice;
        return e;
      }),
    };
    if (link.resolved_url) entry.resolvedUrl = link.resolved_url;
    const verdict = latestVerdict(db, link.match_key);
    if (verdict) entry.verdict = verdict;
    return entry;
  });
}

/** When the next check of any of the user's queued, routed links is due. */
export function nextCheckAt(db: Database, userId: number): Date | undefined {
  const row = db
    .prepare(
      `SELECT min(l.next_check_at) AS at FROM links l
       WHERE l.checker_id <> 'unrouted' AND EXISTS (
         SELECT 1 FROM post_links pl JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
         WHERE pl.match_key = l.match_key AND pl.user_id = ? AND p.left_queue_at IS NULL AND pl.ignored = 0)`,
    )
    .get(userId) as { at: string | null };
  return row.at ? new Date(row.at) : undefined;
}

/** Queued posts that carry this link, with their due time. */
export function queuedPostsWithLink(db: Database, matchKey: string): { userId: number; postId: string; dueAt: Date | null }[] {
  const rows = db
    .prepare(
      `SELECT p.user_id, p.id, p.due_at FROM post_links pl JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
       WHERE pl.match_key = ? AND p.left_queue_at IS NULL AND pl.ignored = 0 ORDER BY p.user_id, p.id`,
    )
    .all(matchKey) as { user_id: number; id: string; due_at: string | null }[];
  return rows.map((row) => ({ userId: row.user_id, postId: row.id, dueAt: row.due_at ? new Date(row.due_at) : null }));
}

/** The user's `check` activity rows since UTC midnight: one per check of a link on their posts. */
export function checksToday(db: Database, userId: number, now: Date): number {
  const midnight = `${now.toISOString().slice(0, 10)}T00:00:00.000Z`;
  const row = db.prepare("SELECT count(*) AS n FROM activity_log WHERE user_id = ? AND kind = 'check' AND at >= ?").get(userId, midnight) as {
    n: number;
  };
  return row.n;
}

/**
 * Makes every link to one demo shop page due now (its `?variant=` forms, a trailing slash and `www.` included), so
 * the next check sees a toggle or reset. Returns their match keys.
 */
export function makeShopLinksDue(db: Database, shopHost: string, path: string, now: Date): string[] {
  // The LIKE narrows the scan to rows naming the host; the URL check below is the exact match.
  const links = db
    .prepare("SELECT match_key, display_url FROM links WHERE display_url LIKE '%' || ? || '%'")
    .all(shopHost) as { match_key: string; display_url: string }[];
  const due = db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ?');
  const keys = links
    .filter(({ display_url }) => {
      const url = URL.parse(display_url);
      return url !== null && url.hostname.replace(/^www\./, '') === shopHost && url.pathname.replace(/\/$/, '') === path;
    })
    .map((link) => link.match_key);
  db.transaction(() => {
    for (const key of keys) due.run(now.toISOString(), key);
  })();
  return keys;
}

/** The routed links on the user's own queued posts that still count (not ignored): what "Check links now" checks. */
export function userLinkKeys(db: Database, userId: number): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT pl.match_key FROM post_links pl
       JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
       JOIN links l ON l.match_key = pl.match_key
       WHERE pl.user_id = ? AND p.left_queue_at IS NULL AND pl.ignored = 0 AND l.checker_id <> 'unrouted'
       ORDER BY pl.match_key`,
    )
    .all(userId) as { match_key: string }[];
  return rows.map((row) => row.match_key);
}
