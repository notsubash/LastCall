import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { createTag, editPosts, findTag, readPosts } from '../buffer/client';
import { BufferError, RateLimitedError, SignInAgainError, type GatewayDeps } from '../buffer/gateway';
import { UnsafeRequestError } from '../buffer/guards';
import { gatherEvidence, type GatherDeps } from '../checkers/gather';
import { heldTagName, holdEdit, restoreEdit, swapEdit, type EditPostInput, type ReadPost } from '../core/edits/edits';
import { matchKey, route } from '../core/url/links';
import { evidenceForPost } from '../db/checks';
import { decide } from '../core/verdict/decide';
import { isKnownTimeZone, restoreTime } from '../core/schedule/slots';
import { getGrantForUser } from '../db/accounts';
import { logActivity } from '../db/activity';
import {
  finishLoggedWrite,
  finishWrite,
  getHold,
  getPostForHold,
  heldOriginalTimes,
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
  type PostForHold,
} from '../db/holds';
import { channelForRestore, occupiedTimes } from '../db/queue';
import { enqueue } from '../notify/outbox';
import { withUserLock } from './userLock';

export type HoldDeps = { db: Database; gateway: GatewayDeps; now: () => Date };
export type Trigger = 'manual' | 'auto';
export type HoldOutcome = { postId: string } & (
  | { kind: 'held'; holdId: number; tagless: boolean }
  | { kind: 'skipped'; why: 'not stale' | 'already held' | 'changed' | 'not found' }
  /** `final`: Buffer refused the whole request (429, lost grant), so another batch now would only be refused too. */
  | { kind: 'failed'; holdId: number; message: string; final?: true }
  | { kind: 'uncertain'; holdId: number }
);
export type RestoreOutcome = { holdId: number } & (
  | { kind: 'restored'; at: string; slot: boolean }
  | { kind: 'released' }
  | { kind: 'cant_restore'; why: string; final?: true }
  | { kind: 'not_found' }
  | { kind: 'failed'; message: string; final?: true }
  | { kind: 'uncertain' }
);

/** Aliases per document (spec §9). */
const MAX_ALIASES = 30;
const CHANGED_BY_YOU = 'Released: changed by you in Buffer';
const REREAD_FAILED = "Buffer didn't answer the re-read";
/** The message restore gives for a hold that exists but isn't `held`. */
export const NOT_HELD = 'This post is not held';
const NO_SLOT = 'No free slot in the next 14 days';
/** Planned this far past the 10-minute rule: a post crossing it during the re-read would fail its whole document at the guard. */
const PLAN_MARGIN_MS = 2 * 60_000;
/** A Buffer failure message is stored (activity, last_error) at most this long. */
const MAX_BUFFER_MESSAGE = 200;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const sameTime = (a: string, b: string) => Date.parse(a) === Date.parse(b);

/**
 * What one sent edit came to. `unknown` means it may have been applied: only a re-read can tell. `final` marks a
 * refusal of the whole request (429, guard, lost grant): retrying it at once would ignore Retry-After or fail again.
 */
type Sent = { ok: true } | { ok: false; message: string; final?: true } | { ok: 'unknown' };

/**
 * Sends the edits in one request and classifies each alias. A request refused before sending (guard, lost grant), a
 * mutation 401 or a 429 was not applied. Anything else thrown after the request may have gone out: every alias is
 * unknown.
 */
async function sendAll(deps: HoldDeps, grantId: number, inputs: EditPostInput[], purpose: string): Promise<Sent[]> {
  try {
    const results = await editPosts(deps.gateway, grantId, inputs, purpose);
    return results.map((r) => (r.ok ? { ok: true } : { ok: false, message: (r.message || r.type).slice(0, MAX_BUFFER_MESSAGE) }));
  } catch (err) {
    if (err instanceof SignInAgainError || err instanceof RateLimitedError || err instanceof UnsafeRequestError) {
      return inputs.map(() => ({ ok: false, message: err.message, final: true }));
    }
    return inputs.map(() => ({ ok: 'unknown' }));
  }
}

