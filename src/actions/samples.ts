import { randomUUID } from 'node:crypto';
import { createSamplePost, deletePosts, findTag, type CreatedPost, type SamplePostInput } from '../buffer/client';
import { PAGE_SIZE, syncDocument } from '../buffer/documents';
import { BufferError, RateLimitedError, request, SignInAgainError } from '../buffer/gateway';
import type { Reason } from '../core/evidence';
import { heldTagName } from '../core/edits/edits';
import { logActivity } from '../db/activity';
import { finishLoggedWrite, heldTagFor, liveHold, releaseHold, saveHeldTag } from '../db/holds';
import { getGrantForUser } from '../db/accounts';
import { liveSampleIds, upsertPosts } from '../db/queue';
import { setRule } from '../db/rules';
import { demoPath } from '../demo/toggles';
import { parseSyncPage } from '../sync/parse';
import { toQueuePost } from '../sync/sync';
import type { HoldDeps } from './holdEngine';
import { withUserLock } from './userLock';

// "Try it with a sample post" (FR-I2, D3): a scheduled post 6 months ahead linking a demo item, made in one Buffer
// request, plus the held tag on first use. Buffer may delete only these posts (FR-F8).

export type SampleDeps = HoldDeps & { shopHost: string };

/** The demo items a sample may link, with the Stale reasons each can show. The first reason names the pre-made tag. */
export const SAMPLE_ITEMS: Record<string, { label: string; reasons: Reason[] }> = {
  'lastcall-tee': { label: 'Lastcall Tee (in stock / sold out)', reasons: ['sold out'] },
  'lastcall-live': { label: 'Lastcall Live (on sale / sold out / cancelled)', reasons: ['event sold out', 'event cancelled'] },
  barista: { label: 'Barista job (open / closed)', reasons: ['job closed'] },
  'lastcall-cap': { label: 'Lastcall Cap (live / deleted)', reasons: ['page gone'] },
};

export const MAX_SAMPLES = 3;
const DAY_MS = 86_400_000;
/** About 6 months: far from any real post, never near publishing. */
const SAMPLE_DAYS = 183;
const MINUTE_MS = 60_000;
const SAMPLE_OPENING = 'Lastcall test post. Safe to delete.';

export type SampleOutcome =
  | { kind: 'created'; postId: string }
  | { kind: 'refused'; why: 'unknown channel' | 'disconnected' | 'limit' | 'unknown item' }
  | { kind: 'failed'; message: string };

/** Under the user lock: the limit check and the create can't interleave with another create, a hold or a sync. */
/** `copy` is the user's personal copy code: the sample links their own copy of the item, so nobody else's toggle holds it. */
export type SampleInput = { channelId: string; item: string; autoHold: boolean; copy?: string };

export function createSample(deps: SampleDeps, userId: number, input: SampleInput): Promise<SampleOutcome> {
  return withUserLock(userId, () => create(deps, userId, input));
}

