# Phase 2 Implementation Plan: know the truth

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every link gets a deterministic verdict backed by evidence the user can inspect, and the accuracy harness proves Stale precision is 100% on 100+ real URLs.

**Architecture:** This widens phase 1's check chain without changing its shape: `route → gatherEvidence → decide → saveCheck`. New pure parsers in `core/parse/` (JSON-LD, HTTP tier, page hints, challenge, oEmbed). The fetcher v1 sits behind the same `(url) => Promise<FetchResult>` interface. `decide` v1 keeps its signature and adds rules 3–7, conflicts, notices and tier-3 confirmation. The check job moves from `src/checkers/check.ts` to `src/scheduler/checkJob.ts`, so `src/checkers/` holds only evidence adapters and the boundary test can forbid verdict imports there.

**Tech Stack:** Node 22, TypeScript (strict, ESM), Hono + JSX, better-sqlite3, Vitest, tsx. **No new dependencies.** HTML is scanned with regular expressions for `<script type="application/ld+json">` and `<meta>` only. There's no DOM parser.

**Spec:** [docs/phases/phase-2-know-the-truth.md](../phases/phase-2-know-the-truth.md) · [plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md) §6 C2, C5, D, E, H2, H3, I1; §7; §8; §11 (fetch etiquette, cost); §13.3, §13.4; §16.1 · [ADR-0004](../decisions/0004-deterministic-tiered-verdicts.md), [ADR-0006](../decisions/0006-restore-strength-matches-hold.md) · [link-coverage/commerce.md](../research/link-coverage/commerce.md), [link-coverage/events-jobs-funding.md](../research/link-coverage/events-jobs-funding.md) · `.claude/skills/new-checker/SKILL.md`

**Branch:** `phase-2-truth`. **Gate:** G2, Nov 5 noon (audited by `phase-gate-auditor`). Mandatory: P2-03, P2-05, P2-07, P2-11.

## Global Constraints

Verbatim from the `CLAUDE.md` non-negotiables that apply to this phase:

2. **Never act on Can't check.** Only a verdict of Stale on the latest check can trigger a hold.
7. **Secrets.** Never commit the client secret, tokens, third-party API keys or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the gateway (ledger and governor). Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.
9. **Polite fetching.** Identify Lastcall in the User-Agent with a contact URL. At most 1 request per domain per 5 seconds, 10-second timeout, 2 MB cap, obey `Retry-After`. Never log in, solve challenges or evade blocks. Blocked means Can't check, never Stale.
10. **Deterministic verdicts.** Verdicts follow spec §8 rules exactly, in order. No AI, no scoring. Checkers return evidence, and only the verdict engine decides.

What these rules mean in phase 2:
- **(2):** phase 2 adds no automatic action. The manual Hold still requires `stale` (phase 1 `hold()`). `checking` never enables Hold.
- **(8):** checks cost **0 Buffer requests**. Every check-path test asserts `buffer_requests` is unchanged (P2-08).
- **(9):** "domain" means the URL's `host`, as fetcher v0 did. Every hop of a redirect and every shortener resolution goes through the same spacing. A block (challenge, 401/403 on HTML) is `says: 'none', detail: 'blocked'` and is never retried with another UA.
- **(10):** a false Stale is the worst failure (L2). When the plan leaves a choice, take the one that yields `none` or Can't check.
- **Real network:** Tasks 2 and 16 fetch third-party sites politely (0 Buffer requests). Say the URL count before running. Automated tests never touch the network: they use saved fixtures and local Hono servers on `127.0.0.1:0`.
- **Lean rule (CLAUDE.md, ponytail):** only what a `P2-nn` criterion or W2.x item needs. A shortcut with a known limit gets `// shortcut: <the limit>, <when to upgrade>`.

## Decisions taken at phase start (2026-10-30)

