import type { Evidence } from '../evidence';

export type VerdictValue = 'fresh' | 'stale' | 'cant_check';
export type Verdict = { verdict: VerdictValue; reason: string; tierUsed: number | null };

const WALLED_SOURCE = 'walled-host';
const WALLED_REASON = "this site doesn't allow automated checks";

/**
 * The link verdict, from spec §8 rules in order (v0: rules 1, 2, walled and 8). First match wins.
 * `previous` and `now` are unused in v0; phase 2 keeps the signature.
 */
export function decide(evidence: Evidence[], previous: Verdict | undefined, now: Date): Verdict {
  const gone = evidence.find((e) => e.tier === 1 && (e.says === 'unavailable' || e.says === 'gone'));
  if (gone) return { verdict: 'stale', reason: gone.reason ?? gone.detail, tierUsed: 1 };

  if (evidence.some((e) => e.tier === 1 && e.says === 'available')) {
    return { verdict: 'fresh', reason: 'in stock', tierUsed: 1 };
  }

  if (evidence.some((e) => e.source === WALLED_SOURCE)) {
    return { verdict: 'cant_check', reason: WALLED_REASON, tierUsed: null };
  }

  return { verdict: 'cant_check', reason: evidence[0]?.detail ?? 'no readable data', tierUsed: null };
}

/** A post's verdict from its links' verdicts. `undefined` means the link has no check yet. */
export function postVerdict(links: (VerdictValue | undefined)[]): VerdictValue | 'unchecked' | 'no_link' {
  if (links.length === 0) return 'no_link';
  if (links.includes('stale')) return 'stale';
  if (links.includes(undefined)) return 'unchecked';
  if (links.includes('cant_check')) return 'cant_check';
  return 'fresh';
}
