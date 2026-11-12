import type { Database } from 'better-sqlite3';
import type { Reason } from '../core/evidence';
import type { Rule } from '../core/policy/rules';

/** The user's auto-hold rules (FR-F5). No row for a reason means Notify. */
export function listRules(db: Database, userId: number): Rule[] {
  const rows = db.prepare('SELECT reason, scope_host, action FROM rules WHERE user_id = ? ORDER BY reason, scope_host').all(userId) as {
    reason: Reason;
    scope_host: string;
    action: Rule['action'];
  }[];
  return rows.map((row) => ({ reason: row.reason, scopeHost: row.scope_host, action: row.action }));
}

export function setRule(db: Database, userId: number, reason: Reason, action: Rule['action'], scopeHost = ''): void {
  db.prepare('INSERT OR REPLACE INTO rules (user_id, reason, scope_host, action) VALUES (?, ?, ?, ?)').run(userId, reason, scopeHost, action);
}

/** FR-G3: the zone of the user's daily digest, or undefined for per-change emails. */
export function digestTimeZone(db: Database, userId: number): string | undefined {
  const row = db.prepare('SELECT digest_timezone FROM users WHERE id = ?').get(userId) as { digest_timezone: string | null } | undefined;
  return row?.digest_timezone ?? undefined;
}

export function setDigestTimeZone(db: Database, userId: number, timeZone: string | null): void {
  db.prepare('UPDATE users SET digest_timezone = ? WHERE id = ?').run(timeZone, userId);
}

/**
 * The zone the app shows the user's times in: the one they chose in Preferences, else their first channel's zone in
 * Buffer, else UTC.
 */
export function timeZone(db: Database, userId: number): string {
  const row = db
    .prepare(
      `SELECT COALESCE(u.time_zone, (SELECT c.timezone FROM channels c WHERE c.user_id = u.id AND c.timezone IS NOT NULL ORDER BY c.name, c.id LIMIT 1), 'UTC') AS zone
       FROM users u WHERE u.id = ?`,
    )
    .get(userId) as { zone: string } | undefined;
  return row?.zone ?? 'UTC';
}

export function setTimeZone(db: Database, userId: number, zone: string): void {
  db.prepare('UPDATE users SET time_zone = ? WHERE id = ?').run(zone, userId);
}

/** Whether the user turned Lastcall's alert and digest emails off (they get them in Discord or Slack instead). */
export function emailOff(db: Database, userId: number): boolean {
  return (db.prepare('SELECT email_off FROM users WHERE id = ?').get(userId) as { email_off: number } | undefined)?.email_off === 1;
}

/** Turns emails off only while a team webhook is connected, so the user always hears from Lastcall somewhere. False if refused. */
export function setEmailOff(db: Database, userId: number, off: boolean): boolean {
  const result = db
    .prepare(`UPDATE users SET email_off = ? WHERE id = ? AND (? = 0 OR EXISTS (SELECT 1 FROM team_webhooks WHERE user_id = ?))`)
    .run(off ? 1 : 0, userId, off ? 1 : 0, userId);
  return result.changes === 1;
}

/** The services a team alert can go to (ADR-0012). */
export type TeamKind = 'discord' | 'slack';

/** ADR-0012: the user's connected team-alert webhooks, sealed, one per service at most. */
export function listWebhooks(db: Database, userId: number): { kind: TeamKind; sealed: string }[] {
  return db.prepare('SELECT kind, sealed FROM team_webhooks WHERE user_id = ? ORDER BY kind').all(userId) as { kind: TeamKind; sealed: string }[];
}

/**
 * Connects (or replaces) one service's webhook, or with `sealed` null disconnects it. It gets only changes made from
 * `now` on, so connecting never replays the past into a channel.
 */
export function setWebhook(db: Database, userId: number, kind: TeamKind, sealed: string | null, now: Date): void {
  if (sealed === null)
    db.transaction(() => {
      db.prepare('DELETE FROM team_webhooks WHERE user_id = ? AND kind = ?').run(userId, kind);
      // With no chat left, email comes back on: otherwise nothing would reach the user.
      db.prepare('UPDATE users SET email_off = 0 WHERE id = ? AND NOT EXISTS (SELECT 1 FROM team_webhooks WHERE user_id = ?)').run(userId, userId);
    })();
  else
    db.prepare(
      `INSERT INTO team_webhooks (user_id, kind, sealed, connected_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, kind) DO UPDATE SET sealed = excluded.sealed, connected_at = excluded.connected_at`,
    ).run(userId, kind, sealed, now.toISOString());
}

/**
 * Moves each webhook saved before Discord and Slack could both be connected (users.webhook_sealed) into team_webhooks,
 * under the service `kindOf` finds once it is decrypted, and clears the old column. One that can't be read is dropped.
 */
export function adoptLegacyWebhooks(db: Database, kindOf: (sealed: string) => TeamKind | undefined, now: Date): number {
  const old = db.prepare('SELECT id, webhook_sealed FROM users WHERE webhook_sealed IS NOT NULL').all() as { id: number; webhook_sealed: string }[];
  db.transaction(() => {
    for (const user of old) {
      const kind = kindOf(user.webhook_sealed);
      if (kind) db.prepare('INSERT OR IGNORE INTO team_webhooks (user_id, kind, sealed, connected_at) VALUES (?, ?, ?, ?)').run(user.id, kind, user.webhook_sealed, now.toISOString());
      db.prepare('UPDATE users SET webhook_sealed = NULL WHERE id = ?').run(user.id);
    }
  })();
  return old.length;
}
