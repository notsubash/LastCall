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

/** ADR-0012: the user's sealed chat webhook, if they set one. */
export function webhookSealed(db: Database, userId: number): string | undefined {
  const row = db.prepare('SELECT webhook_sealed FROM users WHERE id = ?').get(userId) as { webhook_sealed: string | null } | undefined;
  return row?.webhook_sealed ?? undefined;
}

/**
 * Sets or clears the chat webhook. Every change already queued counts as posted, so a new webhook starts with the next
 * change and never replays the past into the channel.
 */
export function setWebhook(db: Database, userId: number, sealed: string | null, now: Date): void {
  db.transaction(() => {
    db.prepare('UPDATE users SET webhook_sealed = ? WHERE id = ?').run(sealed, userId);
    db.prepare('UPDATE notifications SET posted_at = ? WHERE user_id = ? AND posted_at IS NULL').run(now.toISOString(), userId);
  })();
}
