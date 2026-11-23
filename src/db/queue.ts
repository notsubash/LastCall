import type { Database } from 'better-sqlite3';
import { PREFLIGHT_WINDOW_MINUTES } from '../config';
import { matchKey, route, type ExtractedLink } from '../core/url/links';
import type { VerdictValue } from '../core/verdict/decide';
import { logActivity } from './activity';
import { evidenceForPost, type LinkEvidence } from './checks';
import type { CachedPost, FreshPost } from '../sync/diff';
import type { ScheduleDay } from '../core/schedule/slots';
import type { SyncedChannel } from '../sync/parse';

// The cached queue: organizations, channels, posts and their links. Posts keep an 80-character excerpt and a hash,
// never the full text.

const PREFLIGHT_WINDOW_MS = PREFLIGHT_WINDOW_MINUTES * 60_000;

export type QueuePost = FreshPost & {
  channelId: string;
  status: 'scheduled' | 'draft';
  shareMode: string;
  excerpt: string;
  tagIds: string[];
  links: ExtractedLink[];
  assets: string[];
};

/** Replaces the user's organizations and stamps `users.orgs_synced_at`. */
export function saveOrganizations(db: Database, userId: number, orgs: { id: string; name: string }[], now: Date): void {
  db.transaction(() => {
    db.prepare('DELETE FROM organizations WHERE user_id = ?').run(userId);
    const insert = db.prepare('INSERT INTO organizations (user_id, id, name) VALUES (?, ?, ?)');
    for (const org of orgs) insert.run(userId, org.id, org.name);
    db.prepare('UPDATE users SET orgs_synced_at = ? WHERE id = ?').run(now.toISOString(), userId);
  })();
}

export function listOrganizations(db: Database, userId: number): { id: string; name: string }[] {
  return db.prepare('SELECT id, name FROM organizations WHERE user_id = ? ORDER BY id').all(userId) as {
    id: string;
    name: string;
  }[];
}

export function upsertChannels(db: Database, userId: number, orgId: string, channels: SyncedChannel[], now: Date): void {
  const upsert = db.prepare(
    `INSERT INTO channels (user_id, id, org_id, name, service, timezone, is_disconnected, posting_schedule, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, id) DO UPDATE SET org_id = excluded.org_id, name = excluded.name, service = excluded.service,
       timezone = excluded.timezone, is_disconnected = excluded.is_disconnected,
       posting_schedule = excluded.posting_schedule, fetched_at = excluded.fetched_at`,
  );
  db.transaction(() => {
    for (const c of channels) {
      const schedule = JSON.stringify(c.postingSchedule ?? []);
      upsert.run(userId, c.id, orgId, c.name, c.service, c.timezone, c.isDisconnected ? 1 : 0, schedule, now.toISOString());
    }
  })();
}

/** The channel's zone and posting schedule, for choosing a restore slot. */
export function channelForRestore(
  db: Database,
  userId: number,
  channelId: string,
): { timeZone: string; schedule: ScheduleDay[] } | undefined {
  const row = db.prepare('SELECT timezone, posting_schedule FROM channels WHERE user_id = ? AND id = ?').get(userId, channelId) as
    | { timezone: string | null; posting_schedule: string | null }
    | undefined;
  if (!row) return undefined;
  return { timeZone: row.timezone ?? 'UTC', schedule: row.posting_schedule ? (JSON.parse(row.posting_schedule) as ScheduleDay[]) : [] };
}

/** What a confirm page shows about the user's post, with its links' match keys. Undefined for another user's post. */
export function postSummary(
  db: Database,
  userId: number,
  postId: string,
): { excerpt: string; channelName: string; matchKeys: string[] } | undefined {
  const post = db
    .prepare(
      `SELECT p.text_excerpt, c.name FROM posts p LEFT JOIN channels c ON c.user_id = p.user_id AND c.id = p.channel_id
       WHERE p.user_id = ? AND p.id = ?`,
    )
    .get(userId, postId) as { text_excerpt: string; name: string | null } | undefined;
  if (!post) return undefined;
  const keys = db.prepare('SELECT match_key FROM post_links WHERE user_id = ? AND post_id = ? ORDER BY match_key').all(userId, postId) as {
    match_key: string;
  }[];
  return { excerpt: post.text_excerpt, channelName: post.name ?? 'Unknown channel', matchKeys: keys.map((k) => k.match_key) };
}

