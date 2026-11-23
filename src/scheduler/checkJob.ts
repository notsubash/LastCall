import type { Database } from 'better-sqlite3';
import { gatherEvidence, type Gathered } from '../checkers/gather';
import type { Evidence } from '../core/evidence';
import { route } from '../core/url/links';
import { CHECK_EVERY_MINUTES, CHECKS_PER_USER_PER_DAY, PREFLIGHT_WINDOW_MINUTES } from '../config';
import { decide, headsUpDue, type Verdict, type VerdictValue } from '../core/verdict/decide';
import { logActivity } from '../db/activity';
import {
  checksToday,
  dueLinks,
  latestVerdict,
  linkResolution,
  queuedPostsWithLink,
  saveCheck,
  saveResolution,
  type DueLink,
} from '../db/checks';
import type { FetchOptions, FetchResult } from '../fetcher/fetcher';

// The check job (W1.7, W2.4): evidence from the link's checker, the verdict from `decide`, both stored, and the next
// check scheduled. 0 Buffer requests.

export type CheckDeps = { db: Database; fetchPage: (url: string, options?: FetchOptions) => Promise<FetchResult>; now: () => Date };

const MINUTE_MS = 60_000;
const RECHECK_MS = CHECK_EVERY_MINUTES * MINUTE_MS;
const PREFLIGHT_WINDOW_MS = PREFLIGHT_WINDOW_MINUTES * MINUTE_MS;
/** A link whose soonest post is further off than this is checked hourly: it has days for a change to be caught. */
const FAR_OFF_MS = 48 * 60 * MINUTE_MS;
const FAR_OFF_RECHECK_MS = 60 * MINUTE_MS;
const PREFLIGHT_MS = 5 * MINUTE_MS;
/** A check this close to a post's time is its Last call: the pre-flight window always lands one here (FR-D4). */
const LAST_CALL_MS = 15 * MINUTE_MS;
const CONFIRM_MS = 10 * MINUTE_MS;
const LINKS_PER_CALL = 20;
const RESOLUTION_MS = 24 * 60 * 60_000;
const LABEL: Record<VerdictValue, string> = { fresh: 'Fresh', stale: 'Stale', cant_check: "Can't check", checking: 'Checking' };

/** Per database: users already warned about today's cap, as `<userId>:<UTC day>`. */
const warnedAtCap = new WeakMap<Database, Set<string>>();

/**
 * When to check a link again: every 5 minutes while a post carrying it is due within 20 minutes (pre-flight,
 * FR-D4), in 10 minutes to confirm a tier-3 sighting, in 5 minutes when it has just turned Fresh again (a held post
 * restores on a second Fresh check 5+ minutes after the first, §8.4), hourly while its soonest post is more than 48
 * hours away, otherwise every 15 minutes, waking early when a post enters the pre-flight window. Never before `retryAt`, when the site asked Lastcall to wait (FR-D2): the
 * fetcher would hold that check back unsent, and it would only count against the day's checks as another Can't check.
 */
export function nextCheckDelayMs(verdict: VerdictValue, soonestDueAt: Date | undefined, now: Date, freshAgain = false, retryAt?: Date): number {
  const wait = retryAt ? retryAt.getTime() - now.getTime() : 0;
  const dueIn = soonestDueAt ? soonestDueAt.getTime() - now.getTime() : Infinity;
  if (dueIn <= PREFLIGHT_WINDOW_MS || freshAgain) return Math.max(PREFLIGHT_MS, wait);
  if (verdict === 'checking') return Math.max(CONFIRM_MS, wait);
  // No upcoming due time (a held post whose time has passed among them) keeps the normal cadence, so it restores promptly.
  const cadence = soonestDueAt && dueIn > FAR_OFF_MS ? FAR_OFF_RECHECK_MS : RECHECK_MS;
  return Math.max(Math.min(cadence, Math.max(PREFLIGHT_MS, dueIn - PREFLIGHT_WINDOW_MS)), wait);
}

/**
 * Checks one link, or returns undefined without fetching when every user on it has hit today's check cap. `forUser`
 * is a user's own "Check links now": the check is logged, and counted against the cap, for that user only, so one
 * user's presses never use up another's checks. A verdict change still reaches everyone on the link.
 */
