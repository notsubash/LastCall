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