/** FR-F4 "Ignore this link": the link no longer counts toward the post's verdict. False for another user's post. */
export function ignoreLink(db: Database, userId: number, postId: string, matchKey: string, now: Date): boolean {
  const changed = db
    .prepare('UPDATE post_links SET ignored = 1 WHERE user_id = ? AND post_id = ? AND match_key = ?')
    .run(userId, postId, matchKey).changes;
  if (changed === 0) return false;
  logActivity(db, userId, 'link_ignored', `Ignored a link: ${hostOf(matchKey)}`, { postId, matchKey }, now);
  return true;
}

/** Watch an ignored link again: it counts toward the post. False when it isn't this user's ignored link. */
export function watchLink(db: Database, userId: number, postId: string, matchKey: string, now: Date): boolean {
  const changed = db
    .prepare('UPDATE post_links SET ignored = 0 WHERE user_id = ? AND post_id = ? AND match_key = ? AND ignored = 1')
    .run(userId, postId, matchKey).changes;
  if (changed === 0) return false;
  // Its latest verdict may be from before it was ignored: check it now, before any action reads it.
  db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ? AND next_check_at > ?').run(now.toISOString(), matchKey, now.toISOString());
  logActivity(db, userId, 'link_watched', `Watching a link again: ${hostOf(matchKey)}`, { postId, matchKey }, now);
  return true;
}

/** Queued posts of this user that carry `matchKey` in the asked ignore state. */
function queuedLinkPosts(db: Database, userId: number, matchKey: string, ignored: 0 | 1): string[] {
  const rows = db
    .prepare(
      `SELECT pl.post_id AS id FROM post_links pl
       JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
       WHERE pl.user_id = ? AND pl.match_key = ? AND pl.ignored = ? AND p.left_queue_at IS NULL`,
    )
    .all(userId, matchKey, ignored) as { id: string }[];
  return rows.map((row) => row.id);
}

/** Ignore this link on every queued post that still counts it. False when none do. */
export function ignoreLinks(db: Database, userId: number, matchKey: string, now: Date): boolean {
  const posts = queuedLinkPosts(db, userId, matchKey, 0);
  if (posts.length === 0) return false;
  for (const postId of posts) ignoreLink(db, userId, postId, matchKey, now);
  return true;
}

/** Watch this link again on every queued post where it is ignored. False when none are. */
export function watchLinks(db: Database, userId: number, matchKey: string, now: Date): boolean {
  const posts = queuedLinkPosts(db, userId, matchKey, 1);
  if (posts.length === 0) return false;
  for (const postId of posts) watchLink(db, userId, postId, matchKey, now);
  return true;
}

/** When the channel's other queued, scheduled posts are due: slots a restore must not take. */
export function occupiedTimes(db: Database, userId: number, channelId: string, exceptPostId: string): Date[] {
  const rows = db
    .prepare(
      `SELECT due_at FROM posts WHERE user_id = ? AND channel_id = ? AND id != ? AND status = 'scheduled'
         AND left_queue_at IS NULL AND due_at IS NOT NULL`,
    )
    .all(userId, channelId, exceptPostId) as { due_at: string }[];
  return rows.map((row) => new Date(row.due_at));
}

/** When this organization's channels were last read; the oldest channel counts. */
export function channelsFetchedAt(db: Database, userId: number, orgId: string): Date | undefined {
  const row = db.prepare('SELECT min(fetched_at) AS at FROM channels WHERE user_id = ? AND org_id = ?').get(userId, orgId) as {
    at: string | null;
  };
  return row.at === null ? undefined : new Date(row.at);
}

export function cachedChannels(db: Database, userId: number, orgId: string): { id: string; isDisconnected: boolean }[] {
  const rows = db.prepare('SELECT id, is_disconnected FROM channels WHERE user_id = ? AND org_id = ?').all(userId, orgId) as {
    id: string;
    is_disconnected: number;
  }[];
  return rows.map((row) => ({ id: row.id, isDisconnected: row.is_disconnected === 1 }));
}

