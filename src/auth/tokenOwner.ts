import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { logActivity } from '../db/activity';
import { OAuthError, refreshTokens } from './oauth';
import { open, seal } from './seal';

// The only code that refreshes Buffer tokens (ADR-0003, TS-1 to TS-6). Refresh tokens are single-use:
// sending a spent one revokes the whole grant, so a refresh is single-flight in this process, leased
// across processes, and committed with a version check before anyone sees the new token.

export type TokenOwnerDeps = {
  db: Database;
  fetch: typeof fetch;
  now: () => Date;
  tokenKey: Buffer;
  config: Pick<Config, 'clientId' | 'clientSecret'>;
  sleep: (ms: number) => Promise<void>;
  ownerId: string;
};
type AccessToken = { token: string; version: number };
export type TokenOwner = {
  getAccessToken(grantId: number): Promise<AccessToken>;
  reportUnauthorized(grantId: number, versionUsed: number): Promise<AccessToken>;
  markNeedsReconnect(grantId: number, why: string): void;
};

/** The grant is expired, missing or not active: the user must sign in again. */
export class SignInAgainError extends Error {
  override name = 'SignInAgainError';
}

/** Refresh once the stored expiry is closer than this. */
const REFRESH_AHEAD_MS = 5 * 60_000;
/** Same margin as insertPendingGrant: a token counts as expired this long before Buffer says it is. */
const EXPIRY_MARGIN_MS = 60_000;
const LEASE_MS = 30_000;
const LEASE_POLL_MS = 250;
/** TS-9: more refreshes than this for one grant in a UTC day raises an operator alert (expected about 24). */
export const REFRESH_ALERT_OVER = 30;
const UNCONFIRMED_MESSAGE =
  'Could not confirm a renewal of the Buffer connection. Using the current one until it expires.';

type GrantRow = {
  user_id: number | null;
  access_enc: string;
  refresh_enc: string;
  version: number;
  expires_at: string;
  status: 'active' | 'uncertain' | 'needs_reconnect';
};

