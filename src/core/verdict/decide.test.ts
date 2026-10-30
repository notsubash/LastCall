import { describe, expect, it } from 'vitest';
import type { Evidence } from '../evidence';
import { decide, postVerdict, type VerdictValue } from './decide';

const NOW = new Date('2026-10-30T08:00:00Z');

function evidence(partial: Partial<Evidence> & Pick<Evidence, 'says'>): Evidence {
  return {
    tier: 1,
    source: 'shopify-feed',
    detail: '',
    rawExcerpt: '',
    fetchedAt: NOW,
    ...partial,
  };
}

const SOLD_OUT = evidence({ says: 'unavailable', reason: 'sold out', detail: 'sold out' });
const PAGE_GONE = evidence({ says: 'gone', reason: 'page gone', detail: 'HTTP 404' });
const IN_STOCK = evidence({ says: 'available', detail: 'in stock' });
const NO_FEED = evidence({ says: 'none', detail: 'no feed' });
const WALLED = evidence({ tier: 4, source: 'walled-host', says: 'none', detail: 'walled host' });

describe('decide (v0)', () => {
  it.each([
    [
      'rule 1: a tier-1 unavailable is stale, with its reason',
      [SOLD_OUT],
      { verdict: 'stale', reason: 'sold out', tierUsed: 1 },
    ],
    ['rule 1: a tier-1 gone is stale, with its reason', [PAGE_GONE], { verdict: 'stale', reason: 'page gone', tierUsed: 1 }],
    ['rule 2: a tier-1 available is fresh', [IN_STOCK], { verdict: 'fresh', reason: 'in stock', tierUsed: 1 }],
    [
      'walled: a walled host is cant_check, with its fixed reason',
      [WALLED],
      { verdict: 'cant_check', reason: "this site doesn't allow automated checks", tierUsed: null },
    ],
    [
      'rule 8: a tier-1 none is cant_check, with its detail',
      [NO_FEED],
      { verdict: 'cant_check', reason: 'no feed', tierUsed: null },
    ],
    [
      'rule 8: the first evidence detail is the reason',
      [NO_FEED, evidence({ says: 'none', detail: 'HTTP 503' })],
      { verdict: 'cant_check', reason: 'no feed', tierUsed: null },
    ],
    [
      'rule 8: no evidence at all is cant_check, "no readable data"',
      [],
      { verdict: 'cant_check', reason: 'no readable data', tierUsed: null },
    ],
  ])('%s', (_label, input, expected) => {
    expect(decide(input, undefined, NOW)).toEqual(expected);
  });

  it('applies rule 1 before rule 2: a tier-1 unavailable beats a tier-1 available from another source', () => {
    const other = evidence({ source: 'other-feed', says: 'available', detail: 'in stock' });
    expect(decide([other, SOLD_OUT], undefined, NOW)).toEqual({ verdict: 'stale', reason: 'sold out', tierUsed: 1 });
  });

  it('applies rule 1 before the walled rule: a stale page on a walled host is still stale', () => {
    expect(decide([WALLED, SOLD_OUT], undefined, NOW)).toEqual({ verdict: 'stale', reason: 'sold out', tierUsed: 1 });
  });

  it('applies rule 2 before the walled rule: a tier-1 available beats a walled host', () => {
    expect(decide([WALLED, IN_STOCK], undefined, NOW)).toEqual({ verdict: 'fresh', reason: 'in stock', tierUsed: 1 });
  });

  it('ignores a tier-4 unavailable: only tier 1 can make a post stale in v0', () => {
    const hint = evidence({ tier: 4, source: 'page-hint', says: 'unavailable', reason: 'sold out', detail: 'sold out' });
    expect(decide([hint], undefined, NOW)).toEqual({ verdict: 'cant_check', reason: 'sold out', tierUsed: null });
  });
});

describe('postVerdict', () => {
  it.each<[string, (VerdictValue | undefined)[], VerdictValue | 'unchecked' | 'no_link']>([
    ['no links is no_link', [], 'no_link'],
    ['all fresh is fresh', ['fresh', 'fresh'], 'fresh'],
    ['any cant_check (no stale) is cant_check', ['fresh', 'cant_check'], 'cant_check'],
    ['any stale is stale', ['stale', 'fresh'], 'stale'],
    ['stale beats cant_check', ['stale', 'cant_check'], 'stale'],
    ['stale beats unchecked', ['stale', undefined], 'stale'],
    ['an unchecked link is unchecked', [undefined], 'unchecked'],
    ['unchecked beats fresh', ['fresh', undefined], 'unchecked'],
    ['unchecked beats cant_check', ['cant_check', undefined], 'unchecked'],
  ])('%s', (_label, links, expected) => {
    expect(postVerdict(links)).toBe(expected);
  });
});
