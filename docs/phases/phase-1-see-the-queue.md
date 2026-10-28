# Phase 1: See the queue

**Dates:** Oct 30 – Nov 1 · **Gate:** G1, Nov 1 · **Spec:** §6 A, B, C; §9; §10 (TS-1 to TS-4, TS-6, TS-7); §11 privacy
**Outcome:** a signed-in user sees every upcoming post, across all organizations and channels, in a timeline grouped by day, with its links extracted and normalised. Hourly syncs refresh tokens safely and stay within budget.

## Entry criteria
- G0 passed: the stack is decided, OAuth works on deployed HTTPS, and the token row is encrypted and versioned.
- The `CLAUDE.md` Commands section is filled in.
- The implementation plan for this phase is written ([docs/implementation/](../implementation/), via the `start-phase` skill).

## Requirements in scope
FR-A2, FR-A3 (TS-1, TS-2, TS-3, TS-4, TS-6, TS-7), FR-A4 (status and stopping actions; the email comes in phase 3), FR-B1 to FR-B4, FR-C1 to FR-C3, FR-C5 (routing table only; checkers come in phase 2), FR-H1 (basic), FR-H3 (partial: counts, last sync), FR-H5 (phone width), FR-J1 (skeleton), §9.4 ledger and governor.

## Work

