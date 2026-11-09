import { describe, expect, it } from 'vitest';
import { extractLinks, matchKey, route } from './links';

describe('extractLinks: text', () => {
  it.each([
    ['Buy it: https://shop.com/products/tee.', 'https://shop.com/products/tee'],
    ['(see https://en.wikipedia.org/wiki/Tee_(shirt))', 'https://en.wikipedia.org/wiki/Tee_(shirt)'],
    ['[https://shop.com/a]', 'https://shop.com/a'],
    ["'https://shop.com/a'", 'https://shop.com/a'],
    ['www.shop.com/p', 'https://www.shop.com/p'],
    ['Shop at www.shop.com/p!', 'https://www.shop.com/p'],
    ['[link](https://shop.com/p).', 'https://shop.com/p'],
    ['Link:https://shop.com/p', 'https://shop.com/p'],
    ['Sale—https://shop.com/p', 'https://shop.com/p'],
    ['*https://shop.com/p*', 'https://shop.com/p'],
    ['Sale|https://shop.com/p', 'https://shop.com/p'],
    ['Sale-https://shop.com/p', 'https://shop.com/p'],
  ])('finds the link in %s', (text, url) => {
    expect(extractLinks(text, null)).toEqual([{ url, source: 'text' }]);
  });

  it('returns every link in order', () => {
    expect(extractLinks('https://a.com/x, https://b.com/y!', null)).toEqual([
      { url: 'https://a.com/x', source: 'text' },
      { url: 'https://b.com/y', source: 'text' },
    ]);
  });

  it.each([
    ['https://shop.com/p https://shop.com/p', 'https://shop.com/p'],
    ['https://shop.com/p?utm_source=x and https://shop.com/p', 'https://shop.com/p?utm_source=x'],
  ])('dedupes by match key and keeps the first original URL in %s', (text, url) => {
    expect(extractLinks(text, null)).toEqual([{ url, source: 'text' }]);
  });

  it('keeps the tracking params in the display URL', () => {
    expect(extractLinks('https://shop.com/products/tee?utm_source=a&variant=123', null)).toEqual([
      { url: 'https://shop.com/products/tee?utm_source=a&variant=123', source: 'text' },
    ]);
  });

  it.each([
    [''],
    ['no links in this post'],
    ['ping @shop.bsky.social about #sale'],
    ['@www.shop.com #https://shop.com/p'],
    ['#https://www.shop.com/p'],
    ['@https://www.shop.com/p'],
    ['@x.www.shop.com'],
    ['#saleat.www.shop.com'],
    ['Visithttps://www.shop.com/p'],
    ['#sale(https://shop.com/p)'],
  ])('finds nothing in %s', (text) => {
    expect(extractLinks(text, null)).toEqual([]);
  });
});

describe('extractLinks: metadata', () => {
  it.each([
    [{ __typename: 'BlueskyPostMetadata', linkAttachment: { url: 'https://shop.com/p' } }, 'https://shop.com/p'],
    [{ link: 'https://www.instagram.com/p/x' }, 'https://www.instagram.com/p/x'],
    [{ url: 'https://pin.it/abc' }, 'https://pin.it/abc'],
  ])('reads the link field from %j', (metadata, url) => {
    expect(extractLinks('', metadata)).toEqual([{ url, source: 'metadata' }]);
  });

  it.each([
    [{ __typename: 'BlueskyPostMetadata', linkAttachment: null }],
    [{ title: 'https://shop.com/p' }],
    [{ url: 'javascript:alert(1)' }],
    [null],
    [undefined],
    ['https://shop.com/p'],
  ])('ignores metadata %j', (metadata) => {
    expect(extractLinks('', metadata)).toEqual([]);
  });

  it('keeps the text link when the metadata link is the same page', () => {
    expect(
      extractLinks('see https://shop.com/p', { linkAttachment: { url: 'https://shop.com/p?utm_source=x' } }),
    ).toEqual([{ url: 'https://shop.com/p', source: 'text' }]);
  });

  it('puts text links before metadata links', () => {
    expect(extractLinks('https://a.com/x', { url: 'https://b.com/y' })).toEqual([
      { url: 'https://a.com/x', source: 'text' },
      { url: 'https://b.com/y', source: 'metadata' },
    ]);
  });
});