function grantFor(db: Database, userId: number): number {
  const grant = getGrantForUser(db, userId);
  if (!grant) throw new SignInAgainError('Sign in again');
  return grant.id;
}

/** Groups by organization (tags and documents are per organization), then into chunks of at most 30. */
function chunksByOrg<T extends { orgId: string }>(items: T[]): T[][] {
  const byOrg = new Map<string, T[]>();
  for (const item of items) byOrg.set(item.orgId, [...(byOrg.get(item.orgId) ?? []), item]);
  return [...byOrg.values()].flatMap((group) =>
    Array.from({ length: Math.ceil(group.length / MAX_ALIASES) }, (_, i) => group.slice(i * MAX_ALIASES, (i + 1) * MAX_ALIASES)),
  );
}

/** The post moved on in Buffer since the verdict: not scheduled any more, another time, or other text. */
const changedSince = (read: ReadPost, post: PostForHold) =>
  read.status !== 'scheduled' || !sameTime(read.dueAt, post.dueAt) || sha256(read.text) !== post.textHash;

/** Whether a hold must leave this post alone. FR-F6: a freeze keeps every scheduled post from publishing, edited or not. */
const leaveAlone = (read: ReadPost, post: Started['post']) => (post.stale.reason === 'frozen' ? read.status !== 'scheduled' : changedSince(read, post));

/**
 * FR-F2: holds the posts that are Stale on their latest check (non-negotiable 2) and not already held. Per
 * organization and per 30 posts: one re-read, the held tag ensured, the holds and WAL rows written, then one edit
 * document. A failed alias is re-read and retried once. Outcomes come back in `postIds` order.
 */
export function hold(deps: HoldDeps, userId: number, postIds: string[], trigger: Trigger): Promise<HoldOutcome[]> {
  return withUserLock(userId, async () => {
    const { db } = deps;
    const outcomes = new Map<string, HoldOutcome>();
    const candidates: (PostForHold & { stale: NonNullable<PostForHold['stale']> })[] = [];
    for (const postId of new Set(postIds)) {
      const post = getPostForHold(db, userId, postId);
      if (!post) outcomes.set(postId, { postId, kind: 'skipped', why: 'not found' });
      else if (liveHold(db, userId, postId)) outcomes.set(postId, { postId, kind: 'skipped', why: 'already held' });
      else if (post.verdict !== 'stale' || !post.stale) outcomes.set(postId, { postId, kind: 'skipped', why: 'not stale' });
      else candidates.push({ ...post, stale: post.stale });
    }
    if (candidates.length > 0) {
      const grantId = grantFor(db, userId);
      for (const chunk of chunksByOrg(candidates)) {
        for (const outcome of await holdChunk(deps, grantId, userId, chunk, trigger)) outcomes.set(outcome.postId, outcome);
      }
    }
    return postIds.map((id) => outcomes.get(id)!);
  });
}

/**
 * FR-F6: holds these posts because the user asked for a freeze, whatever their verdict. It is the one hold no verdict
 * causes, so it takes the same chunk path as `hold`: re-read, tag, WAL, edit, retry. At most one batch per call.
 */
export function freezeBatch(deps: HoldDeps, userId: number, postIds: string[]): Promise<HoldOutcome[]> {
  return withUserLock(userId, async () => {
    const { db } = deps;
    const outcomes = new Map<string, HoldOutcome>();
    const candidates: Started['post'][] = [];
    for (const postId of new Set(postIds)) {
      const post = getPostForHold(db, userId, postId);
      if (!post) outcomes.set(postId, { postId, kind: 'skipped', why: 'not found' });
      else if (liveHold(db, userId, postId)) outcomes.set(postId, { postId, kind: 'skipped', why: 'already held' });
      else candidates.push({ ...post, stale: { reason: 'frozen', tier: null, evidenceId: null } });
    }
    if (candidates.length > 0) {
      const grantId = grantFor(db, userId);
      for (const chunk of chunksByOrg(candidates)) {
        for (const outcome of await holdChunk(deps, grantId, userId, chunk, 'manual')) outcomes.set(outcome.postId, outcome);
      }
    }
    return postIds.map((id) => outcomes.get(id)!);
  });
}

