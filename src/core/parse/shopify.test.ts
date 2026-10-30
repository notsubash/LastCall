import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseShopifyJs } from './shopify';

const FETCHED_AT = new Date('2026-10-30T08:00:00Z');
const IN_STOCK_VARIANT = '42146889203792';
const SOLD_OUT_VARIANT = '42146889039952';

/** Real captures from the probe (test/fixtures/checkers/shopify), read as the fetcher would hand them over. */
function fixture(name: string): { status: number; body: string } {
  const file = JSON.parse(
    readFileSync(new URL(`../../../test/fixtures/checkers/shopify/${name}.json`, import.meta.url), 'utf8'),
  );
  return { status: file.status, body: file.body };
}

describe('parseShopifyJs', () => {
  it('reads an in-stock product as available', () => {
    expect(parseShopifyJs(fixture('in-stock'), null, FETCHED_AT)).toEqual({
      tier: 1,
      source: 'shopify-feed',
      says: 'available',
      detail: 'in stock',
      rawExcerpt: 'available=true variants=7',
      fetchedAt: FETCHED_AT,
    });
  });

  it('reads a sold-out product as unavailable with reason "sold out"', () => {
    const evidence = parseShopifyJs(fixture('sold-out'), null, FETCHED_AT);
    expect(evidence).toMatchObject({
      tier: 1,
      source: 'shopify-feed',
      says: 'unavailable',
      reason: 'sold out',
      detail: 'sold out',
      rawExcerpt: 'available=false variants=13',
    });
  });

  it('reads a variant named in the URL as its own stock, even when the product is in stock', () => {
    expect(parseShopifyJs(fixture('variant-sold-out'), SOLD_OUT_VARIANT, FETCHED_AT)).toMatchObject({
      says: 'unavailable',
      reason: 'sold out',
      detail: 'sold out',
    });
    expect(parseShopifyJs(fixture('variant-sold-out'), IN_STOCK_VARIANT, FETCHED_AT)).toMatchObject({
      says: 'available',
      detail: 'in stock',
    });
  });

  it('reads the product level when the URL names no variant', () => {
    expect(parseShopifyJs(fixture('variant-sold-out'), null, FETCHED_AT)).toMatchObject({
      says: 'available',
      detail: 'in stock',
    });
  });

  it('reads a variant id that is not in the feed as none', () => {
    expect(parseShopifyJs(fixture('variant-sold-out'), '999', FETCHED_AT)).toMatchObject({
      tier: 1,
      source: 'shopify-feed',
      says: 'none',
      detail: 'variant not found',
    });
  });

  it('reads a 404 as none with "no feed", because a custom storefront is not a Shopify feed', () => {
    const evidence = parseShopifyJs(fixture('no-feed'), null, FETCHED_AT);
    expect(evidence).toMatchObject({ tier: 1, source: 'shopify-feed', says: 'none', detail: 'no feed' });
    expect(evidence.reason).toBeUndefined();
  });

  it('reads any other status as none with the HTTP status', () => {
    expect(parseShopifyJs({ status: 503, body: 'Service Unavailable' }, null, FETCHED_AT)).toMatchObject({
      says: 'none',
      detail: 'HTTP 503',
    });
  });

  it.each([
    ['not JSON', '<html>not a feed</html>'],
    ['JSON without a boolean available', '{"id":1,"variants":[]}'],
    ['JSON null', 'null'],
  ])('reads a 200 with %s as none with "unreadable feed"', (_label, body) => {
    expect(parseShopifyJs({ status: 200, body }, null, FETCHED_AT)).toMatchObject({
      says: 'none',
      detail: 'unreadable feed',
    });
  });

  it('keeps the raw excerpt to 200 characters when the feed cannot be read', () => {
    const body = 'x'.repeat(1000);
    const evidence = parseShopifyJs({ status: 200, body }, null, FETCHED_AT);
    expect(evidence.rawExcerpt).toHaveLength(200);
  });
});
