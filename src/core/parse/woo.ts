import type { Evidence } from '../evidence';

// The WooCommerce Store API (W5.5, tier 1). Pure. Traps from the real stores in docs/research/link-coverage/commerce.md:
// `?slug=` also returns variation rows, and an unknown slug answers `200 []`, which is "not found by slug", not gone.

const SOURCE = 'woocommerce';
const EXCERPT_LIMIT = 200;
const PRODUCT_PATH = /^(?:\/[a-z]{2}(?:-[a-z]{2,4})?)?\/product\/([^/]+)\/?$/i;

type Row = { slug?: unknown; type?: unknown; permalink?: unknown; is_in_stock?: unknown; is_purchasable?: unknown; is_on_backorder?: unknown };
/** The longest body tag read: enough for any real class list, and the scan stays linear on a hostile page. */
const BODY_TAG_MAX = 4096;
const WOO_CLASS = /\bclass\s*=\s*["'][^"']*\bwoocommerce/i;

/** A WooCommerce site names itself in its body classes (`woocommerce-js`, `woocommerce-page`, `woocommerce-uses-block-theme`). */
function isWooSite(html: string): boolean {
  const start = html.search(/<body[\s>]/i);
  if (start < 0) return false;
  const end = html.indexOf('>', start);
  const tag = html.slice(start, end < 0 ? start + BODY_TAG_MAX : Math.min(end, start + BODY_TAG_MAX));
  return WOO_CLASS.test(tag);
}
const SLUG = /^[a-z0-9][a-z0-9-]*$/i;

/** The Store API query behind a `/product/<slug>/` URL, or undefined. */
export function wooProduct(url: URL): { slug: string; apiUrl: string } | undefined {
  const slug = PRODUCT_PATH.exec(url.pathname)?.[1];
  return slug ? { slug, apiUrl: `${url.origin}/wp-json/wc/store/v1/products?slug=${slug}` } : undefined;
}

/**
 * A page on a WooCommerce site whose address isn't /product/<slug> (a custom permalink, or a page built around one
 * product): the Store API query for the product named by its last path segment. Undefined off WooCommerce, at the site
 * root, or for a segment that isn't a plain slug. The answer only counts if the store says the product lives at this
 * very page (parseWooProducts with `pageUrl`).
 */
export function wooSiteProduct(html: string, url: URL): { slug: string; apiUrl: string } | undefined {
  if (!isWooSite(html)) return undefined;
  const slug = url.pathname.split('/').filter(Boolean).at(-1);
  return slug && SLUG.test(slug) ? { slug, apiUrl: `${url.origin}/wp-json/wc/store/v1/products?slug=${slug}` } : undefined;
}

const samePage = (permalink: unknown, pageUrl: string): boolean => {
  const at = typeof permalink === 'string' ? URL.parse(permalink, pageUrl) : null;
  const page = URL.parse(pageUrl);
  const key = (u: URL) => `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}`;
  return at !== null && page !== null && key(at) === key(page);
};

/** `pageUrl`: the product was found by a page's slug, so it counts only if the store's permalink for it is that page. */
export function parseWooProducts(res: { status: number; body: string }, slug: string, fetchedAt: Date, pageUrl?: string): Evidence {
  const base = { tier: 1 as const, source: SOURCE, fetchedAt };
  const none = (detail: string, rawExcerpt = res.body): Evidence => ({ ...base, says: 'none', detail, rawExcerpt: rawExcerpt.slice(0, EXCERPT_LIMIT) });
  if (res.status === 404) return none('no feed');
  if (res.status !== 200) return none(`HTTP ${res.status}`);

  const rows = readRows(res.body);
  if (!rows) return none('unreadable feed');
  const product = rows.find((row) => row.slug === slug && row.type !== 'variation');
  if (!product) return none('no product');
  if (pageUrl !== undefined && !samePage(product.permalink, pageUrl)) return none('not this page’s product', JSON.stringify(product));
  const { is_in_stock: inStock, is_purchasable: purchasable } = product;
  // A non-boolean flag is unreadable, never sold out: a false sold-out would be a false Stale.
  if (typeof inStock !== 'boolean' || typeof purchasable !== 'boolean') return none('unreadable feed');

  const rawExcerpt = `is_in_stock=${inStock} is_purchasable=${purchasable}`;
  if (!inStock && product.is_on_backorder !== true) return { ...base, says: 'unavailable', reason: 'sold out', detail: 'sold out', rawExcerpt };
  // In stock but not for sale can be a catalogue-only item, so it says nothing about stock.
  if (!purchasable) return none('not purchasable', rawExcerpt);
  return { ...base, says: 'available', detail: 'in stock', rawExcerpt };
}

function readRows(body: string): Row[] | undefined {
  try {
    const json: unknown = JSON.parse(body);
    return Array.isArray(json) ? (json as Row[]) : undefined;
  } catch {
    return undefined;
  }
}
