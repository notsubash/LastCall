import type { Evidence } from '../evidence';

// The WooCommerce Store API (W5.5, tier 1). Pure. Traps from the real stores in docs/research/link-coverage/commerce.md:
// `?slug=` also returns variation rows, and an unknown slug answers `200 []`, which is "not found by slug", not gone.

const SOURCE = 'woocommerce';
const EXCERPT_LIMIT = 200;
const PRODUCT_PATH = /^(?:\/[a-z]{2}(?:-[a-z]{2,4})?)?\/product\/([^/]+)\/?$/i;

type Row = { slug?: unknown; type?: unknown; is_in_stock?: unknown; is_purchasable?: unknown; is_on_backorder?: unknown };

/** The Store API query behind a `/product/<slug>/` URL, or undefined. */
export function wooProduct(url: URL): { slug: string; apiUrl: string } | undefined {
  const slug = PRODUCT_PATH.exec(url.pathname)?.[1];
  return slug ? { slug, apiUrl: `${url.origin}/wp-json/wc/store/v1/products?slug=${slug}` } : undefined;
}

export function parseWooProducts(res: { status: number; body: string }, slug: string, fetchedAt: Date): Evidence {
  const base = { tier: 1 as const, source: SOURCE, fetchedAt };
  const none = (detail: string, rawExcerpt = res.body): Evidence => ({ ...base, says: 'none', detail, rawExcerpt: rawExcerpt.slice(0, EXCERPT_LIMIT) });
  if (res.status === 404) return none('no feed');
  if (res.status !== 200) return none(`HTTP ${res.status}`);

  const rows = readRows(res.body);
  if (!rows) return none('unreadable feed');
  const product = rows.find((row) => row.slug === slug && row.type !== 'variation');
  if (!product) return none('no product');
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
