import type { Evidence } from '../core/evidence';
import { parseShopifyJs } from '../core/parse/shopify';
import { parseHttp } from '../core/parse/http';
import { isUnlisted, jobClosed, jobLink, parseJobList } from '../core/parse/jobs';
import { parsePageHints } from '../core/parse/hints';
import { parseJsonLd } from '../core/parse/jsonld';
import { oEmbedUrl, parseOEmbed } from '../core/parse/oembed';
import { parseWooProducts, wooProduct, wooSiteProduct } from '../core/parse/woo';
import { route } from '../core/url/links';
import type { FetchResult } from '../fetcher/fetcher';

// Every checker chain (W2.2): fetch through the polite fetcher, then the pure parsers. Evidence only, never a verdict.

export type GatherDeps = { fetchPage: (url: string) => Promise<FetchResult>; now: () => Date };
/**
 * Evidence, and on a fetch the site refused with a 429, when it may be asked again: the check job schedules the next
 * check no earlier (FR-D2). Not evidence (the verdict never reads it), and never stored.
 */
export type Gathered = Evidence & { retryAt?: Date };

/** The product path after any locale (`/en-gb`, kept) and collection (`/collections/x`, dropped) prefix. */
const PRODUCT_PATH = /^(\/[a-z]{2}(?:-[a-z]{2,4})?)?(?:\/collections\/[^/]+)?\/products\/([^/.]+)\/?$/i;

export async function gatherEvidence(deps: GatherDeps, url: string): Promise<Gathered[]> {
  const checker = route(url);
  switch (checker) {
    case 'walled':
      return [{ tier: 4, source: 'walled-host', says: 'none', detail: 'walled host', rawExcerpt: '', fetchedAt: deps.now() }];
    case 'shopify-feed': {
      const feed = await shopifyFeed(deps, url);
      return feed.says === 'none' ? [feed, ...(await pageChain(deps, url))] : [feed];
    }
    case 'youtube-oembed': {
      const res = await deps.fetchPage(oEmbedUrl(url));
      if (!res.ok) return [failed(1, 'youtube-oembed', res, deps.now())];
      return [parseOEmbed(res, deps.now())];
    }
    case 'woocommerce': {
      const feed = await wooFeed(deps, url);
      return feed.says === 'none' ? [feed, ...(await pageChain(deps, url, { wooAsked: true }))] : [feed];
    }
    case 'greenhouse':
    case 'lever':
    case 'ashby':
    case 'smartrecruiters':
    case 'recruitee':
      return jobChain(deps, url);
    case 'page':
      return pageChain(deps, url);
    case 'shortener':
    case 'unrouted':
      throw new Error(`No evidence chain for a ${checker} link`);
  }
}

async function shopifyFeed(deps: GatherDeps, url: string): Promise<Gathered> {
  const parsed = new URL(url);
  const match = PRODUCT_PATH.exec(parsed.pathname);
  if (!match) return failed(1, 'shopify-feed', { error: 'unreadable link' }, deps.now());
  const res = await deps.fetchPage(`${parsed.origin}${match[1] ?? ''}/products/${match[2]}.js`);
  if (!res.ok) return failed(1, 'shopify-feed', res, deps.now());
  return parseShopifyJs(res, parsed.searchParams.get('variant'), deps.now());
}

async function wooFeed(deps: GatherDeps, url: string): Promise<Gathered> {
  const product = wooProduct(new URL(url))!;
  const res = await deps.fetchPage(product.apiUrl);
  if (!res.ok) return failed(1, 'woocommerce', res, deps.now());
  return parseWooProducts(res, product.slug, deps.now());
}

/**
 * A job board's open-jobs list, cached per board by the fetcher. A job that isn't listed may still be open by link,
 * so it's closed only when its own page is gone or moved too, and then rule 6 confirms it like any page.
 */
async function jobChain(deps: GatherDeps, url: string): Promise<Gathered[]> {
  const job = jobLink(new URL(url))!;
  const res = await deps.fetchPage(job.listUrl);
  const list = res.ok ? parseJobList(job.source, res, job.jobId, deps.now()) : failed(1, job.source, res, deps.now());
  if (list.says === 'available') return [list];
  const page = await pageChain(deps, url);
  const gone = (e: Evidence) => isUnlisted(list) && e.tier === 3 && (e.says === 'gone' || e.says === 'moved');
  return [list, ...page.map((e) => (gone(e) ? jobClosed(e, list) : e))];
}

/** One page fetch: structured data, the HTTP outcome and page hints. */
async function pageChain(deps: GatherDeps, url: string, opts: { wooAsked?: boolean } = {}): Promise<Gathered[]> {
  const res = await deps.fetchPage(url);
  const fetchedAt = deps.now();
  if (!res.ok) return [oversizedMove(url, res, fetchedAt) ?? failed(3, 'http', res, fetchedAt)];
  // An error page's markup (a 404 template, a 503 maintenance page) says nothing about the item's stock.
  if (res.status < 200 || res.status >= 300) return [parseHttp(res, fetchedAt)];
  const page = [...parseJsonLd(res.body, res.finalUrl, fetchedAt), parseHttp(res, fetchedAt), ...parsePageHints(res.body, fetchedAt)];
  // A product on a WooCommerce site at an address that isn't /product/<slug>: its store's own API, by the page's slug
  const woo = opts.wooAsked ? undefined : wooSiteProduct(res.body, new URL(res.finalUrl));
  if (!woo) return page;
  const api = await deps.fetchPage(woo.apiUrl);
  const feed = api.ok ? parseWooProducts(api, woo.slug, deps.now(), res.finalUrl) : failed(1, 'woocommerce', api, deps.now());
  return [feed, ...page];
}

/**
 * A page past the 2 MB cap still has a status and a place its redirects ended: a product sent to a listing (moved) or a
 * 404 is the HTTP tier's evidence without the body. Anything else from it stays Can't check: nothing on it was read.
 */
function oversizedMove(url: string, res: { error: string; status?: number; finalUrl?: string }, fetchedAt: Date): Gathered | undefined {
  if (res.error !== 'oversized' || res.status === undefined || res.finalUrl === undefined) return undefined;
  const http = parseHttp({ status: res.status, url, finalUrl: res.finalUrl }, fetchedAt);
  return http.says === 'moved' || http.says === 'gone' ? http : undefined;
}

/** Nothing read: the fetch's error is the detail, with the status behind it, and when the site said to ask again. */
function failed(tier: 1 | 3, source: string, res: { error: string; status?: number; retryAt?: Date }, fetchedAt: Date): Gathered {
  const evidence: Gathered = { tier, source, says: 'none', detail: res.error, rawExcerpt: res.status ? `HTTP ${res.status}` : '', fetchedAt };
  if (res.retryAt) evidence.retryAt = res.retryAt;
  return evidence;
}
