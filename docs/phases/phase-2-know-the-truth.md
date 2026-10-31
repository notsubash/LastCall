# Phase 2: Know the truth

**Dates:** Nov 3–5 · **Gate:** G2, Nov 5 noon (audited) · **Spec:** §6 D, E; §7; §8; §13.3, §13.4; §16.1
**Outcome:** the phase 1 tracer is widened. Every link gets a deterministic verdict backed by evidence the user can inspect. The accuracy harness proves Stale precision is 100% on 100+ real URLs, which unlocks auto-hold.

## Entry criteria
- G1 passed: real posts are synced with normalised links, and the tracer hold/restore worked on a real post (P1-14).
- Implementation plan written for this phase.

## Requirements in scope
FR-C2 (shortener resolution, moved from phase 1), FR-C5 (full routing), FR-D1 to FR-D4, FR-E1, FR-E2, FR-H2, FR-H3 (next check time), FR-I1 (static pages only, no public toggles), the §7 value mapping, §8.1–8.5, §13.4 harness, §11 fetch etiquette and cost cap.

## Work

### W2.1 Polite fetcher (FR-D2, FR-D3). Extends phase 1's fetcher v0 behind the same interface
- User-Agent: `Lastcall/<version> (+https://<domain>/about-checker)`.
- Per-domain token bucket: 1 request per 5 seconds, shared by every user (an app-wide coordinator).
- Fetch limits: 10-second timeout; stream and stop at 2 MB; no cookies; no auth.
- Redirects: handled manually (at most 5 hops), recording the chain.
- 429 or 503 with `Retry-After`: back off that domain until then.
- Response cache keyed by URL for ≥ 5 minutes (shared across users: two posts or users with the same URL cost one fetch).
- **Challenge detection** (Cloudflare `cf-chl`, "Just a moment...", captcha markers, `px-captcha`, "Access Denied", 403 or 401 on HTML) → evidence `says: none, detail: "blocked"`. Never retried with another UA.
- Cost cap: at most 2,000 checks per user per day (spec §11 Cost). Hitting it logs one operator warning.

