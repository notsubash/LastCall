import type { Database } from 'better-sqlite3';
import { budgetState, parseRateLimit, syncIntervalFor, WINDOW_SECONDS, type Window } from '../core/budget/budget';
import { pruneActivity } from '../db/activity';
import { enqueueFirstLink, enqueuePastTime } from '../notify/outbox';
import { pruneOld } from '../db/retention';
import { syncUser, type SyncDeps } from '../sync/sync';

export type SchedulerDeps = SyncDeps & {
  checkDueLinks?: () => Promise<void>;
  autoActions?: () => Promise<void>;
  reconcile?: () => Promise<void>;
  sendEmails?: () => Promise<void>;
  /** Last in a tick: a slow media host must not delay a pre-flight hold. */
  checkMedia?: () => Promise<void>;
  /** After media: a link card's image may be on a slow host too (ADR-0011). */
  checkCards?: () => Promise<void>;
  /** Hourly: the demo shop back to its default state (L18). */
  resetDemo?: () => void;
};

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
/** An app open syncs at most this often (ADR-0007). */
const APP_OPEN_DEBOUNCE_MS = 5 * MINUTE_MS;
const ACTIVITY_RETENTION_MS = 30 * 24 * HOUR_MS;
/** A grant still pending after this long belongs to a sign-in that failed or was abandoned. */
const ORPHAN_GRANT_MS = 10 * MINUTE_MS;

/** When housekeeping last ran, per database. */
const housekept = new WeakMap<Database, number>();

/** The budget's inputs: our ledger per window, the latest Buffer headers whose reset hasn't passed, and the connected users. */
export function budgetInputs(db: Database, now: Date): Parameters<typeof budgetState>[0] {
  const count = db.prepare('SELECT count(*) AS n FROM buffer_requests WHERE at > ?');
  const ledger = {} as Record<Window, number>;
  for (const w of Object.keys(WINDOW_SECONDS) as Window[]) {
    const since = new Date(now.getTime() - WINDOW_SECONDS[w] * 1000).toISOString();
    ledger[w] = (count.get(since) as { n: number }).n;
  }

  const latest = db
    .prepare('SELECT ratelimit, ratelimit_policy, at FROM buffer_requests WHERE ratelimit IS NOT NULL ORDER BY id DESC LIMIT 1')
    .get() as { ratelimit: string; ratelimit_policy: string | null; at: string } | undefined;
  const header = latest ? parseRateLimit(latest.ratelimit, latest.ratelimit_policy) : {};
  for (const w of Object.keys(header) as Window[]) {
    if (Date.parse(latest!.at) + header[w]!.resetSec * 1000 <= now.getTime()) delete header[w];
  }

  const { n: users } = db
    .prepare("SELECT count(*) AS n FROM grants WHERE status = 'active' AND user_id IS NOT NULL")
    .get() as { n: number };
  return { ledger, header, users };
}

/** The shared budget now, one user per active, attached grant. */
export function currentBudget(db: Database, now: Date): ReturnType<typeof budgetState> {
  return budgetState(budgetInputs(db, now));
}

/** One scheduler pass: due scheduled syncs, link checks, automatic actions, reconcile, emails, then hourly housekeeping (with the demo reset). */
export async function tick(deps: SchedulerDeps): Promise<void> {
  const { db } = deps;
  // The last attempt, not the last success, sets the next due time, so a failing sync is not retried every tick.
  const users = db
    .prepare(
      `SELECT u.id,
         max(coalesce(u.last_sync_at, ''),
             coalesce((SELECT max(a.at) FROM activity_log a WHERE a.user_id = u.id AND a.kind = 'sync_started'), '')) AS last
       FROM users u JOIN grants g ON g.user_id = u.id
       WHERE g.status = 'active'
       ORDER BY u.id`,
    )
    .all() as { id: number; last: string }[];
  for (const user of users) {
    const now = deps.now();
    const { scheduledEveryMs } = syncIntervalFor(currentBudget(db, now));
    if (scheduledEveryMs === null) break;
    if (user.last !== '' && now.getTime() - Date.parse(user.last) < scheduledEveryMs) continue;
    try {
      await syncUser(deps, user.id, 'scheduled');
    } catch (err) {
      console.error(`Scheduled sync failed for user ${user.id}: ${err instanceof Error ? err.name : 'unknown error'}`);
    }
  }

  await deps.checkDueLinks?.();
  await deps.autoActions?.();
  await deps.reconcile?.();
  enqueuePastTime(db, deps.now());
  enqueueFirstLink(db, deps.now());
  await deps.sendEmails?.();
  await deps.checkMedia?.();
  await deps.checkCards?.();

  const now = deps.now();
  const last = housekept.get(db);
  if (last === undefined || now.getTime() - last >= HOUR_MS) {
    housekept.set(db, now.getTime());
    pruneActivity(db, new Date(now.getTime() - ACTIVITY_RETENTION_MS));
    pruneOld(db, now);
    deps.resetDemo?.();
    db.prepare('DELETE FROM grants WHERE user_id IS NULL AND created_at < ?').run(
      new Date(now.getTime() - ORPHAN_GRANT_MS).toISOString(),
    );
  }
}

/** How long until an app open (or Sync with Buffer) may sync again: 0 when it may now. */
export function appOpenSyncWaitMs(db: Database, userId: number, now: Date): number {
  // The last attempt, as in tick(): reloads during an outage must not start a new sync every time.
  const { last } = db
    .prepare(
      `SELECT max(coalesce(u.last_sync_at, ''),
         coalesce((SELECT max(a.at) FROM activity_log a WHERE a.user_id = u.id AND a.kind = 'sync_started'), '')) AS last
       FROM users u WHERE u.id = ?`,
    )
    .get(userId) as { last: string };
  return last === '' ? 0 : Math.max(0, Date.parse(last) + APP_OPEN_DEBOUNCE_MS - now.getTime());
}

/**
 * Syncs on an app open or a press of Sync with Buffer (`trigger: 'manual'`, the same 5-minute pause), unless the last
 * sync was under 5 minutes ago or the budget has paused syncs. Says which.
 */
export async function maybeAppOpenSync(
  deps: SyncDeps,
  userId: number,
  options: { force?: boolean; trigger?: 'app-open' | 'manual' } = {},
): Promise<'synced' | 'recent' | 'paused'> {
  const now = deps.now();
  if (!options.force && appOpenSyncWaitMs(deps.db, userId, now) > 0) return 'recent';
  if (!syncIntervalFor(currentBudget(deps.db, now)).appOpenAllowed) return 'paused';
  await syncUser(deps, userId, options.trigger ?? 'app-open');
  return 'synced';
}

/** Ticks every `everyMs`; a tick still running when the next is due makes that one a no-op. Returns stop. */
export function startScheduler(deps: SchedulerDeps, everyMs = 30_000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    tick(deps)
      .catch((err: unknown) => console.error(`Scheduler tick failed: ${err instanceof Error ? err.name : 'unknown error'}`))
      .finally(() => (running = false));
  }, everyMs);
  return () => clearInterval(timer);
}
