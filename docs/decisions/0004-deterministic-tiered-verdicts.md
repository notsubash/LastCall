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

## Amendments
- **2026-10-28, decision D2 (revised the same day):** coverage comes first. Every heavily linked platform gets the strongest legitimate signal it offers (official API with a free key, public JSON, oEmbed, JSON-LD), as listed in the link-coverage review ([docs/research/link-coverage.md](../research/link-coverage.md)). Only hosts with no legitimate signal go on a config **walled-host list**, which yields **Can't check** ("this site doesn't allow automated checks") before rule 7, so a bot wall's 200 never becomes "Fresh (page loads)". Spec §8.2 rule 7 is amended to match.
- **2026-10-28:** restore strength is refined in [ADR-0006](0006-restore-strength-matches-hold.md).
- **2026-10-30, phase 2 (implementation and the safety and code reviews):** refinements that each remove a false-Stale path. None adds a way to reach Stale.
  - Evidence gains two optional fields: `reason` (the Stale reason) and `notice` (informational, never holds). FR-D1 is amended.
  - Rules 3 and 4 need tier 2 to agree with itself, so a mixed tier 2 reaches rule 5 (Can't check) instead of Stale.
  - "Moved" (rule 6) means a product or job URL landing on a non-item page, or a soft-404 flag. Sign-in redirects are `none`. Other root or shorter-path redirects are not moves. 4xx and 5xx pages are read for their status only. A confirmed tier-3 Stale stays Stale.
  - JSON-LD: with several products on a page, only the page's own is read. A cancelled event stays cancelled after its date (`endDate` preferred). A bare-date or zone-less `validThrough` is read in UTC+14.
  - Bot walls also cover Incapsula, AWS WAF and Sucuri. Generic markers (Cloudflare's `challenge-platform` script, reCAPTCHA forms) appear on ordinary pages, so they aren't used.
- **2026-10-31, phase 3 (user decision):** §8.3 reads as "the first Stale from tier 1 or 2 on the latest check acts, whenever the post is due". The 20-minute sentence stresses that pre-flight never waits for a later check; it doesn't add a second check for later posts. Reasons: D3's judge path must show Held within seconds of a sold-out toggle, and the 100% harness precision gate is what guards against a false hold. Tier 3 still needs rule 6's 10-minute confirmation. Spec §8.3 is amended.
