import { describe, expect, it } from 'vitest';
import type { Evidence } from '../evidence';
import { decide, headsUpDue, postVerdict, type Verdict, type VerdictValue } from './decide';

const NOW = new Date('2026-10-30T08:00:00Z');
const MINUTE = 60_000;
const at = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

function ev(partial: Partial<Evidence> & Pick<Evidence, 'says'>): Evidence {
  return { tier: 1, source: 'shopify-feed', detail: '', rawExcerpt: '', fetchedAt: NOW, ...partial };
}

const FEED_SOLD_OUT = ev({ says: 'unavailable', reason: 'sold out', detail: 'sold out' });
const FEED_IN_STOCK = ev({ says: 'available', detail: 'in stock' });
const FEED_NONE = ev({ says: 'none', detail: 'no feed' });
const LD_IN = ev({ tier: 2, source: 'jsonld', says: 'available', detail: 'in stock' });
const LD_OUT = ev({ tier: 2, source: 'jsonld', says: 'unavailable', reason: 'sold out', detail: 'sold out' });
const HTTP_404 = ev({ tier: 3, source: 'http', says: 'gone', reason: 'page gone', detail: 'HTTP 404' });
const HTTP_MOVED = ev({ tier: 3, source: 'http', says: 'moved', reason: 'page moved', detail: 'redirected to /' });
const HTTP_200 = ev({ tier: 3, source: 'http', says: 'available', detail: 'page loads' });
const HTTP_BLOCKED = ev({ tier: 3, source: 'http', says: 'none', detail: 'blocked' });
const HINT_OOS = ev({ tier: 4, source: 'page-hints', says: 'unavailable', detail: 'meta availability oos' });
const WALLED = ev({ tier: 4, source: 'walled-host', says: 'none', detail: 'walled host' });

const previous = (v: Partial<Verdict>, decidedAt: Date): Verdict & { decidedAt: Date } => ({
  verdict: 'fresh',
  reason: '',
  tierUsed: null,
  conflicts: [],
  ...v,
  decidedAt,
});