/** One per process: it holds the single-flight map. */
export function createTokenOwner(deps: TokenOwnerDeps): TokenOwner {
  const { db } = deps;
  const flights = new Map<number, Promise<AccessToken>>();

  const read = (grantId: number) =>
    db
      .prepare('SELECT user_id, access_enc, refresh_enc, version, expires_at, status FROM grants WHERE id = ?')
      .get(grantId) as GrantRow | undefined;
  const msLeft = (row: GrantRow) => new Date(row.expires_at).getTime() - deps.now().getTime();
  const current = (row: GrantRow): AccessToken => ({ token: open(row.access_enc, deps.tokenKey), version: row.version });
  const signInAgain = () => new SignInAgainError('Sign in again');

  /** Sets a status and logs the change. A status already set logs nothing; needs_reconnect is final. */
  const setStatus = (grantId: number, status: GrantRow['status'], message: string, why: string): void => {
    const row = db
      .prepare(
        `UPDATE grants SET status = ? WHERE id = ? AND status != ? AND status != 'needs_reconnect' RETURNING user_id`,
      )
      .get(status, grantId, status) as { user_id: number | null } | undefined;
    if (row?.user_id != null) {
      logActivity(db, row.user_id, 'grant_status', message, { grantId, status, why }, deps.now());
    }
  };

  const markNeedsReconnect = (grantId: number, why: string): void => {
    db.transaction(() => {
      setStatus(grantId, 'needs_reconnect', 'Lost the Buffer connection. Sign in again to resume.', why);
      const row = read(grantId);
      if (row?.user_id != null) {
        db.prepare(
          `INSERT OR IGNORE INTO notifications (user_id, event, dedupe_key, created_at) VALUES (?, 'reconnect', ?, ?)`,
        ).run(row.user_id, `reconnect:${grantId}`, deps.now().toISOString());
      }
    })();
  };

  /**
   * The answer for a grant that is missing or not active: the current token while an uncertain grant's
   * token lasts, otherwise SignInAgainError. Undefined for an active grant.
   */
  const inactive = (grantId: number, row: GrantRow | undefined): AccessToken | undefined => {
    if (!row || row.status === 'needs_reconnect') throw signInAgain();
    if (row.status === 'active') return undefined;
    if (msLeft(row) > 0) return current(row);
    markNeedsReconnect(grantId, 'refresh unconfirmed and the access token expired');
    throw signInAgain();
  };
  /** Whatever the stored grant now allows. */
  const stored = (grantId: number): AccessToken => {
    const row = read(grantId);
    return inactive(grantId, row) ?? current(row!);
  };

  /**
   * 'taken', 'busy' (another owner's live lease) or 'abandoned'. Every normal exit clears the lease, so an
   * expired lease that still names an owner means a spend started and never finished: Buffer may already
   * have rotated the refresh token, and spending it again would revoke the grant. An abandoned lease is
   * cleared in the same transaction that marks the grant uncertain, so no process can take it in between.
   */
  const takeLease = (grantId: number): 'taken' | 'busy' | 'abandoned' =>
    db.transaction(() => {
      const now = deps.now();
      const prior = db.prepare('SELECT lease_owner, lease_until FROM grants WHERE id = ?').get(grantId) as
        | { lease_owner: string | null; lease_until: string | null }
        | undefined;
      if (prior?.lease_until != null && prior.lease_until >= now.toISOString()) return 'busy';
      if (prior?.lease_owner != null) {
        // The lost-response rule (ADR-0003): never resend, use the current token until it expires.
        setStatus(grantId, 'uncertain', UNCONFIRMED_MESSAGE, 'lease expired mid-refresh');
        db.prepare('UPDATE grants SET lease_owner = NULL, lease_until = NULL WHERE id = ?').run(grantId);
        return 'abandoned';
      }
      const taken = db
        .prepare(
          `UPDATE grants SET lease_owner = ?, lease_until = ?
           WHERE id = ? AND (lease_until IS NULL OR lease_until < ?)`,
        )
        .run(deps.ownerId, new Date(now.getTime() + LEASE_MS).toISOString(), grantId, now.toISOString());
      return taken.changes === 1 ? 'taken' : 'busy';
    })();
  const dropLease = (grantId: number) =>
    db
      .prepare('UPDATE grants SET lease_owner = NULL, lease_until = NULL WHERE id = ? AND lease_owner = ?')
      .run(grantId, deps.ownerId);

  /** Spends the stored refresh token, with the lease held, and commits the new pair at `row.version + 1`. */
  const spend = async (grantId: number, row: GrantRow): Promise<AccessToken> => {
    // Set once Buffer has rotated the pair and until it is stored: the old refresh token is spent from here on.
    let unstored = false;
    try {
      let pair;
      try {
        pair = await refreshTokens(deps.config, deps.fetch, open(row.refresh_enc, deps.tokenKey));
      } catch (err) {
        if (err instanceof OAuthError && err.error === 'invalid_grant') {
          markNeedsReconnect(grantId, 'invalid_grant');
          throw signInAgain();
        }
        // Timeout, network or a bad answer: Buffer may have rotated, so the old refresh token is never sent again.
        setStatus(
          grantId,
          'uncertain',
          UNCONFIRMED_MESSAGE,
          err instanceof OAuthError ? err.error : 'network',
        );
        return stored(grantId);
      }

      unstored = true;
      const expiresAt = new Date(deps.now().getTime() + pair.expires_in * 1000 - EXPIRY_MARGIN_MS);
      const day = deps.now().toISOString().slice(0, 10);
      const committed = db
        .prepare(
          `UPDATE grants SET access_enc = ?, refresh_enc = ?, version = version + 1, expires_at = ?,
             lease_owner = NULL, lease_until = NULL,
             refreshes_today = CASE WHEN refreshes_day = ? THEN refreshes_today + 1 ELSE 1 END, refreshes_day = ?
           WHERE id = ? AND version = ?
           RETURNING refreshes_today`,
        )
        .get(
          seal(pair.access_token, deps.tokenKey),
          seal(pair.refresh_token, deps.tokenKey),
          expiresAt.toISOString(),
          day,
          day,
          grantId,
          row.version,
        ) as { refreshes_today: number } | undefined;
      unstored = false;
      if (!committed) {
        // A stale writer: someone else committed first. Their pair wins and ours is discarded.
        return stored(grantId);
      }
      if (committed.refreshes_today === REFRESH_ALERT_OVER + 1) {
        console.warn(`Refresh alert: grant ${grantId} refreshed ${committed.refreshes_today} times today`);
      }
      if (row.user_id !== null) {
        logActivity(db, row.user_id, 'token_refreshed', 'Renewed the Buffer connection.', { grantId }, deps.now());
      }
      return { token: pair.access_token, version: row.version + 1 };
    } catch (err) {
      if (unstored) {
        // The new pair is lost. Keep the lease, so a later caller finds it abandoned, and mark the grant
        // uncertain if the database still lets us: either way nobody sends the spent refresh token again.
        try {
          setStatus(grantId, 'uncertain', UNCONFIRMED_MESSAGE, 'refreshed pair not stored');
        } catch {
          // The kept lease covers it.
        }
      }
      throw err;
    } finally {
      if (!unstored) dropLease(grantId);
    }
  };

  /** Refreshes from `fromVersion` unless someone else already has, waiting on another owner's lease. */
  const refresh = async (grantId: number, fromVersion: number): Promise<AccessToken> => {
    for (;;) {
      const row = read(grantId);
      const answer = inactive(grantId, row);
      if (answer) return answer;
      if (row!.version !== fromVersion) return current(row!);
      const lease = takeLease(grantId);
      // takeLease has marked the grant uncertain.
      if (lease === 'abandoned') return stored(grantId);
      if (lease === 'taken') {
        // Re-read under the lease: another process may have committed between the read and the lease.
        const leased = read(grantId);
        if (leased?.status === 'active' && leased.version === fromVersion) return spend(grantId, leased);
        dropLease(grantId);
        continue;
      }
      await deps.sleep(LEASE_POLL_MS);
    }
  };

  const refreshOnce = (grantId: number, fromVersion: number): Promise<AccessToken> => {
    let flight = flights.get(grantId);
    if (!flight) {
      flight = refresh(grantId, fromVersion).finally(() => flights.delete(grantId));
      flights.set(grantId, flight);
    }
    return flight;
  };

  return {
    async getAccessToken(grantId) {
      const row = read(grantId);
      const answer = inactive(grantId, row);
      if (answer) return answer;
      if (msLeft(row!) >= REFRESH_AHEAD_MS) return current(row!);
      return refreshOnce(grantId, row!.version);
    },

    async reportUnauthorized(grantId, versionUsed) {
      const row = read(grantId);
      if (!row || row.status === 'needs_reconnect') throw signInAgain();
      // Someone already refreshed since the caller's request.
      if (row.version !== versionUsed && msLeft(row) > 0) return current(row);
      if (row.status === 'uncertain') {
        // The only token left was refused and refreshing is unsafe (FR-A4: a 401 after refresh).
        markNeedsReconnect(grantId, 'access token refused while the refresh was unconfirmed');
        throw signInAgain();
      }
      return refreshOnce(grantId, row.version);
    },

    markNeedsReconnect,
  };
}