type Started = { post: PostForHold & { stale: NonNullable<PostForHold['stale']> }; tagId: string | null; holdId: number; writeId: number };

async function holdChunk(
  deps: HoldDeps,
  grantId: number,
  userId: number,
  chunk: Started['post'][],
  trigger: Trigger,
): Promise<HoldOutcome[]> {
  const { db } = deps;
  const outcomes: HoldOutcome[] = [];
  const reads = await readPosts(deps.gateway, grantId, chunk.map((p) => p.id), 'hold read');
  const ready: { post: Started['post']; read: ReadPost }[] = [];
  chunk.forEach((post, i) => {
    const read = reads[i];
    if (!read) outcomes.push({ postId: post.id, kind: 'skipped', why: 'not found' });
    else if (leaveAlone(read, post)) {
      logActivity(db, userId, 'hold_skipped', 'Not held: changed in Buffer since the last sync', { postId: post.id }, deps.now());
      outcomes.push({ postId: post.id, kind: 'skipped', why: 'changed' });
    } else ready.push({ post, read });
  });
  if (ready.length === 0) return outcomes;

  const tags = new Map<string, string | null>();
  for (const name of new Set(ready.map(({ post }) => heldTagName(post.stale.reason)))) {
    tags.set(name, await ensureTag(deps, grantId, userId, chunk[0]!.orgId, name, { orgId: chunk[0]!.orgId }));
  }

  const start = (post: Started['post'], read: ReadPost, hold: number | null) => {
    const tagId = tags.get(heldTagName(post.stale.reason))!;
    const input = holdEdit(read, tagId);
    const newHold: NewHold = {
      postId: post.id,
      orgId: post.orgId,
      channelId: post.channelId,
      originalDueAt: read.dueAt,
      originalShareMode: read.shareMode,
      tagIdsBefore: read.tagIds,
      reason: post.stale.reason,
      causingTier: post.stale.tier,
      evidenceId: post.stale.evidenceId,
      tagless: tagId === null,
    };
    const ids = startWrite(db, userId, hold ?? newHold, 'hold', input, deps.now());
    return { started: { post, tagId, ...ids } satisfies Started, input };
  };

  const first = ready.map(({ post, read }) => start(post, read, null));
  const sent = await sendAll(deps, grantId, first.map((f) => f.input), 'hold');
  const retry: { started: Started; message: string }[] = [];
  first.forEach(({ started }, i) => {
    const result = sent[i]!;
    if (result.ok === false && !result.final) retry.push({ started, message: result.message });
    else outcomes.push(settle(deps, userId, started, result, trigger));
  });
  if (retry.length === 0) return outcomes;

  // Partial batch failure (§11): each failed alias gets one re-read and one more try, if the post is unchanged.
  let rereads: (ReadPost | null)[] | undefined;
  try {
    rereads = await readPosts(deps.gateway, grantId, retry.map((r) => r.started.post.id), 'hold retry read');
  } catch (err) {
    if (!(err instanceof BufferError || err instanceof RateLimitedError)) throw err;
  }
  const again: { started: Started; input: EditPostInput }[] = [];
  retry.forEach(({ started, message }, i) => {
    const read = rereads?.[i];
    finishWrite(db, userId, started.writeId, `failed: ${message}`, 'failed', message, deps.now());
    if (read && !leaveAlone(read, started.post)) {
      const next = start(started.post, read, started.holdId);
      again.push(next);
    } else outcomes.push(settle(deps, userId, started, { ok: false, message, ...(!rereads && { final: true as const }) }, trigger, true));
  });
  if (again.length === 0) return outcomes;
  const resent = await sendAll(deps, grantId, again.map((a) => a.input), 'hold retry');
  again.forEach(({ started }, i) => outcomes.push(settle(deps, userId, started, resent[i]!, trigger)));
  return outcomes;
}