describe('decide, spec §8.2 (first match wins)', () => {
  it('rule 1: tier 1 unavailable → Stale with its reason, lower tiers in conflicts', () => {
    expect(decide([FEED_SOLD_OUT, LD_IN], undefined, NOW)).toEqual({
      verdict: 'stale',
      reason: 'sold out',
      tierUsed: 1,
      conflicts: ['jsonld: in stock'],
    });
  });

  it('rule 1: tier 1 gone (video removed) → Stale', () => {
    const removed = ev({ source: 'youtube-oembed', says: 'gone', reason: 'video removed', detail: 'video removed' });
    expect(decide([removed], undefined, NOW)).toMatchObject({ verdict: 'stale', reason: 'video removed', tierUsed: 1 });
  });

  it('conflicts list only lower tiers that disagree: agreeing data and a page that merely loads are not conflicts', () => {
    // The evidence drawer shows conflicts as disagreements; a 200 says nothing about stock either way
    expect(decide([FEED_SOLD_OUT, LD_OUT, HTTP_200], undefined, NOW).conflicts).toEqual([]);
    expect(decide([LD_OUT, HTTP_200], undefined, NOW).conflicts).toEqual([]);
  });

  it('rule 2: tier 1 available → Fresh even when lower tiers disagree, which is logged as conflicts', () => {
    expect(decide([FEED_IN_STOCK, LD_OUT, HINT_OOS], undefined, NOW)).toEqual({
      verdict: 'fresh',
      reason: 'in stock',
      tierUsed: 1,
      conflicts: ['jsonld: sold out', 'page-hints: meta availability oos'],
    });
  });

  it('walled host → Can\'t check, before any page-loads rule', () => {
    expect(decide([WALLED], undefined, NOW)).toEqual({
      verdict: 'cant_check',
      reason: "this site doesn't allow automated checks",
      tierUsed: null,
      conflicts: [],
    });
  });

  it('rule 3: tier 2 unavailable, no tier 1 → Stale', () => {
    expect(decide([FEED_NONE, LD_OUT, HTTP_200], undefined, NOW)).toMatchObject({ verdict: 'stale', reason: 'sold out', tierUsed: 2 });
  });

  it('rule 4: tier 2 available, no tier 1 → Fresh', () => {
    expect(decide([LD_IN, HTTP_200], undefined, NOW)).toMatchObject({ verdict: 'fresh', reason: 'in stock', tierUsed: 2 });
  });

  it('rule 5: tier 2 conflicts with itself → Can\'t check (never Stale)', () => {
    expect(decide([LD_IN, LD_OUT, HTTP_200], undefined, NOW)).toMatchObject({
      verdict: 'cant_check',
      reason: 'structured data disagrees',
      tierUsed: null,
    });
  });

  it('rule 6: the first tier-3 gone → Checking, waiting for confirmation', () => {
    expect(decide([FEED_NONE, HTTP_404], undefined, NOW)).toEqual({
      verdict: 'checking',
      reason: 'page gone',
      tierUsed: 3,
      conflicts: [],
      needsConfirmation: NOW,
    });
  });

  it('rule 6: tier-3 moved confirmed 10 minutes later → Stale, page moved', () => {
    const first = previous({ verdict: 'checking', reason: 'page moved', tierUsed: 3, needsConfirmation: NOW }, NOW);
    expect(decide([HTTP_MOVED], first, at(10))).toMatchObject({ verdict: 'stale', reason: 'page moved', tierUsed: 3 });
  });

  it('rule 7: HTTP 200 with no tier 1 or 2 evidence → Fresh (page loads)', () => {
    expect(decide([FEED_NONE, HTTP_200], undefined, NOW)).toMatchObject({ verdict: 'fresh', reason: 'page loads', tierUsed: 3 });
  });

  it('rule 7: a tier-4 hint alone never moves a page-loads verdict', () => {
    expect(decide([HTTP_200, HINT_OOS], undefined, NOW)).toMatchObject({ verdict: 'fresh', reason: 'page loads' });
  });

  it('rule 8: blocked → Can\'t check with the detail', () => {
    expect(decide([HTTP_BLOCKED], undefined, NOW)).toMatchObject({ verdict: 'cant_check', reason: 'blocked', tierUsed: null });
  });

  it('rule 8: tier 4 alone → Can\'t check', () => {
    expect(decide([HINT_OOS], undefined, NOW)).toMatchObject({ verdict: 'cant_check' });
  });

  it('rule 8: no evidence → Can\'t check, no readable data', () => {
    expect(decide([], undefined, NOW)).toMatchObject({ verdict: 'cant_check', reason: 'no readable data' });
  });

  it('informational event status → Fresh with the notice, never Stale', () => {
    const postponed = ev({ tier: 2, source: 'jsonld', says: 'available', notice: 'event postponed', detail: 'event postponed' });
    expect(decide([postponed, HTTP_200], undefined, NOW)).toMatchObject({ verdict: 'fresh', notice: 'event postponed' });
  });
});

