import type { Database } from 'better-sqlite3';
import { seal } from '../auth/seal';

export type TokenPair = { access_token: string; refresh_token: string; expires_in: number };
type GrantStatus = 'active' | 'uncertain' | 'needs_reconnect';

/** Treat a token as expired this long before Buffer says it is. */
const EXPIRY_MARGIN_MS = 60_000;

/** Commits a freshly issued token pair, sealed, before anything uses it. `user_id` stays NULL until attachGrant. */
export function insertPendingGrant(db: Database, pair: TokenPair, key: Buffer, now: Date): number {
  const expiresAt = new Date(now.getTime() + pair.expires_in * 1000 - EXPIRY_MARGIN_MS);
  const result = db
    .prepare(
      `INSERT INTO grants (user_id, access_enc, refresh_enc, version, expires_at, status, created_at)
       VALUES (NULL, ?, ?, 1, ?, 'active', ?)`,
    )
    .run(seal(pair.access_token, key), seal(pair.refresh_token, key), expiresAt.toISOString(), now.toISOString());
  return Number(result.lastInsertRowid);
}

/** Upserts the user for this Buffer account, drops their other grants and attaches this one. Returns the user ID. */
export function attachGrant(db: Database, grantId: number, account: { id: string; email: string }, now: Date): number {
  return db.transaction(() => {
    const { id: userId } = db
      .prepare(
        // A new user's ID is above every ID in use or retired (deleteUserData): an ID is never reused.
        `INSERT INTO users (id, buffer_account_id, email, created_at)
         VALUES (max(coalesce((SELECT max(id) FROM users), 0), coalesce((SELECT max(id) FROM retired_user_ids), 0)) + 1, ?, ?, ?)
         ON CONFLICT (buffer_account_id) DO UPDATE SET email = excluded.email
         RETURNING id`,
      )
      .get(account.id, account.email, now.toISOString()) as { id: number };
    db.prepare('DELETE FROM grants WHERE user_id = ? AND id != ?').run(userId, grantId);
    // Only a pending grant may be attached; anything else rolls back the delete and the upsert.
    const attached = db.prepare('UPDATE grants SET user_id = ? WHERE id = ? AND user_id IS NULL').run(userId, grantId);
    if (attached.changes !== 1) throw new Error(`attachGrant: grant ${grantId} is not a pending grant`);
    // The sign-in's own requests were logged before the user existed.
    db.prepare('UPDATE buffer_requests SET user_id = ? WHERE grant_id = ? AND user_id IS NULL').run(userId, grantId);
    return userId;
  })();
}

/**
 * FR-A5: deletes every row of the user. Every per-user table cascades from `users`. Ledger rows only lose the user
 * and grant: the rate limit is shared by every user, so the governor still counts them. The user ID is retired, never
 * reused, so an old session cookie can't open a later account.
 */