/** Records one alias's final result on its hold and WAL row, logs it, and returns the outcome. */
function settle(deps: HoldDeps, userId: number, started: Started, result: Sent, trigger: Trigger, finished = false): HoldOutcome {
  const { db } = deps;
  const { post, holdId, writeId, tagId } = started;
  const refs = { postId: post.id, holdId, trigger };
  if (result.ok === 'unknown') {
    logActivity(db, userId, 'hold_uncertain', "Buffer didn't confirm the hold; Lastcall will check again", refs, deps.now());
    return { postId: post.id, kind: 'uncertain', holdId };
  }
  if (!result.ok) {
    if (!finished) finishWrite(db, userId, writeId, `failed: ${result.message}`, 'failed', result.message, deps.now());
    logActivity(db, userId, 'hold_failed', `Hold failed: ${result.message}`, refs, deps.now());
    return { postId: post.id, kind: 'failed', holdId, message: result.message, ...(result.final && { final: true as const }) };
  }
  finishWrite(db, userId, writeId, 'ok', 'held', null, deps.now());
  logActivity(db, userId, 'hold', `Held: ${post.stale.reason}`, refs, deps.now());
  return { postId: post.id, kind: 'held', holdId, tagless: tagId === null };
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
  // The tag may already exist (an earlier install, a deleted account, or an answer that was lost): use it.
  try {
    const existing = await findTag(deps.gateway, grantId, orgId, name);
    if (existing) {
      saveHeldTag(db, userId, orgId, name, existing);
      return existing;
    }
  } catch (err) {
    if (!(err instanceof BufferError || err instanceof RateLimitedError)) throw err;
  }
  logActivity(deps.db, userId, 'hold_tagless', `Couldn't create the tag "${name}", so the hold has no tag`, refs, deps.now());
  return null;
}

/** Whether the re-read post still looks the way Lastcall held it: a draft with its held tag (FR-F7). */
function stillHeld(db: Database, userId: number, hold: Hold, read: ReadPost | null): boolean {
  if (!read || read.status !== 'draft') return false;
  if (hold.tagless) return true;
  const tagId = heldTagFor(db, userId, hold.orgId, heldTagName(hold.reason));
  return tagId !== undefined && read.tagIds.includes(tagId);
}

/**
 * FR-F3: restores held posts. The time is the original one when it's at least 10 minutes away, else the channel's
 * next free slot. Per organization and per 30: one re-read (FR-F7: a post the user changed is released, not edited),
 * then one edit document. A refused alias is re-read and retried once. Outcomes come back in `holdIds` order.
 * No slot → can't restore. A manual restore still re-reads, so a post the user scheduled by hand can't stay stuck; an
 * automatic one doesn't, because it retries and would spend the shared budget each time.
 */
export function restore(deps: HoldDeps, userId: number, holdIds: number[], trigger: Trigger): Promise<RestoreOutcome[]> {
  return withUserLock(userId, async () => {
    const { db } = deps;
    const outcomes = new Map<number, RestoreOutcome>();
    const ready: Planned[] = [];
    const noSlot: { hold: Hold; why: string; orgId: string }[] = [];
    // Slots given out in this call, per channel, so two restores never share one.
    const taken = new Map<string, Date[]>();
    for (const holdId of new Set(holdIds)) {
      const found = getHold(db, userId, holdId);
      if (!found) outcomes.set(holdId, { holdId, kind: 'not_found' });
      else if (found.state !== 'held') outcomes.set(holdId, { holdId, kind: 'failed', message: NOT_HELD });
      else {
        const plan = planTime(db, userId, found, taken.get(found.channelId) ?? [], deps.now());
        if ('why' in plan && trigger === 'manual') noSlot.push({ hold: found, why: plan.why, orgId: found.orgId });
        else if ('why' in plan) outcomes.set(holdId, cantRestore(deps, userId, found, plan.why, trigger));
        else {
          taken.set(found.channelId, [...(taken.get(found.channelId) ?? []), plan.at]);
          ready.push({ hold: found, ...plan });
        }
      }
    }
    if (ready.length > 0) {
      const grantId = grantFor(db, userId);
      for (const chunk of chunksByOrg(ready.map((r) => ({ ...r, orgId: r.hold.orgId })))) {
        for (const outcome of await restoreChunk(deps, grantId, userId, chunk, trigger)) outcomes.set(outcome.holdId, outcome);
      }
    }
    if (noSlot.length > 0) {
      const grantId = grantFor(db, userId);
      for (const chunk of chunksByOrg(noSlot)) {
        for (const outcome of await settleNoSlot(deps, grantId, userId, chunk, trigger)) outcomes.set(outcome.holdId, outcome);
      }
    }
    return holdIds.map((id) => outcomes.get(id)!);
  });
}