describe('§8.5 edge cases', () => {
  it('§8.5-1 ProductGroup with mixed variants → Fresh', () => {
    // The parser collapses a ProductGroup to one item: available if any variant is.
    expect(decide([FEED_NONE, LD_IN, HTTP_200], undefined, NOW)).toMatchObject({ verdict: 'fresh', tierUsed: 2 });
  });

  it('§8.5-2 a URL naming a sold-out variant of an in-stock product → Stale', () => {
    expect(decide([FEED_SOLD_OUT], undefined, NOW)).toMatchObject({ verdict: 'stale', reason: 'sold out' });
  });

  it('§8.5-3 a shortener to a sold-out product → Stale, with the chain in the evidence', () => {
    const chain = ev({ tier: 3, source: 'shortener', says: 'none', detail: 'https://bit.ly/x → https://s.test/products/tee' });
    expect(decide([chain, FEED_SOLD_OUT], undefined, NOW)).toMatchObject({ verdict: 'stale', reason: 'sold out', tierUsed: 1 });
  });

  it('§8.5-4 a collection page → Fresh (page loads)', () => {
    expect(decide([HTTP_200], undefined, NOW)).toMatchObject({ verdict: 'fresh', reason: 'page loads' });
  });

  it('§8.5-5 a product redirected to a renamed product with the same data → Fresh', () => {
    expect(decide([FEED_IN_STOCK], undefined, NOW)).toMatchObject({ verdict: 'fresh', tierUsed: 1 });
  });

  it('§8.5-6 locale redirect: the feed answer on the locale path decides (path kept: gather.test.ts)', () => {
    expect(decide([FEED_IN_STOCK, HTTP_200], undefined, NOW)).toMatchObject({ verdict: 'fresh', tierUsed: 1 });
  });

  it('§8.5-7 .js 404 (custom storefront) falls through to tier 2', () => {
    expect(decide([FEED_NONE, LD_OUT], undefined, NOW)).toMatchObject({ verdict: 'stale', tierUsed: 2 });
  });

  it('§8.5-8 a CDN page says OutOfStock while the feed says available → Fresh, conflict logged', () => {
    const verdict = decide([FEED_IN_STOCK, LD_OUT], undefined, NOW);
    expect(verdict).toMatchObject({ verdict: 'fresh', tierUsed: 1 });
    expect(verdict.conflicts).toHaveLength(1);
  });

  it('§8.5-9 an event whose date has passed → Fresh with the notice "event date passed"', () => {
    const passed = ev({ tier: 2, source: 'jsonld', says: 'available', notice: 'event date passed', detail: 'event date passed' });
    expect(decide([passed], undefined, NOW)).toMatchObject({ verdict: 'fresh', notice: 'event date passed' });
  });

  it('§8.5-12 verdict timestamps stay UTC', () => {
    expect(decide([HTTP_404], undefined, NOW).needsConfirmation!.toISOString()).toMatch(/Z$/);
  });
});

describe('P2-12 tier-3 confirmation', () => {
  it('first 404 → Checking; a second after 9 minutes → still Checking; after 10 → Stale, page gone', () => {
    const first = decide([HTTP_404], undefined, NOW);
    expect(first).toMatchObject({ verdict: 'checking', needsConfirmation: NOW });

    const second = decide([HTTP_404], { ...first, decidedAt: NOW }, at(9));
    expect(second).toMatchObject({ verdict: 'checking', needsConfirmation: NOW });

    expect(decide([HTTP_404], { ...second, decidedAt: at(9) }, at(10))).toMatchObject({ verdict: 'stale', reason: 'page gone' });
  });

  it('a confirmed tier-3 Stale stays Stale on the next 404, without a new wait', () => {
    const confirmed = previous({ verdict: 'stale', reason: 'page gone', tierUsed: 3 }, at(10));
    expect(decide([HTTP_404], confirmed, at(25))).toMatchObject({ verdict: 'stale', reason: 'page gone', tierUsed: 3 });
  });

  it('a tier-3 sighting after a Fresh verdict starts a new wait', () => {
    expect(decide([HTTP_404], previous({ verdict: 'fresh' }, NOW), at(30))).toMatchObject({ verdict: 'checking', needsConfirmation: at(30) });
  });
});

describe('postVerdict: Stale > Can\'t check > Checking > Fresh', () => {
  it.each<[(VerdictValue | undefined)[], ReturnType<typeof postVerdict>]>([
    [[], 'no_link'],
    [['fresh', 'stale', 'cant_check'], 'stale'],
    [['fresh', undefined], 'unchecked'],
    [['checking', 'cant_check'], 'cant_check'],
    [['fresh', 'checking'], 'checking'],
    [['fresh', 'fresh'], 'fresh'],
  ])('%j → %s', (links, expected) => {
    expect(postVerdict(links)).toBe(expected);
  });
});

describe('headsUpDue (rule 8)', () => {
  it.each<[VerdictValue | undefined, VerdictValue, number, boolean]>([
    ['cant_check', 'cant_check', 119, true],
    ['cant_check', 'cant_check', 121, false],
    ['cant_check', 'cant_check', 120, true],
    ['cant_check', 'cant_check', 0, false],
    ['cant_check', 'cant_check', -1, false],
    ['fresh', 'cant_check', 60, false],
    [undefined, 'cant_check', 60, false],
  ])('previous %s, now %s, due in %i min → %s', (prev, current, dueIn, expected) => {
    expect(headsUpDue(prev, current, at(dueIn), NOW)).toBe(expected);
  });
});
