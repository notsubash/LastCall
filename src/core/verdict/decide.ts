import type { Evidence, Notice } from '../evidence';

export type VerdictValue = 'fresh' | 'stale' | 'cant_check' | 'checking';
export type Verdict = {
  verdict: VerdictValue;
  reason: string;
  tierUsed: 1 | 2 | 3 | null;
  /** `<source>: <detail>` for each lower-tier item that disagrees with the deciding one. */
  conflicts: string[];
  notice?: Notice;
  /** A tier-3 gone or moved first seen at this time, waiting for its second sighting (rule 6). */
  needsConfirmation?: Date;
};

const WALLED_SOURCE = 'walled-host';
const WALLED_REASON = "this site doesn't allow automated checks";
const CONFIRM_AFTER_MS = 10 * 60_000;
const HEADS_UP_WINDOW_MS = 2 * 3_600_000;

const isStale = (e: Evidence) => e.says === 'unavailable' || e.says === 'gone' || e.says === 'moved';
const reasonOf = (e: Evidence) => e.reason ?? e.detail;

/**
 * The link verdict: spec §8.2 rules 1–8 in order, first match wins. Tier 4 never decides. Rules 3 and 4 need
 * tier 2 to agree with itself; a disagreement is rule 5 (Can't check), never Stale.
 */
export function decide(evidence: Evidence[], previous: (Verdict & { decidedAt: Date }) | undefined, now: Date): Verdict {
  const tier = (n: number) => evidence.filter((e) => e.tier === n);
  /** Lower-tier items that contradict the decision. A tier-3 "page loads" never contradicts stock. */
  const conflicts = (fromTier: number, against: (e: Evidence) => boolean) =>
    evidence.filter((e) => e.tier > fromTier && against(e)).map((e) => `${e.source}: ${e.detail}`);
  const saysAvailable = (e: Evidence) => e.says === 'available' && e.tier !== 3;

  // Rules 1 and 2: the platform says.
  const platformStale = tier(1).find(isStale);
  if (platformStale) {
    return { verdict: 'stale', reason: reasonOf(platformStale), tierUsed: 1, conflicts: conflicts(1, saysAvailable) };
  }
  const platformAvailable = tier(1).find((e) => e.says === 'available');
  if (platformAvailable) {
    return { verdict: 'fresh', reason: platformAvailable.detail, tierUsed: 1, conflicts: conflicts(1, isStale) };
  }

  if (evidence.some((e) => e.source === WALLED_SOURCE)) {
    return { verdict: 'cant_check', reason: WALLED_REASON, tierUsed: null, conflicts: [] };
  }

  // Rules 3–5: structured data.
  const dataStale = tier(2).find(isStale);
  const dataAvailable = tier(2).find((e) => e.says === 'available');
  if (dataStale && dataAvailable) {
    return { verdict: 'cant_check', reason: 'structured data disagrees', tierUsed: null, conflicts: [] };
  }
  if (dataStale) return { verdict: 'stale', reason: reasonOf(dataStale), tierUsed: 2, conflicts: conflicts(2, saysAvailable) };
  if (dataAvailable) {
    const verdict: Verdict = { verdict: 'fresh', reason: dataAvailable.detail, tierUsed: 2, conflicts: conflicts(2, isStale) };
    if (dataAvailable.notice) verdict.notice = dataAvailable.notice;
    return verdict;
  }

  // Rule 6: HTTP gone or moved needs a second sighting at least 10 minutes after the first.
  const pageStale = tier(3).find(isStale);
  if (pageStale) {
    const reason = reasonOf(pageStale);
    if (previous?.verdict === 'stale' && previous.tierUsed === 3) return { verdict: 'stale', reason, tierUsed: 3, conflicts: [] };
    const since = previous?.verdict === 'checking' ? previous.needsConfirmation : undefined;
    if (since && now.getTime() - since.getTime() >= CONFIRM_AFTER_MS) return { verdict: 'stale', reason, tierUsed: 3, conflicts: [] };
    return { verdict: 'checking', reason, tierUsed: 3, conflicts: [], needsConfirmation: since ?? now };
  }

  // Rule 7: the page loads, stock not readable.
  if (tier(3).some((e) => e.says === 'available')) {
    return { verdict: 'fresh', reason: 'page loads', tierUsed: 3, conflicts: conflicts(3, isStale) };
  }

  // Rule 8.
  const none = evidence.find((e) => e.tier < 4 && e.says === 'none');
  return { verdict: 'cant_check', reason: none?.detail ?? 'no readable data', tierUsed: null, conflicts: [] };
}

/** A post's verdict from its links' verdicts. `undefined` means the link has no check yet. */
export function postVerdict(links: (VerdictValue | undefined)[]): VerdictValue | 'unchecked' | 'no_link' {
  if (links.length === 0) return 'no_link';
  if (links.includes('stale')) return 'stale';
  if (links.includes(undefined)) return 'unchecked';
  if (links.includes('cant_check')) return 'cant_check';
  if (links.includes('checking')) return 'checking';
  return 'fresh';
}

/** Rule 8 heads-up: a second Can't check in a row on a post due within 2 hours. */
export function headsUpDue(previous: VerdictValue | undefined, current: VerdictValue, dueAt: Date, now: Date): boolean {
  const dueIn = dueAt.getTime() - now.getTime();
  return previous === 'cant_check' && current === 'cant_check' && dueIn > 0 && dueIn <= HEADS_UP_WINDOW_MS;
}
