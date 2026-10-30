import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapAvailability, parseJsonLd } from './jsonld';

const NOW = new Date('2026-10-30T12:00:00Z');

function fixture(name: string): { body: string; source: string; capturedAt: string } {
  return JSON.parse(readFileSync(new URL(`../../../test/fixtures/checkers/jsonld/${name}.json`, import.meta.url), 'utf8'));
}
const page = (...blocks: unknown[]) =>
  `<html><head>${blocks
    .map((b) => `<script type="application/ld+json">${typeof b === 'string' ? b : JSON.stringify(b)}</script>`)
    .join('')}</head></html>`;
const product = (availability: string, extra: object = {}) => ({
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Tee',
  offers: { '@type': 'Offer', availability },
  ...extra,
});

describe('mapAvailability (spec §7, exact)', () => {
  const forms = (value: string) => [`https://schema.org/${value}`, `http://schema.org/${value}`, value];
  const available = ['InStock', 'LimitedAvailability', 'OnlineOnly', 'InStoreOnly', 'PreOrder', 'PreSale', 'BackOrder'];
  const unavailable = ['OutOfStock', 'SoldOut', 'Discontinued'];

  it.each(available.flatMap(forms))('%s → available', (value) => {
    expect(mapAvailability(value)).toBe('available');
  });
  it.each(unavailable.flatMap(forms))('%s → unavailable', (value) => {
    expect(mapAvailability(value)).toBe('unavailable');
  });
  it('an unknown value → none with the raw value', () => {
    expect(mapAvailability('InStockish')).toEqual({ none: 'InStockish' });
  });
  it('a missing value → none', () => {
    expect(mapAvailability(undefined)).toEqual({ none: 'missing' });
  });
});

describe('parseJsonLd on saved real pages', () => {
  it('§8.5-1 ProductGroup with mixed variants → available', () => {
    const f = fixture('productgroup-mixed');
    const evidence = parseJsonLd(f.body, f.source, NOW);
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ tier: 2, source: 'jsonld', says: 'available' });
  });

  it('a Shopify variant ID the JSON-LD does not carry → none, never a guess', () => {
    const f = fixture('productgroup-mixed');
    const [e] = parseJsonLd(f.body, `${f.source}?variant=42146889039952`, NOW);
    expect(e).toMatchObject({ says: 'none', detail: 'variant not found' });
  });

  it('in stock and out of stock products (bare values)', () => {
    const inStock = fixture('product-instock');
    const outOfStock = fixture('product-outofstock');
    expect(parseJsonLd(inStock.body, inStock.source, NOW)).toMatchObject([{ says: 'available' }]);
    expect(parseJsonLd(outOfStock.body, outOfStock.source, NOW)).toMatchObject([{ says: 'unavailable', reason: 'sold out' }]);
  });

  it('Eventbrite: a scheduled event on sale → available', () => {
    const f = fixture('eventbrite');
    expect(parseJsonLd(f.body, f.source, new Date(f.capturedAt))).toMatchObject([{ says: 'available' }]);
  });

  it('Gumroad product → available', () => {
    const f = fixture('gumroad');
    expect(parseJsonLd(f.body, f.source, NOW)).toMatchObject([{ says: 'available' }]);
  });

  it('Lever job posting without validThrough → available', () => {
    const f = fixture('lever-open');
    expect(parseJsonLd(f.body, f.source, NOW)).toMatchObject([{ says: 'available', detail: 'job posting present' }]);
  });
});