type Planned = { hold: Hold; at: Date; slot: boolean };

/** The restore time from the cache: the original, or the next slot not already taken. */
function planTime(db: Database, userId: number, hold: Hold, taken: Date[], now: Date): { at: Date; slot: boolean } | { why: string } {
  const channel = channelForRestore(db, userId, hold.channelId);
  const timeZone = channel?.timeZone ?? 'UTC';
  const time = restoreTime({
    originalDueAt: new Date(hold.originalDueAt),
    schedule: channel?.schedule ?? [],
    timeZone,
    occupied: [...occupiedTimes(db, userId, hold.channelId, hold.postId), ...heldOriginalTimes(db, userId, hold.channelId, hold.id), ...taken],
    now: new Date(now.getTime() + PLAN_MARGIN_MS),
  });
  if (time) return { at: time.at, slot: time.kind === 'slot' };
  return { why: isKnownTimeZone(timeZone) ? NO_SLOT : 'Unknown channel time zone' };
}

/** FR-F7 for a post with nowhere to go: released if the user changed it, else can't restore. A failed read releases nothing. */
async function settleNoSlot(deps: HoldDeps, grantId: number, userId: number, chunk: { hold: Hold; why: string }[], trigger: Trigger): Promise<RestoreOutcome[]> {
  const { db } = deps;
  let reads: (ReadPost | null)[] | undefined;
  try {
    reads = await readPosts(deps.gateway, grantId, chunk.map((c) => c.hold.postId), 'restore read');
  } catch (err) {
    if (!(err instanceof BufferError || err instanceof RateLimitedError)) throw err;
  }
  return chunk.map(({ hold, why }, i) => {
    if (!reads) return { ...cantRestore(deps, userId, hold, why, trigger), final: true as const };
    if (stillHeld(db, userId, hold, reads[i] ?? null)) return cantRestore(deps, userId, hold, why, trigger);
    releaseHold(db, userId, hold.id, deps.now());
    logActivity(db, userId, 'release', CHANGED_BY_YOU, { postId: hold.postId, holdId: hold.id, trigger }, deps.now());
    return { holdId: hold.id, kind: 'released' };
  });
}

function cantRestore(deps: HoldDeps, userId: number, hold: Hold, why: string, trigger: Trigger): Extract<RestoreOutcome, { kind: 'cant_restore' }> {
  const message = why.slice(0, MAX_BUFFER_MESSAGE);
  setHoldError(deps.db, userId, hold.id, message, deps.now());
  logActivity(deps.db, userId, 'cant_restore', `Can't restore: ${message}`, { postId: hold.postId, holdId: hold.id, trigger }, deps.now());
  return { holdId: hold.id, kind: 'cant_restore', why: message };
}

