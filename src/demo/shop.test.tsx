import { beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { parseShopifyJs } from '../core/parse/shopify';
import { openDb } from '../db/db';
import { createApp, type AppDeps } from '../web/app';
import { createShopApp } from './shop';

const now = () => new Date('2026-10-30T12:00:00Z');
const setState = (db: Database, state: 'in_stock' | 'sold_out') =>
  db.prepare("UPDATE demo_items SET state = ? WHERE id = 'lastcall-tee'").run(state);

/** The JSON-LD Product block of a product page. */
function jsonLd(html: string): { offers: { availability: string } } & Record<string, unknown> {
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
