import { createHash, randomUUID } from 'node:crypto';
import { withUserLock } from '../actions/userLock';
import type { Database } from 'better-sqlite3';
import { ACCOUNT, PAGE_SIZE, syncDocument } from '../buffer/documents';
import { BufferError, RateLimitedError, request, SignInAgainError, type GatewayDeps } from '../buffer/gateway';
import { extractLinks, matchKey } from '../core/url/links';
import { getGrantForUser } from '../db/accounts';
import { logActivity } from '../db/activity';
import {
  applyPosts,
  cachedChannels,
  cachedSampleIds,
  cachedPosts,
  channelsFetchedAt,
  heldTagIds,
  listOrganizations,
  saveOrganizations,
  upsertChannels,
  type QueuePost,
} from '../db/queue';
import { diffSync, type Change } from './diff';
import { parseSyncPage, type SyncedChannel, type SyncedPost } from './parse';

export type SyncDeps = { db: Database; gateway: GatewayDeps; now: () => Date };
export type SyncTrigger = 'sign-in' | 'app-open' | 'manual' | 'scheduled';

const DAY_MS = 24 * 3_600_000;
/** Sync reads the queue this far ahead (the Queue, GLOSSARY). */
export const SYNC_WINDOW_MS = 30 * DAY_MS;
const EXCERPT_CODE_POINTS = 80;

const MESSAGES: Record<Change['kind'], [kind: string, message: string]> = {
  new: ['post_new', 'New post in your queue'],
  text_edited: ['post_edited', 'Post text changed in Buffer'],
  links_changed: ['post_links_changed', 'Links in a post changed'],
  due_moved: ['post_due_moved', 'Post moved to a new time'],
  left_queue: ['post_left_queue', 'Post left the queue'],
  channel_disconnected: ['channel_disconnected', 'Channel disconnected in Buffer'],
};

/** Running syncs by user: a second call while one runs gets the same promise. */
const inFlight = new Map<number, Promise<{ requests: number; changes: number }>>();

/** Whether a sync of this user is running in this process. */
export const isSyncing = (userId: number): boolean => inFlight.has(userId);

/** Syncs the user's upcoming and held posts, one Sync request per organization and page. */
export function syncUser(deps: SyncDeps, userId: number, trigger: SyncTrigger): Promise<{ requests: number; changes: number }> {
  const running = inFlight.get(userId);
  if (running) return running;
  // Under the user lock: a sample created or deleted meanwhile can't be overwritten by this sync's older read.
  const flight = withUserLock(userId, () => run(deps, userId, trigger)).finally(() => inFlight.delete(userId));
  inFlight.set(userId, flight);
  return flight;
}

async function run(deps: SyncDeps, userId: number, trigger: SyncTrigger): Promise<{ requests: number; changes: number }> {
  const { db } = deps;
  const grant = getGrantForUser(db, userId);
  if (!grant) throw new SignInAgainError('Sign in again');

  const ledgerMark = (db.prepare('SELECT coalesce(max(id), 0) AS id FROM buffer_requests').get() as { id: number }).id;
  const startedAt = deps.now();
  const syncId = randomUUID();
  logActivity(db, userId, 'sync_started', 'Sync started', { trigger }, startedAt);

  try {
    const user = db.prepare('SELECT orgs_synced_at FROM users WHERE id = ?').get(userId) as { orgs_synced_at: string | null };
    if (isStale(user.orgs_synced_at, startedAt)) {
      type AccountData = { account: { organizations: { id: string; name: string }[] } };
      const data = await request<AccountData>(deps.gateway, grant.id, ACCOUNT, {}, 'sync organizations');
      saveOrganizations(db, userId, data.account.organizations, deps.now());
    }

    let changes = 0;
    for (const org of listOrganizations(db, userId)) {
      changes += await syncOrganization(deps, grant.id, userId, org.id, syncId);
    }

    const finishedAt = deps.now();
    const requests = (
      db.prepare('SELECT count(*) AS n FROM buffer_requests WHERE user_id = ? AND id > ?').get(userId, ledgerMark) as { n: number }
    ).n;
    logActivity(db, userId, 'sync_finished', 'Sync finished', { requests, changes }, finishedAt);
    db.prepare('UPDATE users SET last_sync_at = ? WHERE id = ?').run(finishedAt.toISOString(), userId);
    return { requests, changes };
  } catch (err) {
    if (err instanceof BufferError || err instanceof RateLimitedError) {
      logActivity(db, userId, 'sync_failed', `Sync failed: ${err.message.slice(0, 200)}`, undefined, deps.now());
    }
    throw err;
  }
}

