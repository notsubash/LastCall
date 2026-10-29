---
name: new-checker
description: Use when adding, changing or debugging a Lastcall link checker or parser (Shopify feed, schema.org JSON-LD, HTTP status, YouTube oEmbed, Greenhouse/Lever/Ashby, WooCommerce, page hints, media reachability), when adding a site to the accuracy harness, or when a checker produced a wrong verdict.
---

# Adding or changing a checker

Checkers find **evidence**. They never decide verdicts (ADR-0004). Spec: §7 (sources and value mapping), §8 (verdict rules), FR-D1 to FR-D3.

## The contract

```ts
type Evidence = {
  tier: 1 | 2 | 3 | 4;
  source: string;            // 'shopify-feed' | 'jsonld' | 'http' | 'youtube-oembed' | 'greenhouse' | …
  says: 'available' | 'unavailable' | 'gone' | 'moved' | 'none';
  detail: string;            // human-readable, shown in the evidence drawer and emails ("all 7 variants sold out")
  rawExcerpt: string;        // ≤ 500 chars of the source that justifies `says`
  fetchedAt: string;         // ISO UTC
  reason?: 'sold out' | 'job closed' | 'event cancelled' | 'event sold out' | 'page gone' | 'page moved' | 'video removed';
  notice?: 'event postponed' | 'event rescheduled' | 'event moved online' | 'event date passed';
};
```

- Split every checker in two: a **pure parser** in `core/parse/` (body → Evidence) and a thin adapter in `checkers/` (fetcher → parser).
- Fetch only through the **polite fetcher**. Never set cookies or auth. Never retry a block with another User-Agent.
- When unsure, `says: 'none'` with the reason in `detail`. A 404 on a platform feed means "no feed here" (`none`, fall through), not `gone`. Only tier 3 reports `gone`.
- **Blocked** (challenge page, 403 or 401 on HTML, captcha markers) → `says: 'none', detail: 'blocked'`.

## Value mapping (exact; copy, don't paraphrase)
- Strip the `https://schema.org/` or `http://schema.org/` prefix.
- Available: `InStock, LimitedAvailability, OnlineOnly, InStoreOnly, PreOrder, PreSale, BackOrder`.
- Unavailable: `OutOfStock, SoldOut, Discontinued`.
- Events: `EventCancelled` → unavailable (event cancelled); offers `SoldOut` → unavailable (event sold out); `EventPostponed, EventRescheduled, EventMovedOnline` → notice only.
- Jobs: `validThrough < now` → unavailable (job closed).
- Product groups and variants: available if **any** offer is available, unless the URL names a variant.
- Anything else → `none`, with the raw value in `detail`.

## Steps (TDD)
0. **Look the platform up** in `docs/research/link-coverage.md`: its chosen signal, tier, phase and known traps. A platform that isn't there gets a row added before any code (with a source for every claim). An official API that needs a key reads it from config (env var), never from the repo.
1. **Collect real responses first:** in-stock or open, sold-out or closed, deleted, blocked, and one odd case. Save them under `test/fixtures/checkers/<source>/` (strip personal data). The `plans/probe/` results are a starting point.
2. Write failing **contract tests**: fixture → expected `Evidence`.
3. Implement the parser, then the adapter.
4. Add the source's URL shapes to the **routing** table tests (P2-13).
5. Add ≥ 5 URLs with known truth to the **accuracy harness** corpus. Run the harness: **Stale precision must stay 100%**. A false Stale is a bug. Add its response as a fixture and a failing test before fixing.
6. Run the `safety-reviewer` agent if the change touches `says: 'unavailable' | 'gone'` paths.

## Never
- Return or compute a verdict in a checker.
- Act on tier-4 page hints.
- Spoof a browser, rotate IPs, solve challenges, or log in.
