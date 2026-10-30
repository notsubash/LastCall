import type { Evidence, Notice } from '../evidence';

// schema.org JSON-LD (tier 2). The value mapping is spec §7, exact: anything unlisted is `none`, never a guess.

const SOURCE = 'jsonld';
const EXCERPT_LIMIT = 500;
const BLOCK = /<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
const SCHEMA_PREFIX = /^https?:\/\/schema\.org\//i;
/** A bare `validThrough` date is still valid in the latest time zone (UTC−12 ends 12 h after UTC; +14 h covers all). */
const LATEST_ZONE_MS = 14 * 3_600_000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** A local datetime with no `Z` or offset: its zone is unknown. */
const NO_OFFSET = /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

const AVAILABLE = ['InStock', 'LimitedAvailability', 'OnlineOnly', 'InStoreOnly', 'PreOrder', 'PreSale', 'BackOrder'];
const UNAVAILABLE = ['OutOfStock', 'SoldOut', 'Discontinued'];
const EVENT_NOTICES: Record<string, Notice> = {
  EventPostponed: 'event postponed',
  EventRescheduled: 'event rescheduled',
  EventMovedOnline: 'event moved online',
};

type Node = Record<string, unknown>;
type Stock = 'available' | 'unavailable' | { none: string };
type Found = Omit<Evidence, 'tier' | 'source' | 'fetchedAt'>;

export function mapAvailability(value: unknown): Stock {
  if (typeof value !== 'string') return { none: 'missing' };
  const bare = value.replace(SCHEMA_PREFIX, '');
  if (AVAILABLE.includes(bare)) return 'available';
  if (UNAVAILABLE.includes(bare)) return 'unavailable';
  return { none: value };
}

/** One evidence item per top-level Product, ProductGroup, Event or JobPosting on the page. Never throws. */
export function parseJsonLd(html: string, pageUrl: string, now: Date): Evidence[] {
  const variantId = variantOf(pageUrl);
  const evidence: Evidence[] = [];
  const base = { tier: 2 as const, source: SOURCE, fetchedAt: now };
  const nodes = topLevelNodes(html);
  const isProduct = (node: Node) => typesOf(node).some((t) => t === 'Product' || t === 'ProductGroup');
  // Several products on one page: only the page's own is read; the rest are recommendations.
  const products = nodes.filter(isProduct);
  const own = products.length > 1 ? products.filter((node) => isPageItself(node, pageUrl)) : products;
  if (products.length > 1 && own.length === 0) {
    evidence.push({ ...base, says: 'none', detail: 'several products on the page', rawExcerpt: `${products.length} products` });
  }
  for (const node of nodes) {
    const types = typesOf(node);
    let found: Found | undefined;
    if (isProduct(node)) found = own.includes(node) ? readProduct(node, variantId) : undefined;
    else if (types.some((t) => t.endsWith('Event'))) found = readEvent(node, now);
    else if (types.includes('JobPosting')) found = readJob(node, now);
    if (found) evidence.push({ ...base, ...found, rawExcerpt: found.rawExcerpt.slice(0, EXCERPT_LIMIT) });
  }
  return evidence;
}

function topLevelNodes(html: string): Node[] {
  const nodes: Node[] = [];
  for (const match of html.matchAll(BLOCK)) {
    const text = match[1]
      .trim()
      .replace(/^(\/\*\s*)?<!\[CDATA\[(\s*\*\/)?|(\/\*\s*)?\]\]>(\s*\*\/)?$/g, '')
      .replace(/^<!--|-->$/g, '');
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      continue;
    }
    for (const item of Array.isArray(json) ? json : [json]) {
      if (!isNode(item)) continue;
      nodes.push(...(Array.isArray(item['@graph']) ? item['@graph'].filter(isNode) : [item]));
    }
  }
  return nodes;
}

function readProduct(node: Node, variantId: string | null): Found | undefined {
  const variants = list(node.hasVariant).filter(isNode);
  if (variantId !== null) {
    const pool = variants.length > 0 ? variants : list(node.offers).filter(isNode);
    const match = pool.find((candidate) => mentions(candidate, variantId));
    if (!match) return { says: 'none', detail: 'variant not found', rawExcerpt: `variant=${variantId}` };
    return stockOf(variants.length > 0 ? offersOf(match) : [match]);
  }
  const offers = [...offersOf(node), ...variants.flatMap(offersOf)];
  return offers.length === 0 ? undefined : stockOf(offers);
}