/** One organization: Sync pages until the last, then diff, apply and log each change. Returns the change count. */
async function syncOrganization(deps: SyncDeps, grantId: number, userId: number, orgId: string, syncId: string): Promise<number> {
  const { db } = deps;
  const now = deps.now();
  const heldTags = heldTagIds(db, userId, orgId);
  const before = { posts: cachedPosts(db, userId, orgId), channels: cachedChannels(db, userId, orgId) };

  const base: Record<string, unknown> = {
    org: orgId,
    start: now.toISOString(),
    end: new Date(now.getTime() + SYNC_WINDOW_MS).toISOString(),
    first: PAGE_SIZE,
  };
  const samples = cachedSampleIds(db, userId, orgId);
  // Channels, held drafts and samples ride on the first page only.
  let opts = {
    channels: isStale(channelsFetchedAt(db, userId, orgId)?.toISOString() ?? null, now),
    held: heldTags.length > 0,
    samples: samples.length,
  };
  let after: string | null = null;
  let channels: SyncedChannel[] | undefined;
  const synced = new Map<string, SyncedPost>();
  do {
    const variables: Record<string, unknown> = { ...base };
    if (after !== null) variables.after = after;
    if (opts.held) variables.heldTags = heldTags;
    if (opts.samples > 0) samples.forEach((id, i) => (variables[`s${i}`] = id));
    // A sample deleted in Buffer answers not-found on its alias only.
    const data = await request(deps.gateway, grantId, syncDocument(opts), variables, 'sync', { partial: opts.samples > 0 });
    const page = parseSyncPage(data);
    channels ??= page.channels;
    // A held sample comes back through both `held` and its own alias.
    for (const p of [...page.upcoming, ...page.held, ...page.samples]) synced.set(p.id, p);
    after = page.next;
    opts = { channels: false, held: false, samples: 0 };
  } while (after !== null);

  if (channels) upsertChannels(db, userId, orgId, channels, now);
  const posts = [...synced.values()].map(toQueuePost);
  const found = diffSync(before, { posts, channels });
  const { leftQueue } = applyPosts(db, userId, orgId, posts, syncId, now);
  // A post with a live hold never leaves the queue, so only the posts applyPosts marked count.
  const left = new Set(leftQueue);
  const applied = found.filter((c) => c.kind !== 'left_queue' || left.has(c.postId));
  for (const change of applied) {
    const [kind, message] = MESSAGES[change.kind];
    const refs = change.kind === 'channel_disconnected' ? { channelId: change.channelId } : { postId: change.postId };
    logActivity(db, userId, kind, message, refs, now);
  }
  return applied.length;
}

/** A synced post as the cache keeps it: an excerpt and a hash, never the full text, plus its links. */
export function toQueuePost(p: SyncedPost): QueuePost {
  const links = extractLinks(p.text, p.metadata);
  return {
    id: p.id,
    dueAt: p.dueAt,
    textHash: createHash('sha256').update(p.text).digest('hex'),
    linkKeys: links.map((l) => matchKey(l.url)),
    channelId: p.channelId,
    status: p.status,
    shareMode: p.shareMode,
    excerpt: Array.from(p.text).slice(0, EXCERPT_CODE_POINTS).join(''),
    tagIds: p.tagIds,
    links,
    assets: p.assets ?? [],
  };
}

function isStale(at: string | null, now: Date): boolean {
  return at === null || now.getTime() - Date.parse(at) > DAY_MS;
}