export async function checkLink(deps: CheckDeps, link: DueLink, forUser?: number): Promise<Verdict | undefined> {
  const { db } = deps;
  const posts = queuedPostsWithLink(db, link.matchKey);
  const holders = [...new Set(posts.map((p) => p.userId))];
  const users = (forUser === undefined ? holders : [forUser]).filter((userId) => !atCap(db, userId, deps.now()));
  if (users.length === 0 && posts.length > 0) {
    if (forUser === undefined) db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ?').run(nextUtcMidnight(deps.now()), link.matchKey);
    return undefined;
  }

  const evidence = link.checkerId === 'shortener' ? await shortenedEvidence(deps, link) : await gatherEvidence(deps, link.displayUrl);
  const now = deps.now();
  const verdict = decide(evidence, latestVerdict(db, link.matchKey), now);
  const { changed, previous } = saveCheck(db, link.matchKey, evidence, verdict, now);
  const retryAt = evidence.reduce<Date | undefined>((latest, e) => (e.retryAt && (!latest || e.retryAt > latest) ? e.retryAt : latest), undefined);
  const soonest = posts
    .map((p) => p.dueAt)
    .filter((dueAt): dueAt is Date => dueAt !== null && dueAt > now)
    .sort((a, b) => a.getTime() - b.getTime())[0];
  db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ?').run(
    new Date(now.getTime() + nextCheckDelayMs(verdict.verdict, soonest, now, changed && verdict.verdict === 'fresh' && previous !== undefined, retryAt)).toISOString(),
    link.matchKey,
  );

  // Rule 8: one heads-up email per post.
  const headsUp = db.prepare(
    "INSERT OR IGNORE INTO notifications (user_id, event, dedupe_key, post_id, refs, created_at) VALUES (?, 'heads_up', ?, ?, ?, ?)",
  );
  for (const post of posts) {
    if (post.dueAt && headsUpDue(previous?.verdict, verdict.verdict, post.dueAt, now)) {
      headsUp.run(post.userId, `heads-up:${post.userId}:${post.postId}`, post.postId, JSON.stringify({ matchKey: link.matchKey }), now.toISOString());
    }
  }

  const host = hostOf(link.displayUrl);
  const refs = { matchKey: link.matchKey };
  const checked = `checked ${host}: ${LABEL[verdict.verdict]} (${verdict.reason})`;
  for (const userId of users) {
    const lastCall = posts.some((p) => p.userId === userId && p.dueAt && p.dueAt > now && p.dueAt.getTime() - now.getTime() <= LAST_CALL_MS);
    logActivity(db, userId, 'check', lastCall ? `Last call: ${checked}` : `C${checked.slice(1)}`, refs, now);
  }
  if (changed && previous) {
    const message = `${host} changed from ${LABEL[previous.verdict]} to ${LABEL[verdict.verdict]} (${verdict.reason})`;
    for (const userId of forUser === undefined ? users : holders) logActivity(db, userId, 'verdict_changed', message, refs, now);
  }
  return verdict;
}

/** Checks up to 20 due links. A failed link is logged by error name and skipped; this never throws. */
export async function checkDueLinks(deps: CheckDeps): Promise<number> {
  let checked = 0;
  let links: DueLink[];
  try {
    links = dueLinks(deps.db, deps.now(), LINKS_PER_CALL);
  } catch (err) {
    console.error(`Link check failed: ${errorName(err)}`);
    return 0;
  }
  for (const link of links) {
    try {
      if (await checkLink(deps, link)) checked++;
    } catch (err) {
      console.error(`Link check failed: ${errorName(err)}`);
    }
  }
  return checked;
}

/**
 * Checks these links now, whatever their next check time: a demo toggle (FR-I4), or a user's Check links now with
 * `forUser` (see checkLink). Returns the IDs of the queued posts that carry them. A failed link is logged by error name
 * and skipped.
 */
export async function checkLinksNow(deps: CheckDeps, matchKeys: string[], forUser?: number): Promise<string[]> {
  const find = deps.db.prepare("SELECT match_key, display_url, checker_id FROM links WHERE match_key = ? AND checker_id <> 'unrouted'");
  const postIds = new Set<string>();
  for (const key of matchKeys) {
    const row = find.get(key) as { match_key: string; display_url: string; checker_id: DueLink['checkerId'] } | undefined;
    if (!row) continue;
    try {
      await checkLink(deps, { matchKey: row.match_key, displayUrl: row.display_url, checkerId: row.checker_id }, forUser);
    } catch (err) {
      console.error(`Link check failed: ${errorName(err)}`);
    }
    for (const post of queuedPostsWithLink(deps.db, key)) postIds.add(post.postId);
  }
  return [...postIds];
}

/**
 * A shortened link (FR-C2): its redirects followed through the polite fetcher up to the first non-shortener URL,
 * reused for 24 hours, then checked as that target.
 * The redirect chain is evidence that says nothing, kept last so a failure's own detail is the Can't check reason.
 */
async function shortenedEvidence(deps: CheckDeps, link: DueLink): Promise<Gathered[]> {
  const chainEvidence = (detail: string): Evidence => ({
    tier: 3,
    source: 'shortener',
    says: 'none',
    detail,
    rawExcerpt: '',
    fetchedAt: deps.now(),
  });
  let resolution = linkResolution(deps.db, link.matchKey);
  if (!resolution || deps.now().getTime() - resolution.at.getTime() >= RESOLUTION_MS) {
    // Only shortener hops are followed: the target is named, never fetched here (a walled target stays unfetched).
    const res = await deps.fetchPage(link.displayUrl, { follow: (next) => route(next) === 'shortener' });
    if (!res.ok) return [chainEvidence(res.error)];
    resolution = { chain: [res.url, ...res.redirects], at: deps.now() };
    saveResolution(deps.db, link.matchKey, resolution.chain, resolution.at);
  }
  const target = resolution.chain[resolution.chain.length - 1]!;
  if (route(target) === 'shortener') return [chainEvidence('shortener did not resolve')];
  return [...(await gatherEvidence(deps, target)), chainEvidence(resolution.chain.join(' → '))];
}

/** True at the cap; warns the operator once per user per UTC day. */
function atCap(db: Database, userId: number, now: Date): boolean {
  if (checksToday(db, userId, now) < CHECKS_PER_USER_PER_DAY) return false;
  const key = `${userId}:${now.toISOString().slice(0, 10)}`;
  const warned = warnedAtCap.get(db) ?? new Set<string>();
  warnedAtCap.set(db, warned);
  if (!warned.has(key)) {
    warned.add(key);
    console.warn(`Check cap reached for user ${userId}`);
  }
  return true;
}

function nextUtcMidnight(now: Date): string {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return next.toISOString();
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : 'unknown error';
}
