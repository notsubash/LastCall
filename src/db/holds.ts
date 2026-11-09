import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { EditPostInput } from '../core/edits/edits';
import type { Reason } from '../core/evidence';
import { postVerdict, type Verdict, type VerdictValue } from '../core/verdict/decide';

// Holds and the write-ahead log of Buffer writes (non-negotiable 5). The WAL stores a fingerprint of the post text,
// never the text itself.

export type HoldState = 'holding' | 'held' | 'failed' | 'restoring' | 'restored' | 'released';
export type PostWriteKind = 'hold' | 'restore';
/** Writes with no hold behind them: logged and reconciled by result only. */
export type LoggedWriteKind = 'createTag' | 'createPost' | 'deletePost';
type WriteKind = PostWriteKind | LoggedWriteKind;

export type PostForHold = {
  id: string;
  orgId: string;
  channelId: string;
  dueAt: string;
  textHash: string;
  verdict: ReturnType<typeof postVerdict>;
  /** The first Stale link's latest verdict; set only when `verdict` is `stale`. */
  stale?: { reason: string; tier: number | null; evidenceId: number | null };
};

export type NewHold = {
  postId: string;
  orgId: string;
  channelId: string;
  originalDueAt: string;
  originalShareMode: string;
  tagIdsBefore: string[];
  reason: string;
  causingTier: number | null;
  evidenceId: number | null;
  tagless: boolean;
};

export type Hold = {
  id: number;
  postId: string;
  orgId: string;
  channelId: string;
  state: HoldState;
  originalDueAt: string;
  reason: string;
  tagless: boolean;
};

export type PendingWrite =
  | { id: number; userId: number; postId: string; holdId: number; kind: PostWriteKind; intendedDueAt?: string }
  | { id: number; userId: number; postId: string | null; holdId: number | null; kind: LoggedWriteKind };

const LIVE = "('holding', 'held', 'restoring')";

/** The cached post and its links' latest verdicts, or undefined if this user has no such post. */
export function getPostForHold(db: Database, userId: number, postId: string): PostForHold | undefined {
  const post = db
    .prepare('SELECT id, org_id, channel_id, due_at, text_hash FROM posts WHERE user_id = ? AND id = ?')
    .get(userId, postId) as { id: string; org_id: string; channel_id: string; due_at: string; text_hash: string } | undefined;
  if (!post) return undefined;

  const latest = db
    .prepare(
      `SELECT pl.match_key,
         (SELECT json_object('verdict', v.verdict, 'reason', v.reason, 'tier', v.tier_used, 'evidence', v.evidence_ids)
          FROM verdicts v WHERE v.match_key = pl.match_key ORDER BY v.decided_at DESC, v.id DESC LIMIT 1) AS latest
       FROM post_links pl WHERE pl.user_id = ? AND pl.post_id = ? AND pl.ignored = 0 ORDER BY pl.match_key`,
    )
    .all(userId, postId) as { match_key: string; latest: string | null }[];
  type Latest = { verdict: VerdictValue; reason: string | null; tier: number | null; evidence: string | null };
  const verdicts = latest.map((row) => (row.latest === null ? undefined : (JSON.parse(row.latest) as Latest)));

  const result: PostForHold = {
    id: post.id,
    orgId: post.org_id,
    channelId: post.channel_id,
    dueAt: post.due_at,
    textHash: post.text_hash,
    verdict: postVerdict(verdicts.map((v) => v?.verdict)),
  };
  const stale = verdicts.find((v) => v?.verdict === 'stale');
  if (stale) {
    // The cited item from the deciding tier that says the link is stale, not just the first one stored.
    const deciding = db
      .prepare(
        `SELECT id FROM evidence WHERE id IN (SELECT value FROM json_each(?)) AND tier = ?
           AND says IN ('unavailable', 'gone', 'moved') ORDER BY id LIMIT 1`,
      )
      .get(stale.evidence ?? '[]', stale.tier) as { id: number } | undefined;
    result.stale = { reason: stale.reason ?? '', tier: stale.tier, evidenceId: deciding?.id ?? null };
  }
  return result;
}

/** The post's hold in `holding`, `held` or `restoring`, if any. */
export function liveHold(db: Database, userId: number, postId: string): Hold | undefined {
  const row = db
    .prepare(`SELECT * FROM holds WHERE user_id = ? AND post_id = ? AND state IN ${LIVE} ORDER BY id DESC LIMIT 1`)
    .get(userId, postId) as HoldRow | undefined;
  return row && toHold(row);
}

/** This user's hold by ID; another user's hold is undefined. */
export function getHold(db: Database, userId: number, holdId: number): Hold | undefined {
  const row = db.prepare('SELECT * FROM holds WHERE user_id = ? AND id = ?').get(userId, holdId) as HoldRow | undefined;
  return row && toHold(row);
}

