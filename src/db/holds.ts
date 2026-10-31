import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { EditPostInput } from '../core/edits/edits';
import { postVerdict, type VerdictValue } from '../core/verdict/decide';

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
