import type { Database } from 'better-sqlite3';
import { logActivity } from '../db/activity';
import { renderEmail, type EmailData, type EmailEvent, type PostLine } from './emails';
import type { Mailer } from './mailer';

// The email outbox (W3.6): a notifications row per change, keyed so a change is emailed once, sent by the tick.
// The email is built at send time from the database, so it shows the post as it is now.

const BATCH = 20;
const MAX_ATTEMPTS = 5;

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
  shortener: 'Short link',
  'walled-host': 'Site',
};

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

type Row = { id: number; user_id: number; event: EmailEvent; post_id: string | null; refs: string | null; email: string };

/** Sends up to 20 queued emails, oldest first. A failure is counted and retried next time, up to 5 attempts. */
export async function sendPending(deps: { db: Database; mailer: Mailer; appBaseUrl: string; now: () => Date }): Promise<number> {
  const { db } = deps;
  const rows = db
    .prepare(
      `SELECT n.id, n.user_id, n.event, n.post_id, n.refs, u.email FROM notifications n JOIN users u ON u.id = n.user_id
       WHERE n.sent_at IS NULL AND n.attempts < ? ORDER BY n.id LIMIT ?`,
    )
    .all(MAX_ATTEMPTS, BATCH) as Row[];
  let sent = 0;
  for (const row of rows) {
    let email: ReturnType<typeof renderEmail>;
    try {
      // Rendering is inside the try: a row that can't be built is a failed attempt, never a stuck outbox.
      const refs = (row.refs ? JSON.parse(row.refs) : {}) as Record<string, unknown>;
      email = renderEmail(row.event, emailData(db, row, refs), deps.appBaseUrl);
      await deps.mailer.send({ to: row.email, ...email });
    } catch (err) {
      db.prepare('UPDATE notifications SET attempts = attempts + 1 WHERE id = ?').run(row.id);
      console.error(`Email failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      continue;
    }
    db.prepare('UPDATE notifications SET sent_at = ? WHERE id = ?').run(deps.now().toISOString(), row.id);
    logActivity(db, row.user_id, 'email_sent', `Emailed you: ${email.subject}`, { notificationId: row.id }, deps.now());
    sent += 1;
  }
  return sent;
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
    reason: (typeof refs.reason === 'string' ? refs.reason : undefined) ?? verdict?.reason ?? '',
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
