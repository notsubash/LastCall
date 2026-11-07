# ADR-0006: Restore evidence must be as strong as the evidence that caused the hold

**Status:** Accepted, 2026-10-28 · **Spec:** §8.4 (amended), FR-F3 · **Amends:** ADR-0004

## Context
Spec §8.4 restored a held post only when every link was Fresh **from tier 1 or 2** on two consecutive checks ≥ 5 minutes apart. A post held for **page gone** or **page moved** (tier 3, a confirmed 404 or redirect) on a page with no structured data could then never restore automatically, even after the page came back, because that page can never produce tier 1 or 2 evidence.

## Decision
A held post restores automatically when **every** non-ignored link has, on **two consecutive checks at least 5 minutes apart**, Fresh evidence from a tier **at least as strong as the tier that caused the hold**:

| Hold reason (tier that caused it) | Restores on |
|---|---|
| sold out, job closed, event cancelled, event sold out, video removed (tier 1 or 2) | Fresh from tier 1 or 2 only. "Page loads" never restores these, because a page can load while still sold out |
| page gone, page moved, or job closed on a tier-3 sighting (tier 3) | Fresh from any tier 1–3, including "Fresh (page loads)" with HTTP 200 and no redirect away |
| frozen | Never automatically: only Unfreeze or a manual restore |

A manual restore is always allowed (§8.4 unchanged).

## Consequences
- `restoreEligible(history, hold, now)` takes the hold's causing tier, not just its reason.
- The `holds` table stores `causing_tier`.
- New table tests: a page-gone hold with two 200s 5 minutes apart → eligible; with two 200s 4 minutes apart → not eligible; a sold-out hold with two "page loads" → not eligible.