async function restoreChunk(deps: HoldDeps, grantId: number, userId: number, chunk: Planned[], trigger: Trigger): Promise<RestoreOutcome[]> {
  const { db } = deps;
  const outcomes: RestoreOutcome[] = [];
  const reread = async (planned: Planned[], purpose: string): Promise<(ReadPost | null)[] | undefined> => {
    try {
      return await readPosts(deps.gateway, grantId, planned.map((p) => p.hold.postId), purpose);
    } catch (err) {
      // A failed re-read says nothing about the post: never release on it (FR-F7 needs a real answer).
      if (!(err instanceof BufferError || err instanceof RateLimitedError)) throw err;
      return undefined;
    }
  };
  /** FR-F7, then the WAL row: a post the user changed is released; one still held gets its edit. */
  const prepare = (planned: Planned[], reads: (ReadPost | null)[]) =>
    planned.flatMap((p, i) => {
      const read = reads[i] ?? null;
      const refs = { postId: p.hold.postId, holdId: p.hold.id, trigger };
      if (!stillHeld(db, userId, p.hold, read)) {
        releaseHold(db, userId, p.hold.id, deps.now());
        logActivity(db, userId, 'release', CHANGED_BY_YOU, refs, deps.now());
        outcomes.push({ holdId: p.hold.id, kind: 'released' });
        return [];
      }
      // The tags as the user has them now, minus the held tag: a tag added to the held draft stays (invariant 4).
      const heldTagId = p.hold.tagless ? undefined : heldTagFor(db, userId, p.hold.orgId, heldTagName(p.hold.reason));
      const input = restoreEdit(read!, read!.tagIds.filter((id) => id !== heldTagId), p.at.toISOString());
      const { writeId } = startWrite(db, userId, p.hold.id, 'restore', input, deps.now());
      return [{ planned: p, input, writeId, refs }];
    });

  const reads = await reread(chunk, 'restore read');
  if (!reads) {
    for (const p of chunk) {
      setHoldError(db, userId, p.hold.id, REREAD_FAILED, deps.now());
      logActivity(db, userId, 'restore_failed', `Restore failed: ${REREAD_FAILED}`, { postId: p.hold.postId, holdId: p.hold.id }, deps.now());
      outcomes.push({ holdId: p.hold.id, kind: 'failed', message: REREAD_FAILED, final: true });
    }
    return outcomes;
  }

  const finish = (item: ReturnType<typeof prepare>[number], result: Sent, final: boolean): 'retry' | undefined => {
    const { planned, writeId, refs } = item;
    if (result.ok === 'unknown') {
      logActivity(db, userId, 'restore_uncertain', "Buffer didn't confirm the restore; Lastcall will check again", refs, deps.now());
      outcomes.push({ holdId: planned.hold.id, kind: 'uncertain' });
      return undefined;
    }
    if (!result.ok) {
      finishWrite(db, userId, writeId, `failed: ${result.message}`, 'held', result.message, deps.now());
      if (!final && !result.final) return 'retry';
      const refused = cantRestore(deps, userId, planned.hold, result.message, trigger);
      outcomes.push(result.final ? { ...refused, final: true } : refused);
      return undefined;
    }
    const at = planned.at.toISOString();
    finishWrite(db, userId, writeId, 'ok', 'restored', null, deps.now(), at);
    const message = planned.slot ? `Restored at the next free slot, ${at}` : 'Restored to its original time';
    logActivity(db, userId, 'restore', message, refs, deps.now());
    outcomes.push({ holdId: planned.hold.id, kind: 'restored', at, slot: planned.slot });
    return undefined;
  };

  const items = prepare(chunk, reads);
  if (items.length === 0) return outcomes;
  const sent = await sendAll(deps, grantId, items.map((i) => i.input), 'restore');
  const failed = items.filter((item, i) => finish(item, sent[i]!, false) === 'retry');
  if (failed.length === 0) return outcomes;

  // Partial batch failure (§11): one re-read and one more try. A second refusal is reported (Q12).
  const rereads = await reread(failed.map((f) => f.planned), 'restore retry read');
  if (!rereads) {
    for (const f of failed) outcomes.push({ ...cantRestore(deps, userId, f.planned.hold, REREAD_FAILED, trigger), final: true });
    return outcomes;
  }
  const again = prepare(failed.map((f) => f.planned), rereads);
  if (again.length === 0) return outcomes;
  const resent = await sendAll(deps, grantId, again.map((i) => i.input), 'restore retry');
  again.forEach((item, i) => finish(item, resent[i]!, true));
  return outcomes;
}

