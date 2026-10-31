import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { parseJsonLd } from '../core/parse/jsonld';
import { parseShopifyJs } from '../core/parse/shopify';
import { openDb } from '../db/db';
import { createApp, type AppDeps } from '../web/app';
import { HOODIE_SMALL_VARIANT_ID } from './catalogue';
import { createShopApp } from './shop';

const now = () => new Date('2026-10-30T12:00:00Z');
const setState = (db: Database, state: 'in_stock' | 'sold_out') =>
  db.prepare("UPDATE demo_items SET state = ? WHERE id = 'lastcall-tee'").run(state);

/** The one JSON-LD block of a page. */
function jsonLd(html: string): Record<string, unknown> {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  expect(blocks).toHaveLength(1);
  return JSON.parse(blocks[0]![1]!);
}

describe('demo shop', () => {
  let db: Database;
  let shop: ReturnType<typeof createShopApp>;

  beforeEach(() => {
    db = openDb(':memory:');
    shop = createShopApp({ db, now });
  });

  it.each([
    { state: 'in_stock' as const, available: true },
    { state: 'sold_out' as const, available: false },
  ])('GET /products/lastcall-tee.js when $state → the Shopify feed shape', async ({ state, available }) => {
    setState(db, state);

    const res = await shop.request('/products/lastcall-tee.js');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: 9000001,
      handle: 'lastcall-tee',
      title: 'Lastcall Tee',
      available,
      variants: [{ id: 9100001, available }],
    });
  });

  it.each([
    { state: 'in_stock' as const, availability: 'https://schema.org/InStock' },
    { state: 'sold_out' as const, availability: 'https://schema.org/OutOfStock' },
  ])('GET /products/lastcall-tee when $state → a product page with one JSON-LD Offer', async ({ state, availability }) => {
    setState(db, state);

    const res = await shop.request('/products/lastcall-tee');

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="en">');
    expect(html).toMatch(/demo/i);
    expect(html).not.toMatch(/buffer/i);
    expect(html).not.toMatch(/<script(?! type="application\/ld\+json")/);
    expect(jsonLd(html)).toMatchObject({
      '@type': 'Product',
      name: 'Lastcall Tee',
      offers: { '@type': 'Offer', availability },
    });
  });

  it.each(['/products/no-such-tee', '/products/no-such-tee.js'])('unknown handle %s → 404', async (path) => {
    expect((await shop.request(path)).status).toBe(404);
  });

  it('the parser reads the demo feed: available, then unavailable after the toggle', async () => {
    const read = async () => {
      const res = await shop.request('/products/lastcall-tee.js');
      return parseShopifyJs({ status: res.status, body: await res.text() }, null, now());
    };

    expect(await read()).toMatchObject({ tier: 1, says: 'available' });
    setState(db, 'sold_out');
    expect(await read()).toMatchObject({ tier: 1, says: 'unavailable', reason: 'sold out' });
  });
});

