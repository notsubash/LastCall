import type { Evidence } from '../evidence';

const SOURCE = 'shopify-feed';
const EXCERPT_LIMIT = 200;

type Base = Pick<Evidence, 'tier' | 'source' | 'fetchedAt'>;
type JsonObject = Record<string, unknown>;
type Feed = { available: boolean; variants: JsonObject[] };

/**
 * Reads a Shopify `/products/<handle>.js` response (tier 1). Pure: the caller passes the fetch result and the time.
 * `variantId` is the `?variant=` named in the link, or null for the product as a whole.
 */
export function parseShopifyJs(
  res: { status: number; body: string },
  variantId: string | null,
  fetchedAt: Date,
): Evidence {
  const base: Base = { tier: 1, source: SOURCE, fetchedAt };
  if (res.status === 404) return none(base, 'no feed', res.body);
  if (res.status !== 200) return none(base, `HTTP ${res.status}`, res.body);

  const feed = readFeed(res.body);
  if (!feed) return none(base, 'unreadable feed', res.body);
  const excerpt = `available=${feed.available} variants=${feed.variants.length}`;
  if (variantId === null) return stock(base, feed.available, excerpt);

  const variant = feed.variants.find((candidate) => String(candidate.id) === variantId);
  if (!variant) return none(base, 'variant not found', excerpt);
  // A non-boolean stock flag is unreadable, never sold out: a false sold-out would be a false Stale.
  if (typeof variant.available !== 'boolean') return none(base, 'unreadable feed', excerpt);
  return stock(base, variant.available, excerpt);
}

function readFeed(body: string): Feed | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isRecord(json) || typeof json.available !== 'boolean') return null;
  const variants = json.variants === undefined ? [] : json.variants;
  if (!Array.isArray(variants) || !variants.every(isRecord)) return null;
  return { available: json.available, variants };
}

function stock(base: Base, available: boolean, rawExcerpt: string): Evidence {
  return available
    ? { ...base, says: 'available', detail: 'in stock', rawExcerpt }
    : { ...base, says: 'unavailable', reason: 'sold out', detail: 'sold out', rawExcerpt };
}

function none(base: Base, detail: string, rawExcerpt: string): Evidence {
  return { ...base, says: 'none', detail, rawExcerpt: rawExcerpt.slice(0, EXCERPT_LIMIT) };
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null;
}
