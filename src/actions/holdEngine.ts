import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { createTag, editPosts, readPosts } from '../buffer/client';
import { BufferError, RateLimitedError, SignInAgainError, type GatewayDeps } from '../buffer/gateway';
import { UnsafeRequestError } from '../buffer/guards';
import { holdEdit, restoreEdit, type EditPostInput, type ReadPost } from '../core/edits/edits';
import { getGrantForUser } from '../db/accounts';
import { logActivity } from '../db/activity';
import {
  finishLoggedWrite,
  finishWrite,
  getHold,
  getPostForHold,
  heldTagFor,
  liveHold,
  logWrite,
  releaseHold,
  saveHeldTag,
  setHoldError,
  startWrite,
  unreconciledWrites,
  type Hold,
  type HoldState,
  type NewHold,
  type PendingWrite,
} from '../db/holds';
import { withUserLock } from './userLock';

export type HoldDeps = { db: Database; gateway: GatewayDeps; now: () => Date };
export type HoldOutcome =
  | { kind: 'held'; holdId: number; tagless: boolean }
  | { kind: 'skipped'; why: 'not stale' | 'already held' | 'changed' | 'not found' }
  | { kind: 'failed'; holdId: number; message: string }
  | { kind: 'uncertain'; holdId: number };
export type RestoreOutcome =
  | { kind: 'restored' }
  | { kind: 'released' }
  | { kind: 'too_soon' }
  | { kind: 'not_found' }
  | { kind: 'failed'; message: string }
  | { kind: 'uncertain' };

/** Non-negotiable 1: never restore to a time within 10 minutes of now. */
const MIN_RESTORE_LEAD_MS = 10 * 60_000;
/** Aliases per document (spec §9). */
const MAX_ALIASES = 30;
const CHANGED_BY_YOU = 'Released: changed by you in Buffer';
const REREAD_FAILED = "Buffer didn't answer the re-read";
/** A Buffer failure message is stored (activity, last_error) at most this long. */
const MAX_BUFFER_MESSAGE = 200;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const sameTime = (a: string, b: string) => Date.parse(a) === Date.parse(b);
const tagName = (reason: string) => `held: ${reason}`;

/** What one sent edit came to. `unknown` means it may have been applied: only a re-read can tell. */
type Sent = { ok: true } | { ok: false; message: string } | { ok: 'unknown' };

/**
 * Sends one edit and classifies the result. A request refused before sending (guard, lost grant), a mutation 401 or
 * a 429 was not applied. Anything else thrown after the request may have gone out leaves the outcome unknown.
 */
async function send(deps: HoldDeps, grantId: number, input: EditPostInput, purpose: string): Promise<Sent> {
  try {
    const [result] = await editPosts(deps.gateway, grantId, [input], purpose);
    if (result!.ok) return { ok: true };
    return { ok: false, message: (result!.message || result!.type).slice(0, MAX_BUFFER_MESSAGE) };
  } catch (err) {
    if (err instanceof SignInAgainError || err instanceof RateLimitedError || err instanceof UnsafeRequestError) {
      return { ok: false, message: err.message };
    }
    return { ok: 'unknown' };
  }
}

function grantFor(db: Database, userId: number): number {
  const grant = getGrantForUser(db, userId);
  if (!grant) throw new SignInAgainError('Sign in again');
  return grant.id;
}

/** FR-F2 for one post: re-check Stale, re-read, tag, WAL, then one edit that makes it a draft. */
export function hold(deps: HoldDeps, userId: number, postId: string): Promise<HoldOutcome> {
  return withUserLock(userId, async () => {
    const { db } = deps;
    const post = getPostForHold(db, userId, postId);
    if (!post) return { kind: 'skipped', why: 'not found' };
    if (liveHold(db, userId, postId)) return { kind: 'skipped', why: 'already held' };
    // Non-negotiable 2: only a Stale verdict on the latest check can hold.
    if (post.verdict !== 'stale' || !post.stale) return { kind: 'skipped', why: 'not stale' };
    const grantId = grantFor(db, userId);
    const refs = { postId };

    const [read] = await readPosts(deps.gateway, grantId, [postId], 'hold read');
    if (!read) return { kind: 'skipped', why: 'not found' };
    if (read.status !== 'scheduled' || !sameTime(read.dueAt, post.dueAt) || sha256(read.text) !== post.textHash) {
      logActivity(db, userId, 'hold_skipped', 'Not held: changed in Buffer since the last sync', refs, deps.now());
      return { kind: 'skipped', why: 'changed' };
    }

    const { reason, tier, evidenceId } = post.stale;
    const tagId = await ensureTag(deps, grantId, userId, post.orgId, tagName(reason), refs);
    const newHold: NewHold = {
      postId,
      orgId: post.orgId,
      channelId: post.channelId,
      originalDueAt: read.dueAt,
      originalShareMode: read.shareMode,
      tagIdsBefore: read.tagIds,
      reason,
      causingTier: tier,
      evidenceId,
      tagless: tagId === null,
    };
    const input = holdEdit(read, tagId);
    const { holdId, writeId } = startWrite(db, userId, newHold, 'hold', input, deps.now());
    const holdRefs = { postId, holdId };

    const sent = await send(deps, grantId, input, 'hold');
    if (sent.ok === 'unknown') {
      logActivity(db, userId, 'hold_uncertain', "Buffer didn't confirm the hold; Lastcall will check again", holdRefs, deps.now());
      return { kind: 'uncertain', holdId };
    }
    if (!sent.ok) {
      finishWrite(db, userId, writeId, `failed: ${sent.message}`, 'failed', sent.message, deps.now());
      logActivity(db, userId, 'hold_failed', `Hold failed: ${sent.message}`, holdRefs, deps.now());
      return { kind: 'failed', holdId, message: sent.message };
    }
    finishWrite(db, userId, writeId, 'ok', 'held', null, deps.now());
    logActivity(db, userId, 'hold', `Held: ${reason}`, holdRefs, deps.now());
    return { kind: 'held', holdId, tagless: tagId === null };
  });
}