/** Cancelled is checked first, so a cancelled event never reads Fresh once its date passes. */
function readEvent(node: Node, now: Date): Found {
  // A multi-day event is over when it ends, not when it starts.
  const last = node.endDate ?? node.startDate;
  const over = typeof last === 'string' ? Date.parse(last) : NaN;
  const status = typeof node.eventStatus === 'string' ? node.eventStatus.replace(SCHEMA_PREFIX, '') : undefined;
  const excerpt = `startDate=${String(node.startDate)} endDate=${String(node.endDate)} eventStatus=${String(node.eventStatus)}`;
  if (status === 'EventCancelled') return { says: 'unavailable', reason: 'event cancelled', detail: 'event cancelled', rawExcerpt: excerpt };
  if (over < now.getTime()) {
    return { says: 'available', notice: 'event date passed', detail: 'event date passed', rawExcerpt: excerpt };
  }
  if (status && EVENT_NOTICES[status]) {
    return { says: 'available', notice: EVENT_NOTICES[status], detail: EVENT_NOTICES[status], rawExcerpt: excerpt };
  }
  if (status !== undefined && status !== 'EventScheduled') return { says: 'none', detail: `eventStatus ${node.eventStatus}`, rawExcerpt: excerpt };

  const offers = offersOf(node);
  if (offers.length === 0) return { says: 'available', detail: 'event scheduled', rawExcerpt: excerpt };
  const stock = stockOf(offers);
  return stock.says === 'unavailable' ? { ...stock, reason: 'event sold out', detail: 'event sold out' } : stock;
}

function readJob(node: Node, now: Date): Found {
  const raw = node.validThrough;
  if (raw === undefined) return { says: 'available', detail: 'job posting present', rawExcerpt: 'no validThrough' };
  const excerpt = `validThrough=${String(raw)}`;
  const until = typeof raw === 'string' ? validUntil(raw) : NaN;
  if (Number.isNaN(until)) return { says: 'none', detail: `unreadable validThrough ${String(raw)}`, rawExcerpt: excerpt };
  return until < now.getTime()
    ? { says: 'unavailable', reason: 'job closed', detail: 'job closed', rawExcerpt: excerpt }
    : { says: 'available', detail: 'job open', rawExcerpt: excerpt };
}

/** The last instant a `validThrough` can mean. A date or a zone-less time is read in the latest time zone. */
function validUntil(raw: string): number {
  if (DATE_ONLY.test(raw)) return Date.parse(raw) + 86_400_000 - 1 + LATEST_ZONE_MS;
  if (NO_OFFSET.test(raw)) return Date.parse(`${raw}Z`) + LATEST_ZONE_MS;
  return Date.parse(raw);
}

/** Available if any offer is; unavailable only when every offer is readable and unavailable. */
function stockOf(offers: Node[]): Found {
  const values = offers.map((offer) => mapAvailability(offer.availability));
  const rawExcerpt = `availability: ${offers.map((offer) => String(offer.availability)).join(', ')}`;
  if (values.includes('available')) return { says: 'available', detail: 'in stock', rawExcerpt };
  const unknown = values.find((v): v is { none: string } => typeof v === 'object');
  if (unknown) return { says: 'none', detail: `unknown availability ${unknown.none}`, rawExcerpt };
  return { says: 'unavailable', reason: 'sold out', detail: 'sold out', rawExcerpt };
}

function offersOf(node: Node): Node[] {
  return list(node.offers).filter(isNode);
}

/** The variant's SKU, `@id` or offer URL names the ID. */
function mentions(candidate: Node, id: string): boolean {
  const fields = [candidate.sku, candidate['@id'], candidate.url, ...offersOf(candidate).map((offer) => offer.url)];
  return fields.some((field) => typeof field === 'string' && (field === id || variantOf(field) === id));
}

/** The node's `url` or `@id` names the page's own path. */
function isPageItself(node: Node, pageUrl: string): boolean {
  const path = (url: string) => new URL(url, pageUrl).pathname.replace(/\/$/, '');
  const page = path(pageUrl);
  return [node.url, node['@id']].some((ref) => {
    if (typeof ref !== 'string') return false;
    try {
      return path(ref) === page;
    } catch {
      return false;
    }
  });
}

/** The `?variant=` of an absolute or page-relative URL. */
function variantOf(url: string): string | null {
  try {
    return new URL(url, 'https://relative.invalid').searchParams.get('variant');
  } catch {
    return null;
  }
}

function typesOf(node: Node): string[] {
  return list(node['@type'])
    .filter((t): t is string => typeof t === 'string')
    .map((t) => t.replace(SCHEMA_PREFIX, ''));
}

function list(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