| Topic | Decision |
|---|---|
| G1 | Self-checked: 508 tests green on `main` (6aed89a); tracer run passed on 2026-10-30. Dated notes added to the phase 1 file |
| YouTube 401/403 | `none`, detail "private or embedding disabled", until E6 runs (user, 2026-10-30) |
| Own harness items | The user creates one Eventbrite event, one unlisted YouTube video and one Gumroad product and moves them through their states (Task 16, manual) |
| Rules 3–5 reading | Rule 3 fires only when tier 2 says `unavailable` **and no tier-2 evidence says `available`**; rule 4 is the reverse. Mixed tier 2 falls to rule 5 (Can't check). The literal order would make rule 5 unreachable and turn a conflict into Stale, which breaks L2 |
| Microdata in tier 2 | Not in phase 2 (spec §7 is JSON-LD; no P2 criterion). WooCommerce and BigCommerce pages without JSON-LD give "page loads". Revisit with the Woo checker in phase 5 |
| Amazon fixture (P2-06 row) | Amazon is walled (D2: its terms bar robots), so it's never fetched. The row is covered by a routing test (Amazon → `walled`) plus an `http` parser test on a generic 200 page with no data. Etsy's 403 is captured once with the honest UA |
| ATS links | Greenhouse, Lever and Ashby route to the `page` chain (JSON-LD + HTTP). Their tier-1 API checkers are phase 5 |
| `restoreEligible` signature | `restoreEligible(linkHistories, hold)`: `now` is unused (eligibility depends only on check times), so it's dropped |
| Nightly harness (D12 refined) | A host crontab line runs `docker compose exec app npx tsx harness/run.ts` nightly. No in-process scheduler code (the phase spec allows "a cron on the host") |
| Demo shop images | Deferred to phase 4 with the sample post (FR-I2): no P2 criterion uses them |
| In-flight check map | Not needed: `tick` runs one at a time and `links` is keyed by match key. Operator "check now" may overlap a tick; the fetcher cache makes that one fetch |

## Review Focus

1. **A job page whose `validThrough` is a bare date** (`"2026-11-05"`) must stay Fresh for all of Nov 5, not go Stale at 00:00 UTC. → Task 3 test "date-only validThrough is valid through the end of that day".
2. **A product URL that redirects only to add a locale prefix, switch to https or add `www`** (`/products/tee` → `https://www.shop.com/en-gb/products/tee`) must not count as "moved". → Task 4 table rows.
3. **A product page whose JSON-LD also lists other products** (an `ItemList` or "related products" carousel, some OutOfStock) must not be read as the page's own stock. → Task 3 test "ItemList members are ignored".
4. **A page with one malformed JSON-LD block** (trailing comma, HTML comment, `&quot;` entities) next to a valid one must read the valid block and never throw. → Task 3 test.
5. **`Retry-After` sent as an HTTP date** rather than seconds must back the domain off until that date. → Task 6 test.

## File map

| File | Responsibility | Task |
|---|---|---|
| `src/core/evidence.ts` (modify), `migrations/003-evidence-notice.sql`, `src/checkers/boundary.test.ts`; `git mv src/checkers/check*.ts src/scheduler/checkJob*.ts` | Evidence contract, checker boundary | 1 |
| `test/fixtures/checkers/{jsonld,http,youtube,hints}/*.json` | Saved real responses | 2 |
| `src/core/parse/jsonld.ts` | `mapAvailability`, `parseJsonLd` | 3 |
| `src/core/parse/http.ts`, `src/core/parse/hints.ts`, `src/core/parse/challenge.ts` | Tier 3, tier 4, block detection | 4 |
| `src/core/parse/oembed.ts` | YouTube oEmbed | 5 |
| `src/fetcher/fetcher.ts` (modify) | Fetcher v1 | 6 |
| `src/core/verdict/decide.ts` (modify), `migrations/004-verdicts-v1.sql`, `src/db/checks.ts` (modify), `src/web/timeline.tsx` (Checking badge) | Engine v1, verdict storage | 7 |
| `src/core/verdict/restore.ts` | `restoreEligible` | 8 |
| `src/core/url/links.ts` (modify), `src/config.ts` (`SHORTENER_HOSTS`), `src/checkers/gather.ts`, `src/db/queue.ts` (re-route on upsert) | Routing and evidence chains | 9 |
| `migrations/005-link-resolution.sql`, `src/scheduler/checkJob.ts` (modify) | Shortener resolution | 10 |
| `src/scheduler/checkJob.ts` (modify), `src/config.ts` (`CHECK_EVERY_MINUTES`, `CHECKS_PER_USER_PER_DAY`) | Cadence, pre-flight, cost cap, heads-up flag | 11 |
| `src/demo/catalogue.ts`, `src/demo/shop.tsx` (modify) | Demo shop v1 | 12 |
| `src/demo/shop.e2e.test.ts` | Demo states end to end | 13 |
| `src/db/checks.ts` (`evidenceForPost`), `src/db/queue.ts`, `src/web/timeline.tsx` | Evidence drawer, next check time | 14 |
| `harness/corpus.ts`, `harness/run.ts`, `harness/metrics.ts`, `tsconfig.json` (include `harness`), `Dockerfile` (copy `harness`) | Accuracy harness | 15 |
| `harness/own-items.json`, `harness/corpus.json`, `harness/reports/report-<date>.{json,md}`, `README.md` (cron) | Harness run, report, nightly | 16 |

Tests sit beside their source as `*.test.ts(x)`.

---

### Task 1: Evidence contract and checker boundary

**Criteria:** P2-01.

**Files:** modify `src/core/evidence.ts`; create `migrations/003-evidence-notice.sql`, `src/checkers/boundary.test.ts`; move `src/checkers/check.ts` → `src/scheduler/checkJob.ts` and `check.test.ts` → `checkJob.test.ts` (`git mv`), then update imports in `src/server.ts` and `src/web/operator.tsx`.

**Interfaces:**
- Produces:
```ts
export type Says = 'available' | 'unavailable' | 'gone' | 'moved' | 'none';
export type Reason = 'sold out' | 'job closed' | 'event cancelled' | 'event sold out' | 'page gone' | 'page moved' | 'video removed';
export type Notice = 'event postponed' | 'event rescheduled' | 'event moved online' | 'event date passed';
export type Evidence = { tier: 1 | 2 | 3 | 4; source: string; says: Says; detail: string; rawExcerpt: string; fetchedAt: Date; reason?: Reason; notice?: Notice };
```
- Migration 003: `ALTER TABLE evidence ADD COLUMN notice TEXT;`. `saveCheck` writes `e.notice ?? null`.

- [ ] **Step 1: Write the failing tests.** In `boundary.test.ts` (same file-walk pattern as `src/static.test.ts`):
  - `it('no checker or parser imports the verdict engine')`: every non-test file under `src/checkers/` and `src/core/parse/` has no import matching `/core\/verdict|\.\.\/verdict/`.
  - `it('Evidence has exactly the FR-D1 fields plus reason and notice')`: a type-level check, `expectTypeOf<keyof Evidence>().toEqualTypeOf<'tier'|'source'|'says'|'detail'|'rawExcerpt'|'fetchedAt'|'reason'|'notice'>()`.
  - Schema test: `evidence` has a `notice` column.
- [ ] **Step 2:** `npx vitest run src/checkers/boundary.test.ts`. Expected: FAIL (`check.ts` imports `decide`, and `notice` is missing).
- [ ] **Step 3:** do the move, the type change and the migration. `parseShopifyJs` sets `reason: 'sold out'` (already does; it now type-checks against `Reason`).
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: all green.
- [ ] **Step 5:** commit `refactor: move the check job to the scheduler and pin the evidence contract`.

### Task 2: Save real responses (0 Buffer requests, ~20 polite fetches)

**Criteria:** P2-06 groundwork.

**Files:** create `test/fixtures/checkers/<source>/<case>.json` in phase 1's shape `{source, capturedAt, status, finalUrl, redirects, contentType, body}`. Trim `body` to the parts the parser reads (the `<head>`, the JSON-LD blocks and `<meta>` tags), keeping it under 50 KB. Strip personal data.

Use a one-off script in the session scratchpad (not committed). It runs fetcher v0's rules: Lastcall UA, 5.5 s per host, 10 s timeout, `redirect: 'manual'` to record each hop.

| Fixture | URL source |
|---|---|
| `jsonld/productgroup-mixed.json` | allbirds page from `plans/probe/results.json` (ProductGroup, InStock + OutOfStock) |
| `jsonld/product-instock.json`, `jsonld/product-outofstock.json` | Shopify pages from `plans/probe/results.json` with `avail` InStock / OutOfStock |
| `jsonld/eventbrite.json` | an Eventbrite event from the probe |
| `jsonld/gumroad.json` | the Gumroad product from the probe |
| `jsonld/lever-open.json`, `http/lever-closed-404.json` | a live Lever posting from the probe, and a known-closed one |
| `http/greenhouse-error-true.json` | a closed Greenhouse job (redirect chain ending `?error=true`) |
| `http/etsy-403.json` | one Etsy listing (honest UA, once) |
| `youtube/ok-200.json`, `youtube/bad-400.json`, `youtube/missing-404.json` | `https://www.youtube.com/oembed?url=…&format=json` for a live video and two invalid IDs |
| `hints/meta-oos-feed-instock.json` | the probe store whose `product:availability` disagreed with its feed |

- [ ] **Step 1:** tell the user the URL count (0 Buffer requests), then run the script.
- [ ] **Step 2:** check each fixture: status and shape as the table says. A URL whose state changed since the probe gets a replacement from the same platform.
- [ ] **Step 3:** commit `test: saved real responses for the phase 2 checkers`.

### Task 3: Value mapping and the JSON-LD parser

**Criteria:** P2-02, P2-06 (ProductGroup, Eventbrite, Gumroad, Lever), §8.5 #1, #2, #4, #9 (parser side).

**Files:** create `src/core/parse/jsonld.ts`, `jsonld.test.ts`.

**Interfaces:**
- Produces:
  - `mapAvailability(value: unknown): 'available' | 'unavailable' | { none: string }`
  - `parseJsonLd(html: string, pageUrl: string, now: Date): Evidence[]`. Tier 2, source `'jsonld'`. Zero items when the page has no Product, ProductGroup, Event or JobPosting. One item per such **top-level** entity (in a block, an array or `@graph`). Never throws.

Rules (from §7, exact):
- Strip a `https://schema.org/` or `http://schema.org/` prefix. Available: InStock, LimitedAvailability, OnlineOnly, InStoreOnly, PreOrder, PreSale, BackOrder. Unavailable: OutOfStock, SoldOut, Discontinued. Anything else → `{ none: <raw> }`.
- **Product:** `offers` may be an Offer, an AggregateOffer or an array. Available if any offer is available. **ProductGroup:** the same rule across `hasVariant[].offers`. If `pageUrl` has `?variant=<id>`, use only the offer or variant whose `sku`, `@id` or offer `url` contains that ID. No match → `none`, "variant not found".
- **Event:** `startDate < now` → `available`, notice `event date passed` (checked first). `EventCancelled` → `unavailable`, reason `event cancelled`. Offer `SoldOut` → `unavailable`, reason `event sold out`. `EventPostponed`/`EventRescheduled`/`EventMovedOnline` → `available` with the matching notice. Otherwise the offers rule.
- **JobPosting:** `validThrough < now` → `unavailable`, reason `job closed`. A bare date `YYYY-MM-DD` is valid through `YYYY-MM-DD T23:59:59.999Z + 14 h` (the latest time zone). No `validThrough` → `available`, "job posting present".
- Unavailable product → reason `sold out`. Each item's `rawExcerpt` is the matched values (≤ 500 characters).
- Entities nested in `ItemList.itemListElement`, `isRelatedTo` or `isSimilarTo` are ignored.

- [ ] **Step 1: Write the failing tests.**
  - `mapAvailability`: `it.each` over every value in the lists above × the three forms (`https://schema.org/X`, `http://schema.org/X`, `X`), plus `'InStockish'` → `{ none: 'InStockish' }` and `undefined` → `{ none: 'missing' }`.
  - Fixture contract: `productgroup-mixed` → one item `says: 'available'`; the same with `?variant=<sold-out variant id from the fixture>` → `unavailable`, reason `sold out`; `product-outofstock` → `unavailable`; `eventbrite` (now = `capturedAt`) → the fixture's own status; `gumroad` → `available`; `lever-open` → `available`.
  - Inline HTML cases: `'date-only validThrough is valid through the end of that day'` (`validThrough: '2026-11-05'`, now `2026-11-05T20:00Z` → `available`; now `2026-11-07T00:00Z` → `unavailable`, `job closed`). `'event date passed'` → `available` + notice. `EventCancelled` → `unavailable`, `event cancelled`. `EventPostponed` → `available` + notice `event postponed`. `'ItemList members are ignored'` (an ItemList of OutOfStock products only → `[]`). `'malformed block is skipped'` (one block `{"a":1,}` and one valid InStock block → one `available` item). Collection page (`CollectionPage`, no offers) → `[]`.
- [ ] **Step 2:** `npx vitest run src/core/parse/jsonld.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** implement. Find blocks with `/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi`, strip `<!-- -->` and CDATA wrappers, then `JSON.parse` inside try/catch.
- [ ] **Step 4:** run again. Expected: PASS.
- [ ] **Step 5:** commit `feat: schema.org value mapping and JSON-LD evidence`.

### Task 4: HTTP tier, page hints and block detection

**Criteria:** P2-06 (Lever closed 404, Greenhouse `?error=true`, Etsy 403, generic 200 without data), P2-05 (challenge part), §8.5 #5.

**Files:** create `src/core/parse/http.ts`, `hints.ts`, `challenge.ts` and their tests.

**Interfaces:**
- Produces:
  - `parseHttp(res: { status: number; url: string; finalUrl: string }, fetchedAt: Date): Evidence`. Tier 3, source `'http'`. 404/410 → `gone`, reason `page gone`. Moved (below) → `moved`, reason `page moved`, detail `redirected to <finalUrl>`. 2xx → `available`, detail `page loads`. Anything else → `none`, `HTTP <status>`.
  - `isMovedToListing(from: URL, to: URL): boolean`. True when the final query has `error=true` or `not_found=true`, or when `to`'s path is `/` and `from`'s isn't, or `from` has `/products/` or `/jobs/` and `to` has neither, or `to` has fewer path segments than `from`. Before comparing: ignore scheme, a leading `www.` and a leading locale segment (`/xx` or `/xx-yy`).
  - `parsePageHints(html: string, fetchedAt: Date): Evidence[]`. Tier 4, source `'page-hints'`. `product:availability` / `og:availability` meta mapped by `mapAvailability`, plus the text `sold out` / `out of stock` (case-insensitive) → `unavailable`, detail `page text says sold out`. At most one item per hint kind.
  - `isChallenge(status: number, contentType: string, body: string): boolean`. True for 401/403 with `text/html`, or a body containing `cf-chl`, `Just a moment...`, `px-captcha`, `g-recaptcha`, `h-captcha` or `<title>Access Denied`.

- [ ] **Step 1: Write the failing tests.**
  - `parseHttp`: `http/lever-closed-404` → `gone`/`page gone`; `http/greenhouse-error-true` → `moved`; 410 → `gone`; 200 → `available`/`page loads`; 500 → `none`/`HTTP 500`.
  - `isMovedToListing` table: `/products/tee` → `/` true; `/products/tee` → `/collections/all` true; `/jobs/123` → `/jobs?error=true` true; **not moved**: `http://shop.com/products/tee` → `https://www.shop.com/en-gb/products/tee`, `/products/old` → `/products/new`, `/a/b` → `/a/b/`.
  - `parsePageHints`: `hints/meta-oos-feed-instock` → one `unavailable` tier-4 item; a page with no hints → `[]`.
  - `isChallenge`: `http/etsy-403` → true; a 403 JSON body → false; a 200 with `cf-chl-bypass` → true; a normal 200 product page fixture → false.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run. Expected: PASS.
- [ ] **Step 5:** commit `feat: HTTP-tier, page-hint and challenge evidence`.

### Task 5: YouTube oEmbed parser

**Criteria:** P2-06 (YouTube 200/400/404).

**Files:** create `src/core/parse/oembed.ts`, `oembed.test.ts`.

**Interfaces:**
- Produces: `parseOEmbed(res: { status: number; body: string }, fetchedAt: Date): Evidence`. Tier 1, source `'youtube-oembed'`. 200 with JSON `title` → `available`, detail `video available`. 400/404 → `gone`, reason `video removed`. 401/403 → `none`, detail `private or embedding disabled`. Anything else, or unreadable JSON → `none`.
- Produces: `oEmbedUrl(videoUrl: string): string` → `https://www.youtube.com/oembed?url=<encoded>&format=json`.

- [ ] **Step 1:** failing tests: the three `youtube/*` fixtures, plus inline 401 and 403 → `none`.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run. Expected: PASS.
- [ ] **Step 5:** commit `feat: YouTube oEmbed evidence`.

### Task 6: Polite fetcher v1

**Criteria:** P2-05 (mandatory).

**Files:** modify `src/fetcher/fetcher.ts`, `fetcher.test.ts`.

**Interfaces:**
- Consumes: `isChallenge` (Task 4).
- Produces (the same factory and call shape; callers keep working):
```ts
export type FetchResult =
  | { ok: true; status: number; url: string; finalUrl: string; redirects: string[]; contentType: string; body: string }
  | { ok: false; error: 'timeout' | 'network' | 'oversized' | 'blocked' | 'too_many_redirects' | 'rate_limited'; redirects: string[]; status?: number };
```
- Behaviour:
  - `redirect: 'manual'`, at most 5 hops. A 6th redirect → `too_many_redirects`. Each hop takes its host's 5 s slot. `redirects` lists every URL after the first.
  - Never sends a `cookie` header, even when a hop sets one.
  - 429 or 503 with `Retry-After` (seconds or an HTTP date) → `rate_limited`, and that host is backed off until then. A call to a backed-off host returns `rate_limited` without a request.
  - `isChallenge(...)` → `blocked`.
  - Cache: `Map<url, {at, result}>`, served for 5 minutes (`CACHE_MS = 300_000`) per the injected clock. Successes and `blocked`/`rate_limited`/4xx results are cached. Timeouts and network errors aren't.
  - UA is passed in (unchanged): `Lastcall/1.0 (+${appBaseUrl}/about-checker)`.
- `// shortcut: the cache and backoff are in-memory per process, fine with one app container; move to SQLite if a second container ever appears.`

- [ ] **Step 1: Write the failing tests** against a local `node:http` server on `127.0.0.1:0` with a fake `now`/`sleep`:
  - `'sends the Lastcall UA'`: `req.headers['user-agent'] === 'Lastcall/1.0 (+https://app.test/about-checker)'`.
  - `'spaces three URLs on one host at least 5 s apart'`: the recorded `sleep` total ≥ 10 000 ms, and start times differ by ≥ 5 000.
  - `'times out at 10 s'` (keep the existing test). `'aborts the read past 2 MB'` (keep).
  - `'honours Retry-After seconds'`: a 429 with `Retry-After: 120` → `rate_limited`; a second call within 120 s sends no request; after 120 s it does.
  - `'honours Retry-After as an HTTP date'` (Review Focus 5).
  - `'cache hit within 5 minutes'`: two calls 4:59 apart → 1 request; 5:01 → 2.
  - `'sends no cookies'`: hop 1 sets `Set-Cookie: a=1` and redirects; hop 2 sees no `cookie` header.
  - `'records the redirect chain'` and `'a 6-hop loop is too_many_redirects'`.
  - `'challenge page is blocked'`: 403 `text/html` → `{ok: false, error: 'blocked'}`.
- [ ] **Step 2:** run. Expected: the new tests FAIL.
- [ ] **Step 3:** implement. `checkJob.ts`'s existing Shopify branch keeps working: `!res.ok` → `none` with `detail: res.error`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: polite fetcher with redirects, Retry-After, cache and block detection`.

### Task 7: Verdict engine v1

**Criteria:** P2-03 (mandatory), P2-12.

**Files:** modify `src/core/verdict/decide.ts`, `decide.test.ts`, `src/db/checks.ts`, `src/web/timeline.tsx`; create `migrations/004-verdicts-v1.sql`.

**Interfaces:**
- Produces:
```ts
export type VerdictValue = 'fresh' | 'stale' | 'cant_check' | 'checking';
export type Verdict = { verdict: VerdictValue; reason: string; tierUsed: 1 | 2 | 3 | null; conflicts: string[]; notice?: Notice; needsConfirmation?: Date };
export function decide(evidence: Evidence[], previous: (Verdict & { decidedAt: Date }) | undefined, now: Date): Verdict;
export function postVerdict(links: (VerdictValue | undefined)[]): VerdictValue | 'unchecked' | 'no_link';
export function headsUpDue(previous: VerdictValue | undefined, current: VerdictValue, dueAt: Date, now: Date): boolean;
```
- Rules in order, first match wins (tier 4 never matches anything):
  1. tier 1 `unavailable`/`gone` → `stale`, reason = `e.reason ?? e.detail`, tier 1.
  2. tier 1 `available` → `fresh`, tier 1. `conflicts` = details of tiers 2–4 saying `unavailable`/`gone`/`moved`.
  - walled → `cant_check`, `this site doesn't allow automated checks` (kept from v0).
  3. tier 2 `unavailable` and no tier 2 `available` → `stale`, tier 2.
  4. tier 2 `available` and no tier 2 `unavailable` → `fresh`, tier 2, `notice` from that evidence. Tier 3–4 disagreement → `conflicts`.
  5. tier 2 has both → `cant_check`, `structured data disagrees`.
  6. tier 3 `gone`/`moved` → if `previous?.needsConfirmation` exists and `now − needsConfirmation ≥ 10 min` → `stale`, reason `page gone`/`page moved`, tier 3. Otherwise `checking`, `needsConfirmation: previous?.needsConfirmation ?? now`.
  7. tier 3 `available` → `fresh`, reason `page loads`, tier 3.
  8. else → `cant_check`, reason = the first `none` detail, or `no readable data`.
- `postVerdict` order: no links → `no_link`; any `stale` → `stale`; any `undefined` → `unchecked`; any `cant_check` → `cant_check`; any `checking` → `checking`; else `fresh`.
- `headsUpDue`: both `cant_check` and `0 < dueAt − now ≤ 2 h`.
- Migration 004 rebuilds `verdicts` (SQLite can't alter a CHECK): `verdict CHECK IN ('fresh','stale','cant_check','checking')`, plus `conflicts TEXT` (JSON), `notice TEXT` and `needs_confirmation TEXT`. Copy the existing rows.
- `saveCheck` and `latestVerdict` read and write the new fields. `timeline.tsx` maps `checking` → a new `'Checking'` badge (text "Checking: confirming in 10 minutes"). No Hold button.

- [ ] **Step 1: Write the failing table test** `describe('decide, spec §8.2')`, one `it` per rule, plus these named tests (the §8.5 list in the phase file):
  - `'§8.5-1 ProductGroup with mixed variants → Fresh'` (one tier-2 `available`, from Task 3).
  - `'§8.5-2 sold-out variant of an in-stock product → Stale'`.
  - `'§8.5-3 shortener to a sold-out product → Stale, chain in evidence'` (a tier-3 `none` evidence, source `shortener`, plus tier-1 `unavailable` → `stale`).
  - `'§8.5-4 collection page → Fresh (page loads)'`.
  - `'§8.5-5 renamed product with the same data → Fresh'` (tier-1 `available` after a redirect).
  - `'§8.5-6 locale path feed is checked'` (pointer: the full assertion lives in Task 9's gather test; here tier-1 `available` → `fresh`).
  - `'§8.5-7 .js 404 falls through to tier 2'` (tier-1 `none` + tier-2 `unavailable` → `stale`, tier 2).
  - `'§8.5-8 CDN page OutOfStock, feed available → Fresh with conflict'` (`conflicts.length === 1`).
  - `'§8.5-9 event date passed → Fresh with notice'`.
  - `'§8.5-10 two posts, same URL'` (pointer to the P2-09 integration test in Task 11).
  - `'§8.5-11 link removed while held'` (pointer to phase 3; here: a sync that drops the link removes its `post_links` row; assert with the existing sync fixture).
  - `'§8.5-12 verdict timestamps stay UTC'` (`needsConfirmation.toISOString()` ends in `Z`).
  - Informational: `EventPostponed` evidence → `fresh` + notice. Rule 5: mixed tier 2 → `cant_check`. Tier 4 alone → `cant_check`.
  - **P2-12:** first 404 → `checking`; a second 404 at +9 min → still `checking` with the original `needsConfirmation`; at +10 min → `stale`, `page gone`.
  - `postVerdict` ordering; `headsUpDue` at 1 h 59 min (true), 2 h 1 min (false) and in the past (false).
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement the engine, migration, storage and badge.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green (phase 1's `hold()` still requires `stale`).
- [ ] **Step 5:** commit `feat: verdict engine rules 1 to 8 with conflicts, notices and tier-3 confirmation`.

### Task 8: Restore eligibility

**Criteria:** P2-04.

**Files:** create `src/core/verdict/restore.ts`, `restore.test.ts`.

**Interfaces:**
- Consumes: `Verdict` (Task 7).
- Produces: `restoreEligible(linkHistories: (Verdict & { decidedAt: Date })[][], hold: { causingTier: 1 | 2 | 3; frozen: boolean }): boolean`. One history per non-ignored link, newest first. True only when the hold isn't frozen, every link has ≥ 2 records, its newest two are `fresh` and ≥ 5 minutes apart, and both have `tierUsed ≤ (causingTier ≤ 2 ? 2 : 3)`.
- Phase 3 wires it into auto-restore. Phase 2 has no caller (knip will flag the export; accept that finding at the phase close with this reference).

- [ ] **Step 1: Write the failing tests** (P2-04, as written): two Fresh 4 minutes apart → false; 5 minutes → true; tier-3-only Fresh on a sold-out (tier 1) hold → false; two tier-3 200s ≥ 5 minutes apart on a page-gone (tier 3) hold → true; frozen → false; one link fresh and one stale → false.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run. Expected: PASS.
- [ ] **Step 5:** commit `feat: restore eligibility matches the hold's tier`.

### Task 9: Checker routing and evidence chains

**Criteria:** P2-13, §8.5 #6, #7, FR-C5.

**Files:** modify `src/core/url/links.ts`, `links.test.ts`, `src/config.ts`, `src/db/queue.ts`, `src/scheduler/checkJob.ts`; create `src/checkers/gather.ts`, `gather.test.ts`.

**Interfaces:**
- Produces:
  - `type CheckerId = 'shopify-feed' | 'youtube-oembed' | 'page' | 'shortener' | 'walled' | 'unrouted'`. `route(url)` order: walled host → `walled`; `SHORTENER_HOSTS` → `shortener`; YouTube (`youtube.com/watch?v=`, `youtu.be/<id>`, `youtube.com/shorts/<id>`, with `www.` and `m.`) → `youtube-oembed`; `SHOPIFY_PATH` → `shopify-feed`; any other parseable http(s) URL → `page`; unparseable → `unrouted`.
  - `SHORTENER_HOSTS = ['bit.ly', 'buff.ly', 't.co', 'tinyurl.com', 'ow.ly', 'rebrand.ly', 'is.gd', 'cutt.ly', 'shorturl.at', 'tiny.cc']` in `config.ts`.
  - `gatherEvidence(deps: { fetchPage: (url: string) => Promise<FetchResult>; now: () => Date }, url: string): Promise<Evidence[]>` in `src/checkers/gather.ts`:
    - `walled` → the walled evidence (as v0).
    - `shopify-feed` → `parseShopifyJs` on `<origin><locale prefix>/products/<handle>.js` (**keep** the locale prefix, drop a `/collections/x` prefix). If it says `none`, append the `page` chain.
    - `youtube-oembed` → `parseOEmbed(fetch(oEmbedUrl(url)))`.
    - `page` → one fetch. `!ok` → `[{tier: 3, source: 'http', says: 'none', detail: res.error}]`. Otherwise `[...parseJsonLd, parseHttp, ...parsePageHints]`.
    - `shortener`/`unrouted` → throw (the check job resolves shorteners first, in Task 10).
- `queue.ts`: the links upsert becomes `ON CONFLICT (match_key) DO UPDATE SET checker_id = excluded.checker_id`, so phase-1 `unrouted` rows re-route on the next sync. `dueLinks` keeps excluding `unrouted`.
- `checkJob.ts`: `checkLink` calls `gatherEvidence` for every checker except `shortener`.

- [ ] **Step 1: Write the failing tests.**
  - `route` table: `shop.com/products/tee`, `shop.com/en-gb/products/tee`, `shop.com/collections/x/products/tee` → `shopify-feed`; `youtube.com/watch?v=abc`, `youtu.be/abc`, `m.youtube.com/shorts/abc` → `youtube-oembed`; `boards.greenhouse.io/acme/jobs/1`, `jobs.lever.co/acme/uuid`, `jobs.ashbyhq.com/acme/uuid`, `example.com/about` → `page`; `bit.ly/x`, `buff.ly/x` → `shortener`; `amazon.com/dp/X`, `amzn.to/x`, `etsy.com/listing/1` → `walled`.
  - `gather` with a fake `fetchPage` recording URLs: `'§8.5-6 locale feed path kept'` (`/en-gb/products/tee` fetches `/en-gb/products/tee.js`); `'§8.5-7 feed 404 falls through to the page chain'` (two fetches; evidence includes tier-2 items); a blocked page → one tier-3 `none`/`blocked`; YouTube fetches the oEmbed URL.
  - `queue` test: a link stored as `unrouted` is `page` after the next upsert.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: route every link to its evidence chain`.

### Task 10: Shortener resolution

**Criteria:** P2-15, FR-C2, §8.5 #3.

**Files:** create `migrations/005-link-resolution.sql`; modify `src/scheduler/checkJob.ts`, `checkJob.test.ts`, `src/db/checks.ts`.

**Interfaces:**
- Migration 005: `ALTER TABLE links ADD COLUMN resolved_url TEXT; … resolved_chain TEXT; … resolved_at TEXT;`. `DueLink` gains `resolvedUrl?: string`.
- In `checkLink`, a `shortener` link: if `resolved_at` is under 24 h old, use `resolved_url`. Otherwise `fetchPage(displayUrl)`. A failure → evidence `[{tier: 3, source: 'shortener', says: 'none', detail: res.error}]` (→ Can't check). A success → store `finalUrl`, `[url, ...redirects]` and the time. Then evidence = `[{tier: 3, source: 'shortener', says: 'none', detail: chain.join(' → ')}, ...gatherEvidence(resolvedUrl)]`. A resolved URL that routes to `shortener` again → `none`, "shortener loop".

- [ ] **Step 1: Write the failing tests** with recorded redirect fixtures served by a local server: bit.ly → Shopify product sold out → `stale`, and the shortener evidence detail holds the full chain; a second check within 24 h doesn't fetch the shortener again (assert the request count); after 24 h it does; a 6-hop loop → `cant_check`.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run. Expected: PASS.
- [ ] **Step 5:** commit `feat: resolve shortened links through the polite fetcher`.

### Task 11: Check cadence, pre-flight, cost cap and heads-up

**Criteria:** P2-08, P2-09, P2-14, §8.2 rule 8 heads-up flag.

**Files:** modify `src/scheduler/checkJob.ts`, `checkJob.test.ts`, `src/config.ts`, `src/db/checks.ts`.

**Interfaces:**
- `CHECK_EVERY_MINUTES = 15` and `CHECKS_PER_USER_PER_DAY = 2000` in `config.ts`.
- `nextCheckDelayMs(verdict: VerdictValue, soonestDueAt: Date | undefined, now: Date): number`, pure and exported from `checkJob.ts`. Pre-flight (`soonestDueAt − now ≤ 20 min`) → 5 min. `checking` → 10 min. Otherwise `min(15 min, max(5 min, soonestDueAt − 20 min − now))`, so a post entering the window is picked up.
- `soonestDueAt(db, matchKey, now)`: the earliest future `due_at` among queued posts carrying the link (`db/checks.ts`).
- Cost cap: `checksToday(db, userId, now)` counts the user's `activity_log` rows of kind `check` since UTC midnight. A link whose linked users are **all** at the cap is skipped: no fetch, and `next_check_at` moves to the next UTC midnight. The first skip per user per UTC day logs `console.warn('Check cap reached for user <id>')` (a module-level `Set` of `<id>:<day>`). Users at the cap get no `check` activity row.
- Heads-up: after saving, if `headsUpDue(previous, verdict, dueAt, now)` holds for a queued post carrying the link, run `INSERT OR IGNORE INTO notifications (user_id, event, dedupe_key, created_at)` with event `heads_up` and dedupe key `heads-up:<userId>:<postId>`. Sending is phase 3.

- [ ] **Step 1: Write the failing tests.**
  - **P2-08:** a post due at t+18 min; drive `tick`-style `checkDueLinks` calls with a fake clock every minute for 18 minutes → checks at t+0, +5, +10, +15 (assert the fetch times), and `buffer_requests` count is 0.
  - **P2-09:** two users, one post each with the same match key → 1 fetch, and the timeline rows for both users show the verdict.
  - **P2-14:** seed 2 000 `check` rows for user 1 today; the next due link (only user 1's) → no fetch and exactly one `console.warn`; a second call → still one warn; next UTC day → checked.
  - Heads-up: two consecutive Can't checks on a post due in 90 minutes → one `notifications` row; a third → still one.
  - `nextCheckDelayMs` table: fresh/no post → 15 min; due in 18 min → 5; due in 30 min → 10 min (to the window); `checking` → 10.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: pre-flight cadence, per-user check cap and heads-up flag`.

### Task 12: Demo shop v1

**Criteria:** W2.5 (FR-I1 shapes). P2-11 is proven in Task 13.

**Files:** create `src/demo/catalogue.ts`; modify `src/demo/shop.tsx`, `shop.test.tsx`.

**Interfaces:**
- `catalogue.ts` exports fixed items (state comes from config; only `lastcall-tee` reads `demo_items`, as in phase 1):

| Path | Shape | State |
|---|---|---|
| `/products/lastcall-tee` (+ `.js`) | Product | `demo_items` toggle (unchanged) |
| `/products/sold-out-tee` (+ `.js`) | Product | sold out |
| `/products/two-tone-hoodie` (+ `.js`) | ProductGroup, variants S (sold out), M, L | mixed |
| `/products/retired-mug` (+ `.js`) | — | 404 |
| `/products/old-name-tee` (+ `.js`) | 301 → `/products/harbour-tee` (in stock, same data) | renamed |
| `/events/harbour-gig`, `/events/sold-out-gig`, `/events/cancelled-meetup` | Event, `startDate = now + 30 d` | on sale / offer SoldOut / EventCancelled |
| `/jobs/barista`, `/jobs/night-manager` | JobPosting | `validThrough` now + 30 d / now − 1 d |
| `/jobs.json` | `{"jobs":[{"id","title","absolute_url"}]}` (Greenhouse-like, open jobs only) | — |
| `/flaky` | 503 (no `Retry-After`) or a response delayed 11 s, chosen by an injected `random()` | flaky |
| `/collections/summer` | CollectionPage JSON-LD, no offers | — |

- `createShopApp(deps: { db; now; random?: () => number })`. Every page has the existing demo banner.

- [ ] **Step 1:** failing tests per route: status, `.js` shape for each product, and the JSON-LD `@type` and availability values. `/flaky` with `random: () => 0` → 503; with `() => 0.9` → delayed (assert the delay through a fake timer).
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** run. Expected: PASS.
- [ ] **Step 5:** commit `feat: demo shop with every static state`.

### Task 13: Demo states end to end

**Criteria:** P2-11 (mandatory).

**Files:** create `src/demo/shop.e2e.test.ts`.

**Interfaces:** consumes `createShopApp` (Task 12), `createFetcher` (Task 6), `gatherEvidence` (Task 9), `decide` (Task 7). It serves the shop with `@hono/node-server` on `127.0.0.1:0`, uses the real `fetch`, and a fake clock whose `sleep` advances it.

- [ ] **Step 1: Write the test**, one `it` per row of P2-11: `sold-out-tee` → `stale`, tier 1, `sold out`; `two-tone-hoodie?variant=<S>` → `stale`, and without `?variant` → `fresh`; `retired-mug` → `checking`, then after the clock moves 11 minutes (past the 5-minute cache) → `stale`, `page gone`; `/flaky` (`random: () => 0`) → `cant_check`; `/collections/summer` → `fresh`, `page loads`; `old-name-tee` → `fresh`, tier 1. Also `cancelled-meetup` → `stale`, `event cancelled`, and `night-manager` → `stale`, `job closed`.
- [ ] **Step 2:** run `npx vitest run src/demo/shop.e2e.test.ts`. Expected: PASS. A failure is a bug in Tasks 3–12: fix it there with a failing unit test first.
- [ ] **Step 3:** commit `test: every demo-shop state through the real fetcher, checkers and engine`.

### Task 14: Evidence drawer and next check time

**Criteria:** P2-10, FR-H2, FR-H3.

**Files:** modify `src/db/checks.ts`, `src/db/queue.ts`, `src/web/timeline.tsx`, `timeline.test.tsx`, `src/web/app.tsx` (pass the data).

**Interfaces:**
- `evidenceForPost(db, userId, postId): { displayUrl: string; resolvedUrl?: string; verdict?: Verdict & { decidedAt: Date }; evidence: (Evidence & { id: number })[] }[]`. The evidence rows are the ones the latest verdict cites (`evidence_ids`). Joined through `post_links` with `user_id = ?` (tenant isolation).
- `Summary` gains `nextCheckAt?: Date`: the minimum `next_check_at` over the user's queued links.
- In each `PostRow`: `<details><summary>Why: <badge text></summary>…</details>`. Per link: the display URL, the resolved URL (if any) and "Last checked <utcTime>". Then a `<table>` with `<th scope="col">` for Tier, Source, Says, Detail, Excerpt and Fetched. Conflicts go in a list headed "Conflicts", and the notice shows if present. The summary bar adds `Next check <utcTime>`.

- [ ] **Step 1: Write the failing tests:** the drawer lists every link and every cited evidence row with all six fields; conflicts and last check time render; `<details>` and `<summary>` are present (native keyboard support), each table has `<th scope="col">`, and badges stay in text; the summary shows "Next check"; user B's evidence never appears on user A's page.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** manual check at 360 px with the keyboard only (Tab to the summary, Enter opens it). Note the result for G2.
- [ ] **Step 6:** commit `feat: evidence drawer and next check time`.

### Task 15: Accuracy harness

**Criteria:** P2-07 (tooling).

**Files:** create `harness/corpus.ts`, `harness/run.ts`, `harness/metrics.ts`, `harness/metrics.test.ts`, `harness/corpus.test.ts`; modify `tsconfig.json` (`include` adds `harness`), `Dockerfile` (`COPY harness ./harness`).

**Interfaces:**
- `type CorpusRow = { url: string; truth: 'stale' | 'fresh' | 'cant_check'; source: string; note?: string }`.
- `truthFromProductsJson(storeOrigin: string, json: unknown, perState: number): CorpusRow[]` (pure): a product is `fresh` if any variant `available`, otherwise `stale`. It takes up to `perState` of each.
- `corpus.ts` (`npx tsx harness/corpus.ts`) writes `harness/corpus.json` from:
  - `products.json` of the stores in `plans/probe/gathered.json` (10+);
  - Greenhouse `boards-api.greenhouse.io/v1/boards/<token>/jobs` and Lever `api.lever.co/v0/postings/<co>?mode=json` open jobs (`fresh`), plus a hand list of known-closed URLs (`stale`);
  - `harness/own-items.json` (hand-written, Task 16);
  - walled and blocked hosts (Etsy, Kickstarter, Amazon) → `cant_check`.
  All of it goes through `createFetcher` with the Lastcall UA.
- `summarize(results: { row: CorpusRow; verdict: VerdictValue; ms: number }[]): { stalePrecision: number | null; staleRecall: number | null; cantCheckShareByHost: Record<string, number>; p50Ms: number; p95Ms: number; falseStale: string[]; n: number }` (pure, in `metrics.ts`).
- `run.ts` (`npx tsx harness/run.ts`): for each row, `gatherEvidence` + `decide(evidence, undefined, now)`. Shortener rows resolve through the fetcher without the DB cache. It writes `harness/reports/report-<YYYY-MM-DD>.json` and a short `.md` (counts, metrics, false Stales listed by URL). It exits 1 if `stalePrecision < 1`.

- [ ] **Step 1: Write the failing tests:** `summarize` with 3 true Stale, 1 false Stale and 2 Can't check on one host → precision 0.75, `falseStale` lists the URL, and the host's share is right. No Stale predicted → precision `null`. `truthFromProductsJson` on a trimmed saved `products.json` fixture.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: accuracy harness corpus builder, runner and report`.

### Task 16: Harness run and nightly cron (real network, 0 Buffer requests)

**Criteria:** P2-07 (mandatory).

**Files:** create `harness/own-items.json`, `harness/corpus.json`, `harness/reports/report-<date>.{json,md}`; modify `README.md` (a nightly-cron section).

- [ ] **Step 1 (user, manual):** create the own items and record each URL with its current truth in `harness/own-items.json`: an Eventbrite event (on sale → `fresh`; then sold out or cancelled → `stale`), an unlisted YouTube video (live → `fresh`; deleted → `stale`; private → `cant_check`), a Gumroad product (live → `fresh`; unpublished or quantity 0 → `stale`). Make one row per state actually observed; a state change means editing the row and re-running.
- [ ] **Step 2:** build the corpus. State the URL count first (expected 120–150 third-party URLs, 0 Buffer). Check that it has ≥ 100 rows with both truths represented.
- [ ] **Step 3:** run the harness. Expected: `stalePrecision = 1`. **Any false Stale:** save its response as a fixture, write the failing parser or engine test, fix it, then re-run. Never edit the truth to pass.
- [ ] **Step 4:** add the README section: the host crontab line `0 3 * * * cd /opt/lastcall && docker compose exec -T app npx tsx harness/run.ts >> /opt/lastcall/harness.log 2>&1`, plus where reports land. Add the line on the server after the next deploy.
- [ ] **Step 5:** commit `docs: first accuracy harness report` (the corpus, own items, report and README).

### Task 17: Phase close

**Criteria:** G2.

- [ ] **Step 1: Bloat review.** `git diff --stat main...HEAD`: every added file maps to the file map above. `npx knip`: remove unused files, exports and dependencies (`restoreEligible` is accepted, see Task 8). Remove debug and capture code.
- [ ] **Step 2:** run the `code-review` skill on the branch. Fix each finding (`git commit --fixup=<task commit>`) or accept it explicitly.
- [ ] **Step 3:** run the `safety-reviewer` agent on the diff (it touches verdicts and fetching).
- [ ] **Step 4:** update `docs/open-questions.md` (E9: the link-coverage review found JSON-LD on Squarespace and Wix product pages; E6 still open) and the `CLAUDE.md` "Current phase" line.
- [ ] **Step 5:** run the `phase-gate-auditor` agent for G2. It writes `docs/gates/G2.md`; the Task 14 manual check goes under "Manual evidence".
- [ ] **Step 6:** `git rebase -i --autosquash` is interactive and not available here: use `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash main`, then `npm test && npm run typecheck`. Open the PR (no internal plan terms in its title or body).
