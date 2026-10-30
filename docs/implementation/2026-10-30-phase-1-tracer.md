# Phase 1 Implementation Plan: one post, end to end (tracer bullet)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user sees every upcoming post across their organizations and channels with links extracted, syncs stay safe and in budget, and one real post linking to the demo product goes Stale, is held from the timeline, and is restored to its original time with its content unchanged.

**Architecture:** Builds on phase 0's `createApp(deps)` with injected `db`, `fetch`, `now`. New deep modules: `tokenOwner` (the only refresher), the gateway v2 (token, ledger, guards, 429, unions), `syncUser`, `checkLink`, and the hold engine (`hold`, `restore`, `reconcile`). Pure cores (`core/url`, `core/parse`, `core/verdict`, `core/edits`, `core/budget`, `sync/diff`) carry table tests. An in-process scheduler (`tick` every 30 s) derives all work from the database.

**Tech Stack:** Node 22, TypeScript (strict, ESM), Hono + JSX, better-sqlite3, Vitest, tsx. **No new dependencies.** Dates and timezones use `Intl.DateTimeFormat` (Luxon waits for the slot calculator in phase 3). No htmx in this phase: plain HTML forms that POST and redirect.

**Spec:** [docs/phases/phase-1-one-post.md](../phases/phase-1-one-post.md) · [plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md) §6 A, B, C, F2–F3, F7; §8.2 rules 1, 2, 8; §9; §10 (TS-1 to TS-4, TS-6, TS-7); §11 · [ADR-0001](../decisions/0001-hold-is-draft.md), [ADR-0003](../decisions/0003-token-ownership.md), [ADR-0004](../decisions/0004-deterministic-tiered-verdicts.md), [ADR-0005](../decisions/0005-buffer-access-discipline.md), [ADR-0007](../decisions/0007-sync-cadence.md) · [docs/reference/buffer-api.md](../reference/buffer-api.md) · [docs/architecture.md](../architecture.md)

**Branch:** `phase-1-tracer`. **Gate:** G1, Nov 2 (self-checked). Mandatory: P1-02, P1-06, P1-07, P1-10, P1-14, P1-15.

## Global Constraints

Verbatim from the `CLAUDE.md` non-negotiables that apply to this phase:

1. **Never publish.** Never send `shareNow` or `shareNext`. Never restore to a past time or within 10 minutes of now.
2. **Never act on Can't check.** Only a verdict of Stale on the latest check can trigger a hold.
3. **Never change content.** A Buffer edit changes only draft state, `dueAt` and tags. Every `editPost` resends the `text` read from `post(input: {id})` immediately before, in the same job. Never send `assets` or `metadata`.
4. **Respect the user.** Re-read before restoring. If the user changed the post in Buffer, release it and log "changed by you in Buffer" (FR-F7).
5. **Log before writing.** Every Buffer write is logged before it's sent and reconciled after. Treat any `__typename` other than `PostActionSuccess` as a failure, and never trust the post fields of a failed edit.
6. **One token owner per grant.** Only the token owner calls `https://auth.buffer.com/token`. Refresh tokens are single-use, and reusing one revokes the whole grant. Persist the new pair (with a version check) before handing it to anyone. Never retry a refresh with the old token. `invalid_grant` is final.
7. **Secrets.** Never commit the client secret, tokens, third-party API keys or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the gateway (ledger and governor). Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.
9. **Polite fetching.** Identify Lastcall in the User-Agent with a contact URL. At most 1 request per domain per 5 seconds, 10-second timeout, 2 MB cap, obey `Retry-After`. Never log in, solve challenges or evade blocks. Blocked means Can't check, never Stale.
10. **Deterministic verdicts.** Verdicts follow spec §8 rules exactly, in order. No AI, no scoring. Checkers return evidence, and only the verdict engine decides.

Phase-1 readings of these rules:
- **(2) for manual holds:** the Hold button shows only on a Stale post, and `hold()` re-checks that the post verdict is Stale before any request. A manual Restore is always allowed (§8.4).
- **(3) and privacy (§11):** the WAL's `request_body` stores the edit input with `text` replaced by `sha256:<hex>`. Full post text exists only in memory during a sync or a write job.
- **(8) cadence:** ADR-0007. Base scheduled sync every **3 hours**, 6 hours above 70% of any window, paused above 90%. An app-open sync resets the timer. Organizations refresh with the first sync after 24 h, channels the same.
- **(9) in phase 1:** fetcher v0 has the UA, 5 s spacing, 10 s timeout and 2 MB cap. `Retry-After`, caching and challenge detection are phase 2. Until then a 429 or any non-2xx is evidence `none`, so Can't check.
- **Real-API steps** (Tasks 7 and 17) state their cost and need the user's go-ahead. Automated tests use `test/support/mockBuffer.ts` and `mockTokenServer.ts`, never the network.
- **Lean rule:** only what a `P1-nn` criterion needs. Each task adds only the code its tests use.

## Decisions taken at phase start (2026-10-30)

