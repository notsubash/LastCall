# ADR-0004: Deterministic, tiered verdicts

**Status:** Accepted, 2026-10-28 · **Spec:** §7, §8, FR-D1, FR-E1, L2, §13.4

## Context
A false Stale that holds a good post is the most damaging failure (L2). The probe showed that sources disagree: one store's meta tags said out of stock while its feed said in stock, and a ProductGroup listed both InStock and OutOfStock variants.

## Decision
- **Checkers return evidence only:** `{tier, source, says, detail, rawExcerpt, fetchedAt}`. They never produce verdicts.
- **Tiers rank trust:**
  1. Platform feed (Shopify `.js`, ATS APIs, YouTube oEmbed, Woo Store API).
  2. schema.org JSON-LD.
  3. HTTP status or redirect.
  4. Page hints, which confirm only.
- The **verdict engine** applies spec §8.2 rules 1–8 in order, first match wins. It's a pure function. No AI, no scores, no weights.
- A tier-3 Stale needs a second sighting ≥ 10 minutes later. Tier 4 never moves a verdict.
- An unknown schema value maps to `none` with the raw value recorded. Never guess.
- **Gate:** auto-hold is available only while the accuracy harness shows 100% Stale precision.

## Consequences
- Every verdict can be explained in the evidence drawer and in emails.
- Coverage is lower on sites with no readable data. Those links show "Page loads; stock not readable" or Can't check, never a guess (L3).
- Open decision D2: whether known-blocking marketplaces (Amazon, Etsy, Kickstarter) are forced to Can't check by a host list, since Amazon answers 200 with no data, which rule 7 would call "Fresh (page loads)". Spec §3 says they show as Can't check.