/** The cached held tag, else a new one. Null (a tagless hold) when Buffer refuses or fails to create it. */
async function ensureTag(
  deps: HoldDeps,
  grantId: number,
  userId: number,
  orgId: string,
  name: string,
  refs: Record<string, unknown>,
): Promise<string | null> {
  const { db } = deps;
  const cached = heldTagFor(db, userId, orgId, name);
  if (cached) return cached;
  const writeId = logWrite(db, userId, 'createTag', { orgId, name }, deps.now());
  try {
    const result = await createTag(deps.gateway, grantId, orgId, name);
    if (result.ok) {
      finishLoggedWrite(db, userId, writeId, `ok:${result.value.id}`, deps.now());
      saveHeldTag(db, userId, orgId, name, result.value.id);
      logActivity(db, userId, 'tag_created', `Created the Buffer tag ${name}`, refs, deps.now());
      return result.value.id;
    }
    const message = (result.message || result.type).slice(0, MAX_BUFFER_MESSAGE);
    finishLoggedWrite(db, userId, writeId, `failed: ${message}`, deps.now());
  } catch (err) {
    // A refusal before or at Buffer (429, guard) was not applied; a lost answer stays for the reconciler.
    if (err instanceof RateLimitedError) finishLoggedWrite(db, userId, writeId, `failed: ${err.message}`, deps.now());
    else if (!(err instanceof BufferError)) throw err;
  }
  logActivity(deps.db, userId, 'hold_tagless', `Couldn't create the tag "${name}", so the hold has no tag`, refs, deps.now());
  return null;
}

/** Whether the re-read post still looks the way Lastcall held it: a draft with its held tag (FR-F7). */
function stillHeld(db: Database, userId: number, hold: Hold, read: ReadPost | null): boolean {
  if (!read || read.status !== 'draft') return false;
  if (hold.tagless) return true;
  const tagId = heldTagFor(db, userId, hold.orgId, tagName(hold.reason));
  return tagId !== undefined && read.tagIds.includes(tagId);
}

/** FR-F3 for one hold: re-read (FR-F7), then one edit back to the original time, without the held tag. */
export function restore(deps: HoldDeps, userId: number, holdId: number): Promise<RestoreOutcome> {
  return withUserLock(userId, async () => {
    const { db } = deps;
    const found = getHold(db, userId, holdId);
    if (!found) return { kind: 'not_found' };
    if (found.state !== 'held') return { kind: 'failed', message: 'This post is not held' };
    const grantId = grantFor(db, userId);
    const refs = { postId: found.postId, holdId };

    let read: ReadPost | null;
    try {
      read = (await readPosts(deps.gateway, grantId, [found.postId], 'restore read'))[0] ?? null;
    } catch (err) {
      // A failed re-read says nothing about the post: never release on it (FR-F7 needs a real answer).
      if (!(err instanceof BufferError)) throw err;
      setHoldError(db, userId, holdId, REREAD_FAILED, deps.now());
      logActivity(db, userId, 'restore_failed', `Restore failed: ${REREAD_FAILED}`, refs, deps.now());
      return { kind: 'failed', message: REREAD_FAILED };
    }
    if (!read || !stillHeld(db, userId, found, read)) {
      releaseHold(db, userId, holdId, deps.now());
      logActivity(db, userId, 'release', CHANGED_BY_YOU, refs, deps.now());
      return { kind: 'released' };
    }
    if (Date.parse(found.originalDueAt) < deps.now().getTime() + MIN_RESTORE_LEAD_MS) return { kind: 'too_soon' };

    // The tags as the user has them now, minus the held tag: a tag added to the held draft stays (invariant 4).
    const heldTagId = found.tagless ? undefined : heldTagFor(db, userId, found.orgId, tagName(found.reason));
    const input = restoreEdit(read, read.tagIds.filter((id) => id !== heldTagId), found.originalDueAt);
    const { writeId } = startWrite(db, userId, holdId, 'restore', input, deps.now());

    const sent = await send(deps, grantId, input, 'restore');
    if (sent.ok === 'unknown') {
      logActivity(db, userId, 'restore_uncertain', "Buffer didn't confirm the restore; Lastcall will check again", refs, deps.now());
      return { kind: 'uncertain' };
    }
    if (!sent.ok) {
      finishWrite(db, userId, writeId, `failed: ${sent.message}`, 'held', sent.message, deps.now());
      logActivity(db, userId, 'restore_failed', `Restore failed: ${sent.message}`, refs, deps.now());
      return { kind: 'failed', message: sent.message };
    }
    finishWrite(db, userId, writeId, 'ok', 'restored', null, deps.now());
    logActivity(db, userId, 'restore', 'Restored to its original time', refs, deps.now());
    return { kind: 'restored' };
  });
}

