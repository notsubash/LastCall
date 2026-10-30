import { describe, expect, it } from 'vitest';
import type { FetchResult } from '../fetcher/fetcher';
import { gatherEvidence } from './gather';

const NOW = new Date('2026-10-30T12:00:00Z');

const ok = (url: string, body: string, status = 200, contentType = 'text/html'): FetchResult => ({
  ok: true,
  status,
  url,
  finalUrl: url,
  redirects: [],
  contentType,
  body,
});
const ld = (availability: string) =>
  `<script type="application/ld+json">${JSON.stringify({ '@type': 'Product', offers: { availability } })}</script>`;

function setup(pages: Record<string, FetchResult>) {
  const fetched: string[] = [];
  const deps = {
    fetchPage: async (url: string): Promise<FetchResult> => {
      fetched.push(url);
      return pages[url] ?? { ok: false, error: 'network', redirects: [] };
    },
    now: () => NOW,
  };
  return { deps, fetched };
}

describe('gatherEvidence', () => {
  it('§8.5-6 a locale product path is checked on the locale feed path', async () => {
    const feed = 'https://shop.test/en-gb/products/tee.js';
    const { deps, fetched } = setup({ [feed]: ok(feed, '{"available":true,"variants":[]}', 200, 'application/json') });
    const evidence = await gatherEvidence(deps, 'https://shop.test/en-gb/products/tee');
    expect(fetched).toEqual([feed]);
    expect(evidence).toMatchObject([{ tier: 1, source: 'shopify-feed', says: 'available' }]);
  });

  it('a collection prefix is dropped from the feed path, the variant kept', async () => {
    const feed = 'https://shop.test/products/tee.js';
    const body = '{"available":true,"variants":[{"id":7,"available":false}]}';
    const { deps, fetched } = setup({ [feed]: ok(feed, body, 200, 'application/json') });
    const evidence = await gatherEvidence(deps, 'https://shop.test/collections/summer/products/tee?variant=7');
    expect(fetched).toEqual([feed]);
    expect(evidence).toMatchObject([{ says: 'unavailable', reason: 'sold out' }]);
  });

  it('§8.5-7 a .js 404 falls through to the page chain', async () => {
    const product = 'https://shop.test/products/tee';
    const { deps, fetched } = setup({
      [`${product}.js`]: ok(`${product}.js`, 'Not found', 404),
      [product]: ok(product, `<html><head>${ld('OutOfStock')}</head></html>`),
    });
    const evidence = await gatherEvidence(deps, product);
    expect(fetched).toEqual([`${product}.js`, product]);
    expect(evidence.map((e) => [e.tier, e.source, e.says])).toEqual([
      [1, 'shopify-feed', 'none'],
      [2, 'jsonld', 'unavailable'],
      [3, 'http', 'available'],
    ]);
  });

  it('a page yields JSON-LD, HTTP and hint evidence from one fetch', async () => {
    const url = 'https://events.test/e/1';
    const html = `<html><head>${ld('InStock')}<meta property="og:availability" content="oos"></head></html>`;
    const { deps, fetched } = setup({ [url]: ok(url, html) });
    const evidence = await gatherEvidence(deps, url);
    expect(fetched).toEqual([url]);
    expect(evidence.map((e) => e.source)).toEqual(['jsonld', 'http', 'page-hints']);
  });

  it.each([404, 503])('a %i body carrying JSON-LD is read for its status only, never for its stock', async (status) => {
    const url = 'https://shop.test/products/x';
    const html = `<html><head>${ld('OutOfStock')}<meta property="og:availability" content="oos"></head></html>`;
    const { deps } = setup({ [`${url}.js`]: ok(`${url}.js`, 'nope', 404), [url]: ok(url, html, status) });
    const evidence = await gatherEvidence(deps, url);
    expect(evidence.map((e) => e.source)).toEqual(['shopify-feed', 'http']);
  });

  it('a blocked page → one tier-3 none, blocked', async () => {
    const url = 'https://walled.test/x';
    const { deps } = setup({ [url]: { ok: false, error: 'blocked', status: 403, redirects: [] } });
    expect(await gatherEvidence(deps, url)).toEqual([
      { tier: 3, source: 'http', says: 'none', detail: 'blocked', rawExcerpt: '', fetchedAt: NOW },
    ]);
  });

  it('a YouTube link fetches oEmbed', async () => {
    const oembed = 'https://www.youtube.com/oembed?url=https%3A%2F%2Fyoutu.be%2Fabc&format=json';
    const { deps, fetched } = setup({ [oembed]: ok(oembed, '{"title":"x"}', 200, 'application/json') });
    expect(await gatherEvidence(deps, 'https://youtu.be/abc')).toMatchObject([{ source: 'youtube-oembed', says: 'available' }]);
    expect(fetched).toEqual([oembed]);
  });

  it('a walled host is never fetched', async () => {
    const { deps, fetched } = setup({});
    expect(await gatherEvidence(deps, 'https://www.amazon.com/dp/X')).toMatchObject([{ source: 'walled-host', says: 'none' }]);
    expect(fetched).toEqual([]);
  });

  it('a shortener is resolved by the check job, not here', async () => {
    const { deps } = setup({});
    await expect(gatherEvidence(deps, 'https://bit.ly/x')).rejects.toThrow();
  });
});
