import type { Database } from 'better-sqlite3';
import type { Evidence } from '../core/evidence';
import { parseShopifyJs } from '../core/parse/shopify';
import { decide, type Verdict, type VerdictValue } from '../core/verdict/decide';
import { logActivity } from '../db/activity';
import { dueLinks, latestVerdict, saveCheck, usersLinkedTo, type DueLink } from '../db/checks';
import type { FetchResult } from '../fetcher/fetcher';

// The check job (W1.7): evidence from the link's checker, the verdict from `decide`, both stored. 0 Buffer requests.

export type CheckDeps = { db: Database; fetchPage: (url: string) => Promise<FetchResult>; now: () => Date };

const RECHECK_MS = 15 * 60_000;
const LINKS_PER_CALL = 20;
/** The product path after any locale (`/en-gb`) and collection (`/collections/x`) prefix. */
const PRODUCT_HANDLE = /\/products\/([^/.]+)\/?$/;
const LABEL: Record<VerdictValue, string> = { fresh: 'Fresh', stale: 'Stale', cant_check: "Can't check", checking: 'Checking' };

export async function checkLink(deps: CheckDeps, link: DueLink): Promise<Verdict> {
  const { db } = deps;
  const evidence = [await gatherEvidence(deps, link)];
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

async function gatherEvidence(deps: CheckDeps, link: DueLink): Promise<Evidence> {
  switch (link.checkerId) {
    case 'walled':
      return { tier: 4, source: 'walled-host', says: 'none', detail: 'walled host', rawExcerpt: '', fetchedAt: deps.now() };
    case 'shopify-feed': {
      const feed = shopifyFeed(link.displayUrl);
      if (!feed) {
        return { tier: 1, source: 'shopify-feed', says: 'none', detail: 'unreadable link', rawExcerpt: '', fetchedAt: deps.now() };
      }
      const res = await deps.fetchPage(feed.url);
      const fetchedAt = deps.now();
      if (!res.ok) return { tier: 1, source: 'shopify-feed', says: 'none', detail: res.error, rawExcerpt: '', fetchedAt };
      return parseShopifyJs(res, feed.variantId, fetchedAt);
    }
    case 'unrouted':
      throw new Error('An unrouted link has no checker');
  }
}

/** `<origin>/products/<handle>.js` and the `?variant=` the link names, or null for a link that isn't a product URL. */
function shopifyFeed(displayUrl: string): { url: string; variantId: string | null } | null {
  let parsed: URL;
  try {
    parsed = new URL(displayUrl);
  } catch {
    return null;
  }
  const handle = PRODUCT_HANDLE.exec(parsed.pathname)?.[1];
  if (!handle) return null;
  return { url: `${parsed.origin}/products/${handle}.js`, variantId: parsed.searchParams.get('variant') };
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