export function cachedPosts(db: Database, userId: number, orgId: string): CachedPost[] {
  const rows = db
    .prepare(
      `SELECT p.id, p.due_at, p.text_hash, p.left_queue_at, json_group_array(l.match_key) FILTER (WHERE l.match_key IS NOT NULL) AS keys
       FROM posts p LEFT JOIN post_links l ON l.user_id = p.user_id AND l.post_id = p.id
       WHERE p.user_id = ? AND p.org_id = ?
       GROUP BY p.id`,
    )
    .all(userId, orgId) as { id: string; due_at: string; text_hash: string; left_queue_at: string | null; keys: string }[];
  return rows.map((row) => ({
    id: row.id,
    dueAt: row.due_at,
    textHash: row.text_hash,
    linkKeys: JSON.parse(row.keys) as string[],
    inQueue: row.left_queue_at === null,
  }));
}

/**
 * Upserts posts and their links (new links are due for a check now), stamped with `syncId`. Never marks other posts
 * as left the queue: the end-to-end script caches its own test posts this way, outside the sync window.
 */
export function upsertPosts(db: Database, userId: number, orgId: string, posts: QueuePost[], syncId: string, now: Date): void {
  const at = now.toISOString();
  const upsertPost = db.prepare(
    `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, share_mode, text_excerpt, text_hash, tag_ids,
       updated_at, last_seen_sync, left_queue_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
     ON CONFLICT (user_id, id) DO UPDATE SET org_id = excluded.org_id, channel_id = excluded.channel_id,
       status = excluded.status, due_at = excluded.due_at, share_mode = excluded.share_mode,
       text_excerpt = excluded.text_excerpt, text_hash = excluded.text_hash, tag_ids = excluded.tag_ids,
       updated_at = excluded.updated_at, last_seen_sync = excluded.last_seen_sync, left_queue_at = NULL`,
  );
  const clearLinks = db.prepare('DELETE FROM post_links WHERE user_id = ? AND post_id = ?');
  const insertPostLink = db.prepare('INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, ?, ?, ?)');
  const insertLink = db.prepare(
    `INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (match_key) DO UPDATE SET checker_id = excluded.checker_id`,
  );
  // FR-D4: a link's next check was set from the posts it had then (hourly while they were far off). A post due sooner
  // brings it forward to that post's pre-flight, or to now inside it, so its Last call check always lands.
  const wakeLink = db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ? AND next_check_at > ?');
  const preflightOf = (dueAt: string) => {
    const start = new Date(Date.parse(dueAt) - PREFLIGHT_WINDOW_MS).toISOString();
    return start > at ? start : at;
  };
  const postAssets = db.prepare('SELECT url FROM post_assets WHERE user_id = ? AND post_id = ?');
  const dropAsset = db.prepare('DELETE FROM post_assets WHERE user_id = ? AND post_id = ? AND url = ?');
  const insertAsset = db.prepare('INSERT OR IGNORE INTO post_assets (user_id, post_id, url) VALUES (?, ?, ?)');
  db.transaction(() => {
    for (const p of posts) {
      for (const { url } of postAssets.all(userId, p.id) as { url: string }[]) if (!p.assets.includes(url)) dropAsset.run(userId, p.id, url);
      for (const url of p.assets) insertAsset.run(userId, p.id, url);
      const tagIds = JSON.stringify(p.tagIds);
      upsertPost.run(userId, p.id, orgId, p.channelId, p.status, p.dueAt, p.shareMode, p.excerpt, p.textHash, tagIds, at, syncId);
      clearLinks.run(userId, p.id);
      for (const link of p.links) {
        const key = matchKey(link.url);
        insertPostLink.run(userId, p.id, key, link.source);
        insertLink.run(key, link.url, route(link.url), at);
        if (p.dueAt) {
          const wake = preflightOf(p.dueAt);
          wakeLink.run(wake, key, wake);
        }
      }
    }
  })();
}

