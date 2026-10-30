import type { Verdict } from './decide';

const MIN_GAP_MS = 5 * 60_000;

/**
 * Spec §8.4 and ADR-0006: every link Fresh on its two newest checks, at least 5 minutes apart, from a tier at
 * least as strong as the one that caused the hold. Tier 3 "page loads" restores only a tier-3 hold. Frozen holds
 * never restore on their own. `linkHistories` holds one history per non-ignored link, newest first.
 */
export function restoreEligible(
  linkHistories: (Verdict & { decidedAt: Date })[][],
  hold: { causingTier: 1 | 2 | 3; frozen: boolean },
): boolean {
  if (hold.frozen || linkHistories.length === 0) return false;
  const weakestAllowed = hold.causingTier <= 2 ? 2 : 3;
  return linkHistories.every(([newest, before]) => {
    if (!newest || !before) return false;
    const strongEnough = [newest, before].every((v) => v.verdict === 'fresh' && v.tierUsed !== null && v.tierUsed <= weakestAllowed);
    return strongEnough && newest.decidedAt.getTime() - before.decidedAt.getTime() >= MIN_GAP_MS;
  });
}