describe('parseJsonLd rules', () => {
  it('§8.5-2 a URL naming a sold-out variant of an in-stock product → unavailable', () => {
    const html = page({
      '@type': 'ProductGroup',
      hasVariant: [
        { '@type': 'Product', sku: 'S-1', offers: { availability: 'OutOfStock', url: 'https://s.test/p/tee?variant=111' } },
        { '@type': 'Product', sku: 'M-1', offers: { availability: 'InStock', url: 'https://s.test/p/tee?variant=222' } },
      ],
    });
    expect(parseJsonLd(html, 'https://s.test/p/tee', NOW)).toMatchObject([{ says: 'available' }]);
    expect(parseJsonLd(html, 'https://s.test/p/tee?variant=111', NOW)).toMatchObject([{ says: 'unavailable', reason: 'sold out' }]);
    expect(parseJsonLd(html, 'https://s.test/p/tee?variant=222', NOW)).toMatchObject([{ says: 'available' }]);
  });

  it('a variant ID with regex characters is matched literally and never throws', () => {
    const html = page(product('InStock', { offers: { availability: 'OutOfStock', url: '/p/tee?variant=a(b' } }));
    expect(parseJsonLd(html, 'https://s.test/p/tee?variant=a(b', NOW)).toMatchObject([{ says: 'unavailable' }]);
    expect(parseJsonLd(html, 'https://s.test/p/tee?variant=a.b', NOW)).toMatchObject([{ says: 'none' }]);
  });

  it('AggregateOffer and offer arrays: available if any offer is', () => {
    const html = page(product('x', { offers: [{ availability: 'SoldOut' }, { '@type': 'AggregateOffer', availability: 'InStock' }] }));
    expect(parseJsonLd(html, 'https://s.test/p', NOW)).toMatchObject([{ says: 'available' }]);
  });

  it('unavailable needs every offer readable: an unknown value with no available offer → none', () => {
    const html = page(product('x', { offers: [{ availability: 'OutOfStock' }, { availability: 'Weird' }] }));
    expect(parseJsonLd(html, 'https://s.test/p', NOW)).toMatchObject([{ says: 'none' }]);
  });

  it('an unknown availability value → none with the raw value in detail', () => {
    const [e] = parseJsonLd(page(product('https://schema.org/Sideways')), 'https://s.test/p', NOW);
    expect(e.says).toBe('none');
    expect(e.detail).toContain('Sideways');
  });

  it('reads entities from @graph and from arrays, with @type as an array', () => {
    const graph = page({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, product('OutOfStock')] });
    const array = page([{ '@type': 'BreadcrumbList' }, { ...product('InStock'), '@type': ['Product', 'Thing'] }]);
    expect(parseJsonLd(graph, 'https://s.test/p', NOW)).toMatchObject([{ says: 'unavailable' }]);
    expect(parseJsonLd(array, 'https://s.test/p', NOW)).toMatchObject([{ says: 'available' }]);
  });

  it('ItemList members are ignored', () => {
    const html = page({
      '@type': 'ItemList',
      itemListElement: [{ '@type': 'ListItem', item: product('OutOfStock') }, product('OutOfStock')],
    });
    expect(parseJsonLd(html, 'https://s.test/collections/x', NOW)).toEqual([]);
  });

  it("several products: only the page's own (by url or @id) is read; the rest are recommendations", () => {
    const main = { ...product('InStock'), url: 'https://s.test/products/tee' };
    const other = { ...product('OutOfStock'), url: 'https://s.test/products/mug' };
    expect(parseJsonLd(page(main, other), 'https://s.test/products/tee', NOW)).toMatchObject([{ says: 'available' }]);
    const relativeId = { ...product('OutOfStock'), '@id': '/products/tee#product' };
    expect(parseJsonLd(page(relativeId, other), 'https://s.test/products/tee', NOW)).toMatchObject([{ says: 'unavailable' }]);
  });

  it("several products and none is the page's own (offerless main product) → none, never another product's stock", () => {
    const mainWithoutOffers = { '@type': 'Product', name: 'Tee' };
    const recommended = { ...product('OutOfStock'), url: 'https://s.test/products/mug' };
    expect(parseJsonLd(page(mainWithoutOffers, recommended), 'https://s.test/products/tee', NOW)).toMatchObject([
      { says: 'none', detail: 'several products on the page' },
    ]);
  });

  it('related products are ignored', () => {
    const html = page(product('InStock', { isRelatedTo: product('OutOfStock'), isSimilarTo: [product('OutOfStock')] }));
    expect(parseJsonLd(html, 'https://s.test/p', NOW)).toMatchObject([{ says: 'available' }]);
  });

  it('a malformed block is skipped and a valid one still read', () => {
    const html = page('{"a":1,}', '<!-- {"@type": -->', product('InStock'));
    expect(parseJsonLd(html, 'https://s.test/p', NOW)).toMatchObject([{ says: 'available' }]);
  });

  it('a block wrapped in an HTML comment or CDATA is read', () => {
    const comment = page(`<!--${JSON.stringify(product('OutOfStock'))}-->`);
    const cdata = page(`/*<![CDATA[*/${JSON.stringify(product('OutOfStock'))}/*]]>*/`);
    expect(parseJsonLd(comment, 'https://s.test/p', NOW)).toMatchObject([{ says: 'unavailable' }]);
    expect(parseJsonLd(cdata, 'https://s.test/p', NOW)).toMatchObject([{ says: 'unavailable' }]);
  });

  it('a collection page with no offers → no evidence', () => {
    expect(parseJsonLd(page({ '@type': 'CollectionPage', name: 'Summer' }), 'https://s.test/collections/summer', NOW)).toEqual([]);
  });

  it('a page without JSON-LD → no evidence', () => {
    expect(parseJsonLd('<html><body>hi</body></html>', 'https://s.test/', NOW)).toEqual([]);
  });

  it('rawExcerpt stays within 500 characters', () => {
    const offers = Array.from({ length: 300 }, () => ({ availability: 'OutOfStock' }));
    const [e] = parseJsonLd(page(product('x', { offers })), 'https://s.test/p', NOW);
    expect(e.rawExcerpt.length).toBeLessThanOrEqual(500);
  });
});

