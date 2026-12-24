// Retiring Lastcall (docs/qa/2026-12-08-retirement-runbook.md, Phase 4). For every user: settle writes whose answer
// was lost, put back each held post the app itself would restore (every link Fresh twice, not paused), delete the
// sample posts in Buffer, then delete the user's data. A post still Stale or paused stays in Drafts and is listed for
// an email. Run with the app stopped, so this is the only token owner. Each user's lines print as soon as they're done.
//
//   node --import tsx scripts/retire.ts --dry-run   plans it: 0 Buffer requests, nothing changed
//   node --import tsx scripts/retire.ts             does it
//   node --import tsx scripts/retire.ts --force     also deletes a user whose cleanup Buffer refused
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { deleteAccount, heldPosts, type HeldPost } from '../src/actions/deleteAccount';
import { reconcile } from '../src/actions/holdEngine';
import type { SampleDeps } from '../src/actions/samples';
import { createTokenOwner } from '../src/auth/tokenOwner';
import { loadConfig } from '../src/config';
import { restoreEligible } from '../src/core/verdict/restore';
import { getGrantForUser } from '../src/db/accounts';
import { openDb } from '../src/db/db';
import { getHold, restoreCandidates, unreconciledWrites } from '../src/db/holds';
import { liveSampleIds } from '../src/db/queue';

/** Aliases per document (spec §9). */
const MAX_ALIASES = 30;

export type UserPlan = {
  email: string;
  grant: string;
  /** Held posts the app would put back now. */
  restore: number;
  /** Held posts left in Drafts: still Stale, or paused. */
  leave: number;
  samples: number;
  /** Hold and restore writes whose answer was lost. */
  unconfirmed: number;
  /** Sample creations whose answer was lost: a "Lastcall test post" may be scheduled. */
  strays: number;
  planned: number;
};
type Post = Pick<HeldPost, 'excerpt' | 'channelName'>;
export type UserResult = UserPlan & {
  restored: number;
  released: number;
  leftInDrafts: Post[];
  notRestored: Post[];
  unsettled: Post[];
  samplesLeft: number;
  deleted: boolean;
};
export type Report = { users: (UserPlan | UserResult)[]; requests: number; stopped?: 'rate limited' };
type Log = (line: string) => void;

/** The holds of this user that the app's automatic restore would put back now (spec §8.4, ADR-0006). */
const restorable = (deps: SampleDeps, userId: number) =>
  new Set(restoreCandidates(deps.db).filter((c) => c.userId === userId && restoreEligible(c.histories, c)).map((c) => c.holdId));

/** A grant that can still answer: Lastcall can still try to clean up after this user. */
const usable = (grant: string) => grant !== 'none' && grant !== 'needs_reconnect';

function plan(deps: SampleDeps, userId: number, email: string): UserPlan {
  const { db } = deps;
  const grant = getGrantForUser(db, userId)?.status ?? 'none';
  const ready = restorable(deps, userId);
  const held = heldPosts(db, userId).filter((h) => !h.sample);
  const restore = held.filter((h) => ready.has(h.holdId));
  const samples = liveSampleIds(db, userId).length;
  const pending = unreconciledWrites(db, deps.now()).filter((w) => w.userId === userId);
  const unconfirmed = pending.filter((w) => w.kind === 'hold' || w.kind === 'restore').length;
  const strays = pending.filter((w) => w.kind === 'createPost').length;
  const perOrg = new Map<string, number>();
  for (const h of restore) {
    const org = getHold(db, userId, h.holdId)!.orgId;
    perOrg.set(org, (perOrg.get(org) ?? 0) + 1);
  }
  const batches = (n: number) => Math.ceil(n / MAX_ALIASES);
  // A re-read per batch of unconfirmed writes (each may then restore: 2 more), a re-read and an edit per batch to restore, one sample delete.
  const planned = usable(grant)
    ? batches(unconfirmed) + 2 * unconfirmed + [...perOrg.values()].reduce((sum, n) => sum + 2 * batches(n), 0) + (samples > 0 ? 1 : 0)
    : 0;
  return { email, grant, restore: restore.length, leave: held.length - restore.length, samples, unconfirmed, strays, planned };
}

const brief = (posts: HeldPost[]): Post[] => posts.map(({ excerpt, channelName }) => ({ excerpt, channelName }));
const ledgerCount = (deps: SampleDeps, since: number, status?: number) =>
  (
    deps.db.prepare(`SELECT COUNT(*) AS n FROM buffer_requests WHERE id > ? ${status === undefined ? '' : 'AND status = ?'}`).get(
      ...(status === undefined ? [since] : [since, status]),
    ) as { n: number }
  ).n;

