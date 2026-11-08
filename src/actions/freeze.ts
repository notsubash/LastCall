import type { Database } from 'better-sqlite3';
import { RateLimitedError, SignInAgainError } from '../buffer/gateway';
import { logActivity } from '../db/activity';
import { freezablePostIds, frozenHoldIds } from '../db/holds';
import { freezeBatch, restore, type HoldDeps } from './holdEngine';

// Freeze and Unfreeze (FR-F6), called Hush and Unhush on screen: every post in an organization's 30-day sync window held,
// or only those due in the next N hours (ADR-0010), or every frozen post restored, in batches of 30 with Cancel between them. Runs in the background; the freeze page shows the run and reloads itself.
// shortcut: the run lives in this process's memory, fine with one app container. A restart stops a run: its finished
// holds stay, and Unfreeze still finds them. Move runs to SQLite if a second container ever runs.

export type FreezeRun = {
  kind: 'freeze' | 'unfreeze';
  orgId: string;
  /** A freeze of only the posts due in this many hours; absent for the whole sync window. */
  hours?: number;
  total: number;
  /** Posts held or restored so far. */
  done: number;
  /** Posts left as they were: changed in Buffer, or Buffer refused them. */
  skipped: number;
  cancelled: boolean;
  finished: boolean;
  error?: string;
};

/** Aliases per document (spec §9). */
const BATCH = 30;
const BUSY = 'Buffer is busy. Try again in a few minutes.';

/** Per database: each user's latest run and its job. A new run replaces a finished one. */
const runs = new WeakMap<Database, Map<number, { run: FreezeRun; job: Promise<void> }>>();

function userRuns(db: Database): Map<number, { run: FreezeRun; job: Promise<void> }> {
  let all = runs.get(db);
  if (!all) runs.set(db, (all = new Map()));
  return all;
}

export const currentRun = (db: Database, userId: number): FreezeRun | undefined => userRuns(db).get(userId)?.run;

/** Asks the run to stop before its next batch. The batch in flight finishes. */
export function cancelRun(db: Database, userId: number): void {
  const run = currentRun(db, userId);
  if (run && !run.finished) run.cancelled = true;
}

/** Before deleting a user: stops their run after the batch in flight, waits for it, and forgets it. */
export async function endRun(db: Database, userId: number): Promise<void> {
  cancelRun(db, userId);
  await userRuns(db).get(userId)?.job;
  userRuns(db).delete(userId);
}

/** Starts a freeze of the organization, or of its posts due in the next `hours`. Undefined while this user has a run in progress. */
export function startFreeze(deps: HoldDeps, userId: number, orgId: string, hours?: number) {
  const now = deps.now();
  const ids = freezablePostIds(deps.db, userId, orgId, now, hours === undefined ? undefined : new Date(now.getTime() + hours * 3_600_000));
  return start(deps, userId, { kind: 'freeze', orgId, total: ids.length, ...(hours !== undefined && { hours }) }, ids, async (batch) => {
    const outcomes = await freezeBatch(deps, userId, batch);
    return { done: outcomes.filter((o) => o.kind === 'held').length, refused: outcomes.some((o) => o.kind === 'failed' && o.final) };
  });
}

/** Starts restoring the organization's frozen posts, soonest first. A post held for another reason stays held. */
export function startUnfreeze(deps: HoldDeps, userId: number, orgId: string) {
  const ids = frozenHoldIds(deps.db, userId, orgId);
  return start(deps, userId, { kind: 'unfreeze', orgId, total: ids.length }, ids, async (batch) => {
    const outcomes = await restore(deps, userId, batch, 'manual');
    return { done: outcomes.filter((o) => o.kind === 'restored').length, refused: outcomes.some((o) => (o.kind === 'cant_restore' || o.kind === 'failed') && o.final === true) };
  });
}

type Step<T> = (batch: T[]) => Promise<{ done: number; refused: boolean }>;

function start<T>(deps: HoldDeps, userId: number, plan: Pick<FreezeRun, 'kind' | 'orgId' | 'total' | 'hours'>, ids: T[], step: Step<T>) {
  const all = userRuns(deps.db);
  if (all.get(userId)?.run.finished === false) return undefined;
  const run: FreezeRun = { ...plan, done: 0, skipped: 0, cancelled: false, finished: false };
  const job = work(deps, userId, run, ids, step);
  all.set(userId, { run, job });
  return { run, job };
}

/** Never rejects: nothing awaits a run in production, and an unhandled rejection would end the process for every user. */
async function work<T>(deps: HoldDeps, userId: number, run: FreezeRun, ids: T[], step: Step<T>): Promise<void> {
  try {
    for (let i = 0; i < ids.length && !run.cancelled && !run.error; i += BATCH) {
      const batch = ids.slice(i, i + BATCH);
      const { done, refused } = await step(batch);
      run.done += done;
      run.skipped += batch.length - done;
      if (refused) run.error = BUSY;
    }
  } catch (err) {
    run.error = reasonFor(err);
    console.error(`${run.kind} stopped for user ${userId}: ${err instanceof Error ? err.name : 'unknown error'}`);
  }
  try {
    const verb = run.kind === 'freeze' ? 'Hushed' : 'Unhushed';
    const window = run.hours === undefined ? '' : ` due in the next ${run.hours} hours`;
    const ending = run.error ? ', then stopped' : run.cancelled ? ', then cancelled' : '';
    logActivity(deps.db, userId, run.kind, `${verb} ${run.done} of ${run.total} posts${window}${ending}`, { orgId: run.orgId }, deps.now());
  } catch (err) {
    console.error(`${run.kind} log failed for user ${userId}: ${err instanceof Error ? err.name : 'unknown error'}`);
  }
  run.finished = true;
}

function reasonFor(err: unknown): string {
  if (err instanceof RateLimitedError) return BUSY;
  if (err instanceof SignInAgainError) return 'Your Buffer session expired. Sign in again.';
  return "Buffer didn't answer. Try again in a minute.";
}
