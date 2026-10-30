import type { Database } from 'better-sqlite3';
import { gatherEvidence } from '../checkers/gather';
import type { Evidence } from '../core/evidence';
import { route } from '../core/url/links';
import { decide, type Verdict, type VerdictValue } from '../core/verdict/decide';
import { logActivity } from '../db/activity';
import { dueLinks, latestVerdict, linkResolution, saveCheck, saveResolution, usersLinkedTo, type DueLink } from '../db/checks';
import type { FetchOptions, FetchResult } from '../fetcher/fetcher';

// The check job (W1.7): evidence from the link's checker, the verdict from `decide`, both stored. 0 Buffer requests.

export type CheckDeps = { db: Database; fetchPage: (url: string, options?: FetchOptions) => Promise<FetchResult>; now: () => Date };

const RECHECK_MS = 15 * 60_000;
const LINKS_PER_CALL = 20;
const RESOLUTION_MS = 24 * 60 * 60_000;
const LABEL: Record<VerdictValue, string> = { fresh: 'Fresh', stale: 'Stale', cant_check: "Can't check", checking: 'Checking' };

export async function checkLink(deps: CheckDeps, link: DueLink): Promise<Verdict> {
  const { db } = deps;
  const evidence = link.checkerId === 'shortener' ? await shortenedEvidence(deps, link) : await gatherEvidence(deps, link.displayUrl);
  const now = deps.now();
  const verdict = decide(evidence, latestVerdict(db, link.matchKey), now);
  const { changed, previous } = saveCheck(db, link.matchKey, evidence, verdict, now);
  db.prepare('UPDATE links SET next_check_at = ? WHERE match_key = ?').run(
    new Date(now.getTime() + RECHECK_MS).toISOString(),
    link.matchKey,
  );

  const host = hostOf(link.displayUrl);
  const refs = { matchKey: link.matchKey };
  for (const userId of usersLinkedTo(db, link.matchKey)) {
    logActivity(db, userId, 'check', `Checked ${host}: ${LABEL[verdict.verdict]} (${verdict.reason})`, refs, now);
    if (changed && previous) {
      const message = `${host} changed from ${LABEL[previous.verdict]} to ${LABEL[verdict.verdict]} (${verdict.reason})`;
      logActivity(db, userId, 'verdict_changed', message, refs, now);
    }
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
      await checkLink(deps, link);
      checked++;
    } catch (err) {
      console.error(`Link check failed: ${errorName(err)}`);
    }
  }
  return checked;
}

/**
 * A shortened link (FR-C2): its redirects followed through the polite fetcher up to the first non-shortener URL,
 * reused for 24 hours, then checked as that target.
 * The redirect chain is evidence that says nothing, kept last so a failure's own detail is the Can't check reason.
 */
async function shortenedEvidence(deps: CheckDeps, link: DueLink): Promise<Evidence[]> {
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
