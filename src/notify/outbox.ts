import { reasonWords } from '../core/evidence';
import type { Database } from 'better-sqlite3';
import { logActivity } from '../db/activity';
import { getPostForHold, liveHold } from '../db/holds';
import { chatMessage, renderDigest, renderEmail, type EmailData, type EmailEvent, type PostLine } from './emails';
import type { Mailer } from './mailer';
import { open } from '../auth/seal';
import { postWebhook } from './webhook';

// The email outbox (W3.6): a notifications row per change, keyed so a change is emailed once, sent by the tick.
// The email is built at send time from the database, so it shows the post as it is now.

const BATCH = 20;
const MAX_ATTEMPTS = 5;
const DIGEST_HOUR = 8;
const CHAT_PER_USER = 5;
const CHAT_BUDGET_MS = 15_000;

const SOURCE_LABEL: Record<string, string> = {
  'shopify-feed': 'Shopify feed',
  jsonld: 'Structured data',
  http: 'Page status',
  'page-hints': 'Page hints',
  'youtube-oembed': 'YouTube',
  woocommerce: 'WooCommerce store',
  greenhouse: 'Greenhouse job list',
  lever: 'Lever job list',
  ashby: 'Ashby job list',
  smartrecruiters: 'SmartRecruiters posting',
  recruitee: 'Recruitee job list',
  shortener: 'Short link',
  'walled-host': 'Site',
};

/** The emails that go out whatever the user's email settings: chat can't fix a lost grant, and a welcome comes first. */
const ALWAYS_EMAILED = "('reconnect', 'welcome')";
/** Users who turned email off: honoured only while a team webhook is connected (setEmailOff, setWebhook). */
const EMAIL_OFF_USERS = 'SELECT u.id FROM users u WHERE u.email_off = 1 AND EXISTS (SELECT 1 FROM team_webhooks w WHERE w.user_id = u.id)';