describe('matchKey', () => {
  it.each([
    ['https://shop.com/products/tee?utm_source=a&variant=123&utm_medium=b', 'https://shop.com/products/tee?variant=123'],
    ['HTTPS://Shop.COM:443/Products/Tee', 'https://shop.com/Products/Tee'],
    ['https://shop.com/products/tee#reviews', 'https://shop.com/products/tee'],
    ['https://shop.com/products/tee/', 'https://shop.com/products/tee'],
    ['https://shop.com/', 'https://shop.com'],
    ['https://shop.com/a/?variant=1', 'https://shop.com/a?variant=1'],
    ['https://shop.com/p?b=2&a=1', 'https://shop.com/p?b=2&a=1'],
    ['https://shop.com/p?fbclid=1&gclid=2&mc_cid=3&mc_eid=4&igshid=5', 'https://shop.com/p'],
    ['https://shop.com/p?utm_campaign=x', 'https://shop.com/p'],
    ['not a url', 'not a url'],
  ])('maps %s to %s', (url, key) => {
    expect(matchKey(url)).toBe(key);
  });
});

describe('route', () => {
  it.each([
    ['https://shop.com/products/tee', 'shopify-feed'],
    ['https://shop.com/en-gb/products/tee', 'shopify-feed'],
    ['https://shop.com/collections/summer/products/tee', 'shopify-feed'],
    ['https://shop.com/Products/Tee', 'shopify-feed'],
    ['https://shop.com/products/tee.js', 'page'],
    ['https://shop.com/products', 'page'],
    ['https://www.etsy.com/listing/1', 'walled'],
    ['https://WWW.Etsy.COM/listing/1', 'walled'],
    ['smile.amazon.co.uk/dp/x', 'walled'],
    ['amzn.to/abc', 'walled'],
    ['https://notetsy.com/listing/1', 'page'],
    ['https://bit.ly/x', 'shortener'],
    ['https://buff.ly/x', 'shortener'],
    ['https://t.co/abc', 'shortener'],
    ['https://shop.com/collections/x/products/tee', 'shopify-feed'],
    ['https://www.youtube.com/watch?v=abc', 'youtube-oembed'],
    ['https://youtube.com/watch?v=abc&t=10', 'youtube-oembed'],
    ['https://youtu.be/abc', 'youtube-oembed'],
    ['https://m.youtube.com/shorts/abc', 'youtube-oembed'],
    ['https://www.youtube.com/@channel', 'page'],
    ['https://shop.test/product/tee/', 'woocommerce'],
    ['https://www.etsy.com/product/tee', 'walled'],
    ['https://boards.greenhouse.io/acme/jobs/1', 'greenhouse'],
    ['https://job-boards.greenhouse.io/acme/jobs/1', 'greenhouse'],
    ['https://boards.greenhouse.io/acme', 'page'],
    ['https://careers.acme.com/positions/1?gh_jid=1', 'page'],
    ['https://jobs.lever.co/acme/2a55d6c9-c564-443a-be3e-a3851db5a93b', 'lever'],
    ['https://jobs.ashbyhq.com/acme/1fc309c8-da20-4ff2-84c7-8b863ece2b0a', 'ashby'],
    ['https://jobs.smartrecruiters.com/Acme/744000158320111-senior-engineer', 'smartrecruiters'],
    ['https://acme.recruitee.com/o/technical-writer', 'recruitee'],
    ['https://jobs.smartrecruiters.com/Acme', 'page'],
    ['https://example.com/about', 'page'],
    ['https://www.amazon.com/dp/B0BSHF7WHW', 'walled'],
    ['https://amzn.to/x', 'walled'],
    ['https://lnkd.in/x', 'walled'],
    ['not a url at all', 'unrouted'],
  ])('routes %s to %s with the URL and with its match key', (url, checker) => {
    expect(route(url)).toBe(checker);
    expect(route(matchKey(url))).toBe(checker);
  });
});
