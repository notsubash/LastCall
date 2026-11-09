import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseWooProducts, wooProduct, wooSiteProduct } from './woo';

const FETCHED_AT = new Date('2026-11-05T08:30:00Z');

/** Real captures (test/fixtures/checkers/woo), trimmed to the fields that matter. */
function fixture(name: string): { status: number; body: string } {
  const file = JSON.parse(readFileSync(new URL(`../../../test/fixtures/checkers/woo/${name}.json`, import.meta.url), 'utf8'));
  return { status: file.status, body: file.body };
}
const row = (over: Record<string, unknown>) => ({ status: 200, body: JSON.stringify([{ slug: 'tee', type: 'simple', is_in_stock: true, is_purchasable: true, ...over }]) });

describe('wooProduct', () => {
  it.each([
    ['https://shop.test/product/tee/', 'tee', 'https://shop.test/wp-json/wc/store/v1/products?slug=tee'],
    ['https://shop.test/product/tee', 'tee', 'https://shop.test/wp-json/wc/store/v1/products?slug=tee'],
    ['https://shop.test/en/product/tee/', 'tee', 'https://shop.test/wp-json/wc/store/v1/products?slug=tee'],
    ['https://shop.test/product/tee/?attribute_pa_size=m', 'tee', 'https://shop.test/wp-json/wc/store/v1/products?slug=tee'],
  ])('%s', (url, slug, apiUrl) => {
    expect(wooProduct(new URL(url))).toEqual({ slug, apiUrl });
  });

  it.each(['https://shop.test/products/tee', 'https://shop.test/product/', 'https://shop.test/product/a/b', 'https://shop.test/creatures'])('%s is not a Woo product URL', (url) => {
    expect(wooProduct(new URL(url))).toBeUndefined();
  });
});

describe('parseWooProducts', () => {
  it('reads an in-stock product as available', () => {
    expect(parseWooProducts(fixture('in-stock'), '15-tote', FETCHED_AT)).toEqual({
      tier: 1,
      source: 'woocommerce',
      says: 'available',
      detail: 'in stock',
      rawExcerpt: 'is_in_stock=true is_purchasable=true',
      fetchedAt: FETCHED_AT,
    });
  });

  it('reads the parent, not the variation row a ?slug= query also returns', () => {
    expect(parseWooProducts(fixture('sold-out-with-variation'), 'nomade-porcelain', FETCHED_AT)).toMatchObject({
      says: 'unavailable',
      reason: 'sold out',
      detail: 'sold out',
      rawExcerpt: 'is_in_stock=false is_purchasable=true',
    });
  });

  it('a variation row alone is not the product', () => {
    expect(parseWooProducts(row({ type: 'variation' }), 'tee', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'no product' });
  });

  it('an empty list means "not found by this slug", never gone', () => {
    expect(parseWooProducts(fixture('no-product'), 'no-such-product', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'no product' });
  });

  it('another product in the answer is not this one', () => {
    expect(parseWooProducts(row({ slug: 'other' }), 'tee', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'no product' });
  });

  it('on backorder counts as available (§7 value mapping)', () => {
    expect(parseWooProducts(row({ is_in_stock: false, is_on_backorder: true }), 'tee', FETCHED_AT).says).toBe('available');
  });

  it('in stock but not purchasable can be a catalogue-only item: none, never sold out', () => {
    expect(parseWooProducts(row({ is_purchasable: false }), 'tee', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'not purchasable' });
  });

  it.each([
    ['a missing stock flag', row({ is_in_stock: undefined })],
    ['a text stock flag', row({ is_in_stock: 'false' })],
    ['a missing purchasable flag', row({ is_purchasable: undefined })],
    ['an HTML body', { status: 200, body: '<html></html>' }],
    ['an object body', { status: 200, body: '{"code":"rest_no_route"}' }],
  ])('%s is unreadable, never sold out', (_, res) => {
    expect(parseWooProducts(res, 'tee', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'unreadable feed' });
  });

  it('a 404 means no Store API here', () => {
    expect(parseWooProducts({ status: 404, body: 'nope' }, 'tee', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'no feed' });
  });

  it('any other status is none, with the status', () => {
    expect(parseWooProducts({ status: 500, body: 'oops' }, 'tee', FETCHED_AT)).toMatchObject({ says: 'none', detail: 'HTTP 500' });
  });
});

// A product on a WooCommerce site whose address isn't /product/<slug> (found by the live platform audit, 2026-11-09):
// burrowpress.com/stars/ is a page on a WooCommerce site, and the store's own API lists the product "stars" there.
const WOO_BODY = '<body class="wp-singular page-template-default page page-id-20864 woocommerce-uses-block-theme woocommerce-no-js">SOLD OUT</body>';

describe('wooSiteProduct', () => {
  it('a page on a WooCommerce site asks the Store API for the product named by its last path segment', () => {
    expect(wooSiteProduct(WOO_BODY, new URL('https://burrowpress.com/stars/'))).toEqual({ slug: 'stars', apiUrl: 'https://burrowpress.com/wp-json/wc/store/v1/products?slug=stars' });
  });

  it.each([
    ['a site that isn’t WooCommerce', '<body class="page">Sold out</body>', 'https://shop.test/stars/'],
    ['the home page', WOO_BODY, 'https://burrowpress.com/'],
    ['a slug with odd characters', WOO_BODY, 'https://burrowpress.com/a%20b/'],
  ])('asks nothing for %s', (_, html, url) => {
    expect(wooSiteProduct(html, new URL(url))).toBeUndefined();
  });
});

describe('parseWooProducts for a page found by its slug', () => {
  const sold = fixture('custom-permalink-sold-out');

  it('reads the product when the store says this page is its address', () => {
    expect(parseWooProducts(sold, 'stars', FETCHED_AT, 'https://burrowpress.com/stars/')).toMatchObject({ tier: 1, source: 'woocommerce', says: 'unavailable', reason: 'sold out' });
  });

  it('says nothing when the product with that slug lives at another address: a page never borrows another product’s stock', () => {
    expect(parseWooProducts(sold, 'stars', FETCHED_AT, 'https://burrowpress.com/blog/stars/')).toMatchObject({ says: 'none', detail: 'not this page’s product' });
  });
});

describe('wooSiteProduct on hostile or odd pages', () => {
  it('reads a 2 MB page of unclosed <body tags in linear time', () => {
    const hostile = '<body '.repeat(350_000);
    const started = performance.now();
    expect(wooSiteProduct(hostile, new URL('https://shop.test/stars/'))).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('only the body tag’s own classes count, not the word elsewhere on the page', () => {
    expect(wooSiteProduct('<body class="page"><p class="woocommerce">x</p></body>', new URL('https://shop.test/stars/'))).toBeUndefined();
  });
});

describe('the page match for a product found by slug', () => {
  const answer = (permalink: string) => ({ status: 200, body: JSON.stringify([{ slug: 'stars', type: 'simple', permalink, is_in_stock: false, is_purchasable: true }]) });
  it.each([
    ['https://www.shop.test/stars', 'https://shop.test/stars/', 'unavailable'],
    ['https://shop.test/stars/', 'https://shop.test/stars', 'unavailable'],
    ['https://other.test/stars/', 'https://shop.test/stars/', 'none'],
  ])('permalink %s for page %s → %s', (permalink, page, says) => {
    expect(parseWooProducts(answer(permalink), 'stars', FETCHED_AT, page).says).toBe(says);
  });
});
