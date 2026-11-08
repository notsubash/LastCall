import type { Database } from 'better-sqlite3';
import { ruleFor } from '../core/policy/rules';
import { restoreEligible } from '../core/verdict/restore';
import { liveHold, restoreCandidates, staleCandidates, type StaleCandidate } from '../db/holds';
import { listRules } from '../db/rules';
import { enqueue } from '../notify/outbox';
import { hold, restore, type HoldDeps } from './holdEngine';

// Automatic actions (W3.5, §8.3, §8.4), derived from state on every tick. Stale on the latest check → hold if the
// user's rule says so and the accuracy gate is open, otherwise notify (FR-F1). Held and Fresh again from a strong
// enough tier on two checks 5+ minutes apart → restore. Can't check and Checking never get here (non-negotiable 2).

export type AutoDeps = HoldDeps & { autoHoldAllowed: () => boolean };

/** After an automatic restore that didn't restore, the next automatic try waits this long (rate budget). */
const RESTORE_RETRY_MS = 6 * 3_600_000;
const NO_ANSWER = "Buffer didn't answer";
/**
 * Anyone can toggle the demo shop, so automatic actions on a user's sample posts are capped: once 6 emails about
 * them went out in 24 hours (each automatic hold and restore sends one), their samples wait. That bounds a day of
 * toggling at 3 hold-and-restore cycles, 12 Buffer requests (non-negotiable 8). Manual actions are never capped.
 */
const SAMPLE_EMAILS_PER_DAY = 6;
const DAY_MS = 24 * 3_600_000;

/**
 * Per database: when each automatic attempt may run again, in this process. A hold is tried once per Stale run
 * (a failed hold also leaves a hold row, so not even a restart retries it). A restore that didn't restore waits
 * 6 hours, however many checks come in between.
 */
const attempted = new WeakMap<Database, Map<string, number>>();

/**
 * One pass: stale posts first, then restores. `onlyPosts` limits it to those post IDs (the end-to-end script, a demo
 * toggle); `onlyUser` to one user's posts (their Check links now: two users can hold the same Buffer post ID).
 * Never throws; a failing user is logged by error name and skipped.
 */
export async function runAutoActions(deps: AutoDeps, onlyPosts?: ReadonlySet<string>, onlyUser?: number): Promise<void> {
  const { db } = deps;
  let tried = attempted.get(db);
  if (!tried) attempted.set(db, (tried = new Map()));
  const now = () => deps.now().getTime();
  const due = (key: string) => (tried.get(key) ?? 0) <= now();
  const mine = (c: { userId: number; postId: string }) => (!onlyPosts || onlyPosts.has(c.postId)) && (onlyUser === undefined || c.userId === onlyUser);
  const gateOpen = deps.autoHoldAllowed();
  const allowed = sampleQuota(db, deps.now());

  const stale = staleCandidates(db).filter((c) => mine(c) && due(holdKey(c)) && allowed(c.userId, c.postId));
  for (const userId of [...new Set(stale.map((c) => c.userId))]) {
    try {
      await actOnStale(deps, userId, stale.filter((c) => c.userId === userId), gateOpen, tried);
    } catch (err) {
      console.error(`Automatic hold failed for user ${userId}: ${errorName(err)}`);
    }
  }

  const eligible = restoreCandidates(db).filter(
    (c) => mine(c) && due(`restore:${c.holdId}`) && allowed(c.userId, c.postId) && restoreEligible(c.histories, c),
  );
  for (const userId of [...new Set(eligible.map((c) => c.userId))]) {
    const mineNow = eligible.filter((c) => c.userId === userId);
    for (const c of mineNow) tried.set(`restore:${c.holdId}`, now() + RESTORE_RETRY_MS);
    try {
      const outcomes = await restore(deps, userId, mineNow.map((c) => c.holdId), 'auto');
      for (const o of outcomes) {
        const postId = mineNow.find((c) => c.holdId === o.holdId)!.postId;
        if (o.kind === 'restored') {
          tried.delete(`restore:${o.holdId}`);
          enqueue(db, userId, 'restored', `restored:${o.holdId}`, postId, { holdId: o.holdId, at: o.at, slot: o.slot }, deps.now());
        }
        if (o.kind === 'cant_restore') enqueue(db, userId, 'cant_restore', `cant-restore:${o.holdId}:${o.why}`, postId, { holdId: o.holdId, why: o.why }, deps.now());
      }
    } catch (err) {
      console.error(`Automatic restore failed for user ${userId}: ${errorName(err)}`);
    }
  }
}

/** Whether an automatic action may run on this post now: always for a real post, within the daily quota for a sample. */
function sampleQuota(db: Database, now: Date): (userId: number, postId: string) => boolean {
  const isSample = db.prepare('SELECT 1 FROM sample_posts WHERE user_id = ? AND post_id = ?');
  const spent = db.prepare(
    `SELECT count(*) AS n FROM notifications n JOIN sample_posts s ON s.user_id = n.user_id AND s.post_id = n.post_id
     WHERE n.user_id = ? AND n.created_at > ?`,
  );
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  return (userId, postId) => !isSample.get(userId, postId) || (spent.get(userId, since) as { n: number }).n < SAMPLE_EMAILS_PER_DAY;
}

const holdKey = (c: StaleCandidate) => `hold:${c.userId}:${c.postId}:${c.staleSinceVerdictId}`;

async function actOnStale(deps: AutoDeps, userId: number, candidates: StaleCandidate[], gateOpen: boolean, tried: Map<string, number>) {
  const { db } = deps;
  const rules = listRules(db, userId);
  const toHold = gateOpen ? candidates.filter((c) => ruleFor(rules, c.reason, c.host) === 'hold') : [];
  const staleEmail = (c: StaleCandidate, extra: Record<string, unknown> = {}) =>
    // The user ID is in the key: two users can share a Buffer post ID's link and each get their own email.
    enqueue(db, userId, 'stale', `stale:${userId}:${c.postId}:${c.staleSinceVerdictId}`, c.postId, { matchKey: c.matchKey, reason: c.reason, ...extra }, deps.now());
  const heldEmail = (c: StaleCandidate, holdId: number, tagless: boolean) =>
    enqueue(db, userId, 'held', `held:${holdId}`, c.postId, { holdId, matchKey: c.matchKey, reason: c.reason, tagless }, deps.now());

  for (const c of candidates) {
    tried.set(holdKey(c), Infinity);
    if (!toHold.includes(c)) staleEmail(c);
  }
  if (toHold.length === 0) return;

  let outcomes;
  try {
    outcomes = await hold(deps, userId, toHold.map((c) => c.postId), 'auto');
  } catch (err) {
    // A chunk can throw before its edit (the re-read failed): earlier chunks may be held already. The hold rows say
    // which, so every post still gets one email.
    for (const c of toHold) {
      const found = liveHold(db, userId, c.postId);
      if (found?.state === 'held') heldEmail(c, found.id, found.tagless);
      else staleEmail(c, { couldNotHold: NO_ANSWER });
    }
    throw err;
  }
  outcomes.forEach((o, i) => {
    const c = toHold[i]!;
    if (o.kind === 'held') heldEmail(c, o.holdId, o.tagless);
    else if (o.kind === 'failed') staleEmail(c, { couldNotHold: o.message });
    else if (o.kind === 'skipped' && o.why === 'changed') staleEmail(c, { couldNotHold: 'the post changed in Buffer since the last sync' });
  });
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : 'unknown error';
}