/** Queues one email. False when this change was already queued (same dedupe key). */
export function enqueue(
  db: Database,
  userId: number,
  event: EmailEvent,
  dedupeKey: string,
  postId: string | null,
  refs: Record<string, unknown>,
  now: Date,
): boolean {
  return (
    db
      .prepare('INSERT OR IGNORE INTO notifications (user_id, event, dedupe_key, post_id, refs, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(userId, event, dedupeKey, postId, JSON.stringify(refs), now.toISOString()).changes === 1
  );
}

/** The one welcome email, on a user's first sign-in. Keyed per user ID (never reused), so it is queued once, ever. */
export function enqueueWelcome(db: Database, userId: number, now: Date): boolean {
  return enqueue(db, userId, 'welcome', `welcome:${userId}`, null, {}, now);
}

/**
 * One notice per hold whose original time passes while it is still held, so a post that missed its time never sits in
 * drafts unnoticed. A freeze is left out: the user chose it, and Unfreeze is theirs to press. Returns how many it queued.
 */
export function enqueuePastTime(db: Database, now: Date): number {
  const holds = db
    .prepare("SELECT id, user_id, post_id FROM holds WHERE state = 'held' AND reason <> 'frozen' AND original_due_at IS NOT NULL AND original_due_at <= ?")
    .all(now.toISOString()) as { id: number; user_id: number; post_id: string }[];
  return holds.filter((h) => enqueue(db, h.user_id, 'past_time', `past-time:${h.id}`, h.post_id, { holdId: h.id }, now)).length;
}

/** A queued post with a link the user still watches: one Lastcall checks. */
const WATCHED_POST = `SELECT p.id FROM posts p JOIN post_links pl ON pl.user_id = p.user_id AND pl.post_id = p.id AND pl.ignored = 0
  WHERE p.user_id = ? AND p.left_queue_at IS NULL ORDER BY p.due_at, p.id LIMIT 1`;

/** The user's queued posts and those with a watched link, once a read of the queue has finished; undefined before. */
function queueCounts(db: Database, userId: number): { posts: number; linked: number } | undefined {
  const user = db.prepare('SELECT last_sync_at FROM users WHERE id = ?').get(userId) as { last_sync_at: string | null } | undefined;
  if (!user?.last_sync_at) return undefined;
  return db
    .prepare(
      `SELECT count(*) AS posts, count(*) FILTER (WHERE EXISTS (
         SELECT 1 FROM post_links pl WHERE pl.user_id = p.user_id AND pl.post_id = p.id AND pl.ignored = 0)) AS linked
       FROM posts p WHERE p.user_id = ? AND p.left_queue_at IS NULL`,
    )
    .get(userId) as { posts: number; linked: number };
}

/**
 * The one email a welcome with nothing to check promised: queued when that user first has a post with a watched
 * link, naming the post. Once per user, ever. Returns how many it queued.
 */
export function enqueueFirstLink(db: Database, now: Date): number {
  const users = db
    .prepare("SELECT user_id FROM notifications WHERE event = 'welcome' AND sent_at IS NOT NULL AND json_extract(refs, '$.nothingToCheck') = 1")
    .all() as { user_id: number }[];
  const first = db.prepare(WATCHED_POST);
  return users.filter(({ user_id: userId }) => {
    const post = first.get(userId) as { id: string } | undefined;
    return post !== undefined && enqueue(db, userId, 'first_link', `first-link:${userId}`, post.id, {}, now);
  }).length;
}

type Row = { id: number; user_id: number; event: EmailEvent; post_id: string | null; refs: string | null; email: string };

/**
 * Sends up to 20 queued emails, oldest first. A failure is counted and retried next time, up to 5 attempts. A digest
 * user's changes wait for `sendDigests`, except reconnect (without it, Lastcall has stopped working for them) and
 * welcome. An email-off user's change is done, unemailed, once chat has posted it; while chat may still post it, it
 * waits. One chat can never post (queued before every webhook, or every webhook gave up after 5 tries) is emailed
 * at once, digest or not, so a user with email off still hears about every change somewhere.
 */
export async function sendPending(deps: { db: Database; mailer: Mailer; appBaseUrl: string; now: () => Date }): Promise<number> {
  const { db } = deps;
  db.prepare(
    `UPDATE notifications SET sent_at = ? WHERE sent_at IS NULL AND event NOT IN ${ALWAYS_EMAILED} AND user_id IN (${EMAIL_OFF_USERS})
     AND EXISTS (SELECT 1 FROM alert_deliveries d WHERE d.notification_id = notifications.id AND d.posted_at IS NOT NULL)`,
  ).run(deps.now().toISOString());
  // A webhook that may still post this change: connected before it, and not given up on it
  const chatMayPost = `EXISTS (SELECT 1 FROM team_webhooks w LEFT JOIN alert_deliveries d ON d.notification_id = n.id AND d.kind = w.kind
    WHERE w.user_id = n.user_id AND n.created_at > w.connected_at AND coalesce(d.attempts, 0) < ${MAX_ATTEMPTS})`;
  const emailOff = `n.event NOT IN ${ALWAYS_EMAILED} AND n.user_id IN (${EMAIL_OFF_USERS})`;
  const rows = db
    .prepare(
      `SELECT n.id, n.user_id, n.event, n.post_id, n.refs, u.email FROM notifications n JOIN users u ON u.id = n.user_id
       WHERE n.sent_at IS NULL AND n.attempts < ? AND NOT (${emailOff} AND ${chatMayPost})
       AND (u.digest_timezone IS NULL OR n.event IN ${ALWAYS_EMAILED} OR (${emailOff})) ORDER BY n.id LIMIT ?`,
    )
    .all(MAX_ATTEMPTS, BATCH) as Row[];
  let sent = 0;
  for (const row of rows) {
    let email: ReturnType<typeof renderEmail>;
    let data: EmailData;
    try {
      // Rendering is inside the try: a row that can't be built is a failed attempt, never a stuck outbox.
      const refs = (row.refs ? JSON.parse(row.refs) : {}) as Record<string, unknown>;
      data = emailData(db, row, refs);
      email = renderEmail(row.event, data, deps.appBaseUrl);
      await deps.mailer.send({ to: row.email, ...email });
    } catch (err) {
      db.prepare('UPDATE notifications SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      console.error(`Email failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      continue;
    }
    db.prepare('UPDATE notifications SET sent_at = ? WHERE id = ?').run(deps.now().toISOString(), row.id);
    // A welcome that had nothing to check promised one email when the first link arrives (enqueueFirstLink).
    if (row.event === 'welcome' && data.queue?.linked === 0) {
      db.prepare('UPDATE notifications SET refs = ? WHERE id = ?').run(JSON.stringify({ nothingToCheck: true }), row.id);
    }
    logActivity(db, row.user_id, 'email_sent', `Emailed you: ${email.subject}`, { notificationId: row.id }, deps.now());
    sent += 1;
  }
  return sent;
}

/**
 * ADR-0012: posts queued changes to their owners' team-alert webhooks (Discord, Slack or both), oldest first, with the
 * email's own words. At once, digest or not, and only changes made after that webhook was connected. Each service is
 * delivered on its own: at most 5 per user and service and 20 in all per run, and no new post after 15 s, so a slow
 * or broken webhook never holds up another user, another service or the scheduler. Each delivery is checked again
 * just before it goes: a webhook removed or replaced meanwhile gets nothing more. A failure is counted and retried,
 * up to 5 attempts per service.
 */
export async function sendChat(deps: { db: Database; fetch: typeof fetch; tokenKey: Buffer; appBaseUrl: string; now: () => Date }): Promise<number> {
  const { db } = deps;
  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT n.id, n.user_id, n.event, n.post_id, n.refs, u.email, w.kind, w.sealed,
                row_number() OVER (PARTITION BY n.user_id, w.kind ORDER BY n.id) AS nth
         FROM notifications n JOIN users u ON u.id = n.user_id
         JOIN team_webhooks w ON w.user_id = n.user_id AND n.created_at > w.connected_at
         LEFT JOIN alert_deliveries d ON d.notification_id = n.id AND d.kind = w.kind
         WHERE d.posted_at IS NULL AND coalesce(d.attempts, 0) < ?
       ) WHERE nth <= ? ORDER BY id, kind LIMIT ?`,
    )
    .all(MAX_ATTEMPTS, CHAT_PER_USER, BATCH) as (Row & { kind: 'discord' | 'slack'; sealed: string })[];
  const current = db.prepare(
    `SELECT 1 FROM team_webhooks w WHERE w.user_id = ? AND w.kind = ? AND w.sealed = ?
     AND NOT EXISTS (SELECT 1 FROM alert_deliveries d WHERE d.notification_id = ? AND d.kind = w.kind AND d.posted_at IS NOT NULL)`,
  );
  const failed = db.prepare(
    `INSERT INTO alert_deliveries (notification_id, kind, attempts) VALUES (?, ?, 1)
     ON CONFLICT (notification_id, kind) DO UPDATE SET attempts = attempts + 1`,
  );
  const posted = db.prepare(
    `INSERT INTO alert_deliveries (notification_id, kind, posted_at) VALUES (?, ?, ?)
     ON CONFLICT (notification_id, kind) DO UPDATE SET posted_at = excluded.posted_at WHERE posted_at IS NULL`,
  );
  const started = Date.now();
  let sent = 0;
  for (const row of rows) {
    if (Date.now() - started > CHAT_BUDGET_MS) break;
    if (!current.get(row.user_id, row.kind, row.sealed, row.id)) continue;
    const service = row.kind === 'slack' ? 'Slack' : 'Discord';
    let title: string;
    try {
      const url = open(row.sealed, deps.tokenKey);
      const data = emailData(db, row, (row.refs ? JSON.parse(row.refs) : {}) as Record<string, unknown>);
      const message = chatMessage(row.event, data, deps.appBaseUrl);
      title = message.title;
      await postWebhook(deps.fetch, url, message);
    } catch (err) {
      failed.run(row.id, row.kind);
      console.error(`Team alert failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      continue;
    }
    posted.run(row.id, row.kind, deps.now().toISOString());
    logActivity(db, row.user_id, 'chat_posted', `Posted to ${service}: ${title}`, { notificationId: row.id }, deps.now());
    sent += 1;
  }
  return sent;
}