| Topic | Decision |
|---|---|
| G0 | P0-04's deployed grant-row check runs in parallel. The production sign-in in Task 17 also closes it, if it hasn't been done by then |
| `SHOP_HOST` | `lastcall-shop.subash-pandey.com` (A record → `91.99.103.47`, Caddy site block) |
| Walled hosts (D2) | Review list accepted, **Amazon walled** (Can't check). See `WALLED_HOSTS` in Task 6 |
| Sync cadence | 3-hour base, not hourly ([ADR-0007](../decisions/0007-sync-cadence.md)). Spec FR-B3, §9.4 and W1.4 amended |
| Tracer date | The tracer post is dated **~3 weeks ahead**, inside the 30-day sync window, on the throwaway Bluesky channel, and deleted right after the run (P1-14 amended). Phase 4 must handle sample posts dated +6 months (note added to its spec) |
| `RateLimit` header format (Q11) | Observed 2026-10-30: `RateLimit: "110-in-15min"; r=96; t=139, "525-in-1day"; r=511; t=85639, "15100-in-30days"; r=15086; t=2591239` and `RateLimit-Policy: "110-in-15min"; q=110; w=900; pk=:…:, …`. 110 = 100 + 10 × 1 user, so the headers report the **app client's** pool |
| Gateway key | `request(deps, grantId, …)` stays keyed by grant, because sign-in has no user yet. Every caller above it (sync, hold engine, pages) takes `userId` and resolves the grant through `getGrantForUser` |
| Deferred | SSE live badges (no P1 criterion; the page reloads after Hold/Restore/sync). Add to phase 4 with FR-I4. Shortener resolution and the `http` route are phase 2: shorteners route to `unrouted` and show "Not checked yet" |

## Carried into phase 1 (phase 0 reviews) → task

| Item | Task |
|---|---|
| `buffer_requests.grant_id`, backfill `user_id` on attach | 5 |
| Ledger status `0` = uncertain: the reconciler re-reads, never assumes failure | 14 |
| Delete orphan pending grants (`user_id IS NULL`, > 10 min) from the scheduler | 9 |
| A 401 marks the grant `needs_reconnect` (FR-A4) | 4, 5 |
| Static check: `api.buffer.com` only in `gateway.ts`, `auth.buffer.com/token` only in `oauth.ts` | 5 |
| Publish guard narrowing | Not done (no real trip yet). Task 2 pins today's behaviour with a test |
| Validate Buffer response shapes | 7 (sync), 13 (re-read and edit results) |
| `/` page cache replaced by sync data | 15 |
| `<!doctype html>` | 15 |
| More than 30 organizations | Moot: sync sends one document per organization, and channels go inside it (Task 7) |
| Sign-in only on the `REDIRECT_URI` host | 15 |

## Review Focus

1. **A post whose text contains a URL inside parentheses or at the end of a sentence** (`(see https://x.com/a_(b))`, `…/products/tee.`) must index the right URL, or the check runs on a broken link. → Task 6 table rows.
2. **The user edits the post in Buffer between Lastcall's last sync and the Hold click.** The re-read must catch it (hash or `dueAt` differs) and send 0 edits. → Task 14 test "changed since sync → skipped, 0 edits".
3. **A post scheduled late in the evening in a channel timezone west of UTC** (`2026-11-02T03:30Z` in `America/New_York` is Nov 1, 22:30, across the DST change) must group under Nov 1. → Task 15 `groupByDay` test.
4. **The process restarts between sending a hold edit and recording its result.** On boot the post must end up `held` or `failed` according to what Buffer shows, never stuck in `holding`. → Task 14 reconciler test, including ledger status `0`.
5. **A second user in the same Buffer organization** (an agency colleague) syncs the same post IDs. Neither may see or act on the other's rows. → Task 16.

## File map

| File | Responsibility | Task |
|---|---|---|
| `migrations/002-tracer.sql`, `src/db/schema.test.ts` | Schema v1 for phase 1 | 1 |
| `src/buffer/guards.ts` (modify) | Publish, early `dueAt` and `deletePost` guards | 2 |
| `src/core/budget/budget.ts` | `parseRateLimit`, `budgetState`, `syncIntervalFor` | 3 |
| `src/auth/tokenOwner.ts`, `src/auth/oauth.ts` (add `refreshTokens`), `test/support/mockTokenServer.ts` (rotation) | Token owner and its fake | 4 |
| `src/db/activity.ts` | `logActivity`, `listActivity`, `pruneActivity` | 4 (first use), 9 |
| `src/buffer/gateway.ts` (modify), `src/static.test.ts`, `src/db/accounts.ts` (modify) | Gateway v2, the one-door check, ledger backfill | 5 |
| `src/core/url/links.ts`, `src/config.ts` (constants) | `extractLinks`, `matchKey`, `route`; walled hosts, tracking params | 6 |
| `src/buffer/documents.ts` (modify), `src/sync/parse.ts`, `src/sync/diff.ts`, `test/fixtures/buffer/sync-*.json` | Sync document, response validation, change detection | 7 |
| `src/sync/sync.ts`, `src/db/queue.ts`, `test/support/mockBuffer.ts` | `syncUser`, org/channel/post/link repositories, the fake Buffer | 8 |
| `src/scheduler/tick.ts`, `src/server.ts` (modify), `src/web/app.tsx` (sign-in sync) | Cadence, scheduler, retention, orphan grants | 9 |
| `src/core/evidence.ts`, `src/core/parse/shopify.ts`, `src/core/verdict/decide.ts`, `test/fixtures/checkers/shopify/*.json` | Evidence type, Shopify feed parser, verdict v0, post verdict | 10 |
| `src/fetcher/fetcher.ts`, `src/checkers/check.ts`, `src/db/checks.ts` | Fetcher v0, `checkLink`, evidence and verdict repositories | 11 |
| `src/demo/shop.tsx`, `src/web/operator.tsx`, `src/web/session.ts`, `Caddyfile`, `compose.yaml`, `.env.example` | Demo shop v0, operator toggle and "check now"; session reading and CSRF | 12 |
| `src/core/edits/edits.ts`, `src/buffer/documents.ts` (modify), `src/buffer/client.ts` | `holdEdit`, `restoreEdit`; re-read, edit and tag documents; typed calls | 13 |
| `src/actions/holdEngine.ts`, `src/actions/userLock.ts`, `src/db/holds.ts` | Hold, restore, release, reconcile; per-user lock; holds, WAL, held-tag repositories | 14 |
| `src/web/timeline.tsx`, `src/web/pages.tsx` (modify), `src/web/app.tsx` (modify) | Timeline, summary bar, activity page, privacy copy | 15 |
| `src/db/tenancy.test.ts` | Two-user isolation and the userId-first signature check | 16 |
| `scripts/oauth-hold-test.ts` (modify) | New gateway deps; registers its post as a sample for the delete guard | 5 |

Tests sit beside their source as `*.test.ts(x)`. Shared fakes live in `test/support/`.

---

### Task 1: Schema v1 (migration 002)

**Criteria:** P1-13 (schema part), groundwork for P1-07.

**Files:** create `migrations/002-tracer.sql`, `src/db/schema.test.ts`.

**Interfaces:**
- Produces the tables every later task writes. All per-user tables have `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE` and a primary key that **starts with `user_id`**, so two users can hold the same Buffer IDs.

| Table | Columns (beyond `user_id`) |
|---|---|
| `grants` (alter) | `+ lease_owner TEXT`, `+ lease_until TEXT` |
| `buffer_requests` (alter) | `+ grant_id INTEGER` |
| `users` (alter) | `+ last_sync_at TEXT`, `+ orgs_synced_at TEXT` |
| `organizations` | `id, name`; PK `(user_id, id)` |
| `channels` | `id, org_id, name, service, timezone, is_disconnected INTEGER, fetched_at`; PK `(user_id, id)` |
| `posts` | `id, org_id, channel_id, status CHECK IN ('scheduled','draft'), due_at, share_mode, text_excerpt CHECK (length(text_excerpt) <= 80), text_hash, tag_ids (json), updated_at, last_seen_sync, left_queue_at`; PK `(user_id, id)` |
| `links` (shared) | `match_key PK, display_url, checker_id, next_check_at` |
| `post_links` | `post_id, match_key, source CHECK IN ('text','metadata')`; PK `(user_id, post_id, match_key)` |
| `evidence` (shared) | `id PK, match_key, tier, source, says, reason, detail, raw_excerpt, fetched_at` |
| `verdicts` (shared) | `id PK, match_key, verdict CHECK IN ('fresh','stale','cant_check'), reason, tier_used, evidence_ids (json), decided_at` |
| `held_tags` | `org_id, name, tag_id`; PK `(user_id, org_id, name)` |
| `holds` | `id PK, post_id, org_id, channel_id, original_due_at, original_share_mode, tag_ids_before (json), reason, causing_tier, evidence_id, tagless INTEGER, state CHECK IN ('holding','held','failed','restoring','restored','released'), last_error, held_at, updated_at` |
| `buffer_writes` | `id PK, post_id, hold_id, kind CHECK IN ('hold','restore'), request_body, sent_at, result, reconciled_at` |
| `activity_log` | `id PK, at, kind, message, refs (json)`; index `(user_id, at)` |
| `notifications` | `id PK, event, dedupe_key UNIQUE, created_at, sent_at` |
| `sample_posts` | `post_id, created_at`; PK `(user_id, post_id)` |
| `demo_items` (shared) | `id PK, kind, state CHECK IN ('in_stock','sold_out'), updated_at`; seeded with `('lastcall-tee', 'product', 'in_stock', <migration time>)` |

- [ ] **Step 1: Failing tests** in `schema.test.ts` (open `:memory:`):
  - every table above exists;
  - `PRAGMA table_info(posts)` has `text_excerpt` and `text_hash` and **no** column named `text` or `body`;
  - inserting an 81-character `text_excerpt` throws (`CHECK`);
  - inserting the same post `id` for two different users succeeds;
  - `demo_items` has the `lastcall-tee` row, `in_stock`.
- [ ] **Step 2: Run** `npx vitest run src/db/schema.test.ts` → FAIL.
- [ ] **Step 3: Write** `002-tracer.sql` (`ALTER TABLE … ADD COLUMN` for the three existing tables).
- [ ] **Step 4: Run** `npm test && npm run typecheck` → PASS (phase 0 tests still green).
- [ ] **Step 5: Commit** `feat: schema v1 for sync, checks, holds and the activity log`.

### Task 2: Guards v2

**Criteria:** P1-10.

**Files:** modify `src/buffer/guards.ts`, `src/buffer/guards.test.ts`.

**Interfaces:**
- Produces: `assertSafe(document: string, variables: unknown, ctx: { now: Date; deletableIds: ReadonlySet<string> }): void`, throwing `UnsafeRequestError`. Rules, in order:
  1. `shareNow`/`shareNext` anywhere in the document or in any nested string value (unchanged).
  2. When the document starts with `mutation`: any value under a key named `dueAt`, at any depth, that is not a parseable date or is `< ctx.now + 10 min` → throw.
  3. When the document contains `deletePost`: every string value in `variables` must be in `ctx.deletableIds`.

- [ ] **Step 1: Failing tests** (one table):
  - `shareNow` in the document; `shareNext` nested in `variables.input.mode` → throw (existing tests kept).
  - Mutation with `dueAt = now + 9 min 59 s` → throw. `now + 10 min` → OK. `dueAt: 'not a date'` → throw. `dueAt` nested in `{ e0: { dueAt } }` → checked.
  - A **query** with `dueAt: { start: now }` (the sync filter) → OK.
  - `deletePost` with `{ id: 'p1' }` and `deletableIds = {}` → throw; with `{'p1'}` → OK.
  - Pinned behaviour (carried item): a post `text` containing the word `shareNow` → throws. The test name says it documents the known false positive.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Update the one existing caller (`gateway.ts`) to pass `{ now: deps.now(), deletableIds: new Set() }` for now (Task 5 wires the real set).
- [ ] **Step 4: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat: guard early dueAt and non-sample deletePost before sending`.

### Task 3: Budget governor v1

**Criteria:** P1-09.

**Files:** create `src/core/budget/budget.ts`, `src/core/budget/budget.test.ts`.

**Interfaces:**
- Produces:
  - `type Window = 'm15' | 'h24' | 'd30'` with seconds `900 | 86400 | 2592000`.
  - `parseRateLimit(ratelimit: string | null, policy: string | null): Partial<Record<Window, { remaining: number; quota: number; resetSec: number }>>`. Matches each `RateLimit` item `"<name>"; r=<n>; t=<n>` to the `RateLimit-Policy` item with the same name (`q=<n>; w=<n>`), and keys it by `w`. Unknown `w`, missing pieces or garbage → that window is omitted. Never throws.
  - `budgetState(input: { ledger: Record<Window, number>; header: ReturnType<typeof parseRateLimit>; users: number }): Record<Window, { used: number; limit: number; ratio: number }>`. Ledger limits: `100 + 10·users`, `500 + 25·users`, `15000 + 100·min(users, 1000)`. Per window, the more conservative wins: `ratio = max(ledger/limit, (quota − remaining)/quota)`, and `used`/`limit` come from whichever gave that ratio.
  - `syncIntervalFor(state): { scheduledEveryMs: number | null; appOpenAllowed: boolean }`. Let `r` = the max ratio over windows. `r ≤ 0.7` → `{ 3 h, true }`; `0.7 < r ≤ 0.9` → `{ 6 h, true }`; `r > 0.9` → `{ null, false }`. Holds and restores never consult it.

- [ ] **Step 1: Failing tests:**
  - `parseRateLimit` on the observed strings (Decisions table) → `m15 = { remaining: 96, quota: 110, resetSec: 139 }`, `h24` and `d30` likewise. `null`, `''` and `'garbage'` → `{}`.
  - For **each** window: ratio exactly 0.70 → base; 0.71 → widened; 0.90 → widened; 0.91 → paused and `appOpenAllowed: false`.
  - Header more conservative than ledger (ledger 10/110, header remaining 20 of 110) → ratio from the header, `used: 90`. Ledger more conservative → ledger wins.
  - `users: 2000` → `d30` limit is `115000`, not `215000`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (pure, no clock). **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: budget governor with header and ledger windows`.

### Task 4: Token owner and the rotating mock token server

**Criteria:** P1-06 (all of it), P1-12 (token refresh and grant-status rows), FR-A4 (status and stopping; the email is phase 3).

**Files:** create `src/auth/tokenOwner.ts`, `src/auth/tokenOwner.test.ts`, `src/db/activity.ts`. Modify `src/auth/oauth.ts`, `test/support/mockTokenServer.ts`.

**Interfaces:**
- Produces, in `oauth.ts`: `refreshTokens(config: Pick<Config,'clientId'|'clientSecret'>, fetch, refreshToken: string): Promise<TokenPair>`. Form-encoded `grant_type=refresh_token, refresh_token, client_id, client_secret`, 10 s timeout. Errors as `OAuthError` (same code rules as `exchangeCode`).
- Produces, in `activity.ts`: `logActivity(db, userId: number, kind: string, message: string, refs?: Record<string, unknown>, now?: Date): void`, `listActivity(db, userId: number, limit: number)`.
- Produces, in `tokenOwner.ts`:
  ```ts
  export type TokenOwnerDeps = { db: Database; fetch: typeof fetch; now: () => Date; tokenKey: Buffer;
    config: Pick<Config, 'clientId' | 'clientSecret'>; sleep: (ms: number) => Promise<void>; ownerId: string };
  export type AccessToken = { token: string; version: number };
  export type TokenOwner = {
    getAccessToken(grantId: number): Promise<AccessToken>;
    reportUnauthorized(grantId: number, versionUsed: number): Promise<AccessToken>;
    markNeedsReconnect(grantId: number, why: string): void;
  };
  export function createTokenOwner(deps: TokenOwnerDeps): TokenOwner; // one per process; holds the single-flight map
  ```
  - `SignInAgainError` moves here from `gateway.ts` (re-export from the gateway so callers don't change).
  - `getAccessToken`: `needs_reconnect` → throw `SignInAgainError`. `uncertain` → the current token while `expires_at > now`, else `markNeedsReconnect` and throw. `expires_at − now ≥ 5 min` → current token. Otherwise refresh.
  - **Refresh:** single-flight per grant in memory. Then the DB lease: `UPDATE grants SET lease_owner = :me, lease_until = now + 30 s WHERE id = :g AND (lease_until IS NULL OR lease_until < now)`. No lease → poll every 250 ms (via `sleep`) until `version` changes (return the stored token) or the lease expires (retry the lease). With the lease, call `refreshTokens`, then `UPDATE grants SET access_enc, refresh_enc, version = version + 1, expires_at = now + expires_in − 60 s, lease_owner = NULL, lease_until = NULL WHERE id = :g AND version = :v`. **Commit before returning.** Zero rows changed → a stale writer: discard the pair and return the stored token. Log activity `token_refreshed`.
  - `OAuthError('invalid_grant')` → `markNeedsReconnect`. Any other failure (timeout, network, 5xx) → `status = 'uncertain'`, never resend the old refresh token, and throw `SignInAgainError` only once the current access token has expired.
  - `markNeedsReconnect(grantId, why)`: set the status, insert one `notifications` row (`event = 'reconnect'`, `dedupe_key = 'reconnect:<grantId>'`, `INSERT OR IGNORE`), and log activity `grant_status`.
  - `reportUnauthorized(grantId, versionUsed)`: if the stored `version !== versionUsed` and `expires_at > now`, return the stored token (someone already refreshed). Otherwise refresh through the same path.
- Mock token server, extended: refresh grants with **real rotation**. Each refresh token works once. Reusing a spent one **revokes the whole chain** (every access and refresh token in it) and answers `invalid_grant`. New methods: `seedGrant(): TokenPair`, `isAccessTokenValid(token): boolean`, `refreshCalls` (a count), `hold(): () => void` (park token responses until released, for the concurrency test), and `failNext(kind: 'invalid_grant' | 'network')`.

- [ ] **Step 1: Failing tests** (`tokenOwner.test.ts`, fake clock, `:memory:` DB, grant row from `seedGrant()` via `insertPendingGrant` + `attachGrant`):
  - **50 concurrent callers at expiry:** `hold()` the server, call `getAccessToken` 50 times, release → `refreshCalls === 1`, all 50 got the same new token, it `isAccessTokenValid`, and `version === 2`.
  - **Two owners (two `createTokenOwner` instances, same DB) at expiry** → still exactly 1 refresh (the lease), and both get the new token.
  - Timing: at `expires_at − 6 min` → no refresh. At `expires_at − 4 min` → refresh.
  - `reportUnauthorized(g, 1)` after the version moved to 2 → 0 refreshes, returns the v2 token.
  - `failNext('invalid_grant')` → status `needs_reconnect`, exactly 1 `notifications` row, a `grant_status` activity row. A second `getAccessToken` → throws with **0** token calls. A second `markNeedsReconnect` → still 1 notification.
  - `failNext('network')` → status `uncertain`, `refreshCalls === 1`. Calling again before expiry returns the old token with no new call. After expiry → `needs_reconnect`. The old refresh token was **never** sent twice (`refreshCalls` stays 1).
  - **Stale writer:** bump `version` behind the owner's back during a held refresh → the owner's `UPDATE` changes 0 rows, and the stored pair is the one written behind its back.
  - **DB dump:** after 3 refreshes, `JSON.stringify` of every row in every table contains neither `MOCK_ACCESS_PREFIX` nor `MOCK_REFRESH_PREFIX`.
  - **Log redaction:** spy on `console.log/info/warn/error` for the whole file. No captured line contains a mock token prefix, `authorization`, `access_token` or `refresh_token`.
  - `token_refreshed` activity row exists after a refresh, with `refs.grantId`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** the server extension, `refreshTokens`, `activity.ts`, then `tokenOwner.ts`. **Step 4: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat: token owner with single-flight, lease and versioned commit`.

### Task 5: Gateway v2

**Criteria:** P1-11, P1-10 (wired), P1-06 (401 path), carried items (ledger `grant_id`, static check).

**Files:** modify `src/buffer/gateway.ts`, `src/buffer/gateway.test.ts`, `src/db/accounts.ts`, `src/web/app.tsx` (deps only), `scripts/oauth-hold-test.ts`, `scripts/oauth-hold-test.test.ts`. Create `src/static.test.ts`.

**Interfaces:**
- Consumes: `TokenOwner` (Task 4), `assertSafe` (Task 2).
- Produces:
  ```ts
  export type GatewayDeps = { db: Database; fetch: typeof fetch; now: () => Date; tokens: TokenOwner; sleep: (ms: number) => Promise<void> };
  export function request<T>(deps: GatewayDeps, grantId: number, document: string, variables: Record<string, unknown>,
    purpose: string, opts?: { partial?: boolean }): Promise<T>;
  export class RateLimitedError extends Error { readonly retryAfterSec: number }
  export type AliasResult<T> = { ok: true; value: T } | { ok: false; type: string; message: string };
  export function toResult<T>(node: unknown, successType: string, field: string): AliasResult<T>;
  ```
  - Guard context: `deletableIds` = `sample_posts.post_id` for the grant's user (empty for a pending grant).
  - Ledger row before sending: `(user_id, grant_id, purpose, at)`. `attachGrant` now also runs `UPDATE buffer_requests SET user_id = ? WHERE grant_id = ? AND user_id IS NULL`.
  - **401:** call `tokens.reportUnauthorized(grantId, versionUsed)`. A query retries **once** with the returned token (a new ledger row). A second 401 → `tokens.markNeedsReconnect(grantId, '401 after refresh')` and throw `SignInAgainError`. A mutation never retries: throw `SignInAgainError`.
  - **429:** `Retry-After` in seconds. A query with `Retry-After ≤ 5` → `sleep(n * 1000)`, then one retry (a new ledger row). Anything else, including every mutation → throw `RateLimitedError(n)`. Never sleep more than 5 s.
  - `partial: true`: GraphQL `errors` whose `path[0]` names an alias don't throw. That alias comes back as `null`. Errors without a path still throw.
  - `toResult`: `__typename === successType` and `node[field]` present → `ok`. Anything else → `{ ok: false, type: __typename ?? 'missing', message: node.message ?? '' }`.
- `oauth-hold-test.ts`: builds a token owner, and after `createPost` succeeds it inserts the new post into `sample_posts` so `deletePost` passes the guard. Its cost stays 7.

- [ ] **Step 1: Failing tests** (extend `gateway.test.ts`; mock token server + a scripted fake `fetch`):
  - The ledger row has `grant_id`; `attachGrant` backfills `user_id` for that grant's sign-in rows.
  - 429 `Retry-After: 3` on a query → `sleep(3000)` once, 2 ledger rows, returns data. `Retry-After: 30` → throws `RateLimitedError(30)`, 1 row, no sleep. A mutation with `Retry-After: 1` → throws, 1 row.
  - 401 on a query, then 200 → `reportUnauthorized` called with the version used, 2 rows, returns data. 401 then 401 → `needs_reconnect`. A mutation 401 → 1 row, throws, no retry.
  - `deletePost` for an ID in `sample_posts` → sent. For any other ID → `UnsafeRequestError`, 0 rows, 0 fetches.
  - `partial: true` with `{ data: { p0: null, p1: {…} }, errors: [{ path: ['p0'] }] }` → returns both aliases, `p0 === null`.
  - `toResult` table: success, `InvalidInputError` with message, missing `__typename`, `PostActionSuccess` without `post` → not ok.
  - `src/static.test.ts`: read every `src/**/*.ts(x)` file except tests. `api.buffer.com` appears only in `src/buffer/gateway.ts`; `auth.buffer.com/token` only in `src/auth/oauth.ts`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** Wire `createTokenOwner` in `server.ts` and pass `tokens` and `sleep` through `AppDeps` (`app.tsx` builds `GatewayDeps` from them). Update `oauth-hold-test.ts` and its test.
- [ ] **Step 4: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat: gateway uses the token owner, retries reads on 429 and 401 once, scopes deletes`.

### Task 6: Link extraction, match keys and routing

**Criteria:** P1-04, P1-05, FR-C5.

**Files:** create `src/core/url/links.ts`, `src/core/url/links.test.ts`. Modify `src/config.ts` (constants only).

**Interfaces:**
- Produces:
  ```ts
  export type ExtractedLink = { url: string; source: 'text' | 'metadata' };
  export function extractLinks(text: string, metadata: unknown): ExtractedLink[]; // deduped by matchKey, first appearance wins, text before metadata
  export function matchKey(url: string): string;
  export type CheckerId = 'shopify-feed' | 'walled' | 'unrouted';
  export function route(url: string): CheckerId;
  ```
- `config.ts` constants:
  - `TRACKING_PARAMS = ['fbclid','gclid','mc_cid','mc_eid','igshid']` plus the prefix `utm_`.
  - `WALLED_HOSTS = ['etsy.com','etsy.me','ebay.com','ebay.co.uk','ebay.de','ebay.com.au','ebay.ca','walmart.com','depop.com','payhip.com','ko-fi.com','redbubble.com','stan.store','facebook.com','fb.com','fb.me','instagram.com','linkedin.com','lnkd.in','amazon.com','amazon.co.uk','amazon.de','amazon.ca','amazon.com.au','amazon.fr','amazon.it','amazon.es','amazon.co.jp','amazon.in','amzn.to','amzn.eu','a.co']`. A host matches when it equals an entry or ends with `.` + entry.
- Rules:
  - **Text:** match `https?://…` and bare `www.…` (which gets `https://`). Stop at whitespace. Then strip trailing `.,;:!?'"` repeatedly, and a trailing `)`, `]` or `}` only while the URL has more closers than openers of that kind. Never match inside `@handle` or `#tag` tokens.
  - **Metadata:** string fields `linkAttachment.url`, `link` and `url` on the metadata object, whatever its `__typename`. Other shapes are ignored, and `null` metadata is fine.
  - **`matchKey`:** `new URL` lowercases the scheme and host and drops default ports. Drop the fragment. Drop the tracking params (keep every other param, in its original order, `variant` included). Strip one trailing `/` from the serialised key (so `https://x.com/` → `https://x.com`). Unparseable → return the input unchanged.
  - **`route`:** a walled host → `walled`. A path matching `^(/[a-z]{2}(-[a-z]{2,4})?)?(/collections/[^/]+)?/products/[^/.]+/?$` (case-insensitive) → `shopify-feed`. Everything else → `unrouted`.

- [ ] **Step 1: Failing tests** (`it.each` tables):
  - Extraction: `Buy it: https://shop.com/products/tee.` → `https://shop.com/products/tee`. `(see https://en.wikipedia.org/wiki/Tee_(shirt))` → `…/Tee_(shirt)`. `https://a.com/x, https://b.com/y!` → two links. The same URL twice, and once with `?utm_source=x` → one link (the first original). `www.shop.com/p` → `https://www.shop.com/p`. `@shop.bsky.social` and `#sale` → none. A post with no links → `[]`. Bluesky `{ __typename: 'BlueskyPostMetadata', linkAttachment: { url } }`, Instagram `{ link }`, Pinterest `{ url }` → `source: 'metadata'`. `linkAttachment: null` → none. A metadata URL also in the text → one link, `source: 'text'`.
  - `matchKey`: `?utm_source=a&variant=123&utm_medium=b` → `?variant=123`, and the display URL is unchanged. `HTTPS://Shop.COM:443/Products/Tee` → `https://shop.com/Products/Tee`. `#reviews` dropped. Trailing slash stripped. `?b=2&a=1` keeps its order. `fbclid`, `gclid`, `mc_cid`, `mc_eid`, `igshid` dropped.
  - `route`: `/products/tee`, `/en-gb/products/tee`, `/collections/summer/products/tee` → `shopify-feed`. `/products/tee.js` and `/products` → `unrouted`. `www.etsy.com/listing/1`, `smile.amazon.co.uk/dp/x`, `amzn.to/abc` → `walled`. `notetsy.com` → not walled. `bit.ly/x` → `unrouted`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: link extraction, match keys and checker routing`.

### Task 7: Sync document, response validation and change detection (+ real fixtures, ~2–3 requests)

**Criteria:** P1-03, FR-B1, FR-B2, carried item (validate response shapes). Answers Q9.

**Files:** modify `src/buffer/documents.ts`. Create `src/sync/parse.ts`, `src/sync/parse.test.ts`, `src/sync/diff.ts`, `src/sync/diff.test.ts`, `test/fixtures/buffer/sync-page.json`, `test/fixtures/buffer/sync-page-2.json`.

**Interfaces:**
- Produces, in `documents.ts`:
  - `PAGE_SIZE: number`: 100 if Step 1 confirms it, else 50.
  - `syncDocument(opts: { channels: boolean; held: boolean }): string`, operation `Sync`. Variables `$org, $start, $end, $first, $after` (+ `$heldTags: [TagId!]!` when `held`). Aliases: `channels: channels(input:{organizationId:$org}) { id name service timezone isDisconnected }` when `channels`; `upcoming: posts(first:$first, after:$after, input:{organizationId:$org, filter:{status:[scheduled], dueAt:{start:$start,end:$end}}, sort:[{field:dueAt,direction:asc}]})`; `held: posts(first:$first, input:{organizationId:$org, filter:{status:[draft], tagIds:$heldTags}})` when `held`. Node fields: `id status dueAt text channelId shareMode updatedAt tags { id name } metadata { __typename <link fragments> }`.
  - `<link fragments>`: one `... on <Type> { linkAttachment { url } }` (or `{ link }`, `{ url }`) per `PostMetadata` union member that has those fields. **Take the member names from the Buffer reference (load the `buffer-api` skill), not from memory.** Only `BlueskyPostMetadata.linkAttachment` is verified so far.
  - The ACCOUNT document is unchanged. Remove `channelsDocument` once Task 15 deletes its last caller.
- Produces, in `parse.ts`: `parseSyncPage(data: unknown): SyncPage`. Throws `BufferError(200, 'malformed sync response: <path>')` on any shape mismatch (missing `edges`, non-string `id`, unparseable `dueAt`, …).
  ```ts
  export type SyncedPost = { id: string; channelId: string; status: 'scheduled' | 'draft'; dueAt: string; shareMode: string;
    text: string; tagIds: string[]; metadata: unknown };
  export type SyncedChannel = { id: string; name: string; service: string; timezone: string; isDisconnected: boolean };
  export type SyncPage = { channels?: SyncedChannel[]; upcoming: SyncedPost[]; held: SyncedPost[]; next: string | null };
  ```
- Produces, in `diff.ts` (pure):
  ```ts
  export type CachedPost = { id: string; dueAt: string; textHash: string; linkKeys: string[]; inQueue: boolean };
  export type FreshPost = { id: string; dueAt: string; textHash: string; linkKeys: string[] };
  export type Change = { kind: 'new' | 'text_edited' | 'links_changed' | 'due_moved' | 'left_queue'; postId: string }
    | { kind: 'channel_disconnected'; channelId: string };
  export function diffSync(before: { posts: CachedPost[]; channels?: { id: string; isDisconnected: boolean }[] },
    after: { posts: FreshPost[]; channels?: { id: string; isDisconnected: boolean }[] }): Change[];
  ```
  A post can produce several changes (`text_edited` and `links_changed`). `left_queue` only fires for cached posts with `inQueue: true` that are missing from `after`. `channel_disconnected` only fires when both sides have channels and a channel flips from `false` to `true`.

- [ ] **Step 1: Record real responses (real API, 2 requests; 3 if `first: 100` is refused). Ask the user first.** Make sure the throwaway Bluesky channel has at least 2 scheduled posts within 30 days, one with a link card, and get the go-ahead. Then run a one-off script from the scratchpad (not committed) through the Task 5 gateway with the local grant: `ACCOUNT`, then `syncDocument({ channels: true, held: false })` for the first organization with `first: 100`. If Buffer rejects 100, record the error and retry with 50. Replace any personal text and names by hand, keep URLs and IDs, and save to `sync-page.json`. Hand-build `sync-page-2.json` (the second page, `hasNextPage: false`) from the same shape. Record the page-size answer in [open-questions.md](../open-questions.md) Q9 and the reference, and report the ledger count.
- [ ] **Step 2: Failing tests:**
  - `parseSyncPage(sync-page.json)` → the posts, channels and `next` match the fixture. Each malformed variant (drop `edges`; `id: 5`; `dueAt: 'x'`; `status: 'sent'`) → throws `BufferError` naming the path.
  - `diffSync` table, one row per kind: new; text edited (hash differs); links changed; `dueAt` moved; left the queue; channel disconnected; an unchanged post → `[]`; a post already `inQueue: false` and still missing → `[]`; text and links both changed → 2 changes.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 6: Commit** `feat: sync document, response validation and change detection`.

### Task 8: `syncUser`, queue repositories and the mock Buffer

**Criteria:** P1-02 (steady-state cost), P1-03 (applied), P1-12 (sync rows), FR-B1 to FR-B4, FR-A2.

**Files:** create `src/sync/sync.ts`, `src/sync/sync.test.ts`, `src/db/queue.ts`, `test/support/mockBuffer.ts`.

**Interfaces:**
- Produces, in `test/support/mockBuffer.ts`: `createMockBuffer(tokens: { isAccessTokenValid(t: string): boolean })` → `{ fetch, state, requests }`. `state` holds `account`, `organizations`, `channels`, `posts` (full text, tags, metadata, status, dueAt) and `tags`. It dispatches on the operation name in the document (`Account`, `Sync`, `ReadPosts`, `EditPosts`, `CreateTag`, `DeletePost`) and answers from `state` with the documented response shapes: pagination by `first`/`after`, `held` filtered by `tagIds`, `editPost` applying only `text`, `saveToDraft`, `mode`, `dueAt` and `tagIds`. Invalid access token → 401. `requests` records `{ operation, variables }` for assertions. `failNext(alias, typename, message)` injects one union failure. Non-Buffer URLs go to the token server's fetch.
- Produces, in `queue.ts` (every function takes `(db, userId, …)`):
  `saveOrganizations(db, userId, orgs: {id; name}[], now)`, `listOrganizations(db, userId)`, `upsertChannels(db, userId, orgId, channels: SyncedChannel[], now)`, `channelsFetchedAt(db, userId, orgId): Date | undefined`, `cachedPosts(db, userId, orgId): CachedPost[]`, `applyPosts(db, userId, orgId, posts: (FreshPost & { channelId; status; shareMode; excerpt; tagIds; links: ExtractedLink[] })[], syncId: string, now)` (one transaction: upsert posts, replace `post_links`, insert new `links` with `checker_id = route(url)` and `next_check_at = now`, set `left_queue_at` on cached posts missing from this sync, except posts with a live hold), `heldTagIds(db, userId, orgId): string[]`.
- Produces, in `sync.ts`:
  ```ts
  export type SyncDeps = { db: Database; gateway: GatewayDeps; now: () => Date };
  export type SyncTrigger = 'sign-in' | 'app-open' | 'scheduled';
  export function syncUser(deps: SyncDeps, userId: number, trigger: SyncTrigger): Promise<{ requests: number; changes: number }>;
  ```
  - Single-flight per user: a second call while one runs returns the same promise.
  - Logs `sync_started`, then reads organizations with `ACCOUNT` only if `orgs_synced_at` is unset or older than 24 h (sign-in already saved them, Task 9). Then per organization, one `Sync` document: `channels` when `channelsFetchedAt` is missing or older than 24 h, `held` when `heldTagIds` is non-empty, then `upcoming` pages only while `next`. The window is `now` → `now + 30 days`.
  - Per post: `textHash = sha256(text)` (hex), `excerpt` = the first 80 code points, `links = extractLinks(text, metadata)`. Then `diffSync` → `applyPosts` → one activity row per change (`post_new`, `post_edited`, `post_links_changed`, `post_due_moved`, `post_left_queue`, `channel_disconnected`). Logs `sync_finished` with `refs.requests` = this user's ledger rows since `sync_started`. Sets `users.last_sync_at`.
  - Errors: `SignInAgainError` → rethrow. `BufferError`/`RateLimitedError` → log `sync_failed` and rethrow.

- [ ] **Step 1: Failing tests** (mock Buffer + mock token server, fake clock):
  - **P1-02:** one organization, 50 scheduled posts within 30 days, channels fetched 1 h ago, orgs fresh → `syncUser(…, 'scheduled')` adds exactly **1** ledger row (≤ 2). With 120 posts and `PAGE_SIZE = 100` → 2 rows. Stale channels → still 1 row (channels ride in the same document).
  - First sync: 3 posts, one with no link, one with a Bluesky link card → 3 `posts` rows with excerpts ≤ 80 characters, `post_links` from both text and metadata, and `links.next_check_at = now`.
  - Change detection applied: edit text, move `dueAt` and delete one post in `state`, then sync again → the matching activity rows, and `left_queue_at` set on the deleted one.
  - A held draft with a `held:` tag in `state` and a `held_tags` row → returned through the `held` alias and not marked `left_queue`. No `held_tags` row → the document has no `held` alias.
  - Activity: `sync_started` and `sync_finished` with `refs.requests`.
  - `posts` never contains the full text: a 300-character post → the stored excerpt is exactly its first 80 characters.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** `mockBuffer.ts`, `queue.ts`, `sync.ts`. **Step 4: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat: sync upcoming and held posts per organization with change detection`.

### Task 9: Cadence, scheduler, retention and orphan grants

**Criteria:** P1-02 (simulated day), P1-12 (retention), FR-B3, carried item (orphan grants).

**Files:** create `src/scheduler/tick.ts`, `src/scheduler/tick.test.ts`. Modify `src/server.ts`, `src/web/app.tsx` (sign-in), `src/db/activity.ts` (`pruneActivity`).

**Interfaces:**
- Consumes: `syncUser`, `budgetState`, `parseRateLimit`, `syncIntervalFor`.
- Produces:
  ```ts
  export type SchedulerDeps = SyncDeps & { checkDueLinks?: () => Promise<void>; reconcile?: () => Promise<void> };
  export function currentBudget(db: Database, now: Date): ReturnType<typeof budgetState>; // ledger counts per window over all rows, latest headers whose reset hasn't passed, users = grants with status 'active'
  export function tick(deps: SchedulerDeps): Promise<void>;
  export function maybeAppOpenSync(deps: SyncDeps, userId: number): Promise<void>; // skips if last_sync_at < 5 min ago or !appOpenAllowed
  export function startScheduler(deps: SchedulerDeps, everyMs = 30_000): () => void; // no overlapping ticks
  ```
  - `tick`: (1) for each user with an `active` grant where `last_sync_at` is null or older than `scheduledEveryMs` (none when paused) → `syncUser(…, 'scheduled')`, one user at a time, errors logged per user. (2) `checkDueLinks?.()` (Task 11). (3) `reconcile?.()` (Task 14). (4) at most once per hour: `pruneActivity(db, now − 30 days)` and `DELETE FROM grants WHERE user_id IS NULL AND created_at < now − 10 min`.
  - `pruneActivity(db, before: Date): number` is a shared housekeeping job and is the one `activity.ts` export without `userId`. Task 16's signature check allows it by name.
  - Sign-in callback: after `attachGrant`, `saveOrganizations` from the account read already made (and set `orgs_synced_at`), then `await syncUser(…, 'sign-in')`. A sync failure still redirects to `/`, since the timeline shows the failure.
- [ ] **Step 1: Failing tests** (fake clock, mock Buffer, one org, 40 posts):
  - **P1-02 simulated day:** sign-in at 00:00, `tick` every 30 s for 24 h, `maybeAppOpenSync` at 08:10, 12:40 and 19:05 (plus a no-op call at 12:42) → the user's ledger rows for the day ≤ **12**. Also assert the exact expected count, so a cadence change is noticed.
  - Ledger at 75% of `m15` → the next scheduled sync waits 6 h. At 95% → no scheduled sync, and `maybeAppOpenSync` makes 0 requests.
  - A grant with `needs_reconnect` is never synced.
  - Retention: activity rows at `now − 31 days` and `now − 29 days` → after `tick`, only the 29-day row remains. An orphan pending grant 11 minutes old is deleted; one 9 minutes old is kept.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** In `server.ts`, start the scheduler after boot. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: scheduler with governed sync cadence, retention and orphan-grant cleanup`.

### Task 10: Evidence, Shopify feed parser and verdict v0

**Criteria:** P1-16, FR-D1, FR-C3.

**Files:** create `src/core/evidence.ts`, `src/core/parse/shopify.ts`, `src/core/parse/shopify.test.ts`, `src/core/verdict/decide.ts`, `src/core/verdict/decide.test.ts`, `test/fixtures/checkers/shopify/{in-stock,sold-out,variant-sold-out,no-feed}.json`.

**Interfaces:**
- Produces:
  ```ts
  // core/evidence.ts
  export type Says = 'available' | 'unavailable' | 'gone' | 'moved' | 'none';
  export type Evidence = { tier: 1 | 2 | 3 | 4; source: string; says: Says; reason?: string; detail: string; rawExcerpt: string; fetchedAt: Date };
  // core/parse/shopify.ts
  export function parseShopifyJs(res: { status: number; body: string }, variantId: string | null, fetchedAt: Date): Evidence;
  // core/verdict/decide.ts
  export type VerdictValue = 'fresh' | 'stale' | 'cant_check';
  export type Verdict = { verdict: VerdictValue; reason: string; tierUsed: number | null };
  export function decide(evidence: Evidence[], previous: Verdict | undefined, now: Date): Verdict; // phase 2 keeps this signature
  export function postVerdict(links: (VerdictValue | undefined)[]): VerdictValue | 'unchecked' | 'no_link';
  ```
  - `parseShopifyJs`: `source: 'shopify-feed'`, tier 1. On 200 + JSON with a boolean `available`: if `variantId` is set, find `variants[].id` with `String(id) === variantId`. Found → its `available`; not found → `none`, "variant not found". No variant → the product's `available`. `false` → `unavailable`, `reason: 'sold out'`. 404 → `none`, "no feed". Other status → `none`, `HTTP <n>`. Bad JSON → `none`, "unreadable feed". `rawExcerpt` like `available=false variants=13`, at most 200 characters.
  - `decide` v0, first match wins: (1) any tier-1 `unavailable`/`gone` → `stale`, reason from the evidence. (2) any tier-1 `available` → `fresh`, "in stock". (walled) any evidence with `source: 'walled-host'` → `cant_check`, "this site doesn't allow automated checks". (8) everything else → `cant_check`, reason = the first evidence `detail`, or "no readable data". `previous` and `now` are unused in v0.
  - `postVerdict`: `[]` → `no_link`. Any `stale` → `stale`. Else any `undefined` → `unchecked`. Else any `cant_check` → `cant_check`. Else `fresh`.
- [ ] **Step 1: Capture contract fixtures (0 Buffer requests).** From `plans/probe/results.json` pick a Shopify URL with `expect: in`, one with `expect: out`, one whose `shopifyJs.status` is 404, and, for the variant case, an in-stock product with at least one sold-out variant. Fetch each `/products/<handle>.js` once with the Lastcall UA. Trim each body to `id, handle, available, variants[{id, available}]`. Save as `{ "source": "<url>", "capturedAt": "<iso>", "status": n, "body": "<json string>" }`.
- [ ] **Step 2: Failing tests:** in stock → `available`. Sold out → `unavailable`/"sold out". The sold-out variant of the in-stock product → `unavailable`, and the same product with no variant → `available`. No feed (404) → `none`/"no feed". An unknown variant → `none`. `decide` table: rules 1, 2, walled and 8, plus "tier-1 unavailable beats a tier-1 available from another source" (rule order), and `[]` → `cant_check`. `postVerdict` table.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat: Shopify feed parser and tier-1 verdict rules`.

### Task 11: Fetcher v0 and the check job

**Criteria:** FR-D2 (v0 subset), W1.7 check scheduler, P1-12 (check and verdict rows), checks cost 0 Buffer requests.

**Files:** create `src/fetcher/fetcher.ts`, `src/fetcher/fetcher.test.ts`, `src/checkers/check.ts`, `src/checkers/check.test.ts`, `src/db/checks.ts`. Modify `src/server.ts` (wire `checkDueLinks` into the scheduler).

**Interfaces:**
- Produces:
  ```ts
  export type FetchResult = { ok: true; status: number; finalUrl: string; body: string } | { ok: false; error: 'timeout' | 'network' | 'oversized' };
  export function createFetcher(deps: { fetch: typeof fetch; now: () => Date; sleep: (ms: number) => Promise<void>; userAgent: string }):
    (url: string) => Promise<FetchResult>;
  // checks.ts (shared tables, no userId)
  export function dueLinks(db, now: Date, limit: number): { matchKey: string; displayUrl: string; checkerId: CheckerId }[]; // next_check_at ≤ now and on ≥ 1 post with left_queue_at IS NULL; never 'unrouted'
  export function saveCheck(db, matchKey: string, evidence: Evidence[], verdict: Verdict, now: Date): { changed: boolean; previous?: Verdict };
  export function latestVerdict(db, matchKey: string): (Verdict & { decidedAt: Date }) | undefined;
  export function usersLinkedTo(db, matchKey: string): number[];
  // check.ts
  export type CheckDeps = { db: Database; fetchPage: (url: string) => Promise<FetchResult>; now: () => Date };
  export function checkLink(deps: CheckDeps, link: { matchKey: string; displayUrl: string; checkerId: CheckerId }): Promise<Verdict>;
  export function checkDueLinks(deps: CheckDeps): Promise<number>;
  ```
  - Fetcher: header `user-agent: Lastcall/1.0 (+<APP_BASE_URL>/about-checker)`, `redirect: 'follow'`, `AbortSignal.timeout(10_000)`, no cookie header. The body is read as a stream and abandoned (`oversized`) past 2 097 152 bytes. Per-host spacing: in a closure `Map<host, nextAllowedMs>`, wait `nextAllowed − now` with `sleep`, then set `now + 5000`.
  - `checkLink`: `walled` → evidence `{ tier: 4, source: 'walled-host', says: 'none', detail: 'walled host' }` with no fetch. `shopify-feed` → fetch `<origin>/products/<handle>.js` (locale and collection prefixes dropped), `variantId` from `?variant=`. A failed fetch → `none` with the error as `detail`. Then `decide`, then `saveCheck`, then `links.next_check_at = now + 15 min`. For each user in `usersLinkedTo`: activity `check`, plus `verdict_changed` when `changed`.
- [ ] **Step 1: Failing tests:**
  - Fetcher: the UA header is sent. Two calls to the same host → `sleep(5000)` before the second, while a different host doesn't wait. A 3 MB body → `oversized`. A never-resolving fetch → `timeout` (fake `AbortSignal` via a rejecting fetch).
  - `checkLink` against a fake `fetchPage` serving the Task 10 fixtures: sold out → `stale`/"sold out", 1 evidence row, 1 verdict row, `next_check_at = now + 15 min`. A second check with the same answer → `changed: false`, no `verdict_changed` row. In stock afterwards → `verdict_changed`. A walled link → `cant_check` with 0 fetches. `?variant=` is passed through.
  - `checkDueLinks` skips `unrouted` links and links whose only posts left the queue.
  - **0 Buffer requests:** the ledger row count is unchanged across all of the above.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: polite fetcher v0 and the link check job`.

### Task 12: Demo shop v0 and operator controls

**Criteria:** FR-I1 (one product), W1.7 operator toggle and "check now"; enables P1-14.

**Files:** create `src/demo/shop.tsx`, `src/demo/shop.test.tsx`, `src/web/operator.tsx`, `src/web/operator.test.tsx`, `src/web/session.ts`, `src/web/session.test.ts`. Modify `src/config.ts` (+ `shopHost`, `operatorAccountId`), `src/config.test.ts`, `src/db/accounts.ts` (`getUser` also returns `bufferAccountId`), `src/web/app.tsx` (host dispatch; `/` uses `readSession`), `Caddyfile`, `compose.yaml`, `.env.example`, `README.md` (Deploy: the second A record).

**Interfaces:**
- Config: `SHOP_HOST` (required, a bare host such as `lastcall-shop.subash-pandey.com`), `OPERATOR_BUFFER_ACCOUNT_ID` (optional; when unset, operator routes 404).
- Produces, in `session.ts` (Task 15 consumes these):
  ```ts
  export function readSession(c: Context, deps: AppDeps): Promise<{ user: { id: number; email: string; sessionEpoch: number; bufferAccountId: string }; grant: NonNullable<ReturnType<typeof getGrantForUser>> } | undefined>; // the phase 0 cookie check, moved out of app.tsx
  export function csrfToken(secret: string, userId: number, epoch: number): string;   // base64url HMAC-SHA256 of `csrf.<userId>.<epoch>`
  export function verifyCsrf(secret: string, userId: number, epoch: number, token: string | undefined): boolean; // timingSafeEqual
  ```
- Produces: `createShopApp(deps: { db; now }): Hono`, mounted when `Host` (port stripped) equals `config.shopHost`. Routes:
  - `GET /products/:handle.js` → `{ id: 9000001, handle, title, available, variants: [{ id: 9100001, available }] }` with `available = state === 'in_stock'`.
  - `GET /products/:handle` → an HTML product page with one `<script type="application/ld+json">` Product with an `Offer` whose `availability` is `https://schema.org/InStock` or `OutOfStock`. Unknown handle → 404.
- Operator page `GET /operator` (session user's `buffer_account_id === operatorAccountId`, else 404): the demo item's state with a toggle form, and a "Check now" form. `POST /operator/demo/:id` (body `state=in_stock|sold_out`, hidden `csrf` checked with `verifyCsrf`) updates `demo_items` and sets `next_check_at = now` for links whose host is `SHOP_HOST`. `POST /operator/check-now` sets `next_check_at = now` for every link and runs `checkDueLinks`.
- `Caddyfile`: a second site block `{$SHOP_HOST} { reverse_proxy app:8080 }`. `compose.yaml`: pass `SHOP_HOST` to Caddy like `APP_HOST`.
- [ ] **Step 1: Failing tests:** `csrfToken` round-trips through `verifyCsrf`, and a token for another user or epoch fails. The `.js` and HTML shapes for both states. `parseShopifyJs` on the demo's own `.js` → `available`, then `unavailable` after the toggle (a contract test between the demo and the parser). Host dispatch: `/products/lastcall-tee.js` on `APP_HOST` → 404, on `SHOP_HOST` → 200. Operator routes → 404 for a non-operator and for a missing session; the toggle without a valid CSRF token → 403.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5 (you):** add the DNS A record `lastcall-shop` → `91.99.103.47` in Vercel, and `SHOP_HOST` (plus `OPERATOR_BUFFER_ACCOUNT_ID`) to the server's `/opt/lastcall/.env`. Fill in `SHOP_HOST` under Facts in open-questions.md.
- [ ] **Step 6: Commit** `feat: demo shop product with Shopify feed and operator toggle`.

### Task 13: Edit builders, write documents and the typed client

**Criteria:** P1-15 (edit contents), invariant 3, carried item (validate re-read and edit shapes).

**Files:** create `src/core/edits/edits.ts`, `src/core/edits/edits.test.ts`, `src/buffer/client.ts`, `src/buffer/client.test.ts`. Modify `src/buffer/documents.ts`.

**Interfaces:**
- Produces:
  ```ts
  // core/edits/edits.ts
  export type ReadPost = { id: string; status: string; dueAt: string; text: string; shareMode: string; tagIds: string[] };
  export type EditPostInput = { id: string; text: string; saveToDraft: boolean; tagIds: string[]; mode?: 'customScheduled'; dueAt?: string };
  export function holdEdit(post: ReadPost, heldTagId: string | null): EditPostInput; // { id, text, saveToDraft: true, tagIds: unique([...post.tagIds, heldTagId?]) }
  export function restoreEdit(post: ReadPost, tagIdsBefore: string[], dueAt: string): EditPostInput; // { id, text, saveToDraft: false, mode: 'customScheduled', dueAt, tagIds: tagIdsBefore }
  // documents.ts
  export function readPostsDocument(n: number): string;  // ReadPosts, aliases p0…p(n−1): post(input:{id:$pi}) { id status dueAt text shareMode tags { id } }
  export function editPostsDocument(n: number): string;  // EditPosts, aliases e0…: editPost(input:$ei) { POST_ACTION_RESULT } with post { id status dueAt tags { id } }
  export const CREATE_TAG: string;                       // CreateTag($org, $name, $color) → TagActionSuccess { tag { id name } } | MutationError
  // client.ts (typed wrappers over request; they validate shapes and throw BufferError on mismatch)
  export function readPosts(gw: GatewayDeps, grantId: number, ids: string[], purpose: string): Promise<(ReadPost | null)[]>; // partial: deleted → null
  export function editPosts(gw: GatewayDeps, grantId: number, inputs: EditPostInput[], purpose: string): Promise<AliasResult<{ id: string; status: string; dueAt: string; tagIds: string[] }>[]>;
  export function createTag(gw: GatewayDeps, grantId: number, orgId: string, name: string): Promise<AliasResult<{ id: string }>>;
  ```
  - Both document builders throw above 30 aliases (`MAX_ALIASES`). The tag colour is one constant, `#B45309`.
- [ ] **Step 1: Failing tests:**
  - `holdEdit`/`restoreEdit`: `text` is identical (`toBe`) to the read text, including emoji and trailing whitespace. `Object.keys` never includes `assets` or `metadata`. A held tag already present isn't duplicated. A tagless hold keeps the existing tags. The restore `tagIds` equal `tagIdsBefore`.
  - Documents: `readPostsDocument(2)` has aliases `p0` and `p1` and no `metadata`. `editPostsDocument(31)` throws. Every mutation document selects `__typename`, `... on MutationError { message }`, and `InvalidInputError` where the union has it.
  - `client.ts` against the mock Buffer: `readPosts` with one deleted ID → `[post, null]`. `editPosts` with `failNext('e0', 'InvalidInputError', 'Post must have either text or media')` → `[{ ok: false, type: 'InvalidInputError', message }]`. A malformed read (no `text`) → `BufferError`.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: hold and restore edit builders and batched write documents`.

### Task 14: Hold engine, WAL and reconciler

**Criteria:** P1-15 (all of it), FR-F2 and FR-F3 for one post, FR-F7, invariants 1, 3, 4, 5; carried item (ledger status 0).

**Files:** create `src/actions/holdEngine.ts`, `src/actions/holdEngine.test.ts`, `src/actions/userLock.ts`, `src/db/holds.ts`. Modify `src/server.ts` (reconcile at boot, and pass `reconcile` to the scheduler).

**Interfaces:**
- Produces:
  ```ts
  export function withUserLock<T>(userId: number, job: () => Promise<T>): Promise<T>; // in-process FIFO mutex per user
  export type HoldDeps = { db: Database; gateway: GatewayDeps; now: () => Date };
  export type HoldOutcome = { kind: 'held'; holdId: number; tagless: boolean } | { kind: 'skipped'; why: 'not stale' | 'already held' | 'changed' | 'not found' }
    | { kind: 'failed'; holdId: number; message: string } | { kind: 'uncertain'; holdId: number };
  export type RestoreOutcome = { kind: 'restored' } | { kind: 'released' } | { kind: 'too_soon' } | { kind: 'failed'; message: string } | { kind: 'uncertain' };
  export function hold(deps: HoldDeps, userId: number, postId: string): Promise<HoldOutcome>;
  export function restore(deps: HoldDeps, userId: number, holdId: number): Promise<RestoreOutcome>;
  export function reconcile(deps: HoldDeps, opts: { olderThanMs: number }): Promise<number>;
  ```
  `holds.ts` (all `(db, userId, …)`): `getPostForHold`, `liveHold(db, userId, postId)`, `getHold`, `heldTagFor(db, userId, orgId, name)`, `saveHeldTag`, `startWrite(db, userId, hold | holdId, kind, input: EditPostInput, now)` (one transaction: the hold row (insert or state change) plus the `buffer_writes` row with `text` replaced by `sha256:<hex>` and `sent_at = now`), `finishWrite(db, userId, writeId, result, holdState, error?, now)`, `unreconciledWrites(db, before: Date)` (shared, for the reconciler).
- **`hold` flow**, inside `withUserLock`:
  1. Load the post. A live hold (`holding`/`held`/`restoring`) → `already held`, 0 requests. `postVerdict` over its links' latest verdicts ≠ `stale` → `not stale`, 0 requests.
  2. `readPosts([postId])` (1 request). `null` → `not found`. If `status !== 'scheduled'`, `dueAt ≠` the cached `due_at`, or `sha256(text) ≠` the cached `text_hash` → `changed`, with activity "changed in Buffer since the last sync", 0 edits.
  3. Tag `held: <reason>`: a cached `held_tags` row, else `createTag` (1 request) and cache it. On failure → tagless, and log it.
  4. `startWrite(…'hold', holdEdit(read, tagId))` with the hold `{ original_due_at: read.dueAt, original_share_mode: read.shareMode, tag_ids_before: read.tagIds, reason, causing_tier, evidence_id, tagless, state: 'holding' }`. `reason`, `causing_tier` and `evidence_id` come from the Stale link's latest verdict (`getPostForHold` returns them). The tag name is `held: <reason>`.
  5. `editPosts` (1 request). `ok` → hold `held`, post `status = 'draft'`, activity `hold`. Not ok → hold `failed` with the message, activity. A network error or `BufferError` status 0 → leave it `holding`, unreconciled → `uncertain`.
- **`restore` flow**, inside `withUserLock`: hold must be `held`. `readPosts` (1 request). `null`, `status !== 'draft'`, or (not tagless and the held tag is missing) → hold `released`, activity "changed by you in Buffer", **0 edits** → `released`. `original_due_at < now + 10 min` → `too_soon` (stays held; UI copy in Task 15). Else `startWrite(…'restore', restoreEdit(read, tag_ids_before, original_due_at))`, state `restoring` → `editPosts` → `ok`: `restored`, post `status = 'scheduled'`. Not ok: back to `held` with `last_error`. Network: stays `restoring` → `uncertain`.
- **`reconcile`:** for every `buffer_writes` row with `reconciled_at IS NULL` and `sent_at` older than `olderThanMs` (boot uses 0), grouped per user under the lock: `readPosts`, then the state Buffer shows. Hold write: draft (with the tag unless tagless) → `held`; scheduled → `failed`; deleted → `failed`. Restore write: scheduled at `original_due_at` → `restored`; still a draft → `held`. Then mark it reconciled. A ledger status `0` row is treated the same way (uncertain, so re-read).
- [ ] **Step 1: Failing tests** (mock Buffer, a post synced through `syncUser`, a seeded `stale` verdict):
  - **WAL first:** inside the mock's `EditPosts` handler, read the DB → the hold row (`holding`) and the `buffer_writes` row (`sent_at` set, `reconciled_at` null) already exist.
  - **Exact text, no content fields:** the recorded `EditPosts` variables have `e0.text` equal to the mock's stored text, and no `assets`/`metadata` keys. Afterwards the mock post's text, tags (plus the held tag), metadata and assets are unchanged, and status is `draft`.
  - `request_body` contains `sha256:` and not the post text.
  - **Changed post not held** (one test each): status changed in the mock; `dueAt` changed; text changed → `skipped: changed`, and `EditPosts` was never requested.
  - Not stale (a `fresh` or `cant_check` verdict) → `skipped`, 0 requests. Already held → 0 requests.
  - `createTag` failure → held tagless, the edit's `tagIds` equal the before-tags.
  - **Failed alias:** `failNext('e0', 'InvalidInputError', …)` → hold state `failed`, not `held`, with `last_error` set.
  - **Restore releases** (one test each): the user moved it back to scheduled; removed the held tag; deleted the post → `released`, activity "changed by you in Buffer", 0 `EditPosts` requests.
  - Restore OK → the mock post is `scheduled` at exactly `original_due_at`, tags equal the before-tags, and text is unchanged. `original_due_at` at `now + 9 min` → `too_soon`, 0 edits.
  - **Reconciler:** make the mock apply the edit and then throw a network error (ledger status `0`) → `hold()` returns `uncertain`, state `holding`. `reconcile({ olderThanMs: 0 })` → `held`, write reconciled. Same for restore → `restored`.
  - **Lock:** `hold` and `restore` started together for one user run one after the other (the mock records no interleaving).
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `npm test && npm run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat: single-post hold and restore with WAL, FR-F7 re-read and startup reconciler`.
- [ ] **Step 6: Run the `safety-reviewer` agent** on `git diff main...HEAD -- src/actions src/buffer src/core/edits src/auth`. Fix or accept each finding, as fixups to the owning task commits.

### Task 15: Timeline v1, pages and the activity view

**Criteria:** P1-08, P1-13 (pages), FR-H1 (basic), FR-H3 (partial), FR-H5, FR-F4 (buttons), FR-J1 (skeleton), FR-A2 (disconnected label); carried items (page cache, doctype, sign-in host).

**Files:** create `src/web/timeline.tsx`, `src/web/timeline.test.tsx`. Modify `src/web/app.tsx`, `src/web/app.test.tsx`, `src/web/pages.tsx`, `src/db/queue.ts` (`listTimeline`), `src/buffer/documents.ts` (remove `channelsDocument`).

**Interfaces:**
- Consumes: `readSession`, `csrfToken`, `verifyCsrf` (Task 12); `hold`, `restore` (Task 14); `maybeAppOpenSync` (Task 9).
- Produces:
  ```ts
  // queue.ts
  export type TimelineRow = { postId; channelName; service; timezone; channelDisconnected: boolean; dueAt: string; excerpt: string;
    hosts: string[]; linkVerdicts: (VerdictValue | undefined)[]; staleReason?: string; hold?: { id: number; state: string; reason: string; originalDueAt: string; lastError?: string } };
  export function listTimeline(db, userId: number): TimelineRow[]; // posts with left_queue_at IS NULL, ordered by due_at
  // timeline.tsx
  export type Badge = 'Not checked yet' | 'No link' | 'Fresh' | 'Stale' | "Can't check" | 'Held';
  export function badgeFor(row: TimelineRow): Badge;           // live hold 'held' → Held; else postVerdict mapped
  export function groupByDay(rows: TimelineRow[]): { day: string; label: string; rows: TimelineRow[] }[]; // day = YYYY-MM-DD in each row's channel timezone (Intl, 'en-CA')
  export function TimelinePage(props: { email: string; groups; summary: { counts: Record<Badge, number>; lastSyncAt?: Date; nextSyncAt?: Date; lastSyncFailed: boolean }; csrf: string; notice?: string }): JSX.Element;
  ```
- Routes:
  - `GET /`: signed out → `SignedOutPage`. Signed in → `await maybeAppOpenSync` (errors are swallowed and shown as "last sync failed"), then render from the DB. **0 Buffer requests when the last sync was < 5 min ago.** `needs_reconnect` → `SignInAgainPage`. Remove `pageCache`, the account/channels requests and `AccountPage`.
  - `POST /posts/:id/hold` and `POST /holds/:id/restore`: session + CSRF (403 otherwise) → engine → redirect `/?notice=<code>`. Notice copy: `held` "Held. It's in your Buffer drafts.", `restored` "Restored to its original time.", `released` "Changed by you in Buffer, so Lastcall let it go.", `too_soon` "Can't restore yet: the original time is less than 10 minutes away or has passed.", `changed` "This post changed in Buffer since the last sync. Reload and try again.", `not stale` "Only Stale posts can be held.", `failed`/`uncertain` "Buffer didn't confirm the change. Lastcall will check it again in a minute."
  - `GET /activity`: the last 100 rows of `listActivity`, newest first.
  - `/auth/login` on a host other than `new URL(REDIRECT_URI).host` → 302 to the same path on that host.
- Rendering: every page starts with `<!doctype html>`. A row shows channel (service and name, plus " (disconnected)"), time in the channel timezone (`HH:mm`), excerpt, link hosts, and the badge as text (Stale shows "Stale: <reason>", Held shows "Held: <reason>, was <original time>"). The Hold button only on Stale rows; Restore only on Held rows. Each is a real `<button>` in a `<form method="post">` with a hidden `csrf`. CSS: no fixed widths, rows wrap, buttons ≥ 44 px tall, visible `:focus-visible` outline, nothing overflows at 360 px. No `<script>` on any page.
- `PrivacyPage`: adds post excerpts (80 characters), text fingerprints, links, check results and the activity log (30 days) to "What Lastcall stores".
- [ ] **Step 1: Failing tests:**
  - `groupByDay`: `2026-11-02T03:30:00Z` in `America/New_York` → `2026-11-01`. The same instant in `Europe/London` → `2026-11-02`. Two channels in different zones on one day → one group, in `dueAt` order.
  - `badgeFor` table: no links, unchecked, fresh, stale, `cant_check`, held, failed hold (→ the verdict badge, not Held).
  - App (mock Buffer, signed-in cookie): `GET /` lists synced posts, starts with `<!doctype html>`, contains no `<script`, and has the badge text. A reload within 5 minutes adds 0 ledger rows. The Hold form on a Stale row works end to end → redirect with the `held` notice, and the mock post is a draft. A missing or wrong CSRF → 403 and 0 requests. Restore → `restored`. `/auth/login` on the wrong host → 302 to the `REDIRECT_URI` host.
  - Accessibility basics in markup: `<html lang="en">`, one `<h1>`, every button has text, badges are text nodes.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Manual (P1-08):** `npm run dev`, sign in, Chrome DevTools at 360 px: no horizontal scroll, Tab reaches every button in order, Lighthouse accessibility audit run (record the score and any failures in the phase notes).
- [ ] **Step 6: Commit** `feat: timeline with day groups per channel timezone, hold and restore buttons, activity view`.

### Task 16: Tenant isolation

**Criteria:** P1-07.

**Files:** create `src/db/tenancy.test.ts`.

- [ ] **Step 1: Write the tests:**
  - Two users with separate grants on the mock Buffer whose `state` gives **both** the same post ID `p1` and the same URL (an agency case). Sync both. `listTimeline(db, A)` contains only A's rows (excerpts differ by design), and likewise for B. `cachedPosts`, `listActivity`, `getPostForHold`, `liveHold` and `heldTagIds` return nothing across users. `hold(deps, B, 'p1')` acts on B's row only, and A's post row and holds are untouched. Tampering with the session to post `/holds/<A's hold id>/restore` as B → "not found", 0 requests.
  - Signature check: parse the source of `src/db/queue.ts`, `holds.ts` and `activity.ts`. Every `export function` has `db: Database, userId: number` as its first two parameters, except an explicit allowlist (`unreconciledWrites`, `pruneActivity`). The shared-table module `checks.ts` is out of scope, and `accounts.ts` keeps its sign-in functions.
- [ ] **Step 2: Run** → PASS, or fix the repository that leaks (as a fixup to its task). Then `npm test && npm run typecheck`.
- [ ] **Step 3: Commit** `test: two-user tenant isolation across repositories and routes`.

### Task 17: Deploy and the tracer run (real API, ≤ 8 requests)

**Criteria:** P1-14, P1-01, P1-08 (manual), P1-13 (manual); also closes P0-04's deployed row check.

- [ ] **Step 1: Deploy** the branch HEAD: `bash scripts/deploy.sh root@91.99.103.47`. Check `https://lastcall-shop.subash-pandey.com/products/lastcall-tee.js` → `available: true`, and `/privacy`, `/about-checker`.
- [ ] **Step 2 (you): create the tracer post by hand** in Buffer on the throwaway Bluesky channel, scheduled **about 3 weeks ahead** (inside the 30-day window), **with an image**, and text linking `https://lastcall-shop.subash-pandey.com/products/lastcall-tee`. Note Buffer's API usage counter.
- [ ] **Step 3: Ask for the go-ahead** with the expected cost for one organization: sign-in account 1 + first sync 1 + hold re-read 1 + `createTag` 1 + hold edit 1 + restore re-read 1 + restore edit 1 = **7** (+1 for each app-open sync after 5 idle minutes; keep the run inside 5-minute windows).
- [ ] **Step 4: Run it:** sign in on production → the post shows "Not checked yet" or Fresh. Operator → "Check now" → Fresh. Toggle sold out → "Check now" → **Stale: sold out (tier 1)**. Hold → Buffer shows it in Drafts with `held: sold out`. Toggle in stock → "Check now" → Fresh. Restore → Buffer shows it scheduled at the exact original time, the tag gone, text, image **and link card** identical (E1/L22).
- [ ] **Step 5: Evidence:** `ssh root@91.99.103.47 "cd /opt/lastcall && docker compose exec app node -e \"…SELECT id, purpose, status FROM buffer_requests…\""` (the safe DB check in README → Deploy). The ledger count must equal the change in Buffer's counter. Also check the grant row: `version`, `status`, `access_enc` prefix `v1.` (closes P0-04: add a dated line to the phase 0 notes).
- [ ] **Step 6: Clean up:** delete the tracer post in Buffer by hand.
- [ ] **Step 7: P1-01 and P1-13 manual checks:** compare your synced post count and times with Buffer's UI for 30 days (≥ 2 channels, ≥ 10 posts), and check `/privacy`, `/about-checker` and the absence of any analytics script. Write one dated evidence line per criterion under "Self-check notes (G1)" in the phase file, and E1 in open-questions.md.

### Task 18: Phase close

- [ ] `git diff --stat main...HEAD`: every added file appears in this plan's file map.
- [ ] `npx knip`: remove unused files, exports and dependencies (expect only `plans/` research scripts flagged).
- [ ] Remove debug and capture code (the Task 7 recording script was never committed; check anyway).
- [ ] Run the `code-review` skill on the branch. Fix or explicitly accept each finding, as `git commit --fixup=<task commit>`.
- [ ] Run the `safety-reviewer` agent on the full diff (Buffer writes, tokens, verdicts and fetching all changed).
- [ ] G1 self-check: tick P1-02, P1-06, P1-07, P1-10, P1-14, P1-15 in the phase file with evidence. Update the `Current phase:` line and the Commands table in `CLAUDE.md` (`/` now costs 0–1 requests, not 2).
- [ ] Autosquash without an editor: `GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash main`. Then check every commit: `git rebase --exec "npm test && npm run typecheck" main`. Open the PR (no plan vocabulary in the title or body), merge, then `start-phase 2`.
