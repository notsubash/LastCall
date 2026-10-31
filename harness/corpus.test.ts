import { describe, expect, it } from 'vitest';
import { truthFromProductsJson } from './corpus';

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
