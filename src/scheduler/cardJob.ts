import type { Database } from 'better-sqlite3';
import { cardProblem, parseCard } from '../core/parse/card';
import type { FetchOptions, FetchResult } from '../fetcher/fetcher';

// The link card check (ADR-0011): does the title and preview image a network shows under a post still load? A broken
// card looks as bad as a broken link. Shown in the app only (no email), 0 Buffer requests, and never a reason to hold.

const RECHECK_MS = 6 * 3_600_000;
const LINKS_PER_CALL = 3;
/** Checkers whose link is a web page with a card to read. Walled hosts, YouTube, shorteners and unrouted links have none. */
const CARD_CHECKERS = ['page', 'shopify-feed', 'woocommerce', 'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'recruitee'];

type CardDeps = { db: Database; fetchPage: (url: string, options?: FetchOptions) => Promise<FetchResult>; now: () => Date };
type DueLink = { match_key: string; display_url: string; card_problem: string | null };

/** Checks up to 3 due links' cards. Returns how many it checked. Never throws. */
export async function checkDueCards(deps: CardDeps): Promise<number> {
  const { db } = deps;
  const now = deps.now().toISOString();
  const due = db
    .prepare(
      `SELECT l.match_key, l.display_url, l.card_problem FROM links l
       WHERE l.checker_id IN (${CARD_CHECKERS.map(() => '?').join(', ')})
         AND (l.card_checked_at IS NULL OR l.card_checked_at <= ?)
         AND EXISTS (SELECT 1 FROM post_links pl JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id
                     WHERE pl.match_key = l.match_key AND p.left_queue_at IS NULL AND p.due_at > ?)
       ORDER BY l.card_checked_at IS NOT NULL, l.card_checked_at, l.match_key LIMIT ?`,
    )
    .all(...CARD_CHECKERS, new Date(deps.now().getTime() - RECHECK_MS).toISOString(), now, LINKS_PER_CALL) as DueLink[];

  let checked = 0;
  for (const link of due) {
    try {
      const problem = await findProblem(deps, link);
      db.prepare('UPDATE links SET card_problem = ?, card_checked_at = ? WHERE match_key = ?').run(problem, deps.now().toISOString(), link.match_key);
      checked += 1;
    } catch (err) {
      console.error(`Card check failed: ${err instanceof Error ? err.name : 'unknown error'}`);
    }
  }
  return checked;
}

/** The card's problem now, or the last one when this check proved nothing (a failed or error page, an image that didn't answer). */
async function findProblem(deps: CardDeps, link: DueLink): Promise<string | null> {
  const res = await deps.fetchPage(link.display_url);
  if (!res.ok || res.status < 200 || res.status >= 300) return link.card_problem;
  const card = parseCard(res.body, res.finalUrl);
  const imageRes = card.image ? await deps.fetchPage(card.image, { peek: true }) : undefined;
  const found = cardProblem(card, imageRes);
  if (found) return found;
  const answered = !imageRes || (imageRes.ok && imageRes.status !== 429 && imageRes.status < 500);
  return answered ? null : link.card_problem;
}
