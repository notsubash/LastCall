import { randomUUID } from 'node:crypto';
import { createSamplePost, findTag } from '../buffer/client';
import { BufferError, RateLimitedError } from '../buffer/gateway';
import type { Reason } from '../core/evidence';
import { heldTagName } from '../core/edits/edits';
import { logActivity } from '../db/activity';
import { heldTagFor, saveHeldTag } from '../db/holds';
import { upsertPosts } from '../db/queue';
import { setRule } from '../db/rules';
import { TOGGLES } from '../demo/toggles';
import { toQueuePost } from '../sync/sync';
import type { HoldDeps } from './holdEngine';
import { withUserLock } from './userLock';

// "Try it with a sample post" (FR-I2, D3): a scheduled post 6 months ahead linking a demo item, made in one Buffer
// request, plus the held tag on first use. Buffer may delete only these posts (FR-F8).

export type SampleDeps = HoldDeps & { shopHost: string };

/** The demo items a sample may link, with the Stale reasons each can show. The first reason names the pre-made tag. */
export const SAMPLE_ITEMS: Record<string, { label: string; reasons: Reason[] }> = {
  'lastcall-tee': { label: 'Lastcall Tee (in stock / sold out)', reasons: ['sold out'] },
  'harbour-gig': { label: 'Harbour Gig (on sale / sold out / cancelled)', reasons: ['event sold out', 'event cancelled'] },
  barista: { label: 'Barista job (open / closed)', reasons: ['job closed'] },
  'tidewater-cap': { label: 'Tidewater Cap (live / deleted)', reasons: ['page gone'] },
};

export const MAX_SAMPLES = 3;
const DAY_MS = 86_400_000;
/** About 6 months: far from any real post, never near publishing. */
const SAMPLE_DAYS = 183;

export type SampleOutcome =
  | { kind: 'created'; postId: string }
  | { kind: 'refused'; why: 'unknown channel' | 'disconnected' | 'limit' | 'unknown item' }
  | { kind: 'failed'; message: string };

/** Under the user lock: the limit check and the create can't interleave with another create, a hold or a sync. */
export function createSample(deps: SampleDeps, userId: number, input: { channelId: string; item: string; autoHold: boolean }): Promise<SampleOutcome> {
  return withUserLock(userId, () => create(deps, userId, input));
}

async function create(deps: SampleDeps, userId: number, input: { channelId: string; item: string; autoHold: boolean }): Promise<SampleOutcome> {
  const { db } = deps;
  const item = SAMPLE_ITEMS[input.item];
  if (!item) return { kind: 'refused', why: 'unknown item' };
  const channel = db.prepare('SELECT org_id, is_disconnected FROM channels WHERE user_id = ? AND id = ?').get(userId, input.channelId) as
    | { org_id: string; is_disconnected: number }
    | undefined;
  if (!channel) return { kind: 'refused', why: 'unknown channel' };
  if (channel.is_disconnected) return { kind: 'refused', why: 'disconnected' };
  const live = db
    .prepare('SELECT count(*) AS n FROM sample_posts s JOIN posts p ON p.user_id = s.user_id AND p.id = s.post_id WHERE s.user_id = ? AND p.left_queue_at IS NULL')
    .get(userId) as { n: number };
  if (live.n >= MAX_SAMPLES) return { kind: 'refused', why: 'limit' };

  const grant = db.prepare("SELECT id FROM grants WHERE user_id = ? AND status = 'active'").get(userId) as { id: number } | undefined;
  if (!grant) return { kind: 'failed', message: 'Sign in again' };
  const orgId = channel.org_id;
  const tagName = heldTagName(item.reasons[0]!);
  const now = deps.now();
  const post = {
    channelId: input.channelId,
    text: `Lastcall test post. Safe to delete. https://${deps.shopHost}${TOGGLES[input.item]!.path}`,
    schedulingType: 'automatic' as const,
    mode: 'customScheduled' as const,
    dueAt: new Date(now.getTime() + SAMPLE_DAYS * DAY_MS).toISOString(),
  };
  const withTag = heldTagFor(db, userId, orgId, tagName) === undefined;
  const result = await createSamplePost(deps.gateway, grant.id, userId, post, withTag ? { orgId, name: tagName } : undefined);

  if (result.tag?.ok) saveHeldTag(db, userId, orgId, tagName, result.tag.value.id);
  else if (result.tag) await adoptExistingTag(deps, grant.id, userId, orgId, tagName);
  if (!result.post.ok) return { kind: 'failed', message: result.post.message || result.post.type };

  const created = result.post.value;
  const status = created.status === 'draft' ? 'draft' : 'scheduled';
  const queued = toQueuePost({ ...created, channelId: input.channelId, status, metadata: null });
  upsertPosts(db, userId, orgId, [queued], `sample-${randomUUID()}`, deps.now());
  if (input.autoHold) {
    for (const reason of item.reasons) setRule(db, userId, reason, 'hold', deps.shopHost);
  }
  logActivity(db, userId, 'sample_created', 'Created a sample post', { postId: created.id }, deps.now());
  return { kind: 'created', postId: created.id };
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