/** Why Lastcall wouldn't swap a held post's link, before anything reached Buffer. */
export type SwapRefusal = 'not_held' | 'bad_url' | 'same_url' | 'not_a_link' | 'other_stale' | 'not_fresh' | 'cant_check' | 'not_in_text' | 'in_card' | 'no_slot';
export type SwapOutcome =
  | { kind: 'swapped'; at: string; slot: boolean }
  | { kind: 'refused'; why: SwapRefusal; detail?: string }
  | { kind: 'released' }
  | { kind: 'failed'; message: string }
  | { kind: 'uncertain' };
export type SwapDeps = HoldDeps & { fetchPage: GatherDeps['fetchPage'] };

/** The longest new link Lastcall accepts. */
const MAX_URL = 2048;

/**
 * The link being swapped must be one of the post's own links, counted (not ignored) and Stale on its latest check, and
 * the post's other counted links must not be Stale: a swap that restored a post still carrying a dead link would
 * break the promise. Checked from the cache before the new link is fetched, and again under the lock.
 */
function swappable(db: Database, userId: number, postId: string, oldKey: string): SwapRefusal | undefined {
  const links = evidenceForPost(db, userId, postId).filter((l) => !l.ignored);
  const target = links.find((l) => matchKey(l.displayUrl) === oldKey);
  if (target?.verdict?.verdict !== 'stale') return 'not_a_link';
  if (links.some((l) => l !== target && l.verdict?.verdict === 'stale')) return 'other_stale';
  return undefined;
}

/**
 * Quick Swap (ADR-0009): the user swaps a held post's dead link for another one, and the post goes back to its time.
 * The new link is checked first and must be Fresh (never acts on Can't check). Then, as a restore does: the post is
 * re-read (FR-F7: a post the user changed in Buffer is released, not edited), the write is logged before it is sent,
 * and only a PostActionSuccess counts. The only words that change are the copies of the old link. One edit, no more.
 */
