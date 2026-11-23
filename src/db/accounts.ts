import type { Database } from 'better-sqlite3';
import { seal } from '../auth/seal';
import { dropOrphanLinks } from './retention';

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
    // A link no other user has goes with them, check results and all.
    dropOrphanLinks(db);
  })();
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
