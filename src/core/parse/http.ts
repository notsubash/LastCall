import type { Evidence } from '../evidence';

// The HTTP tier (tier 3): status and where the redirects ended. A Stale from here needs a second sighting (rule 6).

const SOURCE = 'http';
const LOCALE = /^[a-z]{2}(-[a-z]{2,4})?$/i;
const SOFT_404_PARAMS = ['error', 'not_found'];
const ITEM_SEGMENTS = ['products', 'product', 'jobs', 'job'];
/** A redirect to a sign-in page is a wall, not a move: Lastcall never logs in (FR-D3). */
const SIGN_IN = /(^|[/._-])(log-?in|sign-?in|sign_in|auth|session)([/._?-]|$)/i;

export function parseHttp(res: { status: number; url: string; finalUrl: string }, fetchedAt: Date): Evidence {
  const base = { tier: 3 as const, source: SOURCE, fetchedAt, rawExcerpt: `HTTP ${res.status} ${res.finalUrl}` };
  if (res.status === 404 || res.status === 410) {
    return { ...base, says: 'gone', reason: 'page gone', detail: `HTTP ${res.status}` };
  }
  if (res.status >= 200 && res.status < 300) {
    const final = new URL(res.finalUrl);
    if (res.finalUrl !== res.url && SIGN_IN.test(`${final.hostname}${final.pathname}`)) {
      return { ...base, says: 'none', detail: 'redirected to sign-in' };
    }
    if (res.finalUrl !== res.url && isMovedToListing(new URL(res.url), new URL(res.finalUrl))) {
      return { ...base, says: 'moved', reason: 'page moved', detail: `redirected to ${res.finalUrl}` };
    }
    return { ...base, says: 'available', detail: 'page loads' };
  }
  return { ...base, says: 'none', detail: `HTTP ${res.status}` };
}

/**
 * True when a redirect sent an item URL to a listing or home page: a soft-404 flag, or a product or job path that
 * lands on a non-item path (the site root included). Any other page landing on the root (a discount link, `/home`)
 * or on a shorter path (a permalink change) is not a move. Scheme, a leading `www.` and a locale segment are ignored.
 */
export function isMovedToListing(from: URL, to: URL): boolean {
  if (SOFT_404_PARAMS.some((name) => to.searchParams.get(name) === 'true')) return true;
  const isItem = (path: string[]) => path.some((segment) => ITEM_SEGMENTS.includes(segment.toLowerCase()));
  return isItem(segments(from)) && !isItem(segments(to));
}

function segments(url: URL): string[] {
  const parts = url.pathname.split('/').filter(Boolean);
  return parts.length > 0 && LOCALE.test(parts[0]) ? parts.slice(1) : parts;
}