describe('demo shop catalogue', () => {
  const IN = 'https://schema.org/InStock';
  const OUT = 'https://schema.org/OutOfStock';
  const day = 86_400_000;
  let shop: ReturnType<typeof createShopApp>;
  let db: Database;

  beforeEach(() => {
    db = openDb(':memory:');
    shop = createShopApp({ db, now });
  });

  /** A 200 HTML page with the banner and exactly one JSON-LD block, which it returns. */
  async function page(path: string): Promise<Record<string, unknown>> {
    const res = await shop.request(`https://shop.example.com${path}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('This is a demo shop for Lastcall. It isn&#39;t a real store, and nothing here is for sale.');
    expect(html).not.toMatch(/buffer/i);
    return jsonLd(html);
  }

  async function feed(path: string): Promise<unknown> {
    const res = await shop.request(path);
    expect(res.status).toBe(200);
    return res.json();
  }

  it('sold-out-tee: the feed and the page both say sold out', async () => {
    expect(await feed('/products/sold-out-tee.js')).toEqual({
      id: expect.any(Number),
      handle: 'sold-out-tee',
      title: expect.any(String),
      available: false,
      variants: [{ id: expect.any(Number), available: false }],
    });
    expect(await page('/products/sold-out-tee')).toMatchObject({
      '@type': 'Product',
      offers: { '@type': 'Offer', availability: OUT },
    });
  });

  it('two-tone-hoodie: the feed is available with S sold out and M, L in stock', async () => {
    const body = (await feed('/products/two-tone-hoodie.js')) as { variants: { id: number; available: boolean }[] };

    expect(body).toMatchObject({ handle: 'two-tone-hoodie', available: true, id: expect.any(Number) });
    expect(body.variants.map((v) => v.available)).toEqual([false, true, true]);
    expect(body.variants[0]!.id).toBe(HOODIE_SMALL_VARIANT_ID);
    expect(body.variants.every((v) => typeof v.id === 'number')).toBe(true);
    expect(parseShopifyJs({ status: 200, body: JSON.stringify(body) }, String(HOODIE_SMALL_VARIANT_ID), now())).toMatchObject({
      says: 'unavailable',
    });
  });

  it('two-tone-hoodie: the page is a ProductGroup whose variants carry their own offer URL and stock', async () => {
    const [s, m, l] = ((await feed('/products/two-tone-hoodie.js')) as { variants: { id: number }[] }).variants.map((v) => v.id);
    const url = (id: number | undefined) => `https://shop.example.com/products/two-tone-hoodie?variant=${id}`;

    expect(await page('/products/two-tone-hoodie')).toMatchObject({
      '@type': 'ProductGroup',
      hasVariant: [
        { '@type': 'Product', sku: expect.any(String), offers: { '@type': 'Offer', url: url(s), availability: OUT } },
        { '@type': 'Product', sku: expect.any(String), offers: { '@type': 'Offer', url: url(m), availability: IN } },
        { '@type': 'Product', sku: expect.any(String), offers: { '@type': 'Offer', url: url(l), availability: IN } },
      ],
    });
    const html = await (await shop.request(url(s))).text();
    expect(parseJsonLd(html, url(s), now())).toMatchObject([{ says: 'unavailable' }]);
    expect(parseJsonLd(html, url(m), now())).toMatchObject([{ says: 'available' }]);
  });

  it.each(['/products/retired-mug', '/products/retired-mug.js'])('retired-mug %s → 404 (deleted)', async (path) => {
    expect((await shop.request(path)).status).toBe(404);
  });

  it.each([
    { path: '/products/old-name-tee', location: '/products/harbour-tee' },
    { path: '/products/old-name-tee.js', location: '/products/harbour-tee.js' },
  ])('$path → 301 to $location', async ({ path, location }) => {
    const res = await shop.request(path);

    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(location);
  });

  it('harbour-tee (the renamed product) is in stock on the feed and the page', async () => {
    expect(await feed('/products/harbour-tee.js')).toMatchObject({ handle: 'harbour-tee', available: true, variants: [{ available: true }] });
    expect(await page('/products/harbour-tee')).toMatchObject({ '@type': 'Product', offers: { availability: IN } });
  });

  it.each([
    { path: '/events/harbour-gig', eventStatus: 'https://schema.org/EventScheduled', offers: { '@type': 'Offer', availability: IN } },
    { path: '/events/sold-out-gig', eventStatus: 'https://schema.org/EventScheduled', offers: { '@type': 'Offer', availability: 'https://schema.org/SoldOut' } },
    { path: '/events/cancelled-meetup', eventStatus: 'https://schema.org/EventCancelled', offers: undefined },
  ])('$path → an Event 30 days out with $eventStatus', async ({ path, eventStatus, offers }) => {
    const ld = await page(path);

    expect(ld).toMatchObject({ '@type': 'Event', eventStatus, startDate: new Date(now().getTime() + 30 * day).toISOString() });
    if (offers) expect(ld.offers).toEqual(offers);
  });

  it.each([
    { path: '/jobs/barista', validThrough: new Date(now().getTime() + 30 * day).toISOString() },
    { path: '/jobs/night-manager', validThrough: new Date(now().getTime() - day).toISOString() },
  ])('$path → a JobPosting valid through $validThrough', async ({ path, validThrough }) => {
    expect(await page(path)).toMatchObject({ '@type': 'JobPosting', title: expect.any(String), validThrough });
  });

  it('barista closed in demo_items → its page says the job closed yesterday', async () => {
    db.prepare("UPDATE demo_items SET state = 'closed' WHERE id = 'barista'").run();

    const ld = await page('/jobs/barista');

    expect(Date.parse(String(ld.validThrough))).toBeLessThan(now().getTime());
  });

  it('/jobs.json lists open jobs only, Greenhouse-style', async () => {
    const body = (await feed('/jobs.json')) as { jobs: { id: unknown; title: unknown; absolute_url: string }[] };

    expect(body.jobs.length).toBeGreaterThan(0);
    for (const job of body.jobs) expect(job).toEqual({ id: expect.any(Number), title: expect.any(String), absolute_url: expect.any(String) });
    const urls = body.jobs.map((job) => job.absolute_url);
    expect(urls.some((u) => u.endsWith('/jobs/barista'))).toBe(true);
    expect(urls.some((u) => u.includes('night-manager'))).toBe(false);
  });

  it('barista closed in demo_items → /jobs.json no longer lists it', async () => {
    db.prepare("UPDATE demo_items SET state = 'closed' WHERE id = 'barista'").run();

    const body = (await feed('/jobs.json')) as { jobs: { absolute_url: string }[] };

    expect(body.jobs.some((job) => job.absolute_url.endsWith('/jobs/barista'))).toBe(false);
  });

  it.each([
    { state: 'on_sale', eventStatus: 'https://schema.org/EventScheduled', availability: 'https://schema.org/InStock' },
    { state: 'sold_out', eventStatus: 'https://schema.org/EventScheduled', availability: 'https://schema.org/SoldOut' },
    { state: 'cancelled', eventStatus: 'https://schema.org/EventCancelled', availability: undefined },
  ])('harbour-gig $state in demo_items → its Event JSON-LD', async ({ state, eventStatus, availability }) => {
    db.prepare("UPDATE demo_items SET state = ? WHERE id = 'harbour-gig'").run(state);

    const ld = await page('/events/harbour-gig');

    expect(ld.eventStatus).toBe(eventStatus);
    expect((ld.offers as { availability?: string } | undefined)?.availability).toBe(availability);
  });

  it('tidewater-cap live → the feed and the page are in stock', async () => {
    expect(await feed('/products/tidewater-cap.js')).toMatchObject({ handle: 'tidewater-cap', available: true });
    expect(await page('/products/tidewater-cap')).toMatchObject({ '@type': 'Product', offers: { availability: IN } });
  });

  it('tidewater-cap deleted → the feed and the page are both 404', async () => {
    db.prepare("UPDATE demo_items SET state = 'deleted' WHERE id = 'tidewater-cap'").run();

    expect((await shop.request('/products/tidewater-cap.js')).status).toBe(404);
    expect((await shop.request('/products/tidewater-cap')).status).toBe(404);
  });

  it('/collections/summer → a CollectionPage with no offers', async () => {
    const ld = await page('/collections/summer');

    expect(ld['@type']).toBe('CollectionPage');
    expect(JSON.stringify(ld)).not.toContain('offers');
  });

  describe('/flaky', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('random() < 0.5 → 503 with no Retry-After', async () => {
      shop = createShopApp({ db: openDb(':memory:'), now, random: () => 0 });

      const res = await shop.request('/flaky');

      expect(res.status).toBe(503);
      expect(res.headers.get('retry-after')).toBeNull();
    });

    it('random() >= 0.5 → a 200 that arrives only after 11 s', async () => {
      vi.useFakeTimers();
      shop = createShopApp({ db: openDb(':memory:'), now, random: () => 0.9 });
      let res: Response | undefined;
      const pending = Promise.resolve(shop.request('/flaky')).then((r) => (res = r));

      await vi.advanceTimersByTimeAsync(10_999);
      expect(res).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await pending;
      expect(res!.status).toBe(200);
    });
  });
});

describe('host dispatch', () => {
  const config = { appBaseUrl: 'https://lastcall.example.com', shopHost: 'shop.example.com' } as Config;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    app = createApp({ config, db: openDb(':memory:'), now } as AppDeps);
  });

  const get = (host: string, path: string) => app.request(`http://${host}${path}`, { headers: { host } });

  it('the shop is not served on the app host', async () => {
    expect((await get('lastcall.example.com', '/products/lastcall-tee.js')).status).toBe(404);
  });

  it.each(['shop.example.com', 'SHOP.Example.com', 'shop.example.com:8080'])(
    'the shop is served on %s',
    async (host) => {
      const res = await get(host, '/products/lastcall-tee.js');

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ handle: 'lastcall-tee', available: true });
    },
  );

  it('app routes are not served on the shop host', async () => {
    expect((await get('shop.example.com', '/health')).status).toBe(404);
  });
});