/** Whether this user needs an email: something of theirs is, or may be, still in Buffer. */
const needsEmail = (u: UserResult) => u.leftInDrafts.length + u.notRestored.length + u.unsettled.length + u.samplesLeft + u.strays > 0;

function userLines(u: UserResult): string[] {
  const lines = [`${u.email}: restored ${u.restored}, released ${u.released}, ${u.deleted ? 'data deleted' : 'KEPT'}`];
  for (const p of u.leftInDrafts) lines.push(`  left in Drafts, couldn't restore (${p.channelName}): ${p.excerpt}`);
  for (const p of u.notRestored) lines.push(`  left in Drafts, still Stale or paused (${p.channelName}): ${p.excerpt}`);
  for (const p of u.unsettled) lines.push(`  may be in Drafts, unconfirmed (${p.channelName}): ${p.excerpt}`);
  if (u.samplesLeft > 0) lines.push(`  sample posts still scheduled: ${u.samplesLeft} (they start "Lastcall test post")`);
  if (u.strays > 0) lines.push(`  may have ${u.strays} "Lastcall test post" scheduled that Buffer never confirmed`);
  if (!u.deleted) lines.push('  kept: something is still in Buffer. Run again, or with --force to delete anyway.');
  return lines;
}

export async function retire(deps: SampleDeps, opts: { dryRun: boolean; force: boolean; log: Log }): Promise<Report> {
  const { db } = deps;
  const { log } = opts;
  const users = db.prepare('SELECT id, email FROM users ORDER BY id').all() as { id: number; email: string }[];
  const plans = users.map((u) => plan(deps, u.id, u.email));

  if (opts.dryRun) {
    log('DRY RUN: nothing was sent and nothing was changed.');
    for (const p of plans) {
      log(`${p.email}  grant ${p.grant}  restore ${p.restore}  leave in Drafts ${p.leave}  samples ${p.samples}  unconfirmed ${p.unconfirmed}  stray samples ${p.strays}  ~${p.planned} requests`);
    }
    log(`${users.length} users, about ${plans.reduce((sum, p) => sum + p.planned, 0)} Buffer requests at most. Token refreshes go to auth.buffer.com and aren't counted.`);
    return { users: plans, requests: 0 };
  }

  const since = (db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM buffer_requests').get() as { id: number }).id;
  // A write whose answer was lost is settled first, as at app start: a post it left in Drafts can then be restored.
  await reconcile(deps, { olderThanMs: 0 });
  const results: UserResult[] = [];
  let stopped: Report['stopped'];
  for (const [i, user] of users.entries()) {
    const ready = restorable(deps, user.id);
    // While the grant can still answer, anything meant to go that is still in Buffer keeps the user for another run.
    const keepIfLeft = !opts.force && usable(getGrantForUser(db, user.id)?.status ?? 'none');
    const done = await deleteAccount(deps, user.id, { restoreFirst: true, restoreOnly: (id) => ready.has(id), keepIfLeft });
    const result: UserResult = { ...plans[i]!, ...done, leftInDrafts: brief(done.leftInDrafts), notRestored: brief(done.notRestored), unsettled: brief(done.unsettled) };
    results.push(result);
    for (const line of userLines(result)) log(line);
    // The limit is per app client: after a 429, every later user would be refused too.
    if (ledgerCount(deps, since, 429) > 0) {
      stopped = 'rate limited';
      break;
    }
  }

  const requests = ledgerCount(deps, since);
  log('');
  if (stopped) log(`STOPPED: Buffer rate-limited the run. Users above are done or kept; the other ${users.length - results.length} are untouched. Run again in a few minutes.`);
  log(`${results.length} of ${users.length} users handled. Buffer requests sent: ${requests}.`);
  const toEmail = results.filter((u) => u.deleted && needsEmail(u)).map((u) => u.email);
  if (toEmail.length > 0) log(`Email these users their lines above: ${toEmail.join(', ')}`);
  return { users: results, requests, ...(stopped && { stopped }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flags = process.argv.slice(2);
  const unknown = flags.filter((f) => f !== '--dry-run' && f !== '--force');
  if (unknown.length > 0) {
    console.error(`Unknown flag: ${unknown.join(' ')}. Use --dry-run or --force.`);
    process.exit(1);
  }
  const config = loadConfig(process.env);
  const db = openDb(config.databasePath);
  const now = () => new Date();
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const tokens = createTokenOwner({ db, fetch, now, tokenKey: config.tokenKey, config, sleep, ownerId: randomUUID() });
  const deps: SampleDeps = { db, gateway: { db, fetch, now, tokens, sleep }, now, shopHost: config.shopHost };
  await retire(deps, { dryRun: flags.includes('--dry-run'), force: flags.includes('--force'), log: (line) => console.log(line) });
  db.close();
}