/**
 * One transaction: upserts this sync's posts and their links, then marks cached posts this sync did not return as
 * left the queue, except posts with a live hold. Returns the IDs it marked.
 */
export function applyPosts(
  db: Database,
  userId: number,
  orgId: string,
  posts: QueuePost[],
  syncId: string,
  now: Date,
): { leftQueue: string[] } {
  const markLeft = db.prepare(
    `UPDATE posts SET left_queue_at = ?
     WHERE user_id = ? AND org_id = ? AND left_queue_at IS NULL AND last_seen_sync IS NOT ?
       AND NOT EXISTS (SELECT 1 FROM holds h WHERE h.user_id = posts.user_id AND h.post_id = posts.id
                       AND h.state IN ('holding', 'held', 'restoring'))
     RETURNING id`,
  );
  return db.transaction(() => {
    upsertPosts(db, userId, orgId, posts, syncId, now);
    const left = markLeft.all(now.toISOString(), userId, orgId, syncId) as { id: string }[];
    const dropAssets = db.prepare('DELETE FROM post_assets WHERE user_id = ? AND post_id = ?');
    for (const { id } of left) dropAssets.run(userId, id);
    return { leftQueue: left.map((row) => row.id) };
  })();
}

/** The user's sample posts still in the queue (FR-I2), oldest first. */
export function liveSampleIds(db: Database, userId: number): string[] {
  const rows = db
    .prepare(
      `SELECT s.post_id FROM sample_posts s JOIN posts p ON p.user_id = s.user_id AND p.id = s.post_id
       WHERE s.user_id = ? AND p.left_queue_at IS NULL ORDER BY s.created_at, s.post_id`,
    )
    .all(userId) as { post_id: string }[];
  return rows.map((row) => row.post_id);
}

/** The user's sample posts still in the queue in this organization (FR-I2), read by ID on every sync. */
export function cachedSampleIds(db: Database, userId: number, orgId: string): string[] {
  const rows = db
    .prepare(
      `SELECT s.post_id FROM sample_posts s JOIN posts p ON p.user_id = s.user_id AND p.id = s.post_id
       WHERE s.user_id = ? AND p.org_id = ? AND p.left_queue_at IS NULL ORDER BY s.post_id`,
    )
    .all(userId, orgId) as { post_id: string }[];
  return rows.map((row) => row.post_id);
}

export function heldTagIds(db: Database, userId: number, orgId: string): string[] {
  const rows = db.prepare('SELECT tag_id FROM held_tags WHERE user_id = ? AND org_id = ? ORDER BY name').all(userId, orgId) as {
    tag_id: string;
  }[];
  return rows.map((row) => row.tag_id);
}

export type TimelineRow = {
  postId: string;
  channelName: string;
  service: string;
  timezone: string;
  channelDisconnected: boolean;
  dueAt: string;
  excerpt: string;
  hosts: string[];
  /** One per link, in match-key order; undefined means the link has no check yet. */
  linkVerdicts: (VerdictValue | undefined)[];
  /** The first Stale link's reason. */
  staleReason?: string;
  /** Each link with its latest verdict and cited evidence (the evidence drawer). */
  links?: LinkEvidence[];
  /** A sample post Lastcall made (FR-I2). */
  sample?: true;
  /** What's wrong with the post's images or videos (FR-C4). Notify-only. */
  mediaProblems?: string[];
  /** ADR-0011: what's wrong with the link cards of this post's links. Notify-only. */
  cardProblems?: string[];
  /**
   * Why a held post hasn't gone back yet, when it's waiting on Lastcall: its links are Fresh again and one more check
   * (`at`) confirms them, or automatic actions on sample posts are paused until `at` (set by the Timeline route).
   */
  restoreWait?: { kind: 'confirming' | 'paused'; at: string };
  /** The post's latest hold, in any state. */
  hold?: { id: number; state: string; reason: string; originalDueAt: string; tagless: boolean; lastError?: string; updatedAt?: string };
};