async function create(deps: SampleDeps, userId: number, input: SampleInput): Promise<SampleOutcome> {
  const { db } = deps;
  const item = SAMPLE_ITEMS[input.item];
  if (!item) return { kind: 'refused', why: 'unknown item' };
  const channel = db.prepare('SELECT org_id, is_disconnected FROM channels WHERE user_id = ? AND id = ?').get(userId, input.channelId) as
    | { org_id: string; is_disconnected: number }
    | undefined;
  if (!channel) return { kind: 'refused', why: 'unknown channel' };
  if (channel.is_disconnected) return { kind: 'refused', why: 'disconnected' };
  if (liveSampleIds(db, userId).length >= MAX_SAMPLES) return { kind: 'refused', why: 'limit' };

  const grant = getGrantForUser(db, userId);
  if (grant?.status !== 'active') throw new SignInAgainError('Sign in again');
  const orgId = channel.org_id;
  const tagName = heldTagName(item.reasons[0]!);
  const now = deps.now();
  const post = {
    channelId: input.channelId,
    text: `${SAMPLE_OPENING} https://${deps.shopHost}${demoPath(input.copy ? `${input.item}~${input.copy}` : input.item)}`,
    schedulingType: 'automatic' as const,
    mode: 'customScheduled' as const,
    // Whole minutes: Buffer may not keep seconds, and the recovery read below matches on the minute.
    dueAt: new Date(Math.floor((now.getTime() + SAMPLE_DAYS * DAY_MS) / MINUTE_MS) * MINUTE_MS).toISOString(),
  };
  const withTag = heldTagFor(db, userId, orgId, tagName) === undefined;
  let result: Awaited<ReturnType<typeof createSamplePost>>;
  try {
    result = await createSamplePost(deps.gateway, grant.id, userId, post, withTag ? { orgId, name: tagName } : undefined);
  } catch (err) {
    // A lost answer (network, 5xx, bad body): Buffer may have made the post. Find it, or it would sit 6 months out,
    // past every sync window, where "Delete sample posts" could never reach it.
    const found = err instanceof BufferError ? await findCreated(deps, grant.id, orgId, post) : undefined;
    if (!found) throw err;
    db.prepare('INSERT OR IGNORE INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(userId, found.id, deps.now().toISOString());
    settleRecovered(db, userId, found.id, deps.now());
    result = { post: { ok: true, value: found } };
  }

  if (result.tag?.ok) saveHeldTag(db, userId, orgId, tagName, result.tag.value.id);
  else if (result.tag) await adoptExistingTag(deps, grant.id, userId, orgId, tagName);
  if (!result.post.ok) return { kind: 'failed', message: result.post.message || result.post.type };

  const created = result.post.value;
  const status = created.status === 'draft' ? 'draft' : 'scheduled';
  const queued = toQueuePost({ ...created, channelId: input.channelId, status, metadata: null });
  upsertPosts(db, userId, orgId, [queued], `sample-${randomUUID()}`, deps.now());
  // The box sets the demo shop's rule either way: unticked must undo an earlier tick, and beat a general hold rule
  for (const reason of item.reasons) setRule(db, userId, reason, input.autoHold ? 'hold' : 'notify', deps.shopHost);
  logActivity(db, userId, 'sample_created', 'Created a sample post', { postId: created.id }, deps.now());
  return { kind: 'created', postId: created.id };
}

/**
 * "Delete sample posts" (P4-06): every live sample of this user in one aliased request. Each deleted one leaves the
 * queue and stops being tracked; a live hold on it is released. A sample Buffer didn't delete stays.
 */
export async function deleteSamples(deps: SampleDeps, userId: number): Promise<{ deleted: number; failed: number }> {
  const { db } = deps;
  return withUserLock(userId, async () => {
    const ids = liveSampleIds(db, userId);
    if (ids.length === 0) return { deleted: 0, failed: 0 };
    const grant = getGrantForUser(db, userId);
    if (grant?.status !== 'active') throw new SignInAgainError('Sign in again');

    const results = await deletePosts(deps.gateway, grant.id, userId, ids, 'delete samples');
    const deleted = ids.filter((_, i) => results[i]!.ok);
    const now = deps.now();
    db.transaction(() => {
      for (const id of deleted) {
        db.prepare('UPDATE posts SET left_queue_at = ? WHERE user_id = ? AND id = ?').run(now.toISOString(), userId, id);
        db.prepare('DELETE FROM sample_posts WHERE user_id = ? AND post_id = ?').run(userId, id);
        const hold = liveHold(db, userId, id);
        if (hold) {
          releaseHold(db, userId, hold.id, now);
          logActivity(db, userId, 'hold_released', 'Sample post deleted', { postId: id, holdId: hold.id }, now);
        }
      }
    })();
    return { deleted: deleted.length, failed: ids.length - deleted.length };
  });
}

/**
 * The sample post Buffer made on this channel within a minute of its time, read in one request; undefined if none.
 * Matched on the sample's opening words, not the whole text: Buffer may shorten the link.
 */
async function findCreated(deps: SampleDeps, grantId: number, orgId: string, post: SamplePostInput): Promise<CreatedPost | undefined> {
  try {
    const at = Date.parse(post.dueAt);
    const variables = { org: orgId, start: new Date(at - MINUTE_MS).toISOString(), end: new Date(at + MINUTE_MS).toISOString(), first: PAGE_SIZE };
    const page = parseSyncPage(await request(deps.gateway, grantId, syncDocument({ channels: false, held: false }), variables, 'find sample'));
    const match = page.upcoming.find(
      (p) => p.channelId === post.channelId && p.text.startsWith(SAMPLE_OPENING) && Math.abs(Date.parse(p.dueAt) - at) <= MINUTE_MS,
    );
    return match && { id: match.id, status: match.status, dueAt: match.dueAt, text: match.text, shareMode: match.shareMode, tagIds: match.tagIds };
  } catch (err) {
    if (err instanceof BufferError || err instanceof RateLimitedError) return undefined;
    throw err;
  }
}

/** The lost create's WAL row: the newest unsettled one, now known to have worked. */
function settleRecovered(db: SampleDeps['db'], userId: number, postId: string, now: Date): void {
  const row = db
    .prepare("SELECT id FROM buffer_writes WHERE user_id = ? AND kind = 'createPost' AND result IS NULL ORDER BY id DESC LIMIT 1")
    .get(userId) as { id: number } | undefined;
  if (row) finishLoggedWrite(db, userId, row.id, `ok:${postId} (recovered)`, now);
}

/** Creating the tag failed: it may exist already (an earlier sample, a deleted account). One read finds it. */
async function adoptExistingTag(deps: SampleDeps, grantId: number, userId: number, orgId: string, name: string): Promise<void> {
  try {
    const existing = await findTag(deps.gateway, grantId, orgId, name);
    if (existing) saveHeldTag(deps.db, userId, orgId, name, existing);
  } catch (err) {
    // The hold engine tries again on first use.
    if (!(err instanceof BufferError || err instanceof RateLimitedError)) throw err;
  }
}