### W2.2 Checkers. Each returns `Evidence[]`, never a verdict
| Checker | Tier | Input | Output |
|---|---|---|---|
| `shopify-feed` | 1 | Built in phase 1. Add: locale prefix kept (`/en-gb/products/…`) | `available` (any variant) or that variant's `available` when `?variant=`; 404 → `none` (fall through, not `gone`) |
| `youtube-oembed` | 1 | `https://www.youtube.com/oembed?url=<url>&format=json` | 200 `available`; 404 or 400 `gone`; 401 or 403 → per the day-1 result (§14 #10). Until settled: `none` with detail "private or embedding disabled" |
| `jsonld` | 2 | Page HTML, every `application/ld+json` block, walking `@graph`, arrays, `ProductGroup.hasVariant`, `offers` (Offer or AggregateOffer) | Per §7 mapping. Variant-aware when the URL names a variant (match by `sku` or `@id` or URL `variant=`) |
| `http` | 3 | Final status and redirect chain | 404 or 410 → `gone`. A product or job URL redirected to a listing or home page (path depth drops, `/collections`, `/`, Greenhouse `?error=true`) → `moved`. 200 → `available` with detail "page loads" |
| `page-hints` | 4 | `product:availability`, `og:availability` meta; "sold out" or "out of stock" text | Logged as a conflict or confirmation only. **Never** moves a verdict |

Contract and value mapping are in the `new-checker` skill. The mapping is **exact**:
- Normalise `https://schema.org/X`, `http://schema.org/X` and bare `X`.
- Available: InStock, LimitedAvailability, OnlineOnly, InStoreOnly, PreOrder, PreSale, BackOrder.
- Unavailable: OutOfStock, SoldOut, Discontinued.
- Events: EventCancelled → unavailable (reason `event cancelled`); offer SoldOut → unavailable (`event sold out`); EventPostponed, EventRescheduled, EventMovedOnline → informational notice.
- Jobs: `validThrough < now` → unavailable (`job closed`).
- Any value not listed → `none` with the raw value in `detail` (never guess).

### W2.3 Verdict engine (FR-E1, FR-E2). Pure function, replacing phase 1's verdict v0 with the same signature
`decide(linkEvidence: Evidence[], previous: VerdictRecord | null, now: Date) → VerdictRecord`
- Rules 1–8 in order, first match wins, exactly as spec §8.2.
- Returns `{verdict, reason, tierUsed, conflicts[], noticeKind?, needsConfirmation?, evidenceIds[]}`.
- Rule 6: the first tier-3 `gone` or `moved` sighting → `Checking` with `needsConfirmation` set. A second sighting ≥ 10 minutes later → `Stale`.
- Rule 8 heads-up: two consecutive Can't checks on a post due within 2 hours → one heads-up flag per post (the email is sent in phase 3).
- `postVerdict(linkVerdicts)` → the worst link: Stale > Can't check > Checking > Fresh.
- **Restore eligibility (§8.4, [ADR-0006](../decisions/0006-restore-strength-matches-hold.md))** is a separate pure function: `restoreEligible(history, hold, now)`. It needs every non-ignored link Fresh on two consecutive checks ≥ 5 minutes apart, from a tier at least as strong as the hold's causing tier. Tier 3 "page loads" never restores a tier-1/2 hold (sold out, job closed, …). It does restore a tier-3 hold (page gone or moved). Frozen holds never restore automatically.
- Event date passed (`startDate < now`) → Fresh with the notice "event date passed" (notify, never hold).
- Every verdict is stored with its evidence rows (FR-E2).

### W2.4 Check scheduler (FR-D4)
- Normal cadence: each indexed link re-checked every N minutes (start at 15, configurable), deduplicated by match key across posts and users.
- Pre-flight: posts due within 20 minutes are re-checked every 5 minutes, whatever the cadence.
- Checks cost **zero** Buffer requests. A test asserts the ledger is unchanged.

### W2.5 Static demo shop (FR-I1 shapes). Extends phase 1's single product
On `SHOP_HOST`, served by the same app. Its state comes from config (public toggles arrive in phase 4). Pages:
- Product in stock or sold out.
- Product with variants: one variant sold out, others in stock.
- Deleted product (404).
- Event on sale, sold out or cancelled.
- Job open or closed (plus an open-jobs JSON in Greenhouse-like shape).
- Flaky page (random 5xx or timeout).
- Collection page (no Offer).
- Product renamed (301 to a new handle with the same product data).

Each page emits schema.org JSON-LD. Product pages also answer a Shopify-shaped `/products/<handle>.js`. Images are served from the shop's own host (Buffer's media rules).

