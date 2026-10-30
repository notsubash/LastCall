import { describe, expect, it } from 'vitest';
import type { CorpusRow } from './corpus';
import { summarize } from './metrics';

const row = (url: string, truth: CorpusRow['truth']): CorpusRow => ({ url, truth, source: 'test' });

describe('summarize', () => {
  it('Stale precision, recall, false Stales, Can\'t check share by host and latency percentiles', () => {
    const results = [
      { row: row('https://a.test/1', 'stale'), verdict: 'stale' as const, ms: 100 },
      { row: row('https://a.test/2', 'stale'), verdict: 'stale' as const, ms: 200 },
      { row: row('https://a.test/3', 'stale'), verdict: 'stale' as const, ms: 300 },
      { row: row('https://b.test/4', 'fresh'), verdict: 'stale' as const, ms: 400 },
      { row: row('https://c.test/5', 'stale'), verdict: 'cant_check' as const, ms: 500 },
      { row: row('https://c.test/6', 'cant_check'), verdict: 'cant_check' as const, ms: 600 },
      { row: row('https://b.test/7', 'fresh'), verdict: 'fresh' as const, ms: 700 },
    ];
    expect(summarize(results)).toEqual({
      n: 7,
      stalePrecision: 0.75,
      staleRecall: 0.75,
      falseStale: ['https://b.test/4'],
      cantCheckShareByHost: { 'a.test': 0, 'b.test': 0, 'c.test': 1 },
      p50Ms: 400,
      p95Ms: 700,
    });
  });

  it('no Stale predicted → precision null; no Stale truth → recall null', () => {
    const summary = summarize([{ row: row('https://a.test/1', 'fresh'), verdict: 'fresh', ms: 10 }]);
    expect(summary.stalePrecision).toBeNull();
    expect(summary.staleRecall).toBeNull();
  });
});