describe('events', () => {
  const event = (extra: object) => page({ '@type': 'MusicEvent', name: 'Gig', startDate: '2026-12-01T20:00:00Z', ...extra });

  it('§8.5-9 event date passed → available with the notice', () => {
    const [e] = parseJsonLd(event({ startDate: '2026-10-01T20:00:00Z', eventStatus: 'EventScheduled' }), 'https://e.test/x', NOW);
    expect(e).toMatchObject({ says: 'available', notice: 'event date passed' });
  });

  it('a cancelled event stays unavailable after its date (it must never read Fresh and restore a hold)', () => {
    const [e] = parseJsonLd(event({ startDate: '2026-10-01T20:00:00Z', eventStatus: 'EventCancelled' }), 'https://e.test/x', NOW);
    expect(e).toMatchObject({ says: 'unavailable', reason: 'event cancelled' });
  });

  it('a multi-day event still running is not past: endDate wins over startDate', () => {
    const running = event({ startDate: '2026-10-29T09:00:00Z', endDate: '2026-11-01T18:00:00Z', eventStatus: 'EventScheduled' });
    expect(parseJsonLd(running, 'https://e.test/x', NOW)).toMatchObject([{ says: 'available' }]);
    expect(parseJsonLd(running, 'https://e.test/x', NOW)[0]!.notice).toBeUndefined();
  });

  it('EventCancelled → unavailable, event cancelled', () => {
    const [e] = parseJsonLd(event({ eventStatus: 'https://schema.org/EventCancelled' }), 'https://e.test/x', NOW);
    expect(e).toMatchObject({ says: 'unavailable', reason: 'event cancelled' });
  });

  it('offer SoldOut → unavailable, event sold out', () => {
    const [e] = parseJsonLd(event({ eventStatus: 'EventScheduled', offers: { availability: 'SoldOut' } }), 'https://e.test/x', NOW);
    expect(e).toMatchObject({ says: 'unavailable', reason: 'event sold out' });
  });

  it.each([
    ['EventPostponed', 'event postponed'],
    ['EventRescheduled', 'event rescheduled'],
    ['EventMovedOnline', 'event moved online'],
  ])('%s → available with notice %s', (status, notice) => {
    const [e] = parseJsonLd(event({ eventStatus: status }), 'https://e.test/x', NOW);
    expect(e).toMatchObject({ says: 'available', notice });
  });

  it('an unknown event status → none', () => {
    expect(parseJsonLd(event({ eventStatus: 'EventMaybe' }), 'https://e.test/x', NOW)).toMatchObject([{ says: 'none' }]);
  });
});

describe('job postings', () => {
  const job = (validThrough?: string) => page({ '@type': 'JobPosting', title: 'Barista', ...(validThrough && { validThrough }) });

  it('date-only validThrough is valid through the end of that day', () => {
    expect(parseJsonLd(job('2026-11-05'), 'https://j.test/1', new Date('2026-11-05T20:00:00Z'))).toMatchObject([{ says: 'available' }]);
    expect(parseJsonLd(job('2026-11-05'), 'https://j.test/1', new Date('2026-11-07T00:00:00Z'))).toMatchObject([
      { says: 'unavailable', reason: 'job closed' },
    ]);
  });

  it('a validThrough datetime with no offset gets the same latest-time-zone grace', () => {
    expect(parseJsonLd(job('2026-11-05T23:59:59'), 'https://j.test/1', new Date('2026-11-06T07:00:00Z'))).toMatchObject([{ says: 'available' }]);
    expect(parseJsonLd(job('2026-11-05T23:59:59'), 'https://j.test/1', new Date('2026-11-06T14:00:00Z'))).toMatchObject([
      { says: 'unavailable', reason: 'job closed' },
    ]);
    expect(parseJsonLd(job('2026-11-05T23:59:59Z'), 'https://j.test/1', new Date('2026-11-06T07:00:00Z'))).toMatchObject([
      { says: 'unavailable' },
    ]);
    expect(parseJsonLd(job('2026-11-05T23:59:59-08:00'), 'https://j.test/1', new Date('2026-11-06T07:00:00Z'))).toMatchObject([
      { says: 'available' },
    ]);
  });

  it('validThrough in the past → unavailable, job closed', () => {
    expect(parseJsonLd(job('2026-10-29T00:00:00Z'), 'https://j.test/1', NOW)).toMatchObject([{ says: 'unavailable', reason: 'job closed' }]);
  });

  it('an unreadable validThrough → none', () => {
    expect(parseJsonLd(job('soon'), 'https://j.test/1', NOW)).toMatchObject([{ says: 'none' }]);
  });
});
