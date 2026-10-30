import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePageHints } from './hints';

const AT = new Date('2026-10-30T12:00:00Z');

describe('parsePageHints (tier 4, confirm only)', () => {
  it("a store's oos meta tag → one tier-4 unavailable hint", () => {
    const f = JSON.parse(readFileSync(new URL('../../../test/fixtures/checkers/hints/meta-oos-feed-instock.json', import.meta.url), 'utf8'));
    const hints = parsePageHints(f.body, AT).filter((h) => h.detail.startsWith('meta'));
    expect(hints).toEqual([expect.objectContaining({ tier: 4, source: 'page-hints', says: 'unavailable' })]);
  });

  it.each([
    [`<meta property="og:availability" content="instock">`, 'available'],
    [`<meta property="product:availability" content="out of stock">`, 'unavailable'],
    [`<meta content="https://schema.org/InStock" property="product:availability">`, 'available'],
    [`<meta property="og:availability" content="discontinued">`, 'unavailable'],
    [`<meta property="og:availability" content="pending">`, 'none'],
  ])('%s → %s', (meta, says) => {
    expect(parsePageHints(`<head>${meta}</head>`, AT)).toMatchObject([{ says }]);
  });

  it('"Sold out" text → one unavailable hint', () => {
    expect(parsePageHints('<body><button>Sold Out</button> sold out again</body>', AT)).toMatchObject([
      { says: 'unavailable', detail: 'page text says sold out' },
    ]);
  });

  it('a page with no hints → none', () => {
    expect(parsePageHints('<html><body>Hello</body></html>', AT)).toEqual([]);
  });
});
