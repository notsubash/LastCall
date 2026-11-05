import { describe, expect, it } from 'vitest';
import { truthFromProductsJson, truthFromWooProducts } from './corpus';

// Trimmed from a real `products.json` response (only the fields Lastcall reads).
const PRODUCTS = {
  products: [
    { handle: 'tee', variants: [{ available: false }, { available: true }] },
    { handle: 'mug', variants: [{ available: false }] },
    { handle: 'cap', variants: [{ available: true }] },
    { handle: 'hat', variants: [{ available: false }, { available: false }] },
    { handle: 'odd', variants: [{ available: 'yes' }] },
    { handle: 'bag' },
  ],
};

describe('truthFromProductsJson', () => {
  it('a product with any available variant is fresh, one with none is stale, capped per state', () => {
    expect(truthFromProductsJson('https://shop.test', PRODUCTS, 1)).toEqual([
      { url: 'https://shop.test/products/tee', truth: 'fresh', source: 'shopify products.json' },
      { url: 'https://shop.test/products/mug', truth: 'stale', source: 'shopify products.json' },
    ]);
  });

  it('skips products whose stock it can\'t read', () => {
    const rows = truthFromProductsJson('https://shop.test', PRODUCTS, 10);
    expect(rows.map((r) => r.url)).toEqual([
      'https://shop.test/products/tee',
      'https://shop.test/products/mug',
      'https://shop.test/products/cap',
      'https://shop.test/products/hat',
    ]);
  });

  it('an unexpected shape or a failed fetch → no rows', () => {
    expect(truthFromProductsJson('https://shop.test', { error: 'nope' }, 5)).toEqual([]);
    expect(truthFromProductsJson('https://shop.test', undefined, 5)).toEqual([]);
    expect(truthFromProductsJson('https://shop.test', null, 5)).toEqual([]);
  });
});

describe('truthFromWooProducts', () => {
  const product = (over: Record<string, unknown>) => ({ permalink: 'https://shop.test/product/a/', type: 'simple', is_in_stock: true, is_purchasable: true, ...over });

  it('reads in stock as fresh and out of stock as stale', () => {
    expect(truthFromWooProducts([product({}), product({ permalink: 'https://shop.test/product/b/', is_in_stock: false })], 4)).toEqual([
      { url: 'https://shop.test/product/a/', truth: 'fresh', source: 'woo store api' },
      { url: 'https://shop.test/product/b/', truth: 'stale', source: 'woo store api' },
    ]);
  });

  it.each([
    ['a custom permalink', { permalink: 'https://shop.test/creatures' }],
    ['a variation row', { type: 'variation' }],
    ['a catalogue-only item', { is_purchasable: false }],
    ['an unreadable stock flag', { is_in_stock: 'yes' }],
  ])('skips %s', (_, over) => {
    expect(truthFromWooProducts([product(over)], 4)).toEqual([]);
  });

  it('takes at most perState of each', () => {
    expect(truthFromWooProducts([product({}), product({}), product({})], 2)).toHaveLength(2);
  });

  it('a body that is not a list gives nothing', () => {
    expect(truthFromWooProducts({ code: 'rest_no_route' }, 4)).toEqual([]);
  });
});