export function heldTagFor(db: Database, userId: number, orgId: string, name: string): string | undefined {
  const row = db.prepare('SELECT tag_id FROM held_tags WHERE user_id = ? AND org_id = ? AND name = ?').get(userId, orgId, name) as
    | { tag_id: string }
    | undefined;
  return row?.tag_id;
}

export function saveHeldTag(db: Database, userId: number, orgId: string, name: string, tagId: string): void {
  db.prepare('INSERT OR REPLACE INTO held_tags (user_id, org_id, name, tag_id) VALUES (?, ?, ?, ?)').run(userId, orgId, name, tagId);
}

/**
 * One transaction, committed before the edit is sent: a new hold in `holding` (or an existing one moved to
 * `restoring`), plus the WAL row with `text` replaced by `sha256:<hex>`.
 */
export function startWrite(
  db: Database,
  userId: number,
  hold: NewHold | number,
  kind: PostWriteKind,
  input: EditPostInput,
  now: Date,
): { holdId: number; writeId: number } {
  const at = now.toISOString();
  const body = JSON.stringify({ ...input, text: `sha256:${createHash('sha256').update(input.text).digest('hex')}` });
  return db.transaction(() => {
    let holdId: number;
    if (typeof hold === 'number') {
      const moved = db
        .prepare('UPDATE holds SET state = ?, updated_at = ? WHERE user_id = ? AND id = ?')
        .run(kind === 'hold' ? 'holding' : 'restoring', at, userId, hold);
      if (moved.changes !== 1) throw new Error(`startWrite: no hold ${hold} for this user`);
      holdId = hold;
    } else {
      holdId = Number(
        db
          .prepare(
            `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, original_share_mode, tag_ids_before,
               reason, causing_tier, evidence_id, tagless, state, held_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'holding', ?, ?)`,
          )
          .run(
            userId,
            hold.postId,
            hold.orgId,
            hold.channelId,
            hold.originalDueAt,
            hold.originalShareMode,
            JSON.stringify(hold.tagIdsBefore),
            hold.reason,
            hold.causingTier,
            hold.evidenceId,
            hold.tagless ? 1 : 0,
            at,
            at,
          ).lastInsertRowid,
      );
    }
    const writeId = Number(
      db
        .prepare('INSERT INTO buffer_writes (user_id, post_id, hold_id, kind, request_body, sent_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(userId, input.id, holdId, kind, body, at).lastInsertRowid,
    );
    return { holdId, writeId };
  })();
}

/**
 * One transaction: records the write's result and reconciles it, moves its hold to `holdState`, and mirrors a
 * confirmed hold or restore in the cached post's status.
 */
export function finishWrite(
  db: Database,
  userId: number,
  writeId: number,
  result: string,
  holdState: HoldState,
  error: string | null,
  now: Date,
  /** A restore's new time, mirrored in the cached post (it differs from the original after a slot fallback). */
  dueAt?: string,
): void {
  const at = now.toISOString();
  db.transaction(() => {
    const write = db
      .prepare('UPDATE buffer_writes SET result = ?, reconciled_at = ? WHERE user_id = ? AND id = ? RETURNING hold_id, post_id')
      .get(result, at, userId, writeId) as { hold_id: number; post_id: string } | undefined;
    if (!write) throw new Error(`finishWrite: no write ${writeId} for this user`);
    db.prepare('UPDATE holds SET state = ?, last_error = ?, updated_at = ? WHERE user_id = ? AND id = ?').run(
      holdState,
      error,
      at,
      userId,
      write.hold_id,
    );
    const status = holdState === 'held' ? 'draft' : holdState === 'restored' ? 'scheduled' : null;
    if (status) db.prepare('UPDATE posts SET status = ? WHERE user_id = ? AND id = ?').run(status, userId, write.post_id);
    if (dueAt) db.prepare('UPDATE posts SET due_at = ? WHERE user_id = ? AND id = ?').run(dueAt, userId, write.post_id);
  })();
}

/** WAL row for a write with no hold, committed before it's sent. `body` carries names and IDs, never post text. */
export function logWrite(db: Database, userId: number, kind: LoggedWriteKind, body: Record<string, unknown>, now: Date): number {
  return Number(
    db
      .prepare('INSERT INTO buffer_writes (user_id, kind, request_body, sent_at) VALUES (?, ?, ?, ?)')
      .run(userId, kind, JSON.stringify(body), now.toISOString()).lastInsertRowid,
  );
}

/** Records and reconciles the result of a write logged with `logWrite`. */
export function finishLoggedWrite(db: Database, userId: number, writeId: number, result: string, now: Date): void {
  db.prepare('UPDATE buffer_writes SET result = ?, reconciled_at = ? WHERE user_id = ? AND id = ?').run(
    result,
    now.toISOString(),
    userId,
    writeId,
  );
}

/** FR-F7: the user changed the held post in Buffer, so Lastcall lets it go without a write. */
export function releaseHold(db: Database, userId: number, holdId: number, now: Date): void {
  db.prepare("UPDATE holds SET state = 'released', updated_at = ? WHERE user_id = ? AND id = ?").run(now.toISOString(), userId, holdId);
}

/** Records why a step failed on a hold that keeps its state, with no write involved. */
export function setHoldError(db: Database, userId: number, holdId: number, error: string, now: Date): void {
  db.prepare('UPDATE holds SET last_error = ?, updated_at = ? WHERE user_id = ? AND id = ?').run(error, now.toISOString(), userId, holdId);
}

/** FR-F6: this organization's upcoming scheduled posts with no live hold, soonest first. */
export function freezablePostIds(db: Database, userId: number, orgId: string, now: Date, until?: Date): string[] {
  const rows = db
    .prepare(
      `SELECT p.id FROM posts p
       WHERE p.user_id = ? AND p.org_id = ? AND p.status = 'scheduled' AND p.left_queue_at IS NULL AND p.due_at > ?
         AND (? IS NULL OR p.due_at <= ?)
         AND NOT EXISTS (SELECT 1 FROM holds h WHERE h.user_id = p.user_id AND h.post_id = p.id AND h.state IN ${LIVE})
       ORDER BY p.due_at, p.id`,
    )
    .all(userId, orgId, now.toISOString(), until?.toISOString() ?? null, until?.toISOString() ?? null) as { id: string }[];
  return rows.map((row) => row.id);
}

/** FR-F6: this organization's frozen holds in original `dueAt` order. A hold with another reason is never listed. */
export function frozenHoldIds(db: Database, userId: number, orgId: string): number[] {
  const rows = db
    .prepare("SELECT id FROM holds WHERE user_id = ? AND org_id = ? AND state = 'held' AND reason = 'frozen' ORDER BY original_due_at, id")
    .all(userId, orgId) as { id: number }[];
  return rows.map((row) => row.id);
}

/** When the channel's other held posts were due: a post held now may come back to that time, so no slot may take it. */
export function heldOriginalTimes(db: Database, userId: number, channelId: string, exceptHoldId: number): Date[] {
  const rows = db
    .prepare("SELECT original_due_at FROM holds WHERE user_id = ? AND channel_id = ? AND id != ? AND state = 'held'")
    .all(userId, channelId, exceptHoldId) as { original_due_at: string }[];
  return rows.map((row) => new Date(row.original_due_at));
}

/** Shared, for the reconciler: every user's writes sent at or before `before` whose result was never reconciled. */
export function unreconciledWrites(db: Database, before: Date): PendingWrite[] {
  const rows = db
    .prepare(
      `SELECT id, user_id, post_id, hold_id, kind, json_extract(request_body, '$.dueAt') AS due_at FROM buffer_writes
       WHERE reconciled_at IS NULL AND sent_at <= ? ORDER BY user_id, id`,
    )
    .all(before.toISOString()) as { id: number; user_id: number; post_id: string; hold_id: number; kind: WriteKind; due_at: string | null }[];
  return rows.map((row) => {
    const write = { id: row.id, userId: row.user_id, postId: row.post_id, holdId: row.hold_id, kind: row.kind } as PendingWrite;
    if (write.kind === 'restore' && row.due_at !== null) write.intendedDueAt = row.due_at;
    return write;
  });
}

type HoldRow = {
  id: number;
  post_id: string;
  org_id: string;
  channel_id: string;
  state: HoldState;
  original_due_at: string;
  reason: string;
  tagless: number;
};

function toHold(row: HoldRow): Hold {
  return {
    id: row.id,
    postId: row.post_id,
    orgId: row.org_id,
    channelId: row.channel_id,
    state: row.state,
    originalDueAt: row.original_due_at,
    reason: row.reason,
    tagless: row.tagless === 1,
  };
}

/** A queued post whose post verdict is Stale on the latest check, not yet acted on in this Stale run. */
export type StaleCandidate = {
  userId: number;
  postId: string;
  reason: Reason;
  host: string;
  matchKey: string;
  /** The first verdict of the link's current Stale run: the change an email and an automatic hold are about. */
  staleSinceVerdictId: number;
  staleSince: string;
};

/**
 * Shared, for automatic actions (§8.3): every active user's queued, scheduled posts with a non-ignored link whose
 * latest verdict is Stale (the first such link, by match key). A post with any hold since that Stale run began was
 * already acted on (held, failed, or released by the user) and is left alone.
 */
export function staleCandidates(db: Database): StaleCandidate[] {
  const rows = db
    .prepare(
      `SELECT p.user_id, p.id AS post_id, pl.match_key, v.reason
       FROM posts p
       JOIN grants g ON g.user_id = p.user_id AND g.status = 'active'
       JOIN post_links pl ON pl.user_id = p.user_id AND pl.post_id = p.id AND pl.ignored = 0
       JOIN verdicts v ON v.id = (SELECT id FROM verdicts WHERE match_key = pl.match_key ORDER BY decided_at DESC, id DESC LIMIT 1)
       WHERE p.left_queue_at IS NULL AND p.status = 'scheduled' AND v.verdict = 'stale'
       ORDER BY p.user_id, p.id, pl.match_key`,
    )
    .all() as { user_id: number; post_id: string; match_key: string; reason: Reason }[];
  const lastOther = db.prepare(
    "SELECT decided_at, id FROM verdicts WHERE match_key = ? AND verdict != 'stale' ORDER BY decided_at DESC, id DESC LIMIT 1",
  );
  const firstStale = db.prepare(
    `SELECT id, decided_at FROM verdicts WHERE match_key = ? AND verdict = 'stale'
       AND (decided_at > ? OR (decided_at = ? AND id > ?)) ORDER BY decided_at, id LIMIT 1`,
  );
  const heldSince = db.prepare('SELECT 1 FROM holds WHERE user_id = ? AND post_id = ? AND held_at >= ? LIMIT 1');

  const seen = new Set<string>();
  const candidates: StaleCandidate[] = [];
  for (const row of rows) {
    const key = `${row.user_id}:${row.post_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const other = lastOther.get(row.match_key) as { decided_at: string; id: number } | undefined;
    const since = firstStale.get(row.match_key, other?.decided_at ?? '', other?.decided_at ?? '', other?.id ?? 0) as {
      id: number;
      decided_at: string;
    };
    if (heldSince.get(row.user_id, row.post_id, since.decided_at)) continue;
    candidates.push({
      userId: row.user_id,
      postId: row.post_id,
      reason: row.reason,
      host: hostOf(row.match_key),
      matchKey: row.match_key,
      staleSinceVerdictId: since.id,
      staleSince: since.decided_at,
    });
  }
  return candidates;
}

export type RestoreCandidate = {
  userId: number;
  holdId: number;
  postId: string;
  causingTier: 1 | 2 | 3;
  frozen: boolean;
  /** One per non-ignored link on the held post: its two newest verdicts, newest first. */
  histories: (Verdict & { decidedAt: Date; id: number })[][];
};

/**
 * Shared, for automatic restores (§8.4): every active user's `held` holds with their links' recent verdicts. Nothing in
 * a frozen organization is listed: a freeze means nothing there publishes until Unfreeze, whatever a hold's reason. A
 * frozen hold that failed to restore has a last error and no longer counts: the user tried to end the freeze for it.
 */
export function restoreCandidates(db: Database): RestoreCandidate[] {
  const holds = db
    .prepare(
      `SELECT h.id, h.user_id, h.post_id, h.reason, h.causing_tier FROM holds h
       JOIN grants g ON g.user_id = h.user_id AND g.status = 'active'
       WHERE h.state = 'held' AND NOT EXISTS (
         SELECT 1 FROM holds f WHERE f.user_id = h.user_id AND f.org_id = h.org_id AND f.state = 'held' AND f.reason = 'frozen' AND f.last_error IS NULL)
       ORDER BY h.user_id, h.id`,
    )
    .all() as { id: number; user_id: number; post_id: string; reason: string; causing_tier: number | null }[];
  const links = db.prepare('SELECT match_key FROM post_links WHERE user_id = ? AND post_id = ? AND ignored = 0 ORDER BY match_key');
  const recent = db.prepare(
    'SELECT id, verdict, reason, tier_used, decided_at FROM verdicts WHERE match_key = ? ORDER BY decided_at DESC, id DESC LIMIT 2',
  );
  return holds.map((h) => ({
    userId: h.user_id,
    holdId: h.id,
    postId: h.post_id,
    // A phase 1 hold has no causing tier: the strictest rule applies.
    causingTier: h.causing_tier === 2 || h.causing_tier === 3 ? h.causing_tier : 1,
    frozen: h.reason === 'frozen',
    histories: (links.all(h.user_id, h.post_id) as { match_key: string }[]).map((link) =>
      (recent.all(link.match_key) as { id: number; verdict: VerdictValue; reason: string | null; tier_used: 1 | 2 | 3 | null; decided_at: string }[]).map(
        (v) => ({ id: v.id, verdict: v.verdict, reason: v.reason ?? '', tierUsed: v.tier_used, conflicts: [], decidedAt: new Date(v.decided_at) }),
      ),
    ),
  }));
}

function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return '';
  }
}