/** The local day to send a digest for, if it's 8 o'clock in `timeZone` and today's hasn't gone out. An unknown zone is UTC. */
export function digestDay(timeZone: string, now: Date, sentDay: string | undefined): string | undefined {
  let parts: Intl.DateTimeFormatPart[];
  const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' };
  try {
    parts = new Intl.DateTimeFormat('en-CA', { ...options, timeZone }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).formatToParts(now);
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  const day = `${part('year')}-${part('month')}-${part('day')}`;
  return Number(part('hour')) === DIGEST_HOUR && day !== sentDay ? day : undefined;
}

/** FR-G3: one email per digest user with queued changes, in the hour after 08:00 in their zone, unless email is off. A failed send is retried. */
export async function sendDigests(deps: { db: Database; mailer: Mailer; appBaseUrl: string; now: () => Date }): Promise<number> {
  const { db } = deps;
  const users = db
    .prepare(
      `SELECT DISTINCT u.id, u.email, u.digest_timezone, u.digest_sent_day FROM users u JOIN notifications n ON n.user_id = u.id
       WHERE u.digest_timezone IS NOT NULL AND n.sent_at IS NULL AND n.attempts < ? AND n.event NOT IN ${ALWAYS_EMAILED}
       AND u.id NOT IN (${EMAIL_OFF_USERS})`,
    )
    .all(MAX_ATTEMPTS) as { id: number; email: string; digest_timezone: string; digest_sent_day: string | null }[];
  let sent = 0;
  for (const user of users) {
    const day = digestDay(user.digest_timezone, deps.now(), user.digest_sent_day ?? undefined);
    if (!day) continue;
    const rows = db
      .prepare(
        `SELECT n.id, n.user_id, n.event, n.post_id, n.refs, ? AS email FROM notifications n
         WHERE n.user_id = ? AND n.sent_at IS NULL AND n.attempts < ? AND n.event NOT IN ${ALWAYS_EMAILED} ORDER BY n.id`,
      )
      .all(user.email, user.id, MAX_ATTEMPTS) as Row[];
    const ready: Row[] = [];
    const items: Parameters<typeof renderDigest>[0] = [];
    for (const row of rows) {
      try {
        if (outdated(db, row)) {
          db.prepare('UPDATE notifications SET sent_at = ? WHERE id = ?').run(deps.now().toISOString(), row.id);
          continue;
        }
        const data = emailData(db, row, (row.refs ? JSON.parse(row.refs) : {}) as Record<string, unknown>);
        if (data.post) dropDeadRestore(db, row.user_id, data.post);
        items.push({ event: row.event, data });
        ready.push(row);
      } catch (err) {
        db.prepare('UPDATE notifications SET attempts = attempts + 1 WHERE id = ?').run(row.id);
        console.error(`Digest row failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      }
    }
    if (ready.length === 0) continue;
    const email = renderDigest(items, deps.appBaseUrl);
    try {
      await deps.mailer.send({ to: user.email, ...email });
    } catch (err) {
      // The mailer failing says nothing about the rows: they wait, for the next tick or for tomorrow's digest.
      console.error(`Digest failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      continue;
    }
    const at = deps.now().toISOString();
    db.transaction(() => {
      const done = db.prepare('UPDATE notifications SET sent_at = ? WHERE id = ?');
      for (const row of ready) done.run(at, row.id);
      db.prepare('UPDATE users SET digest_sent_day = ? WHERE id = ?').run(day, user.id);
    })();
    logActivity(db, user.id, 'email_sent', `Emailed you: ${email.subject}`, {}, deps.now());
    sent += 1;
  }
  return sent;
}

/** A digest goes out up to a day late: a warning about a post that left the queue, or a link since fixed or held, is no longer true. */
function outdated(db: Database, row: Row): boolean {
  if (!row.post_id || !['stale', 'heads_up', 'media'].includes(row.event)) return false;
  const queued = db.prepare('SELECT 1 FROM posts WHERE user_id = ? AND id = ? AND left_queue_at IS NULL').get(row.user_id, row.post_id);
  if (!queued) return true;
  if (row.event !== 'stale') return false;
  return getPostForHold(db, row.user_id, row.post_id)?.verdict !== 'stale' || liveHold(db, row.user_id, row.post_id) !== undefined;
}

/** A hold that's over has nothing to restore, so its digest row offers no Restore. */
function dropDeadRestore(db: Database, userId: number, post: PostLine): void {
  if (post.holdId === undefined) return;
  const hold = db.prepare('SELECT state FROM holds WHERE user_id = ? AND id = ?').get(userId, post.holdId) as { state: string } | undefined;
  if (hold && hold.state !== 'held') delete post.holdId;
}

function emailData(db: Database, row: Row, refs: Record<string, unknown>): EmailData {
  const str = (key: string) => (typeof refs[key] === 'string' ? (refs[key] as string) : undefined);
  const data: EmailData = {};
  if (row.event === 'reconnect') {
    const held = db
      .prepare("SELECT post_id, id FROM holds WHERE user_id = ? AND state = 'held' ORDER BY original_due_at")
      .all(row.user_id) as { post_id: string; id: number }[];
    data.heldPosts = held.flatMap((h) => postLine(db, row.user_id, h.post_id, {}, h.id) ?? []);
    return data;
  }
  const holdId = typeof refs.holdId === 'number' ? refs.holdId : undefined;
  const post = row.post_id ? postLine(db, row.user_id, row.post_id, refs, holdId) : undefined;
  if (post) data.post = post;
  const at = str('at');
  if (at && post) data.restoredAtLocal = localTime(new Date(at), timeZoneOf(db, row.user_id, row.post_id!));
  if (refs.slot === true) data.slot = true;
  if (refs.tagless === true) data.tagless = true;
  if (row.event === 'welcome') {
    const queue = queueCounts(db, row.user_id);
    if (queue) data.queue = queue;
    return data;
  }
  if (row.event === 'past_time' && row.post_id) {
    const links = db.prepare('SELECT count(*) AS n, sum(ignored) AS ignored FROM post_links WHERE user_id = ? AND post_id = ?').get(row.user_id, row.post_id) as {
      n: number;
      ignored: number | null;
    };
    if (links.n > 0 && links.ignored === links.n) data.allIgnored = true;
  }
  const why = str('why');
  if (why) data.why = why;
  const couldNotHold = str('couldNotHold');
  if (couldNotHold) data.couldNotHold = couldNotHold;
  return data;
}

function timeZoneOf(db: Database, userId: number, postId: string): string {
  const row = db
    .prepare('SELECT c.timezone FROM posts p JOIN channels c ON c.user_id = p.user_id AND c.id = p.channel_id WHERE p.user_id = ? AND p.id = ?')
    .get(userId, postId) as { timezone: string | null } | undefined;
  return row?.timezone ?? 'UTC';
}

/** The post as the email shows it, with the link the change is about (or its first link). Undefined if it's gone. */
function postLine(db: Database, userId: number, postId: string, refs: Record<string, unknown>, holdId?: number): PostLine | undefined {
  const post = db
    .prepare(
      `SELECT p.due_at, p.text_excerpt, c.name, c.service, c.timezone FROM posts p
       LEFT JOIN channels c ON c.user_id = p.user_id AND c.id = p.channel_id WHERE p.user_id = ? AND p.id = ?`,
    )
    .get(userId, postId) as
    | { due_at: string | null; text_excerpt: string; name: string | null; service: string | null; timezone: string | null }
    | undefined;
  if (!post) return undefined;
  const timeZone = post.timezone ?? 'UTC';
  const matchKey =
    (typeof refs.matchKey === 'string' ? refs.matchKey : undefined) ??
    (db.prepare('SELECT match_key FROM post_links WHERE user_id = ? AND post_id = ? AND ignored = 0 ORDER BY match_key LIMIT 1').get(userId, postId) as
      | { match_key: string }
      | undefined)?.match_key;
  const verdict = matchKey
    ? (db.prepare('SELECT reason, tier_used, evidence_ids FROM verdicts WHERE match_key = ? ORDER BY decided_at DESC, id DESC LIMIT 1').get(matchKey) as
        | { reason: string | null; tier_used: number | null; evidence_ids: string | null }
        | undefined)
    : undefined;
  const line: PostLine = {
    network: post.service ?? '',
    channelName: post.name ?? 'Unknown channel',
    dueAtLocal: post.due_at ? localTime(new Date(post.due_at), timeZone) : 'no time set',
    excerpt: post.text_excerpt,
    link: matchKey ?? '',
    reason: reasonWords((typeof refs.reason === 'string' ? refs.reason : undefined) ?? verdict?.reason ?? ''),
    evidenceLine: evidenceLine(db, refs, verdict, timeZone),
    postId,
  };
  if (holdId !== undefined) line.holdId = holdId;
  if (matchKey) line.matchKey = matchKey;
  return line;
}

/** "Shopify feed: available: false · checked 14:05": the cited item, or the deciding item of the latest verdict. */
function evidenceLine(
  db: Database,
  refs: Record<string, unknown>,
  verdict: { tier_used: number | null; evidence_ids: string | null } | undefined,
  timeZone: string,
): string {
  const ids = (verdict?.evidence_ids ? JSON.parse(verdict.evidence_ids) : []) as number[];
  const cited = typeof refs.evidenceId === 'number' ? [refs.evidenceId] : ids;
  const rows = cited.length
    ? (db.prepare(`SELECT tier, source, detail, fetched_at FROM evidence WHERE id IN (${cited.map(() => '?').join(',')}) ORDER BY id`).all(...cited) as {
        tier: number;
        source: string;
        detail: string;
        fetched_at: string;
      }[])
    : [];
  const e = rows.find((r) => r.tier === verdict?.tier_used) ?? rows[0];
  if (!e) return 'No evidence recorded yet';
  const checked = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(e.fetched_at));
  return `${SOURCE_LABEL[e.source] ?? e.source}: ${e.detail} · checked ${checked}`;
}

/** "Sun 1 Nov, 22:30 (America/New_York)". An unknown zone falls back to UTC. */
function localTime(at: Date, timeZone: string): string {
  let zone = timeZone;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  } catch {
    zone = 'UTC';
    parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  }
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}, ${part('hour')}:${part('minute')} (${zone})`;
}
