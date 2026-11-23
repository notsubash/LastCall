import { describe, expect, it } from 'vitest';
import type { FetchResult } from '../fetcher/fetcher';
import { decide } from '../core/verdict/decide';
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

  it('§8.5-6 a removed product redirected to an oversized listing page is moved, not Can\'t check', async () => {
    const product = 'https://shop.test/products/tee';
    const big: FetchResult = { ok: false, error: 'oversized', status: 200, finalUrl: 'https://shop.test/collections/mens', redirects: ['https://shop.test/collections/mens'] };
    const { deps } = setup({ [`${product}.js`]: ok(`${product}.js`, '', 404), [product]: big });
    const evidence = await gatherEvidence(deps, product);
    expect(evidence.map((e) => [e.tier, e.source, e.says])).toEqual([
      [1, 'shopify-feed', 'none'],
      [3, 'http', 'moved'],
    ]);
    // Tier 3 needs a second sighting: the first check is Checking, never Stale.
    expect(decide(evidence, undefined, NOW).verdict).toBe('checking');
  });

  it('an oversized page that did not move stays Can\'t check: its body was never read', async () => {
    const page = 'https://shop.test/about';
    const { deps } = setup({ [page]: { ok: false, error: 'oversized', status: 200, finalUrl: page, redirects: [] } });
    expect(await gatherEvidence(deps, page)).toMatchObject([{ tier: 3, source: 'http', says: 'none', detail: 'oversized' }]);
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

  it('a blocked page → one tier-3 none, blocked, with the status that showed it', async () => {
    const url = 'https://walled.test/x';
    const { deps } = setup({ [url]: { ok: false, error: 'blocked', status: 403, redirects: [] } });
    expect(await gatherEvidence(deps, url)).toEqual([
      { tier: 3, source: 'http', says: 'none', detail: 'blocked', rawExcerpt: 'HTTP 403', fetchedAt: NOW },
    ]);
  });

  it('a shop that asked Lastcall to wait: nothing to act on, and when it may be asked again', async () => {
    const url = 'https://shop.test/products/tee';
    const retryAt = new Date(NOW.getTime() + 600_000);
    const { deps } = setup({
      'https://shop.test/products/tee.js': { ok: false, error: 'rate_limited', status: 429, redirects: [], retryAt },
      [url]: { ok: false, error: 'rate_limited', redirects: [], retryAt },
    });
    expect(await gatherEvidence(deps, url)).toEqual([
      { tier: 1, source: 'shopify-feed', says: 'none', detail: 'rate_limited', rawExcerpt: 'HTTP 429', fetchedAt: NOW, retryAt },
      { tier: 3, source: 'http', says: 'none', detail: 'rate_limited', rawExcerpt: '', fetchedAt: NOW, retryAt },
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

  describe('job boards (W5.3, W5.4)', () => {
    const job = '2a55d6c9-c564-443a-be3e-a3851db5a93b';
    const url = `https://jobs.lever.co/acme/${job}`;
    const list = 'https://api.lever.co/v0/postings/acme?mode=json';
    const listing = (ids: string[]) => ok(list, JSON.stringify(ids.map((id) => ({ id }))), 200, 'application/json');

    it('a listed job is open, from the list alone', async () => {
      const { deps, fetched } = setup({ [list]: listing([job]) });
      expect(await gatherEvidence(deps, url)).toMatchObject([{ tier: 1, source: 'lever', says: 'available' }]);
      expect(fetched).toEqual([list]);
    });

    it('not listed and its page is 404: a tier-3 job closed, which rule 6 must still confirm', async () => {
      const { deps } = setup({ [list]: listing([]), [url]: ok(url, 'gone', 404) });
      const evidence = await gatherEvidence(deps, url);
      expect(evidence[0]).toMatchObject({ tier: 1, source: 'lever', says: 'none' });
      expect(evidence).toContainEqual(expect.objectContaining({ tier: 3, says: 'gone', reason: 'job closed', detail: 'job closed' }));
    });

    it('one transient 404 on an unlisted job is Checking; the second sighting 10 minutes on is Stale, job closed', async () => {
      const { deps } = setup({ [list]: listing([]), [url]: ok(url, 'gone', 404) });
      const evidence = await gatherEvidence(deps, url);

      const first = decide(evidence, undefined, NOW);
      expect(first).toMatchObject({ verdict: 'checking', tierUsed: 3 });

      const later = new Date(NOW.getTime() + 10 * 60_000);
      expect(decide(evidence, { ...first, decidedAt: NOW }, later)).toMatchObject({ verdict: 'stale', reason: 'job closed', tierUsed: 3 });
    });

    it('not listed and its page redirects to the board: job closed', async () => {
      const greenhouse = 'https://job-boards.greenhouse.io/acme/jobs/1';
      const api = 'https://boards-api.greenhouse.io/v1/boards/acme/jobs';
      const moved = { ...(ok(greenhouse, '<html></html>') as Extract<FetchResult, { ok: true }>), finalUrl: 'https://job-boards.greenhouse.io/acme?error=true' };
      const { deps } = setup({ [api]: ok(api, '{"jobs":[]}', 200, 'application/json'), [greenhouse]: moved });
      expect(await gatherEvidence(deps, greenhouse)).toContainEqual(expect.objectContaining({ tier: 3, says: 'moved', reason: 'job closed' }));
    });

    it('an unlisted job whose page still loads is never closed: the page chain reads it', async () => {
      const page = `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'Engineer' })}</script>`;
      const { deps } = setup({ [list]: listing([]), [url]: ok(url, page) });
      const evidence = await gatherEvidence(deps, url);
      expect(evidence.some((e) => e.says === 'unavailable' || e.says === 'gone')).toBe(false);
      expect(evidence[0]).toMatchObject({ tier: 1, says: 'none', detail: 'not on the open jobs list' });
    });

    it("not listed and the page can't be read: stays none, never closed", async () => {
      const { deps } = setup({ [list]: listing([]) });
      const evidence = await gatherEvidence(deps, url);
      expect(evidence.every((e) => e.says === 'none')).toBe(true);
    });

    it('a list error falls through to the page, whose own 404 stays tier 3 (needs its second sighting)', async () => {
      const { deps } = setup({ [list]: ok(list, 'nope', 500), [url]: ok(url, 'gone', 404) });
      const evidence = await gatherEvidence(deps, url);
      expect(evidence.filter((e) => e.tier === 1).every((e) => e.says === 'none')).toBe(true);
      expect(evidence).toContainEqual(expect.objectContaining({ tier: 3, says: 'gone' }));
    });

    it('a board over the 2 MB cap falls through to the page, never closed', async () => {
      const { deps } = setup({ [list]: { ok: false, error: 'oversized', redirects: [] }, [url]: ok(url, 'gone', 404) });
      const evidence = await gatherEvidence(deps, url);
      expect(evidence[0]).toMatchObject({ tier: 1, says: 'none', detail: 'oversized' });
    });
  });

  describe('WooCommerce (W5.5)', () => {
    const url = 'https://shop.test/product/tee/';
    const api = 'https://shop.test/wp-json/wc/store/v1/products?slug=tee';
    const stock = (inStock: boolean) => JSON.stringify([{ slug: 'tee', type: 'simple', is_in_stock: inStock, is_purchasable: true }]);

    it('answers from the Store API alone', async () => {
      const { deps, fetched } = setup({ [api]: ok(api, stock(false), 200, 'application/json') });
      expect(await gatherEvidence(deps, url)).toMatchObject([{ tier: 1, source: 'woocommerce', says: 'unavailable', reason: 'sold out' }]);
      expect(fetched).toEqual([api]);
    });

    it('an empty answer falls through to the page chain', async () => {
      const { deps, fetched } = setup({ [api]: ok(api, '[]', 200, 'application/json'), [url]: ok(url, ld('https://schema.org/OutOfStock')) });
      const evidence = await gatherEvidence(deps, url);
      expect(fetched).toEqual([api, url]);
      expect(evidence[0]).toMatchObject({ tier: 1, says: 'none', detail: 'no product' });
      expect(evidence).toContainEqual(expect.objectContaining({ tier: 2, says: 'unavailable' }));
    });

    describe('a product page on a WooCommerce site at another address', () => {
      const page = 'https://shop.test/stars/';
      const slugApi = 'https://shop.test/wp-json/wc/store/v1/products?slug=stars';
      const wooPage = '<html><body class="page woocommerce-uses-block-theme">SOLD OUT</body></html>';
      const product = (inStock: boolean, permalink: string) => JSON.stringify([{ slug: 'stars', type: 'simple', permalink, is_in_stock: inStock, is_purchasable: true }]);

      it('reads the page, then the Store API for the product the store says lives there', async () => {
        const { deps, fetched } = setup({ [page]: ok(page, wooPage), [slugApi]: ok(slugApi, product(false, '/stars'), 200, 'application/json') });
        const evidence = await gatherEvidence(deps, page);
        expect(fetched).toEqual([page, slugApi]);
        expect(evidence[0]).toMatchObject({ tier: 1, source: 'woocommerce', says: 'unavailable', reason: 'sold out' });
      });

      it('a product with that slug at another address gives no stock evidence', async () => {
        const { deps } = setup({ [page]: ok(page, wooPage), [slugApi]: ok(slugApi, product(false, 'https://shop.test/product/stars/'), 200, 'application/json') });
        const evidence = await gatherEvidence(deps, page);
        expect(evidence.some((e) => e.tier === 1 && e.says === 'unavailable')).toBe(false);
      });

      it.each([
        ['blocked', { ok: false as const, error: 'blocked' as const, redirects: [] }],
        ['rate limited', { ok: false as const, error: 'rate_limited' as const, redirects: [] }],
        ['a bot wall served with 200', ok(slugApi, '<html>Just a moment</html>')],
      ])('a Store API that is %s gives nothing to act on: the page’s own evidence decides', async (_, answer) => {
        const { deps } = setup({ [page]: ok(page, wooPage), [slugApi]: answer });
        const evidence = await gatherEvidence(deps, page);
        expect(evidence[0]).toMatchObject({ tier: 1, source: 'woocommerce', says: 'none' });
        expect(evidence.some((e) => e.tier < 3 && e.says === 'unavailable')).toBe(false);
      });

      it('a page on a site that isn’t WooCommerce never asks a Store API', async () => {
        const { deps, fetched } = setup({ [page]: ok(page, '<html><body class="page">Sold out</body></html>') });
        await gatherEvidence(deps, page);
        expect(fetched).toEqual([page]);
      });
    });

    it('a store that blocks the API falls through to the page, and the block never reads as sold out', async () => {
      const { deps } = setup({ [api]: { ok: false, error: 'blocked', redirects: [] }, [url]: ok(url, '<html></html>') });
      const evidence = await gatherEvidence(deps, url);
      expect(evidence[0]).toMatchObject({ tier: 1, source: 'woocommerce', says: 'none', detail: 'blocked' });
      expect(evidence.some((e) => e.says === 'unavailable')).toBe(false);
    });
  });
});
