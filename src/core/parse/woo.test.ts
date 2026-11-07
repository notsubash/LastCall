import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseWooProducts, wooProduct } from './woo';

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
