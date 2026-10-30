import type { VerdictValue } from '../src/core/verdict/decide';
import type { CorpusRow } from './corpus';

export type HarnessResult = { row: CorpusRow; verdict: VerdictValue; ms: number };
export type Summary = {
  n: number;
  /** Of the links called Stale, the share that truly were. The gate is 1 (spec §13.4). Null when none were. */
  stalePrecision: number | null;
  staleRecall: number | null;
  falseStale: string[];
  cantCheckShareByHost: Record<string, number>;
  p50Ms: number;
  p95Ms: number;
};

export function summarize(results: HarnessResult[]): Summary {
  const predicted = results.filter((r) => r.verdict === 'stale');
  const truthStale = results.filter((r) => r.row.truth === 'stale');
  const truePositives = predicted.filter((r) => r.row.truth === 'stale').length;

  const byHost = new Map<string, { total: number; cantCheck: number }>();
  for (const r of results) {
    const host = new URL(r.row.url).hostname;
    const entry = byHost.get(host) ?? { total: 0, cantCheck: 0 };
    entry.total += 1;
    if (r.verdict === 'cant_check') entry.cantCheck += 1;
    byHost.set(host, entry);
  }

  const ms = results.map((r) => r.ms).sort((a, b) => a - b);
  return {
    n: results.length,
    stalePrecision: predicted.length === 0 ? null : truePositives / predicted.length,
    staleRecall: truthStale.length === 0 ? null : truePositives / truthStale.length,
    falseStale: predicted.filter((r) => r.row.truth !== 'stale').map((r) => r.row.url),
    cantCheckShareByHost: Object.fromEntries([...byHost].map(([host, e]) => [host, e.cantCheck / e.total])),
    p50Ms: percentile(ms, 0.5),
    p95Ms: percentile(ms, 0.95),
  };
}

/** Nearest-rank percentile of sorted values; 0 for none. */
function percentile(sorted: number[], p: number): number {
  return sorted.length === 0 ? 0 : sorted[Math.ceil(p * sorted.length) - 1]!;
}