/** After a failed reconcile, a user is skipped this long, so a failing read doesn't spend budget every tick. */
const RECONCILE_BACKOFF_MS = 10 * 60_000;
/** Per database: user ID → when reconcile may try that user again. In memory, so a restart retries at once. */
const backoff = new WeakMap<Database, Map<number, number>>();

/**
 * Re-reads every post whose write was sent at least `olderThanMs` ago and never reconciled (a lost answer, a
 * network error, a restart), and moves its hold to the state Buffer shows. Per-user errors are logged, never
 * thrown, and back that user off for 10 minutes. Returns the number of writes reconciled.
 */
export async function reconcile(deps: HoldDeps, opts: { olderThanMs: number }): Promise<number> {
  const now = deps.now().getTime();
  const before = new Date(now - opts.olderThanMs);
  let retryAt = backoff.get(deps.db);
  if (!retryAt) backoff.set(deps.db, (retryAt = new Map()));
  const pending = unreconciledWrites(deps.db, before);
  let count = 0;
  // A tag, test post or deletion has no hold to compare against: its result is recorded as unknown, never re-read.
  for (const write of pending.filter((w) => !isPostWrite(w))) {
    finishLoggedWrite(deps.db, write.userId, write.id, 'reconciled: unknown', deps.now());
    console.warn(`Unconfirmed ${write.kind} write ${write.id}`);
    count += 1;
  }
  const users = [...new Set(pending.filter(isPostWrite).map((w) => w.userId))];
  for (const userId of users) {
    if ((retryAt.get(userId) ?? 0) > now) continue;
    try {
      count += await withUserLock(userId, () => reconcileUser(deps, userId, before));
      retryAt.delete(userId);
    } catch (err) {
      retryAt.set(userId, deps.now().getTime() + RECONCILE_BACKOFF_MS);
      console.error(`Reconcile failed for user ${userId}: ${err instanceof Error ? err.name : 'unknown error'}`);
    }
  }
  return count;
}

type PostWrite = Extract<PendingWrite, { kind: 'hold' | 'restore' }>;
const isPostWrite = (w: PendingWrite): w is PostWrite => w.kind === 'hold' || w.kind === 'restore';

async function reconcileUser(deps: HoldDeps, userId: number, before: Date): Promise<number> {
  const { db } = deps;
  // Read again under the lock: a write that was in flight has finished by now.
  const pending = unreconciledWrites(db, before).filter(isPostWrite).filter((w) => w.userId === userId);
  if (pending.length === 0) return 0;
  const grantId = grantFor(db, userId);

  let count = 0;
  for (let i = 0; i < pending.length; i += MAX_ALIASES) {
    const batch = pending.slice(i, i + MAX_ALIASES);
    const reads = await readPosts(deps.gateway, grantId, batch.map((w) => w.postId), 'reconcile read');
    batch.forEach((write, j) => {
      const found = getHold(db, userId, write.holdId);
      const state = found ? shownState(db, userId, write, found, reads[j]!) : 'failed';
      finishWrite(db, userId, write.id, `reconciled: ${state}`, state, state === 'failed' ? 'not confirmed by Buffer' : null, deps.now());
      const message = state === 'released' ? CHANGED_BY_YOU : `Checked with Buffer after an unconfirmed change: ${state}`;
      logActivity(db, userId, 'reconciled', message, { postId: write.postId, holdId: write.holdId }, deps.now());
      count += 1;
    });
  }
  return count;
}

/** The hold state that matches what Buffer shows after an unconfirmed write. */
function shownState(db: Database, userId: number, write: PostWrite, found: Hold, read: ReadPost | null): HoldState {
  if (write.kind === 'hold') {
    // Still scheduled or deleted: the hold didn't happen. A draft that lost its tag: applied, then changed by the user.
    if (read?.status !== 'draft') return 'failed';
    return stillHeld(db, userId, found, read) ? 'held' : 'released';
  }
  if (read?.status === 'scheduled' && sameTime(read.dueAt, found.originalDueAt)) return 'restored';
  if (stillHeld(db, userId, found, read)) return 'held';
  return 'released';
}
