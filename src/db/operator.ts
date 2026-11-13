import type { Database } from 'better-sqlite3';

// What the operator page reads (spec §11 Operability). Counts, IDs and fixed labels only: no token, no email, and no
// text Buffer wrote, which could quote a post.

const DAY_MS = 86_400_000;
const ERRORS_SHOWN = 30;
/** How far back the error list looks: long enough to see a week's trouble, short enough that fixed ones drop off. */
export const ERROR_DAYS = 7;
const HOSTS_SHOWN = 50;
/** The failed actions, in the operator's words. */
const FAILED_ACTIVITY: Record<string, string> = {
  hold_failed: 'Hold failed',
  restore_failed: 'Restore failed',
  cant_restore: "Couldn't restore",
  sync_failed: 'Sync failed',
  hold_tagless: 'Held without its tag',
};

export type HostRate = { host: string; checks: number; success: number };
export type OperatorError = { at: string; userId: number | null; message: string };
export type UserUse = { userId: number | null; requests: number };

/** Per host, the last 24 hours: checks that reached a verdict other than Can't check. The worst first. */
export function checkerRates(db: Database, now: Date): HostRate[] {
  const rows = db
    .prepare('SELECT match_key, verdict FROM verdicts WHERE decided_at > ?')
    .all(new Date(now.getTime() - DAY_MS).toISOString()) as { match_key: string; verdict: string }[];
  const hosts = new Map<string, { checks: number; read: number }>();
  for (const row of rows) {
    const host = URL.parse(row.match_key)?.hostname ?? row.match_key;
    const entry = hosts.get(host) ?? { checks: 0, read: 0 };
    entry.checks += 1;
    if (row.verdict !== 'cant_check') entry.read += 1;
    hosts.set(host, entry);
  }
  return [...hosts]
    .map(([host, { checks, read }]) => ({ host, checks, success: read / checks }))
    .sort((a, b) => a.success - b.success || b.checks - a.checks || a.host.localeCompare(b.host))
    .slice(0, HOSTS_SHOWN);
}

/** The newest failures of the last 7 days: Buffer requests, Buffer writes that failed or were never confirmed, and failed actions. */
export function recentErrors(db: Database, now: Date): OperatorError[] {
  const kinds = Object.keys(FAILED_ACTIVITY).map((k) => `'${k}'`).join(', ');
  const rows = db
    .prepare(
      `SELECT * FROM (
         SELECT at, user_id, 'Buffer request failed: ' || purpose || ', HTTP ' || status AS message FROM buffer_requests WHERE status >= 400
         UNION ALL
         SELECT sent_at, user_id, 'Buffer ' || kind || CASE WHEN result LIKE '%failed%' THEN ' failed' ELSE ' not confirmed' END FROM buffer_writes
           WHERE result LIKE '%failed%' OR result LIKE '%unknown%'
         UNION ALL
         SELECT at, user_id, kind FROM activity_log WHERE kind IN (${kinds})
       ) WHERE at > ? ORDER BY at DESC LIMIT ?`,
    )
    .all(new Date(now.getTime() - ERROR_DAYS * DAY_MS).toISOString(), ERRORS_SHOWN) as { at: string; user_id: number | null; message: string }[];
  return rows.map((row) => ({ at: row.at, userId: row.user_id, message: FAILED_ACTIVITY[row.message] ?? row.message }));
}

/** Buffer requests per user in the last 24 hours, the heaviest first. A sign-in's first read has no user yet, and a deleted user's requests lose theirs. */
export function userRequests(db: Database, now: Date): UserUse[] {
  const rows = db
    .prepare('SELECT user_id, count(*) AS n FROM buffer_requests WHERE at > ? GROUP BY user_id ORDER BY n DESC, user_id')
    .all(new Date(now.getTime() - DAY_MS).toISOString()) as { user_id: number | null; n: number }[];
  return rows.map((row) => ({ userId: row.user_id, requests: row.n }));
}