### W2.6 Accuracy harness (§13.4)
- Corpus builder: ~100 URLs with truth.
  - Shopify `products.json` from 10+ public stores (both sold-out and in-stock items).
  - ATS open-job IDs plus known-closed IDs.
  - Your own Eventbrite, YouTube and Gumroad items in known states.
  - Etsy, Kickstarter and Amazon (truth: Can't check, or page loads per decision D2).
- Runner: checkers plus verdict engine. Report Stale precision, Stale recall, Can't check share by host, and p50/p95 latency. Write `harness/report-<date>.json` and a short markdown summary.
- Saved responses go to fixtures. Every false Stale becomes a fixture and a failing test before it's fixed.
- Runs nightly (CI or a cron on the host) and on demand.

### W2.7 Evidence UI (FR-H2, FR-H3)
Timeline badges become real verdicts. The evidence drawer per post shows each link (display URL and resolved URL), each checker's evidence (tier, source, says, detail, excerpt, fetched-at) and conflicts. The summary bar adds the next check time.

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P2-01 | `Evidence` has exactly the FR-D1 fields. Checker modules can't import or return verdict types (enforced by type or lint boundary) | Type check plus a boundary test | |
| P2-02 | Value-mapping table test covers every enum in §7 in all three URL forms, plus an unknown value → `none` | Unit tests | |
| P2-03 | The verdict table covers rules 1–8, informational events, event date passed, and **all 12 §8.5 edge cases** by name (list below) | Unit tests | ✅ |
| P2-04 | Restore eligibility (ADR-0006): two Fresh checks 4 minutes apart → not eligible; 5+ minutes → eligible; tier-3-only Fresh on a sold-out hold → not eligible; two 200s ≥ 5 minutes apart on a page-gone hold → eligible; a frozen hold → never eligible | Unit tests with a fake clock | |
| P2-05 | Fetch etiquette: UA string matches; 1 per domain per 5 seconds (fake clock, 3 URLs on one domain → spaced ≥ 5s); 10-second timeout; 2 MB cap aborts the read; `Retry-After` honoured; cache hit within 5 minutes; no cookies sent; challenge page → `none` / "blocked" | Unit tests with a mock server | ✅ |
| P2-06 | Checker contract tests on saved real responses from `plans/probe/`: Shopify `.js` in and out, variant, custom-storefront 404 → fall through, ProductGroup mixed, Lever closed 404, Greenhouse `?error=true`, Eventbrite, Gumroad, Etsy 403, Amazon 200 without data, YouTube 200/400/404. *Amazon is walled (D2) and never fetched: its row is a routing test (Amazon → walled) plus an `http` parser test on a generic 200 with no data* | Contract tests | |
| P2-07 | Harness on ≥ 100 URLs: **Stale precision = 100%**. The report is committed. Recall and Can't-check share are reported (no threshold) | Harness report | ✅ |
| P2-08 | Pre-flight: a post due in 18 minutes is checked at t+0, +5, +10, +15. Checking makes zero ledger rows | Scheduler test with a fake clock | |
| P2-09 | Two posts (two users) with the same match key → one fetch, both get verdicts | Integration test | |
| P2-10 | The evidence drawer shows every link, every evidence row, conflicts and last check time. Keyboard reachable | Manual check plus an accessibility check | |
| P2-11 | Every demo-shop state yields its expected verdict through the real fetcher, checkers and engine (sold out → Stale tier 1; variant sold out → Stale only for the variant URL; deleted → Checking then Stale; flaky → Can't check; collection → Fresh (page loads); renamed → Fresh) | Integration test against the running demo shop | ✅ |
| P2-12 | Tier-3 confirmation: the first 404 → Checking; a second 404 after 9 minutes → still Checking; after 10+ minutes → Stale "page gone" | Unit test | |
| P2-13 | Checker routing (FR-C5): table tests map Shopify product paths (with locale prefixes), YouTube `watch`/`youtu.be`/`shorts`, Greenhouse/Lever/Ashby URL shapes and any other HTML URL to the right checker chain. Marketplace hosts follow decision D2 | Unit tests | |
| P2-14 | Cost cap: the 2,001st check for a user in a day is skipped, with one operator warning | Unit test with a fake clock | |
| P2-15 | Shortener resolution (FR-C2): bit.ly → Shopify product resolved through the polite fetcher, chain stored as evidence, cached 24 hours; a 6-hop loop → error and Can't check | Unit tests plus recorded redirect fixtures | |

### §8.5 edge cases (each a named test)
1. ProductGroup with mixed variants → Fresh.
2. URL naming a sold-out variant of an in-stock product → Stale.
3. A shortener resolving to a sold-out product → Stale (the evidence shows the chain).
4. A collection page → Fresh (page loads).
5. A product redirected to a renamed product with the same data → Fresh.
6. Locale redirect `/en-gb/products/…` → the feed is checked on the locale path.
7. `.js` returns 404 (custom storefront) → falls through to tier 2.
8. A CDN-cached page says OutOfStock while the feed says available → Fresh, conflict logged.
9. An event whose date has passed → Fresh with the notice "event date passed".
10. Two posts with the same URL → one check, both updated.
11. A held post edited in Buffer to remove the link → handled in phase 3 (FR-F7); here, its link set updates on sync.
12. DST between hold and restore → tested in phase 3 (slot calculator); here, verdict timestamps stay UTC.

## Out of scope
Batched Buffer writes, auto-hold, emails, public demo toggles, job-board and Woo checkers (phase 5).

## Risks watched
L2 (false positives: the harness gate), L3 (coverage), L11 (watch the blocked share by host from the production host), L17.