/** The user's posts still in the queue, by due time, with their channel, links' latest verdicts and latest hold. */
/** The user's queue as the Timeline shows it; with `channelId`, that channel's posts only (Insights' filter). */
export function listTimeline(db: Database, userId: number, channelId?: string): TimelineRow[] {
  const posts = db
    .prepare(
      `SELECT p.id, p.due_at, p.text_excerpt, c.name, c.service, c.timezone, c.is_disconnected,
         EXISTS (SELECT 1 FROM sample_posts s WHERE s.user_id = p.user_id AND s.post_id = p.id) AS sample
       FROM posts p LEFT JOIN channels c ON c.user_id = p.user_id AND c.id = p.channel_id
       WHERE p.user_id = ? AND p.left_queue_at IS NULL AND (? IS NULL OR p.channel_id = ?)
       ORDER BY p.due_at, p.id`,
    )
    .all(userId, channelId ?? null, channelId ?? null) as {
    id: string;
    due_at: string;
    text_excerpt: string;
    name: string | null;
    service: string | null;
    timezone: string | null;
    is_disconnected: number | null;
    sample: number;
  }[];
  const links = db.prepare(
    `SELECT l.display_url, pl.ignored,
       (SELECT json_object('verdict', v.verdict, 'reason', v.reason) FROM verdicts v
        WHERE v.match_key = pl.match_key ORDER BY v.decided_at DESC, v.id DESC LIMIT 1) AS latest
     FROM post_links pl JOIN links l ON l.match_key = pl.match_key
     WHERE pl.user_id = ? AND pl.post_id = ? ORDER BY pl.match_key`,
  );
  const assetProblems = db.prepare('SELECT DISTINCT problem FROM post_assets WHERE user_id = ? AND post_id = ? AND problem IS NOT NULL ORDER BY problem');
  const linkCardProblems = db.prepare(
    `SELECT DISTINCT l.card_problem AS problem FROM post_links pl JOIN links l ON l.match_key = pl.match_key
     WHERE pl.user_id = ? AND pl.post_id = ? AND l.card_problem IS NOT NULL ORDER BY l.card_problem`,
  );
  const latestHold = db.prepare(
    'SELECT id, state, reason, original_due_at, tagless, last_error, updated_at FROM holds WHERE user_id = ? AND post_id = ? ORDER BY id DESC LIMIT 1',
  );

  return posts.map((p) => {
    const rows = links.all(userId, p.id) as { display_url: string; ignored: number; latest: string | null }[];
    type Latest = { verdict: VerdictValue; reason: string | null };
    // An ignored link stays in the drawer but not in the post verdict (FR-F4).
    const verdicts = rows.filter((r) => r.ignored === 0).map((r) => (r.latest === null ? undefined : (JSON.parse(r.latest) as Latest)));
    const row: TimelineRow = {
      postId: p.id,
      channelName: p.name ?? 'Unknown channel',
      service: p.service ?? '',
      timezone: p.timezone ?? 'UTC',
      channelDisconnected: p.is_disconnected === 1,
      dueAt: p.due_at,
      excerpt: p.text_excerpt,
      hosts: [...new Set(rows.map((r) => hostOf(r.display_url)))],
      linkVerdicts: verdicts.map((v) => v?.verdict),
      links: evidenceForPost(db, userId, p.id),
    };
    if (p.sample === 1) row.sample = true;
    const problems = (assetProblems.all(userId, p.id) as { problem: string }[]).map((a) => a.problem);
    if (problems.length > 0) row.mediaProblems = problems;
    const cards = (linkCardProblems.all(userId, p.id) as { problem: string }[]).map((c) => c.problem);
    if (cards.length > 0) row.cardProblems = cards;
    const stale = verdicts.find((v) => v?.verdict === 'stale');
    if (stale) row.staleReason = stale.reason ?? '';
    const hold = latestHold.get(userId, p.id) as
      | { id: number; state: string; reason: string; original_due_at: string; tagless: number; last_error: string | null; updated_at: string }
      | undefined;
    if (hold) {
      row.hold = { id: hold.id, state: hold.state, reason: hold.reason, originalDueAt: hold.original_due_at, tagless: hold.tagless === 1, updatedAt: hold.updated_at };
      if (hold.last_error !== null) row.hold.lastError = hold.last_error;
    }
    return row;
  });
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
