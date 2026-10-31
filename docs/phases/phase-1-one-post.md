# Phase 1: One post, end to end (tracer bullet)

**Dates:** Oct 30 – Nov 2 · **Gate:** G1, Nov 2 (self-checked) · **Spec:** §6 A, B, C, F2–F3 (single post), F7; §8.2 rules 1, 2, 8; §9; §10 (TS-1 to TS-4, TS-6, TS-7); §11 privacy and invariants 1, 3, 4, 5
**Outcome:** a signed-in user sees every upcoming post across all organizations and channels, with links extracted. Scheduled syncs (every 3 hours, ADR-0007) refresh tokens safely and stay within budget. **One real post linking to the demo shop goes Stale when the demo product is set to sold out, is held from the timeline, and is restored to its original time, with its content unchanged.**

## Entry criteria
- G0 passed: OAuth works on deployed HTTPS, and the token row is encrypted and versioned.
- The `CLAUDE.md` Commands section is filled in.
- The implementation plan for this phase is written ([docs/implementation/](../implementation/), via the `start-phase` skill).
- The plan covers every item under "Carried into phase 1" in [phase 0](phase-0-prove.md#carried-into-phase-1-from-the-phase-0-reviews).
- Phase 0's schema is the starting point. `001-init.sql` has `users`, `grants` (no lease or refresh-counter columns yet) and `buffer_requests` (raw `ratelimit`/`ratelimit_policy` headers). Phase 1 adds migration `002` and builds on `src/buffer/gateway.ts`, which already has the ledger, the `shareNow`/`shareNext` guard, the 10 s timeout, 401 → `SignInAgainError` and token-free errors.

## Requirements in scope
FR-A2, FR-A3 (TS-1 to TS-4, TS-6, TS-7), FR-A4 (status and stopping actions; the email comes in phase 3), FR-B1 to FR-B4, FR-C1, FR-C2 (without shortener resolution), FR-C3, FR-C5 (routing for Shopify and the walled-host list), FR-D1 (Evidence type), FR-F2 and FR-F3 **for one post, manually**, FR-F4 (hold and restore buttons only), FR-F7, FR-H1 (basic), FR-H3 (partial), FR-H5 (phone width), FR-J1 (skeleton), FR-I1 (one demo product only), §9.4 ledger and governor.

## Work

### W1.1 Data store, schema v1
Tables are listed in [architecture.md](../architecture.md#data-model). Required now: `users`, `grants`, `organizations`, `channels`, `posts`, `links`, `post_links`, `evidence`, `verdicts`, `holds`, `buffer_writes` (WAL), `buffer_requests` (ledger), `activity_log`, `demo_items`.
- Every repository function takes `userId`. There is no unscoped query (spec L20).
- Store only the text excerpt shown in the UI, plus a hash of the full text for change detection (spec §11 privacy). The full text is read fresh before any write.

### W1.2 Token owner (spec §10, [ADR-0003](../decisions/0003-token-ownership.md))
- `getAccessToken(grantId)` is the only way to get a token. It refreshes when `expiresAt − now < 5 min`, with an in-process single-flight per grant plus a DB lease (compare-and-set), and writes the new pair with `UPDATE … WHERE version = :old` before returning.
- A 401 calls `reportUnauthorized(grantId, versionUsed)`, which refreshes only if the stored version still equals `versionUsed` or `expiresAt` has passed.
- `invalid_grant` → `needs_reconnect`. Stop all jobs for that user. Enqueue one notification (sent in phase 3). Never loop.
- **Mock token server** with real rotation semantics: reusing a refresh token revokes every token for the grant.

### W1.3 Buffer gateway: transport, ledger, guards
- One module, one call: `buffer.request(userId, document, variables, purpose)`. Bearer token from the token owner. JSON `{query, variables}`.
- A ledger row is written **before** each HTTP request and updated after.
- 429: reads retry once only when `Retry-After ≤ 5s`. Mutations are never retried blindly. Long waits are surfaced, never slept through.
- Union results are normalised into `{ok: true, value} | {ok: false, type, message}` per alias.
- **Guards** (before sending): reject `shareNow` or `shareNext` anywhere in the document or variables; reject any `dueAt` in a mutation earlier than now + 10 minutes; reject `deletePost` for an ID not in the user's sample-post list.
- Parse `RateLimit` and `RateLimit-Policy` headers into the governor.

### W1.4 Budget governor v1 (spec §9.4)
- `budgetState(ledgerCounts, headers, users, now)` → per window `{used, limit, ratio}`. The more conservative of ledger and header wins.
- Limits: `100 + 10·users` per 15 minutes, `500 + 25·users` per 24 hours, `15000 + 100·min(users, 1000)` per 30 days.
- `syncIntervalFor(state)`: every 3 hours as the base ([ADR-0007](../decisions/0007-sync-cadence.md)), 6 hours above 70%, scheduled syncs paused above 90%. Holds and restores are always allowed. App-open syncs are allowed below 90%.

### W1.5 Sync (FR-B1 to FR-B4)
- On sign-in: **1 request** `account { id email organizations { id name } }`.
- Per organization, **one document**: `channels` (cached daily) + `upcoming` (`status: [scheduled]`, `dueAt` now → +30 days, sorted asc, `first: <max page>`) + `held` (`status: [draft]`, `tagIds: <held tag ids>`, omitted when none exist). Paginate `upcoming` with `after` only while `hasNextPage`.
- Cadence: on sign-in; on app open at most once per 5 minutes per user (resets the timer); scheduled every 3 hours via the governor. Organizations and channels refresh once a day.
- Change detection against the cache: new, text edited (hash changed), links changed, `dueAt` moved, channel disconnected, and **left the queue** (no longer returned). Lastcall doesn't spend requests telling "published" from "deleted" for posts that left the queue, except for held posts, which are tracked through the hold log.

### W1.6 Link extraction and normalisation (FR-C1 to FR-C3, FR-C5)
- Sources: URLs in `text`, and `metadata` link fields (`linkAttachment.url`, Instagram `link`, Pinterest `url`).
- Text URL rules: strip trailing punctuation `.,;:!?)]}'"` unless it's balanced inside the URL; ignore `@handles` and `#tags`; accept bare `www.` hosts by adding `https://`.
- Match key: lowercase scheme and host; drop default ports and the fragment; drop `utm_*`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`, `igshid`; **keep** `variant` and every other parameter; strip a trailing slash for the key only. Keep the original for display.
- Shortener **resolution** moves to phase 2 (it needs the polite fetcher). In phase 1, shortener links route to `http` and show "Not checked yet".
- Routing table (pure): Shopify product paths (with locale prefixes) → `shopify-feed`; the walled-host list (from the link-coverage review) → `walled` (always Can't check); everything else → `unrouted` until phase 2.

### W1.7 Minimal check chain: fetcher, Shopify feed, verdict v0, demo product
- **Fetcher v0:** Lastcall User-Agent, 10-second timeout, 2 MB cap, no cookies, at most 1 request per domain per 5 seconds (in-memory). The full etiquette (Retry-After, cache, challenge detection, redirects) is phase 2.
- **Shopify feed parser** (pure, `core/parse`): `/products/<handle>.js` → `available` (any variant) or the named variant's `available`; 404 → `none` ("no feed"). Contract tests use responses from `plans/probe/`.
- **Verdict v0** (pure): §8.2 rules 1, 2 and 8 plus the walled-host rule. Everything else → Can't check for now. The full engine replaces it in phase 2 with the same signature.
- **Demo shop v0** on `SHOP_HOST`: one product page with Product JSON-LD and a Shopify-shaped `/products/<handle>.js`, its state in `demo_items`, and an operator-only toggle for the tracer run.
- The check scheduler re-checks indexed links every 15 minutes, plus an operator "check now" button. Checks cost **zero** Buffer requests.

### W1.8 Hold and restore, one post, manual (FR-F2, FR-F3, FR-F7, ADR-0001)
- **Hold** from the timeline: one aliased re-read (`post(input:{id})`) → abort if the post is no longer scheduled, its `dueAt` moved, or its text hash differs → ensure the `held: <reason>` tag (`createTag` on first use per organization, cached; on failure hold tagless) → write the `holds` row and the WAL row → `editPost {id, text: <just read>, saveToDraft: true, tagIds: before ∪ held}` → check `__typename` → reconcile.
- **Restore** from the timeline: re-read → if the post isn't a draft, lost its held tag, or was deleted → **release** it, log "changed by you in Buffer" (FR-F7) → if `originalDueAt ≥ now + 10 min` → WAL → `editPost {id, text: <just read>, saveToDraft: false, mode: customScheduled, dueAt: originalDueAt, tagIds: before}`. If the original time is too close or has passed, say "Can't restore yet: next free slot comes in phase 3" (the slot calculator arrives then).
- A per-user lock serialises every Buffer write job (see [architecture.md](../architecture.md#concurrency)).
- The reconciler runs on startup: any WAL row sent but not reconciled is resolved by re-reading the post.

### W1.9 Timeline v1, pages and activity log
- Upcoming posts grouped by day **in each channel's timezone**. Each row: channel (network and name), time, excerpt (first 80 characters), link host(s), and a badge (`Not checked yet`, `No link`, Fresh, Stale, Can't check, Held). Hold and Restore buttons (POST with CSRF).
- Summary bar: post counts, last sync time, next sync time. Disconnected channels are labelled.
- Live badge updates through the per-user SSE stream.
- Phone width (360px), keyboard reachable, badges carry text.
- Static pages: `/privacy`, `/about-checker`.
- Activity log rows: sync started/finished (with the request count), post changes, token refreshes, grant status changes, checks, verdict changes, holds, restores, releases. 30-day retention job.

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P1-01 | For your own account (≥ 2 channels, ≥ 10 upcoming posts), the synced post count and times match Buffer's UI for the 30-day window, in each channel's timezone | Manual comparison, noted below | |
| P1-02 | A steady-state sync for a user with ≤ 50 upcoming posts in one organization costs ≤ 2 HTTP requests. A simulated day at the governed cadence (ADR-0007) plus 3 app opens stays ≤ 12 requests per user | Ledger integration test with mock Buffer | ✅ |
| P1-03 | Change detection tests: new, text edited, link changed, `dueAt` moved, left the queue, channel disconnected | Unit tests | |
| P1-04 | Extraction tests: trailing punctuation, parentheses, multiple links, duplicates, `www.` without a scheme, `metadata` link fields per network, no-link posts | Unit tests (table-driven) | |
| P1-05 | Normalisation tests: tracking parameters stripped from the key but kept for display; `?variant=` kept; host case; default port; fragment; trailing slash | Unit tests | |
| P1-06 | Token safety core: 50 concurrent callers at expiry → exactly 1 token-endpoint call, and all 50 get the new token. Refresh at expiry minus 4 minutes; a 401 with a stale version doesn't refresh. `invalid_grant` → `needs_reconnect`, 1 notification queued, 0 further API calls. A stale-version write is rejected. A DB dump has no plaintext tokens. Logs redact `Authorization`, `access_token` and `refresh_token` | Tests against the mock token server with rotation semantics | ✅ |
| P1-07 | Tenant isolation: two users with overlapping post IDs and URLs → no query returns the other's rows. Every repository function needs `userId` (enforced by signature) | Integration test with two users | ✅ |
| P1-08 | Timeline renders real posts grouped by day in the channel timezone at 360px, keyboard reachable, badges in text | Manual check plus an automated accessibility check | |
| P1-09 | Governor tests: thresholds at 70% and 90% for each window; header vs ledger (the more conservative wins); writes allowed above 90% | Unit tests with a fake clock | |
| P1-10 | Guards: any document or variables containing `shareNow` or `shareNext` throws before sending; a mutation `dueAt` < now + 10 min throws; `deletePost` for a non-sample ID throws | Unit tests | ✅ |
| P1-11 | 429 handling: a read retried once at `Retry-After: 3`, not retried at `Retry-After: 30`; a mutation never retried | Unit tests with mock transport | |
| P1-12 | Activity log: a sync writes started and finished rows (with the request count), each detected change, token refreshes and grant status changes. Rows older than 30 days are deleted by the retention job | Integration test with a fake clock | |
| P1-13 | Privacy (§11): `posts` stores only the excerpt (≤ 80 characters) and a text hash. No analytics scripts on any page. `/privacy` and `/about-checker` are live | Schema test plus a manual check | |
| P1-14 | **Tracer run (real API, ≤ 8 requests):** a post created by hand in Buffer on the throwaway Bluesky channel, about 3 weeks ahead (inside the 30-day sync window; amended 2026-10-30), with an image, linking to the demo product, and deleted after the run. Sync shows it. Demo product set to sold out → the badge shows Stale (tier 1, "sold out"). Hold → Buffer shows it in Drafts with `held: sold out`. Demo product back in stock → Fresh. Restore → scheduled at the exact original time, tag gone, text and image identical. The ledger count equals Buffer's usage counter change | Manual run, noted below with the ledger output | ✅ |
| P1-15 | **Single-post engine (mock Buffer):** WAL and hold rows exist before the edit is sent; the edit resends exactly the just-read text and never `assets` or `metadata`; a changed post (status, `dueAt` or text hash) is not held; restore releases the post with "changed by you in Buffer" when it's no longer a draft, lost its tag, or was deleted (0 edit requests); a failed alias (`InvalidInputError`) leaves the hold `failed`, not `held`; the startup reconciler resolves a sent-but-unreconciled row | Integration tests | ✅ |
| P1-16 | Shopify feed parser contract tests on probe responses: in stock, sold out, variant named in the URL sold out while the product is in stock, custom storefront 404 → `none`. Verdict v0 table: rules 1, 2, 8 and the walled-host rule | Unit tests | |

## Self-check notes (G1)
Recorded 2026-10-30 at phase 2 start, on `main` 6aed89a (PR #2 merged): `npm test` 30 files, 508 tests passing; `npm run typecheck` clean.
- **P1-02** (2026-10-30): PASS. `src/scheduler/tick.test.ts` (simulated governed day plus 3 app opens ≤ 12 requests) and `src/sync/sync.test.ts` (steady-state sync ≤ 2 requests).
- **P1-06** (2026-10-30): PASS. `src/auth/tokenOwner.test.ts` against `test/support/mockTokenServer.ts` (rotation semantics), plus `src/auth/seal.test.ts`.
- **P1-07** (2026-10-30): PASS. `src/db/tenancy.test.ts` (two users, overlapping IDs and URLs; userId-first signature check).
- **P1-10** (2026-10-30): PASS. `src/buffer/guards.test.ts`, `src/buffer/gateway.test.ts`.
- **P1-14** (2026-10-30): PASS. Tracer run on the live site: sold out → Stale → hold (draft with `held: sold out`) → back in stock → Fresh → restore to the exact original time, text and image unchanged; grant row checked (P0-04 closed). Recorded in `CLAUDE.md` (commit 4ec70c6).
- **P1-15** (2026-10-30): PASS. `src/actions/holdEngine.test.ts` (WAL before the edit, text-only resend, changed post skipped, release cases, failed alias, startup reconciler).

## Out of scope
JSON-LD, HTTP-tier and YouTube checkers, shortener resolution, the full verdict engine, auto-hold, batching beyond one post, slot calculation, emails, public demo toggles.

## Risks watched
L1 and L21 (the first hold through the app), L5 (first real refreshes; watch the refresh count), L13 (sync cost), L19 (timezones in grouping), L20, L22 (check the image post in the tracer).