export async function swapLink(deps: SwapDeps, userId: number, holdId: number, oldUrl: string, newUrl: string): Promise<SwapOutcome> {
  const { db } = deps;
  const target = URL.parse(newUrl.trim());
  if (!target || !['http:', 'https:'].includes(target.protocol) || newUrl.length > MAX_URL || /\s/.test(newUrl.trim())) return { kind: 'refused', why: 'bad_url' };
  const url = target.href;
  if (url === URL.parse(oldUrl)?.href) return { kind: 'refused', why: 'same_url' };
  const before = getHold(db, userId, holdId);
  if (!before || before.state !== 'held') return { kind: 'refused', why: 'not_held' };
  const oldKey = matchKey(oldUrl);
  const unfit = swappable(db, userId, before.postId, oldKey);
  if (unfit) return { kind: 'refused', why: unfit };

  // The check runs outside the user's lock: it can take seconds, and it writes nothing.
  const checker = route(url);
  if (checker === 'shortener' || checker === 'unrouted') return { kind: 'refused', why: 'cant_check', detail: 'use the page’s full address' };
  const verdict = decide(await gatherEvidence({ fetchPage: deps.fetchPage, now: deps.now }, url), undefined, deps.now());
  if (verdict.verdict === 'cant_check' || verdict.verdict === 'checking') return { kind: 'refused', why: 'cant_check', detail: verdict.reason };
  if (verdict.verdict !== 'fresh') return { kind: 'refused', why: 'not_fresh', detail: verdict.reason };

  return withUserLock(userId, async () => {
    const hold = getHold(db, userId, holdId);
    if (!hold || hold.state !== 'held') return { kind: 'refused', why: 'not_held' } as const;
    const unfitNow = swappable(db, userId, hold.postId, oldKey);
    if (unfitNow) return { kind: 'refused', why: unfitNow } as const;
    const plan = planTime(db, userId, hold, [], deps.now());
    if ('why' in plan) return { kind: 'refused', why: 'no_slot', detail: plan.why } as const;
    const grantId = grantFor(db, userId);
    const refs = { postId: hold.postId, holdId: hold.id, trigger: 'manual' as const };
    let read: ReadPost | null;
    try {
      [read = null] = await readPosts(deps.gateway, grantId, [hold.postId], 'swap read', { cards: true });
    } catch (err) {
      if (!(err instanceof BufferError || err instanceof RateLimitedError)) throw err;
      return { kind: 'failed', message: REREAD_FAILED } as const;
    }
    if (!stillHeld(db, userId, hold, read)) {
      releaseHold(db, userId, hold.id, deps.now());
      logActivity(db, userId, 'release', CHANGED_BY_YOU, refs, deps.now());
      return { kind: 'released' } as const;
    }
    const heldTagId = hold.tagless ? undefined : heldTagFor(db, userId, hold.orgId, heldTagName(hold.reason));
    const at = plan.at.toISOString();
    // Lastcall never sends metadata, so a link that's also in the card would leave the card pointing at the dead page
    if (read!.cardUrls?.some((u) => matchKey(u) === oldKey)) return { kind: 'refused', why: 'in_card' } as const;
    const input = swapEdit(read!, oldKey, url, read!.tagIds.filter((id) => id !== heldTagId), at);
    if (!input) return { kind: 'refused', why: 'not_in_text' } as const;

    const { writeId } = startWrite(db, userId, hold.id, 'restore', input, deps.now());
    const [sent] = await sendAll(deps, grantId, [input], 'swap');
    if (sent!.ok === 'unknown') {
      logActivity(db, userId, 'restore_uncertain', "Buffer didn't confirm the swap; Lastcall will check again", refs, deps.now());
      return { kind: 'uncertain' } as const;
    }
    if (!sent!.ok) {
      finishWrite(db, userId, writeId, `failed: ${sent!.message}`, 'held', sent!.message, deps.now());
      setHoldError(db, userId, hold.id, `Swap failed: ${sent!.message}`.slice(0, MAX_BUFFER_MESSAGE), deps.now());
      logActivity(db, userId, 'restore_failed', `Swap failed: ${sent!.message}`, refs, deps.now());
      return { kind: 'failed', message: sent!.message } as const;
    }
    finishWrite(db, userId, writeId, 'ok', 'restored', null, deps.now(), at);
    const where = plan.slot ? `the next free slot, ${at}` : 'its original time';
    logActivity(db, userId, 'restore', `Swapped the link for ${target.host} and restored to ${where}`, { ...refs, newUrl: url }, deps.now());
    return { kind: 'swapped', at, slot: plan.slot } as const;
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
      const dueAt = state === 'restored' ? write.intendedDueAt : undefined;
      finishWrite(db, userId, write.id, `reconciled: ${state}`, state, state === 'failed' ? 'not confirmed by Buffer' : null, deps.now(), dueAt);
      // The answer was lost, so no email went out with the write (FR-G1): the settled change gets its email now.
      // A freeze sends no email, so neither does its reconcile: the user is watching the run.
      const frozen = found?.reason === 'frozen';
      const refs = { holdId: write.holdId };
      if (write.kind === 'hold' && state === 'held' && !frozen) enqueue(db, userId, 'held', `held:${write.holdId}`, write.postId, refs, deps.now());
      if (write.kind === 'restore' && state === 'restored') {
        enqueue(db, userId, 'restored', `restored:${write.holdId}`, write.postId, { ...refs, at: dueAt }, deps.now());
      }
      if (write.kind === 'hold' && state === 'failed' && !frozen) {
        enqueue(db, userId, 'stale', `stale-unconfirmed:${write.holdId}`, write.postId, { couldNotHold: "Buffer didn't confirm the hold" }, deps.now());
      }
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
  if (read?.status === 'scheduled' && sameTime(read.dueAt, write.intendedDueAt ?? found.originalDueAt)) return 'restored';
  if (stillHeld(db, userId, found, read)) return 'held';
  return 'released';
}
