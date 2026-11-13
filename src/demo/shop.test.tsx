import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { parseJsonLd } from '../core/parse/jsonld';
import { parseShopifyJs } from '../core/parse/shopify';
import { decide } from '../core/verdict/decide';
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

  it.each([
    ['/products/tidewater-cap', '/products/lastcall-cap'],
    ['/products/tidewater-cap.js', '/products/lastcall-cap.js'],
    ['/products/harbour-tee', '/products/night-shift-tee'],
    ['/events/harbour-gig', '/events/lastcall-live'],
  ])('the shop’s old name %s answers 301 to %s, so an old sample post stays Fresh', async (from, to) => {
    const res = await shop.request(from);
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(to);
  });

  it.each([
    { state: 'in_stock', says: 'the link’s still good' },
    { state: 'sold_out', says: 'the show’s sold out' },
    { state: 'cancelled', says: 'the show’s off' },
  ])('a torn ticket tells the truth about the show ($state)', async ({ state, says }) => {
    db.prepare("UPDATE demo_items SET state = ? WHERE id = 'lastcall-live'").run(state);
    const kept = (await (await shop.request('/events/lastcall-live')).text()).match(/<p class="kept"[^>]*>([^<]*)</)?.[1];
    expect(kept).toContain(says);
    if (state !== 'in_stock') expect(kept).not.toContain('still good');
  });

  it('its toys are visible and need no script: the swatches, the ticket stub, the teapot, a friendly 404', async () => {
    const tee = await (await shop.request('/products/lastcall-tee')).text();
    expect(tee).not.toContain('for="bell"');
    expect([...tee.matchAll(/name="dye" value="(\w+)"/g)].map((m) => m[1])).toEqual(['ink', 'violet', 'bone']);
    expect(tee).toContain('href="/teapot"');
    expect(tee).not.toMatch(/<script(?! type="application\/ld\+json")/);
    expect(await (await shop.request('/events/lastcall-live')).text()).toContain('for="tear"');
    const pot = await shop.request('/teapot');
    expect(pot.status).toBe(418);
    expect(await pot.text()).toContain('for="pour"');
    const lost = await shop.request('/no/such/page');
    expect(lost.status).toBe(404);
    expect(await lost.text()).toContain('left before last orders');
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
    expect(html).toContain('This is a demo shop for Lastcall. It isn’t a real store, and nothing here is for sale.');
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
    { path: '/products/old-name-tee', location: '/products/night-shift-tee' },
    { path: '/products/old-name-tee.js', location: '/products/night-shift-tee.js' },
  ])('$path → 301 to $location', async ({ path, location }) => {
    const res = await shop.request(path);

    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(location);
  });

  it('night-shift-tee (the renamed product) is in stock on the feed and the page', async () => {
    expect(await feed('/products/night-shift-tee.js')).toMatchObject({ handle: 'night-shift-tee', available: true, variants: [{ available: true }] });
    expect(await page('/products/night-shift-tee')).toMatchObject({ '@type': 'Product', offers: { availability: IN } });
  });

  it.each([
    { path: '/events/lastcall-live', eventStatus: 'https://schema.org/EventScheduled', offers: { '@type': 'Offer', availability: IN } },
    { path: '/events/sold-out-gig', eventStatus: 'https://schema.org/EventScheduled', offers: { '@type': 'Offer', availability: 'https://schema.org/SoldOut' } },
    { path: '/events/cancelled-meetup', eventStatus: 'https://schema.org/EventCancelled', offers: undefined },
  ])('$path → an Event 30 days out with $eventStatus', async ({ path, eventStatus, offers }) => {
    const ld = await page(path);

    expect(ld).toMatchObject({ '@type': 'Event', eventStatus, startDate: new Date(now().getTime() + 30 * day).toISOString() });
    if (offers) expect(ld.offers).toEqual(offers);
  });

  it.each(['/products/lastcall-tee', '/products/night-shift-tee', '/products/two-tone-hoodie', '/products/sold-out-tee'])(
    '%s: pink is a detail of the drawing, the logo’s pink, never a mood to pick',
    async (path) => {
      const html = await (await shop.request(path)).text();
      const art = html.slice(html.indexOf('<div class="art'), html.indexOf('class="buy"'));
      const body = art.match(/<path class="dye"[^>]*>/)?.[0];
      expect(art).toContain('fill="#ff2e93"');
      expect(body).toContain('fill="#0a0a0a"');
      expect(art).not.toContain('value="pink"');
    },
  );

  it('the cap keeps its pink', async () => {
    const cap = await (await shop.request('/products/lastcall-cap')).text();
    expect(cap).toContain('value="pink"');
  });

  describe('the builder’s easter egg on the jobs page', () => {
    it('a Staff only door at the foot of every jobs page opens, with no script, onto a pinned note', async () => {
      const html = await (await shop.request('/jobs/barista')).text();
      expect(html).toMatch(/<details class="staff">\s*<summary[^>]*>[\s\S]*Staff only[\s\S]*<\/summary>[\s\S]*href="\/jobs\/the-builder"/);
      expect(html).not.toMatch(/buffer|dream|guess/i);
    });

    it('no shop page carries a script', async () => {
      for (const path of ['/products/lastcall-tee', '/events/lastcall-live', '/jobs/barista', '/jobs/the-builder', '/collections/summer', '/teapot']) {
        expect(await (await shop.request(path)).text()).not.toMatch(/<script(?! type="application\/ld\+json")/);
      }
    });

    it('/jobs/the-builder is a real posting Lastcall reads as Fresh, says it goes Stale on the day, and stays out of the jobs feed', async () => {
      const res = await shop.request('https://shop.example.com/jobs/the-builder');
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('Subash Pandey');
      expect(html).toContain('goes Stale');
      expect(html).not.toMatch(/dream|ideally/i);
      expect(html).toMatch(/<a class="buy" href="https:\/\/[^"]+" rel="noopener"/);
      const verdict = decide(parseJsonLd(html, 'https://shop.example.com/jobs/the-builder', now()), undefined, now());
      expect(verdict.verdict).toBe('fresh');
      const feedBody = (await (await shop.request('/jobs.json')).json()) as { jobs: { absolute_url: string }[] };
      expect(feedBody.jobs.some((j) => j.absolute_url.endsWith('/the-builder'))).toBe(false);
    });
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
  ])('lastcall-live $state in demo_items → its Event JSON-LD', async ({ state, eventStatus, availability }) => {
    db.prepare("UPDATE demo_items SET state = ? WHERE id = 'lastcall-live'").run(state);

    const ld = await page('/events/lastcall-live');

    expect(ld.eventStatus).toBe(eventStatus);
    expect((ld.offers as { availability?: string } | undefined)?.availability).toBe(availability);
  });

  it('lastcall-cap live → the feed and the page are in stock', async () => {
    expect(await feed('/products/lastcall-cap.js')).toMatchObject({ handle: 'lastcall-cap', available: true });
    expect(await page('/products/lastcall-cap')).toMatchObject({ '@type': 'Product', offers: { availability: IN } });
  });

  it('lastcall-cap deleted → the feed and the page are both 404', async () => {
    db.prepare("UPDATE demo_items SET state = 'deleted' WHERE id = 'lastcall-cap'").run();

    expect((await shop.request('/products/lastcall-cap.js')).status).toBe(404);
    expect((await shop.request('/products/lastcall-cap')).status).toBe(404);
  });

  it('stacked links stay big enough to tap (WCAG 2.5.8)', async () => {
    const res = await shop.request('/collections/summer');

    expect(await res.text()).toContain('li a { display: inline-flex; align-items: center; min-height: 44px; }');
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

describe('public toggles', () => {
  let db: Database;
  let changed: string[];
  let shop: ReturnType<typeof createShopApp>;

  beforeEach(() => {
    db = openDb(':memory:');
    changed = [];
    shop = createShopApp({ db, now, onDemoChange: (id) => changed.push(id) });
  });

  const toggle = (id: string, state: string, ip = '198.51.100.7') =>
    shop.request(`/demo/toggle/${id}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': `10.0.0.1, ${ip}` },
      body: new URLSearchParams({ state }).toString(),
    });
  const userRows = () =>
    ['posts', 'holds', 'rules', 'notifications'].map((t) => (db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n);

  describe('personal copies', () => {
    const COPY = 'k7f3q2';

    it.each([
      { item: 'lastcall-tee', path: '/products/lastcall-tee', to: 'sold_out', says: 'Sold out' },
      { item: 'lastcall-live', path: '/events/lastcall-live', to: 'cancelled', says: 'Cancelled' },
      { item: 'barista', path: '/jobs/barista', to: 'closed', says: 'Closed' },
    ])('$item~code is its own copy: its control changes only it, and the shared page stays as it was', async ({ item, path, to, says }) => {
      const copy = `${item}~${COPY}`;
      const page = await (await shop.request(`${path}~${COPY}`)).text();
      expect(page).toContain(`action="/demo/toggle/${copy}"`);
      expect(page).toContain('your copy');

      const res = await toggle(copy, to);
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(`${path}~${COPY}`);
      expect(changed).toEqual([copy]);
      expect(await (await shop.request(`${path}~${COPY}`)).text()).toContain(says);
      expect(await (await shop.request(path)).text()).not.toContain(`data-stamp="${says}"`);
      expect(await (await shop.request(`${path}~zzzzzz`)).text()).not.toContain(`data-stamp="${says}"`);
    });

    it('a copy of the tee answers its Shopify feed and goes away when deleted, like the real one', async () => {
      expect(await (await shop.request(`/products/lastcall-tee~${COPY}.js`)).json()).toMatchObject({ available: true });
      await toggle(`lastcall-tee~${COPY}`, 'sold_out');
      expect(await (await shop.request(`/products/lastcall-tee~${COPY}.js`)).json()).toMatchObject({ available: false });
      await toggle(`lastcall-cap~${COPY}`, 'deleted');
      expect((await shop.request(`/products/lastcall-cap~${COPY}`)).status).toBe(404);
      expect((await shop.request('/products/lastcall-cap')).status).toBe(200);
    });

    it('only the four items have copies: anything else is a 404, and a bad code is refused', async () => {
      expect((await shop.request(`/products/sold-out-tee~${COPY}`)).status).toBe(404);
      expect((await shop.request('/products/lastcall-tee~NOPE!')).status).toBe(404);
      expect((await toggle('lastcall-tee~NOPE!', 'sold_out')).status).toBe(400);
    });
  });

  it.each([
    { path: '/products/lastcall-tee', id: 'lastcall-tee', others: ['sold_out'] },
    { path: '/events/lastcall-live', id: 'lastcall-live', others: ['sold_out', 'cancelled'] },
    { path: '/jobs/barista', id: 'barista', others: ['closed'] },
    { path: '/products/lastcall-cap', id: 'lastcall-cap', others: ['deleted'] },
  ])('$path shows a toggle form for every other state', async ({ path, id, others }) => {
    const html = await (await shop.request(path)).text();

    expect(html).toContain(`action="/demo/toggle/${id}"`);
    for (const state of others) expect(html).toContain(`name="state" value="${state}"`);
  });

  it('a static page has no toggle', async () => {
    expect(await (await shop.request('/products/sold-out-tee')).text()).not.toContain('/demo/toggle/');
  });

  it('a toggle → 303 back to the page, which shows the new state, and the change is published', async () => {
    const res = await toggle('lastcall-tee', 'sold_out');

    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/products/lastcall-tee');
    expect(await (await shop.request('/products/lastcall-tee')).text()).toContain('Sold out');
    expect(changed).toEqual(['lastcall-tee']);
  });

  it('a deleted cap answers 404 with a form to restore it', async () => {
    await toggle('lastcall-cap', 'deleted');

    const res = await shop.request('/products/lastcall-cap');
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain('name="state" value="live"');
    expect(html).toContain('This is a demo shop for Lastcall.');
  });

  it('toggling to the current state publishes nothing', async () => {
    await toggle('lastcall-tee', 'in_stock');
    expect(changed).toEqual([]);
  });

  it.each([
    { id: 'lastcall-tee', state: 'cancelled' },
    { id: 'sold-out-tee', state: 'in_stock' },
    { id: 'no-such-item', state: 'in_stock' },
  ])('$id → $state → 400, nothing changes', async ({ id, state }) => {
    const before = db.prepare('SELECT * FROM demo_items ORDER BY id').all();
    expect((await toggle(id, state)).status).toBe(400);
    expect(db.prepare('SELECT * FROM demo_items ORDER BY id').all()).toEqual(before);
    expect(changed).toEqual([]);
  });

  it('the 11th toggle in a minute from one IP (the last X-Forwarded-For entry) → 429; another IP is fine', async () => {
    for (let i = 0; i < 10; i++) expect((await toggle('lastcall-tee', i % 2 ? 'in_stock' : 'sold_out')).status).toBe(303);

    const refused = await toggle('lastcall-tee', 'sold_out');
    expect(refused.status).toBe(429);
    expect(await refused.text()).toContain('Try again in a minute');
    expect((await toggle('lastcall-tee', 'sold_out', '198.51.100.8')).status).toBe(303);
  });

  it('a toggle writes no posts, holds, rules or notifications', async () => {
    const before = userRows();
    await toggle('barista', 'closed');
    expect(userRows()).toEqual(before);
  });
});

describe('a toggle through the app', () => {
  it("makes that item's shop links due now, and no other link", async () => {
    const db = openDb(':memory:');
    const later = '2026-11-01T00:00:00.000Z';
    for (const url of ['https://shop.example.com/products/lastcall-tee', 'https://shop.example.com/jobs/barista']) {
      db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'page', ?)").run(url, url, later);
    }
    const config = { appBaseUrl: 'https://lastcall.example.com', shopHost: 'shop.example.com' } as Config;
    const app = createApp({ config, db, now } as AppDeps);

    const res = await app.request('http://shop.example.com/demo/toggle/lastcall-tee', {
      method: 'POST',
      headers: { host: 'shop.example.com', 'content-type': 'application/x-www-form-urlencoded' },
      body: 'state=sold_out',
    });

    expect(res.status).toBe(303);
    const due = db.prepare('SELECT match_key, next_check_at FROM links ORDER BY match_key').all();
    expect(due).toEqual([
      { match_key: 'https://shop.example.com/jobs/barista', next_check_at: later },
      { match_key: 'https://shop.example.com/products/lastcall-tee', next_check_at: now().toISOString() },
    ]);
  });
});
