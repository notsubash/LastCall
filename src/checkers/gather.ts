import type { Evidence } from '../core/evidence';
import { parseShopifyJs } from '../core/parse/shopify';
import { parseHttp } from '../core/parse/http';
import { parsePageHints } from '../core/parse/hints';
import { parseJsonLd } from '../core/parse/jsonld';
import { oEmbedUrl, parseOEmbed } from '../core/parse/oembed';
import { route } from '../core/url/links';
import type { FetchResult } from '../fetcher/fetcher';

// Every checker chain (W2.2): fetch through the polite fetcher, then the pure parsers. Evidence only, never a verdict.

export type GatherDeps = { fetchPage: (url: string) => Promise<FetchResult>; now: () => Date };

/** The product path after any locale (`/en-gb`, kept) and collection (`/collections/x`, dropped) prefix. */
const PRODUCT_PATH = /^(\/[a-z]{2}(?:-[a-z]{2,4})?)?(?:\/collections\/[^/]+)?\/products\/([^/.]+)\/?$/i;

export async function gatherEvidence(deps: GatherDeps, url: string): Promise<Evidence[]> {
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
      if (!res.ok) return [failed(1, 'youtube-oembed', res.error, deps.now())];
      return [parseOEmbed(res, deps.now())];
    }
    case 'page':
      return pageChain(deps, url);
    case 'shortener':
    case 'unrouted':
      throw new Error(`No evidence chain for a ${checker} link`);
  }
}

async function shopifyFeed(deps: GatherDeps, url: string): Promise<Evidence> {
  const parsed = new URL(url);
  const match = PRODUCT_PATH.exec(parsed.pathname);
  if (!match) return failed(1, 'shopify-feed', 'unreadable link', deps.now());
  const res = await deps.fetchPage(`${parsed.origin}${match[1] ?? ''}/products/${match[2]}.js`);
  if (!res.ok) return failed(1, 'shopify-feed', res.error, deps.now());
  return parseShopifyJs(res, parsed.searchParams.get('variant'), deps.now());
}

/** One page fetch: structured data, the HTTP outcome and page hints. */
async function pageChain(deps: GatherDeps, url: string): Promise<Evidence[]> {
  const res = await deps.fetchPage(url);
  const fetchedAt = deps.now();
  if (!res.ok) return [failed(3, 'http', res.error, fetchedAt)];
  // An error page's markup (a 404 template, a 503 maintenance page) says nothing about the item's stock.
  if (res.status < 200 || res.status >= 300) return [parseHttp(res, fetchedAt)];
  return [...parseJsonLd(res.body, res.finalUrl, fetchedAt), parseHttp(res, fetchedAt), ...parsePageHints(res.body, fetchedAt)];
}

function failed(tier: 1 | 3, source: string, detail: string, fetchedAt: Date): Evidence {
  return { tier, source, says: 'none', detail, rawExcerpt: '', fetchedAt };
}