export function deleteUserData(db: Database, userId: number): void {
  db.transaction(() => {
    // Shared link rows outlive the user: the URL they wrote goes, tracking parameters and all, leaving the match key.
    db.prepare('UPDATE links SET display_url = match_key WHERE match_key IN (SELECT match_key FROM post_links WHERE user_id = ?)').run(userId);
    db.prepare('UPDATE buffer_requests SET user_id = NULL, grant_id = NULL WHERE user_id = ?').run(userId);
    db.prepare('INSERT OR IGNORE INTO retired_user_ids (id) VALUES (?)').run(userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  })();
}

/**
 * "Download my data": everything the privacy page says Lastcall keeps about a user, readable. Never a token, a sealed
 * webhook or the session counter: the sealed columns aren't read at all. A link is its shared match key, as in the
 * evidence drawer: `links.display_url` is the first poster's URL, tracking parameters included, so never another user's.
 */
export function exportUserData(db: Database, userId: number, now: Date) {
  const user = db.prepare('SELECT buffer_account_id, email, created_at, time_zone, digest_timezone, email_off, last_sync_at FROM users WHERE id = ?').get(userId) as
    | { buffer_account_id: string; email: string; created_at: string; time_zone: string | null; digest_timezone: string | null; email_off: number; last_sync_at: string | null }
    | undefined;
  if (!user) return undefined;
  const all = <T>(sql: string) => db.prepare(sql).all(userId) as T[];
  const links = all<{ post_id: string; url: string; ignored: number; verdict: string | null; reason: string | null; decided_at: string | null }>(
    `SELECT pl.post_id, pl.match_key AS url, pl.ignored, v.verdict, v.reason, v.decided_at
     FROM post_links pl
     LEFT JOIN verdicts v ON v.id = (SELECT id FROM verdicts WHERE match_key = pl.match_key ORDER BY decided_at DESC, id DESC LIMIT 1)
     WHERE pl.user_id = ? ORDER BY pl.post_id, pl.match_key`,
  );
  const media = all<{ post_id: string; url: string; problem: string | null; checked_at: string | null }>(
    'SELECT post_id, url, problem, checked_at FROM post_assets WHERE user_id = ? ORDER BY post_id, url',
  );
  /** Rows by post, in one pass. */
  const byPost = <R extends { post_id: string }>(rows: R[]) => {
    const map = new Map<string, R[]>();
    for (const row of rows) map.set(row.post_id, [...(map.get(row.post_id) ?? []), row]);
    return map;
  };
  const linksOf = byPost(links);
  const mediaOf = byPost(media);
  return {
    exportedAt: now.toISOString(),
    account: {
      bufferAccountId: user.buffer_account_id,
      email: user.email,
      createdAt: user.created_at,
      timeZone: user.time_zone,
      digestTimeZone: user.digest_timezone,
      emailOff: user.email_off === 1,
      lastSyncAt: user.last_sync_at,
    },
    organizations: all<{ id: string; name: string }>('SELECT id, name FROM organizations WHERE user_id = ? ORDER BY id'),
    channels: all<{ id: string; orgId: string; name: string; service: string; timezone: string | null }>(
      'SELECT id, org_id AS orgId, name, service, timezone FROM channels WHERE user_id = ? ORDER BY id',
    ),
    posts: all<{ id: string; orgId: string; channelId: string; status: string; dueAt: string | null; textExcerpt: string; updatedAt: string }>(
      'SELECT id, org_id AS orgId, channel_id AS channelId, status, due_at AS dueAt, text_excerpt AS textExcerpt, updated_at AS updatedAt FROM posts WHERE user_id = ? ORDER BY due_at, id',
    ).map((post) => ({
      ...post,
      links: (linksOf.get(post.id) ?? []).map((l) => ({ url: l.url, ignored: l.ignored === 1, verdict: l.verdict, reason: l.reason, decidedAt: l.decided_at })),
      media: (mediaOf.get(post.id) ?? []).map((m) => ({ url: m.url, problem: m.problem, checkedAt: m.checked_at })),
    })),
    holds: all<{ postId: string; reason: string; state: string; originalDueAt: string | null; heldAt: string; updatedAt: string }>(
      'SELECT post_id AS postId, reason, state, original_due_at AS originalDueAt, held_at AS heldAt, updated_at AS updatedAt FROM holds WHERE user_id = ? ORDER BY held_at, id',
    ),
    activity: all<{ at: string; kind: string; message: string }>('SELECT at, kind, message FROM activity_log WHERE user_id = ? ORDER BY at, id'),
    rules: all<{ reason: string; scope_host: string; action: string }>('SELECT reason, scope_host, action FROM rules WHERE user_id = ? ORDER BY reason, scope_host').map((r) => ({
      reason: r.reason,
      scope: r.scope_host || 'every site',
      action: r.action,
    })),
    teamAlerts: all<{ service: string; connectedAt: string }>('SELECT kind AS service, connected_at AS connectedAt FROM team_webhooks WHERE user_id = ? ORDER BY kind'),
    bufferRequests: all<{ at: string; purpose: string; status: number | null }>('SELECT at, purpose, status FROM buffer_requests WHERE user_id = ? ORDER BY at, id'),
    // The log of every change Lastcall sent to Buffer for this user. Its request body (which holds a hash of the post text, never the text) stays out.
    bufferWrites: all<{ kind: string; postId: string | null; sentAt: string | null; result: string | null; reconciledAt: string | null }>(
      'SELECT kind, post_id AS postId, sent_at AS sentAt, result, reconciled_at AS reconciledAt FROM buffer_writes WHERE user_id = ? ORDER BY sent_at, id',
    ),
    notifications: all<{ event: string; postId: string | null; createdAt: string; sentAt: string | null }>(
      'SELECT event, post_id AS postId, created_at AS createdAt, sent_at AS sentAt FROM notifications WHERE user_id = ? ORDER BY created_at, id',
    ),
    samplePosts: all<{ postId: string; createdAt: string }>('SELECT post_id AS postId, created_at AS createdAt FROM sample_posts WHERE user_id = ? ORDER BY created_at'),
    heldTags: all<{ orgId: string; name: string }>('SELECT org_id AS orgId, name FROM held_tags WHERE user_id = ? ORDER BY org_id, name'),
  };
}

/** Sign out: a new session epoch, so every session cookie issued before (a copied one included) stops working. */
export function endSessions(db: Database, userId: number): void {
  db.prepare('UPDATE users SET session_epoch = session_epoch + 1 WHERE id = ?').run(userId);
}

export function deleteGrant(db: Database, grantId: number): void {
  db.prepare('DELETE FROM grants WHERE id = ?').run(grantId);
}

export function getGrantForUser(
  db: Database,
  userId: number,
): { id: number; version: number; expiresAt: Date; status: GrantStatus } | undefined {
  const row = db.prepare('SELECT id, version, expires_at, status FROM grants WHERE user_id = ?').get(userId) as
    | { id: number; version: number; expires_at: string; status: GrantStatus }
    | undefined;
  return row && { id: row.id, version: row.version, expiresAt: new Date(row.expires_at), status: row.status };
}

export function getUser(
  db: Database,
  userId: number,
): { id: number; email: string; sessionEpoch: number; bufferAccountId: string } | undefined {
  const row = db.prepare('SELECT id, email, session_epoch, buffer_account_id FROM users WHERE id = ?').get(userId) as
    | { id: number; email: string; session_epoch: number; buffer_account_id: string }
    | undefined;
  return row && { id: row.id, email: row.email, sessionEpoch: row.session_epoch, bufferAccountId: row.buffer_account_id };
}
