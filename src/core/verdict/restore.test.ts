import { describe, expect, it } from 'vitest';
import type { Verdict } from './decide';
import { restoreEligible } from './restore';

const T0 = new Date('2026-10-30T12:00:00Z');
const MINUTE = 60_000;
const at = (minutes: number) => new Date(T0.getTime() + minutes * MINUTE);

/** Newest first, as the history is passed. */
const fresh = (tierUsed: Verdict['tierUsed'], minutes: number) => ({
  verdict: 'fresh' as const,
  reason: tierUsed === 3 ? 'page loads' : 'in stock',
  tierUsed,
  conflicts: [],
  decidedAt: at(minutes),
});
const soldOutHold = { causingTier: 1 as const, frozen: false };
const pageGoneHold = { causingTier: 3 as const, frozen: false };

describe('restoreEligible (spec §8.4, ADR-0006)', () => {
  it('two Fresh checks 4 minutes apart → not eligible', () => {
    expect(restoreEligible([[fresh(1, 4), fresh(1, 0)]], soldOutHold)).toBe(false);
  });

  it('two Fresh checks 5 minutes apart → eligible', () => {
    expect(restoreEligible([[fresh(1, 5), fresh(1, 0)]], soldOutHold)).toBe(true);
  });

  it('tier-2 Fresh restores a tier-1 hold', () => {
    expect(restoreEligible([[fresh(2, 5), fresh(2, 0)]], soldOutHold)).toBe(true);
  });

  it('tier-3-only Fresh (page loads) on a sold-out hold → not eligible', () => {
    expect(restoreEligible([[fresh(3, 10), fresh(3, 0)]], soldOutHold)).toBe(false);
  });

  it.each([
    { tiers: [3, 3], eligible: false, why: 'page loads alone: a script-built shop page still sold out loads fine' },
    { tiers: [2, 3], eligible: false, why: 'one of the two checks only saw the page load' },
    { tiers: [2, 2], eligible: true, why: 'structured data says in stock twice' },
    { tiers: [1, 2], eligible: true, why: 'a stronger tier counts' },
  ] as const)('a hold caused by structured data (tier 2), Fresh from tiers $tiers → $eligible: $why', ({ tiers, eligible }) => {
    const structuredDataHold = { causingTier: 2 as const, frozen: false };
    expect(restoreEligible([[fresh(tiers[0], 5), fresh(tiers[1], 0)]], structuredDataHold)).toBe(eligible);
  });

  it('two 200s at least 5 minutes apart on a page-gone hold → eligible', () => {
    expect(restoreEligible([[fresh(3, 5), fresh(3, 0)]], pageGoneHold)).toBe(true);
  });

  it('a job closed on a tier-3 sighting restores on page loads, as its causing tier allows (decision 5.4)', () => {
    const histories = [[fresh(3, 5), fresh(3, 0)]];
    expect(restoreEligible(histories, { causingTier: 3, frozen: false })).toBe(true);
  });

  it('a frozen hold is never eligible', () => {
    expect(restoreEligible([[fresh(1, 10), fresh(1, 0)]], { causingTier: 1, frozen: true })).toBe(false);
  });

  it('every link must qualify: one Fresh link and one Stale link → not eligible', () => {
    const stale = { verdict: 'stale' as const, reason: 'sold out', tierUsed: 1 as const, conflicts: [], decidedAt: at(5) };
    expect(restoreEligible([[fresh(1, 5), fresh(1, 0)], [stale, fresh(1, 0)]], soldOutHold)).toBe(false);
  });

  it('a single Fresh check → not eligible', () => {
    expect(restoreEligible([[fresh(1, 0)]], soldOutHold)).toBe(false);
  });

  it('Fresh, then Checking → not eligible (only the newest two count)', () => {
    const checking = { verdict: 'checking' as const, reason: 'page gone', tierUsed: 3 as const, conflicts: [], decidedAt: at(10) };
    expect(restoreEligible([[checking, fresh(1, 5), fresh(1, 0)]], soldOutHold)).toBe(false);
  });

  it('no links → not eligible', () => {
    expect(restoreEligible([], soldOutHold)).toBe(false);
  });
});