### W1.1 Data store, schema v1
Tables are listed in [architecture.md](../architecture.md#data-model). Required now: `users`, `grants` (encrypted token pair, `version`, `expiresAt`, `status`: `active | uncertain | needs_reconnect`, lease columns), `organizations`, `channels` (with `timezone`, `postingSchedule`, `isDisconnected`), `posts` (cached fields only: id, channelId, status, dueAt, text excerpt, full text hash, tagIds, `shareMode`, `updatedAt`), `links`, `post_links`, `buffer_requests` (the ledger), `activity_log`.
- Every repository function takes `userId`. There is no unscoped query (spec L20).
- Store only the text excerpt shown in the UI, plus a hash of the full text for change detection (spec §11 privacy). The full text is read fresh before any write.

### W1.2 Token owner (spec §10, [ADR-0003](../decisions/0003-token-ownership.md))
- `getAccessToken(grantId)` is the only way to get a token.
  - It refreshes when `expiresAt − now < 5 min`.
  - It holds an in-process single-flight lock per grant, plus a DB lease (`leaseOwner`, `leaseUntil`, taken by compare-and-set). The lease covers two instances overlapping during a rolling deploy.
  - It writes the new pair with `UPDATE … WHERE version = :old` before returning.
- A 401 from the API calls `reportUnauthorized(grantId, versionUsed)`. That refreshes only if the stored version still equals `versionUsed`, or `expiresAt` has passed.
- `invalid_grant` → `status = needs_reconnect`. Stop all jobs for that user. Enqueue one notification (sent in phase 3). Never loop.
- **Mock token server** for tests with real rotation semantics: reusing a refresh token revokes every token for the grant, so broken code fails loudly.

### W1.3 Buffer client and ledger
- One transport: `POST https://api.buffer.com`, Bearer token from the token owner, JSON `{query, variables}`.
- Every HTTP request writes a ledger row (`userId`, `purpose`, `opCount`, `status`, `rateLimit` headers, `at`) **before** it's sent, and updates the row after.
- 429 handling:
  - Reads retry once only when `Retry-After ≤ 5s`.
  - Mutations are never retried blindly (the hold engine re-reads first, in phase 3).
  - Long waits are surfaced, never slept through.
- Union results: always select `__typename`, the success type, and `… on MutationError { message }` (plus `InvalidInputError`). Normalise into `{ok: true, value} | {ok: false, type, message}`.
- **Transport guard:** reject any outgoing document or variables that contain `shareNow` or `shareNext`. This is invariant 1 enforced at the lowest layer.
- Parse `RateLimit` and `RateLimit-Policy` headers into the governor.

### W1.4 Budget governor v1 (spec §9.4)
- `budgetState(now) → {window: '15m'|'24h'|'30d', used, limit, ratio}[]`, from the ledger plus the latest `RateLimit` header. Take the more conservative of the two.
- Limits: `100 + 10·users` per 15 minutes, `500 + 25·users` per 24 hours, `15000 + 100·min(users, 1000)` per 30 days.
- `syncIntervalFor(state)`: hourly as the base, widened above 70% of any window, scheduled syncs paused above 90%. Holds and restores are always allowed. App-open syncs are allowed while the governor is below 90%.

### W1.5 Sync (FR-B1 to FR-B4)
- On sign-in: one request for organizations and channels (aliased or nested if Q10 allows; otherwise two requests). Cache for the session and refresh daily.
- Per organization, **one document with two aliases**:
  - `upcoming`: `status: [scheduled]`, `dueAt: {start: now, end: now+30d}`, `sort: [{field: dueAt, direction: asc}]`, `first: <max page>`.
  - `held`: `status: [draft]`, `tagIds: <held tag ids>`; skipped when no held tags exist yet.
  - Paginate with `after` only while `hasNextPage`.
- Request only the fields Lastcall uses (see [buffer-api.md](../reference/buffer-api.md#post-fields)).
- Cadence: on sign-in; on app open at most once per 5 minutes per user; scheduled hourly via the governor.
- Change detection against the cache: new, text edited (hash changed), links changed, `dueAt` moved, deleted (missing from the window and not published), published (status changed or left the window after `dueAt`). Update the link index and log each change.

### W1.6 Link extraction and normalisation (FR-C1 to FR-C3, FR-C5)
- Sources: URLs in `text`, `metadata` link fields (`linkAttachment.url`, Instagram `link`, Pinterest `url`).
- Text URL rules:
  - Strip trailing punctuation `.,;:!?)]}'"` unless it's balanced inside the URL (Wikipedia-style parentheses).
  - Ignore `@handles` and `#tags`.
  - Accept bare `www.` hosts by adding `https://`.
- Normalised **match key**:
  - Lowercase the scheme and host. Drop default ports and the fragment.
  - Drop the tracking parameters `utm_*`, `fbclid`, `gclid`, `mc_cid`, `mc_eid`, `igshid`, `ref` (only when the value is a tracker; keep it otherwise).
  - **Keep** `variant` and every other parameter. Keep trailing-slash differences for the fetch, but strip them for the key.
- Keep the original URL for display.
- Shorteners (bit.ly, buff.ly, t.co, tinyurl.com, ow.ly, lnkd.in, rebrand.ly, a starter list in config):
  - Resolve by following redirects (manual redirect handling, at most 5 hops, HEAD then GET fallback) through the polite fetcher.
  - Cache the resolution for 24 hours. Store the chain as evidence.
- The checker routing table (host or path shape → checker id) is a pure function. Checkers arrive in phase 2.

### W1.7 Timeline v1 and pages
- Upcoming posts grouped by day **in each channel's timezone**. Each row shows channel (network icon plus name), time, a text excerpt (first 80 characters), link host(s), and a badge (`Not checked yet` or `No link` in this phase).
- Summary bar: post counts, last sync time, next sync time.
- Disconnected channels are labelled (`isDisconnected`).
- Phone width (360px), keyboard reachable, badges carry text.
- Static pages: `/privacy`, `/about-checker` (UA, rate limits and contact, linked from the UA string).

### W1.8 Activity log skeleton (FR-J1)
Rows for: sync started/finished (with the request count), post changes detected, token refreshes, grant status changes. Visible as a simple list. 30-day retention job.

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P1-01 | For your own account (≥ 2 channels, ≥ 10 upcoming posts), the synced post count and times match Buffer's UI for the 30-day window, in each channel's timezone | Manual comparison, recorded in the gate report | ✅ |
| P1-02 | A steady-state sync for a user with ≤ 50 upcoming posts in one organization costs ≤ 2 HTTP requests. A simulated day at hourly cadence plus 3 app opens stays ≤ 12 requests per user | Ledger integration test with mock Buffer | ✅ |
| P1-03 | Change detection tests: new, text edited, link changed, `dueAt` moved, deleted, published, channel disconnected | Unit tests | |
| P1-04 | Extraction tests: trailing punctuation, parentheses, multiple links, duplicates, `www.` without a scheme, `metadata` link fields per network, no-link posts | Unit tests (table-driven) | |
| P1-05 | Normalisation tests: tracking parameters stripped from the key but kept for display; `?variant=` kept; host case; default port; fragment; trailing slash; shortener chains (fixtures: bit.ly → Shopify product, a 6-hop loop → error) | Unit tests plus recorded redirect fixtures | |
| P1-06 | Token safety core: 50 concurrent callers at expiry → exactly 1 token-endpoint call, and all 50 get the new token. `invalid_grant` → `needs_reconnect`, 1 notification queued, 0 further API calls. A stale-version write is rejected. A DB dump has no plaintext tokens. Logs redact `Authorization`, `access_token` and `refresh_token` | Tests against the mock token server with rotation semantics | ✅ |
| P1-07 | Tenant isolation: two users with overlapping post IDs and URLs → no query returns the other's rows. Every repository function needs `userId` (enforced by type or signature) | Integration test with two users | ✅ |
| P1-08 | Timeline renders real posts grouped by day in the channel timezone at 360px, keyboard reachable, badges in text | Manual check plus an automated accessibility check on the page | |
| P1-09 | Governor tests: thresholds at 70% and 90% for each window; header vs ledger (the more conservative wins); writes allowed above 90% | Unit tests with a fake clock | |
| P1-10 | Transport guard: any document or variables containing `shareNow` or `shareNext` throws before sending | Unit test | |
| P1-11 | 429 handling: a read retried once at `Retry-After: 3`, not retried at `Retry-After: 30`; a mutation never retried | Unit tests with mock transport | |
| P1-12 | Activity log (FR-J1): a sync writes started and finished rows (with the request count), each detected change, token refreshes and grant status changes. Rows older than 30 days are deleted by the retention job | Integration test with a fake clock | |
| P1-13 | Privacy (§11): `posts` stores only the excerpt (≤ 80 characters) and a text hash, never the full text. No analytics scripts on any page. `/privacy` and `/about-checker` are live | Schema test plus a manual check | |

## Out of scope
Checkers, verdicts, holds, emails, demo shop.

## Risks watched
L5 (first real refreshes happen this phase; watch the refresh count), L13 (sync cost), L19 (timezones in grouping), L20.

## Build in public
📣 Post 2: "We fetched real stores", with the probe results.
