# Phase 4 Implementation Plan: judge-ready (MVP)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A judge with a fresh Buffer account and one channel connects, sees the first-scan summary, creates a sample post, toggles the demo product sold out, watches the post go Stale then Held, toggles it back, uses "Restore now", and deletes the sample. It takes under 2 minutes and 10 or fewer Buffer requests, on the production URL.

**Architecture:** The chain keeps its shape: `sync → check → verdict → action`. Three additions plug into it:
1. **The demo shop gets public toggles.** A toggle writes `demo_items` and calls an injected `onDemoChange(itemId)`. That re-checks every indexed link for the item now, with the fetcher's 5-minute cache off for `SHOP_HOST` only, then runs `runAutoActions` for the affected posts.
2. **The sample post is one aliased mutation.** It aliases `createTag` (only when the held tag isn't cached yet) with `createPost`, and caches the created post from the mutation result. Sync keeps sample posts (dated +6 months, outside the 30-day window) by aliasing `post(input:{id})` reads for tracked sample IDs into the existing per-org sync document, at 0 extra requests.
3. **The timeline refreshes itself.** While something is in motion, it adds `<meta http-equiv="refresh">` pointing at `/?live=1`. A live reload renders from the cache and never syncs.

**Tech Stack:** Node 22, TypeScript (strict, ESM), Hono + JSX, better-sqlite3, Vitest, tsx. **No new dependencies.** No htmx or SSE in this phase (decided below).

**Spec:** [docs/phases/phase-4-judge-ready.md](../phases/phase-4-judge-ready.md) · [plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md) §4 (step 2), §6 I (FR-I1–I4), §9.4, §12 (L9, L13, L16, L18), §15 "MVP done", §17 video outline · [ADR-0005](../decisions/0005-buffer-access-discipline.md), [ADR-0007](../decisions/0007-sync-cadence.md) · [architecture.md](../architecture.md) · [buffer-api.md](../reference/buffer-api.md) · `.claude/skills/buffer-api/SKILL.md`

**Branch:** `phase-4-judge-ready`. **Gate:** G4 (MVP), Nov 7, audited by `phase-gate-auditor`. Mandatory: P4-01, P4-02, P4-03, P4-04, P4-06, P4-07.

## Global Constraints

Verbatim from the `CLAUDE.md` non-negotiables that apply to this phase:

1. **Never publish.** Never send `shareNow` or `shareNext`. Never restore to a past time or within 10 minutes of now.
2. **Never act on Can't check.** Only a verdict of Stale on the latest check can trigger a hold.
3. **Never change content.** A Buffer edit changes only draft state, `dueAt` and tags. Every `editPost` resends the `text` read from `post(input: {id})` immediately before, in the same job. Never send `assets` or `metadata`.
4. **Respect the user.** Re-read before restoring. If the user changed the post in Buffer, release it and log "changed by you in Buffer" (FR-F7).
5. **Log before writing.** Every Buffer write is logged before it's sent and reconciled after. Treat any `__typename` other than `PostActionSuccess` as a failure, and never trust the post fields of a failed edit.
7. **Secrets.** Never commit the client secret, tokens, third-party API keys or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the gateway (ledger and governor). Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.
9. **Polite fetching.** Identify Lastcall in the User-Agent with a contact URL. At most 1 request per domain per 5 seconds, 10-second timeout, 2 MB cap, obey `Retry-After`. Never log in, solve challenges or evade blocks. Blocked means Can't check, never Stale.
10. **Deterministic verdicts.** Verdicts follow spec §8 rules exactly, in order. No AI, no scoring. Checkers return evidence, and only the verdict engine decides.

What these rules mean in phase 4:
- **(2), (10):** a toggle only makes links due and checks them sooner. Verdicts still come from `decide`, and actions still come from `runAutoActions`. A deleted demo product reads 404, which is tier 3, so it still needs its 10-minute confirmation. Only the tee, gig and job flip within seconds.
- **(3), (5):** `createPost` for a sample carries `text`, `channelId`, `schedulingType`, `mode` and `dueAt`, and nothing else. The sample mutation (tag + post) gets a WAL row before it's sent, and the row is settled from each alias's `__typename`.
- **(8):** the judge-path integration test (Task 11) asserts exactly **8** ledger rows. Live reloads (`/?live=1`) make 0 Buffer requests, and so do toggles.
- **(9):** turning off the cache for `SHOP_HOST` keeps the 5-second spacing per domain, the timeout and the cap. The cache is off for that one host only.
- **Real API:** only Tasks 13 and 14, each with the user's go-ahead and its stated cost.
- **Lean rule (CLAUDE.md, ponytail):** only what a `P4-nn` criterion or W4.x item needs. A shortcut with a known limit gets `// shortcut: <the limit>, <when to upgrade>`.

## Decisions taken at phase start (2026-10-31)

| Topic | Decision |
|---|---|
| Entry criteria | G3 passed (self-check in [phase 3](../phases/phase-3-act-safely.md), 2026-10-31, PR #4 merged). Production domains and HTTPS live since phase 0/1. This plan is the third criterion |
| D3, D11 | Unchanged: a pre-ticked "Hold automatically if this sample goes stale" creates rules scoped to `SHOP_HOST`; the judge restores with "Restore now" |
| Sample posts in sync (open since 2026-10-30) | **Each per-org sync document aliases `s<i>: post(input:{id})` for the user's tracked, still-cached sample IDs in that org** (user, 2026-10-31). 0 extra requests; edits and deletes in Buffer show up |
| Live updates (P4-02) | **Meta refresh, no JS** (user, 2026-10-31). The timeline adds `<meta http-equiv="refresh" content="3;url=/?live=1">` while the user has a live sample post or a link not checked yet. `/?live=1` skips the app-open sync. The SSE design in architecture.md waits for phase 5's design pass, if ever |
| Demo items with public toggles | **Four** (user, 2026-10-31): `lastcall-tee` (in stock / sold out), `harbour-gig` (on sale / sold out / cancelled), `barista` job (open / closed), a new `tidewater-cap` (live / deleted → 404). Defaults: in stock, on sale, open, live |
| First-scan summary | **Route plus checks so far** (user, 2026-10-31). "Can read stock or status" counts links routed to `shopify-feed` or `youtube-oembed`, plus `page` links whose latest check has tier 1–2 evidence that isn't `none`. "Block checks" counts `walled` links plus links whose latest evidence detail is `blocked`. Unchecked `page` links show as "N still being checked". The summary shows straight after the first sync, so P4-04 never waits for the checks |
| Sample limits | At most **3** live sample posts per user (abuse and budget). The text is exactly `Lastcall test post. Safe to delete. <demo URL>`. `dueAt` is now + 183 days, `schedulingType: automatic`, `mode: customScheduled` |
| Held tag at sample creation | The tag for the item's main reason (tee and gig: `held: sold out`; job: `held: job closed`; cap: `held: page gone`) is aliased in **only when `held_tags` has no row for it**. If that `createTag` fails, one `findTag` read follows straight away (9 requests on that path, still ≤ 10). A different later reason (a cancelled gig) creates its tag through the hold engine as today |
| Toggle rate limit | 10 toggles per minute per IP, in memory (one container). The IP is the **last** `X-Forwarded-For` entry, the one Caddy writes. No entry (local) → the socket address |
| Toggle and user data | A toggle writes only `demo_items`. The immediate check goes through `checkLink` and `runAutoActions`, the same paths a tick uses. It never writes posts, holds or rules directly |
| Hourly reset | Tick housekeeping (already hourly) sets every `demo_items` row back to its `default_state` and makes the changed items' links due. No immediate check: the next tick picks them up |
| Delete sample posts | One aliased `deletePost` request for every cached sample of the user. Each deleted ID leaves the cache, its `sample_posts` row is removed, and a live hold on it is closed with the log "sample post deleted". Rules scoped to `SHOP_HOST` stay |
| Shared demo state | Accepted (spec W4.1): two judges at once see each other's toggles. The hourly reset bounds it |
| Uptime monitor and backups (W4.4) | User actions in Task 12: a free uptime monitor on `https://<APP_HOST>/health` and the shop's tee page; Hetzner automated backups on (or a dated snapshot before each deploy, recorded) |
| Q7 (judges and the shared limit) | Still open. Ask at office hours (Tue Nov 3 or Thu Nov 5); the judge path's 8 requests are the mitigation |

## Review Focus

1. **The sample mutation's aliases:** `t0: createTag` before `c0: createPost` in one document. If `t0` fails and `c0` succeeds, the post is cached and tracked as a sample, the WAL row says both, and the follow-up `findTag` is the only extra request. → Task 5 tests.
2. **Sync with samples:** a sample deleted in Buffer (alias `null`) leaves the cache; a sample that Lastcall holds comes back in both `held` and `s<i>` and is cached once; a sample in another org is never aliased into this org's document. → Task 4 tests.
3. **Live reload never syncs:** `/?live=1` past the 5-minute debounce makes 0 requests. → Task 8 test.
4. **The toggle's immediate check uses only the normal paths:** stale tee → `checkLink` → `runAutoActions(onlyPosts)`. A user whose rule is Notify gets a stale email and no write. → Task 3 tests.
5. **Uncached host only:** `fetchPage` for `SHOP_HOST` refetches inside 5 minutes; any other host still hits the cache. → Task 3 test.

## File map

| File | Responsibility | Task |
|---|---|---|
| `migrations/013-demo-toggles.sql`, `src/demo/catalogue.ts`, `src/demo/shop.tsx` | Demo states in `demo_items`, the cap product, state-driven pages | 1 |
| `src/demo/shop.tsx`, `src/demo/toggles.ts`, `src/scheduler/tick.ts` (hourly reset), `src/web/operator.tsx` (demo toggle removed) | Public toggles, rate limit, reset | 2 |
| `src/fetcher/fetcher.ts` (`uncachedHost`), `src/scheduler/checkJob.ts` (`checkDemoItem`), `src/web/app.tsx`, `src/server.ts` | Immediate check (FR-I4) | 3 |
| `src/buffer/documents.ts` (`syncDocument` samples), `src/sync/parse.ts`, `src/sync/sync.ts`, `src/db/queue.ts` (`cachedSampleIds`) | Samples survive sync | 4 |
| `src/buffer/documents.ts` (`createSampleDocument`), `src/buffer/client.ts` (`createSample`), `src/actions/samples.ts` | Sample creation, tag aliasing, cache insert | 5 |
| `src/actions/samples.ts` (`deleteSamples`), `src/db/queue.ts`, `src/db/holds.ts` | Delete sample posts | 6 |
| `src/web/try.tsx`, `src/web/app.tsx` (`/try`, `/samples`, `/samples/delete`) | "Try it with a sample post" page | 7 |
| `src/web/timeline.tsx`, `src/web/app.tsx` (`live=1`) | Live refresh, "Restore now" wording, empty queue | 8 |
| `src/db/queue.ts` (`scanSummary`), `src/web/timeline.tsx` | First-scan summary | 9 |
| `src/web/pages.tsx` (`RateLimitedPage`, skeleton), `src/web/app.tsx`, `src/web/timeline.tsx` (demo-down banner) | Error and loading states | 10 |
| `src/web/judgePath.test.tsx` | The whole judge path, at exactly 8 ledger rows | 11 |
| `README.md` (Deploy → production checks), `src/web/app.tsx` (delete-data lock, deferred 3.29) | Production readiness | 12 |
| `docs/phases/phase-4-judge-ready.md` (G4 notes) | Rehearsal 1 and timed runs | 13–14 |
| `docs/traceability.md`, `docs/decision-log.md`, `CLAUDE.md` | Close, gate | 15 |

Tests sit beside their source as `*.test.ts(x)`. Integration tests use `createMockBuffer` + `createMockTokenServer`, a fake clock and the in-memory mailer, as in phase 3.

---

### Task 1: Demo states in `demo_items`

**Criteria:** P4-01 (shop side).

**Files:** create `migrations/013-demo-toggles.sql`; modify `src/demo/catalogue.ts`, `src/demo/shop.tsx`, `src/demo/shop.test.tsx`.

- [ ] **Step 1: Write the failing tests** in `shop.test.tsx` (a table over item × state):
  - `lastcall-tee` `sold_out` → the `.js` feed `available: false`, and the JSON-LD says `OutOfStock`.
  - `harbour-gig` `sold_out` → `offers.availability` is `SoldOut`; `cancelled` → `eventStatus` is `EventCancelled`; `on_sale` → `EventScheduled` + `InStock`.
  - `barista` `closed` → `validThrough` is yesterday and the job isn't in `/jobs.json`; `open` → it is listed.
  - `tidewater-cap` `deleted` → both the page and the `.js` feed are 404; `live` → 200, in stock.
  - Static items (`sold-out-tee`, `cancelled-meetup`, …) are unchanged.
  - The migration test: `demo_items` has the four rows, each with `default_state` equal to `state`.
- [ ] **Step 2:** `npx vitest run src/demo`. Expected: FAIL.
- [ ] **Step 3:** implement. Migration 013 rebuilds `demo_items` with `default_state TEXT NOT NULL` and `CHECK (state IN ('in_stock','sold_out','on_sale','cancelled','open','closed','live','deleted'))` (same for `default_state`), copies the existing rows, and inserts `harbour-gig` (`event`, `on_sale`) and `tidewater-cap` (`product`, `live`). The catalogue gains `tidewater-cap` (one variant). `shop.tsx` reads one helper, `demoState(id)`, for the four items. The gig maps `on_sale/sold_out/cancelled` onto its existing `status`/`offer` shape.
- [ ] **Step 4:** `npm test && npm run typecheck`, then commit `feat: demo shop states for the tee, gig, job and cap`.

### Task 2: Public toggles, rate limit, hourly reset

**Criteria:** P4-01.

**Files:** create `src/demo/toggles.ts` + test; modify `src/demo/shop.tsx`, `src/scheduler/tick.ts` (+ test), `src/web/operator.tsx` (+ test: the demo section goes).

**Interfaces:**
```ts
// src/demo/toggles.ts
export const TOGGLES: Record<string, { kind: 'product' | 'event' | 'job'; states: string[] }>; // the four items
export function setDemoState(db: Database, id: string, state: string, now: Date): boolean; // false: unknown item or state
export function resetDemo(db: Database, now: Date): string[]; // IDs that changed
export function createToggleLimiter(now: () => Date, perMinute?: number /* 10 */): (ip: string) => boolean;
```

- [ ] **Step 1: Write the failing tests:**
  - Each toggleable page shows a form for every *other* state of its item. A `POST /demo/toggle/:id` with `state=<valid>` on the shop host → 303 back to the item page, and the page now shows the new state.
  - An unknown item or state → 400, and the row is unchanged.
  - The 11th toggle in a minute from one IP (the last `X-Forwarded-For` entry) → 429 with "Try again in a minute"; a second IP is unaffected; after 60 s the first IP is allowed again.
  - A toggle changes no row in `posts`, `holds`, `rules` or `notifications` (counts before = after).
  - `tick`: housekeeping 60+ minutes after the last run → every changed row returns to `default_state`, and links on `SHOP_HOST` for the changed items get `next_check_at = now`; a run at 59 minutes changes nothing.
  - The operator page no longer shows the demo section, and `POST /operator/demo/:id` → 404 (decision log 3.22 said public toggles replace it).
  - The shop page still says it's a demo and keeps its own brand (`Tidewater Tees`).
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement. The limiter is an in-memory map from IP to timestamps (`// shortcut: in-memory, one container; move to SQLite if there's ever a second`). The toggle route lives in `createShopApp`, which takes `onDemoChange?: (id: string) => void` (Task 3 wires it) and the limiter. The reset in `tick` uses the same "make links due" helper as Task 3, which `operator.tsx` already has inline: move it to `src/db/checks.ts` as `makeShopLinksDue(db, shopHost, pathPrefix?)`.
- [ ] **Step 4:** commit `feat: public demo toggles with a rate limit and an hourly reset`.

### Task 3: Immediate check after a toggle (FR-I4)

**Criteria:** P4-02 (automated part), P4-01.

**Files:** modify `src/fetcher/fetcher.ts` (+ test), `src/scheduler/checkJob.ts` (+ test), `src/web/app.tsx`, `src/server.ts`.

**Interfaces:**
```ts
// fetcher: createFetcher({ …, uncachedHost?: string }): results for this host (www. stripped) are never cached.
// checkJob:
export async function checkDemoItem(deps: CheckDeps & { shopHost: string }, itemPath: string): Promise<string[]>; // affected post IDs
```

- [ ] **Step 1: Write the failing tests:**
  - Fetcher: with `uncachedHost: 'shop.test'`, two fetches of a shop URL 1 minute apart → 2 network calls, still ≥ 5000 ms apart; an `other.test` URL fetched twice → 1 call.
  - `checkDemoItem(…, '/products/lastcall-tee')` checks every link on `SHOP_HOST` whose path starts with that path (variants included) and no other link, and returns the IDs of the queued posts that carry them.
  - An integration test through the app: a user with a cached post linking the tee and a `held: sold out` tag cached, and a rule `sold out → hold` scoped to `SHOP_HOST`. `POST /demo/toggle/lastcall-tee state=sold_out` and await the change queue → the hold row is `held`, and the ledger shows exactly **2** new rows (re-read, edit). The toggle response itself doesn't wait for the check.
  - Same, with the rule on Notify → a `stale` notification row and **0** ledger rows.
  - Two toggles in quick succession run one after the other (a per-process promise chain), never concurrently.
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement. `app.tsx` passes `onDemoChange` to `createShopApp`: it chains `checkDemoItem`, then `runAutoActions({ …holdDeps, autoHoldAllowed }, new Set(postIds))`, and catches and logs by error name. Tests await the chain through an exported `demoChanges()` promise accessor on the app deps (test-only use, named as such). `server.ts` passes `uncachedHost: config.shopHost` to the fetcher.
- [ ] **Step 4:** commit `feat: a demo toggle re-checks its links and acts at once`.

### Task 4: Sample posts survive sync

**Criteria:** P4-03 (no stray requests; the sample stays visible), P4-06 (cache stays accurate).

**Files:** modify `src/buffer/documents.ts`, `src/sync/parse.ts`, `src/sync/sync.ts`, `src/db/queue.ts`, their tests, and `test/support/mockBuffer.ts` (answer `s<i>` aliases).

- [ ] **Step 1: Write the failing tests:**
  - `syncDocument({ channels, held, samples: 2 })` declares `$s0: PostId!, $s1: PostId!` and has `s0: post(input: { id: $s0 }) { <SYNC_NODE> }` on the first page only. `samples: 0` → no alias (snapshot test of the document text).
  - A sync for a user with one cached sample dated +6 months: the request count is unchanged (1 per org), and the sample is still in `listTimeline` afterwards.
  - The sample deleted in Buffer (alias `null`) → it leaves the queue (`post_left_queue` logged).
  - The sample held by Lastcall comes back in both `held` and `s0` → one cached row.
  - A sample in org B is never sent in org A's document.
  - A sample whose status came back as neither `scheduled` nor `draft` (sent, error) → it leaves the queue.
  - Over 30 tracked samples can't happen (cap 3, Task 5), but `syncDocument` still refuses > 30 aliases through `aliasesFor`.
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement. `cachedSampleIds(db, userId, orgId)` joins `sample_posts` to `posts` (`left_queue_at IS NULL`). `parseSyncPage` returns `samples: SyncedPost[]` (nulls and other statuses dropped); `syncOrganization` merges by ID before `toQueuePost`.
- [ ] **Step 4:** commit `feat: sync re-reads tracked sample posts in the same request`.

### Task 5: Create a sample post in one request

**Criteria:** P4-03.

**Files:** modify `src/buffer/documents.ts`, `src/buffer/client.ts` (+ tests); create `src/actions/samples.ts` + test.

**Interfaces:**
```ts
// documents.ts
export function createSampleDocument(withTag: boolean): string;
// `mutation CreateSample($post: CreatePostInput![, $org, $name, $color]) { [t0: createTag(…) {…}] c0: createPost(input: $post) { … post { id status dueAt text shareMode tags { id } } … } }`
// samples.ts
export const SAMPLE_ITEMS: Record<string, { path: string; label: string; heldTag: string }>; // tee, gig, job, cap
export const MAX_SAMPLES = 3;
export async function createSample(deps: HoldDeps & { shopHost: string }, userId: number,
  input: { channelId: string; item: string; autoHold: boolean }): Promise<{ kind: 'created'; postId: string } | { kind: 'refused'; why: 'unknown channel' | 'disconnected' | 'limit' | 'unknown item' } | { kind: 'failed'; message: string }>;
```

- [ ] **Step 1: Write the failing tests:**
  - Created on a fresh org (no `held_tags` row) → exactly **1** ledger row; the document carries `t0` and `c0`; `held_tags` gains `held: sold out`; `sample_posts` and `posts` gain the post with `due_at` = now + 183 days, the excerpt starts `Lastcall test post. Safe to delete.`, and its link key matches the tee.
  - The tag already cached → the document has no `t0` (still 1 request).
  - `t0` fails (tag exists), `c0` succeeds → one `findTag` follows (**2** rows); the tag found is cached; the post is cached and tracked.
  - `c0` fails (`InvalidInputError`) → `failed` with Buffer's message; nothing cached; the WAL row settles as failed.
  - `autoHold: true` → `rules` gets that item's reason (and `event cancelled` for the gig) as `hold` scoped to `SHOP_HOST`, and no rule with scope `''` changes. `autoHold: false` → no rule rows.
  - A 4th live sample → `refused: limit`, 0 requests. A disconnected channel, or a channel of another user → refused, 0 requests.
  - The `createPost` input has exactly the keys `channelId, text, schedulingType, mode, dueAt` (no `assets`, no `metadata`).
  - The WAL row is written before the request (assert the order with a mock that reads `write_log` while serving the request).
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement. `createSample` builds the URL from `https://${shopHost}${path}` and caches the post via `toQueuePost` + `upsertPosts` with the channel's org. The client's `createSample` mirrors `createPosts`' WAL and `sample_posts` recording.
- [ ] **Step 4:** commit `feat: create a sample post and its held tag in one request`.

### Task 6: Delete sample posts in one request

**Criteria:** P4-06.

**Files:** modify `src/actions/samples.ts`, `src/db/queue.ts`, `src/db/holds.ts`, tests.

- [ ] **Step 1: Write the failing tests:**
  - A user with 3 samples (one held) and 2 non-sample posts → `deleteSamples` makes **1** request with 3 `deletePost` aliases. The 3 posts leave the cache, `sample_posts` is empty for the user, the held sample's hold is closed with the log "sample post deleted", and both non-sample posts and their rows are untouched.
  - One alias fails → that sample stays cached and tracked, and the others go.
  - No samples → 0 requests.
  - Another user's sample IDs are never in the document (two-user test).
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement on top of the existing `deletePosts` (the guard already refuses non-sample IDs). Choose the closing hold state from the existing state set in `holds.ts`. If none fits, add `deleted` in a migration and record it as a ruling.
- [ ] **Step 4:** commit `feat: delete every sample post in one request`.

### Task 7: The "Try it with a sample post" page

**Criteria:** P4-03, P4-05 (empty queue path).

**Files:** create `src/web/try.tsx`; modify `src/web/app.tsx`, `src/web/app.test.tsx`.

- [ ] **Step 1: Write the failing tests:**
  - `GET /try` (signed in) lists connected channels only (a disconnected one is shown but disabled with "Reconnect it in Buffer"), the four demo items with a link to each shop page, and the checkbox "Hold automatically if this sample goes stale", pre-ticked, with the sentence "This turns on automatic holds for the demo shop only. Your other rules stay as they are."
  - `POST /samples` (CSRF) → `createSample` → 303 to `/?notice=sample_created`; `refused` → the try page with the reason; a `RateLimitedError` → the rate-limited page (Task 10).
  - At 3 live samples, the create button is replaced by "You have 3 sample posts. Delete them to make another."
  - `POST /samples/delete` (CSRF) → `deleteSamples` → 303 to `/?notice=samples_deleted`.
  - `GET /try` makes 0 Buffer requests.
  - Signed out → the signed-out page.
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement. The timeline header links to `/try`. A sample's row on the timeline shows a "Sample" label.
- [ ] **Step 4:** commit `feat: try Lastcall with a sample post`.

### Task 8: Live refresh, "Restore now" and the empty queue

**Criteria:** P4-02, P4-05.

**Files:** modify `src/web/timeline.tsx`, `src/web/app.tsx`, tests.

- [ ] **Step 1: Write the failing tests:**
  - The timeline has `<meta http-equiv="refresh" content="3;url=/?live=1">` while the user has any live sample post (the judge is watching the toggle), or any link not checked yet. With neither, there's no meta tag.
  - `/?live=1` with the last sync 6 minutes ago → 0 Buffer requests (`/` without it → 1).
  - The held row's restore button reads "Restore now".
  - An empty queue (0 cached posts) → "Your queue has no upcoming posts in the next 30 days." plus a primary link to `/try`.
  - Notices `sample_created` and `samples_deleted` render.
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** commit `feat: the timeline refreshes itself while a sample is in motion`.

### Task 9: First-scan summary

**Criteria:** P4-04.

**Files:** modify `src/db/queue.ts` (`scanSummary`), `src/web/timeline.tsx`, tests.

**Interfaces:**
```ts
export function scanSummary(db: Database, userId: number): { posts: number; withLinks: number; readable: number; blocked: number; pending: number };
```

- [ ] **Step 1: Write the failing tests** (table):
  - 18 posts, 14 with links: 8 Shopify-feed links, 1 YouTube, 2 page links with tier-2 evidence, 2 walled (Etsy), 1 page link blocked → "18 upcoming posts, 14 with links. We can read stock or status on 11. 3 link to sites that block checks."
  - A page link not checked yet → counted in `pending` → "…, 2 still being checked."
  - A post with two links counts once in `withLinks`, and the link counts are per post (a post is readable if any of its links is readable; blocked only if none is readable and one is blocked).
  - Singulars: "1 upcoming post, 1 with a link. We can read stock or status on 1." and no "block" sentence when it's 0.
  - Ignored links don't count.
  - 50 posts render in one query (`scanSummary` runs one `SELECT`, asserted with a statement spy or by structure).
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement. Use `route()` on `display_url` in TypeScript after one SQL read of the user's links plus their latest evidence tiers and details.
- [ ] **Step 4:** commit `feat: first-scan summary on the timeline`.

### Task 10: Error and loading states

**Criteria:** P4-05.

**Files:** modify `src/web/pages.tsx`, `src/web/app.tsx`, `src/web/timeline.tsx`, tests.

- [ ] **Step 1: Write the failing tests:**
  - A `RateLimitedError(240)` from an app-open sync → the cached timeline with a banner "Buffer is busy. Lastcall will sync again in about 4 minutes." From a hold, restore or sample action → a `RateLimitedPage` with the same wait and a link back.
  - Needs reconnect → the existing `SignInAgainPage` (assert the copy names the next step: "Sign in with Buffer again. Your settings and held posts are kept.").
  - A shop-host link whose latest evidence is `none` with detail `timeout` or `network` → a banner on `/` and `/try`: "The demo shop isn't answering right now. Try again in a minute."
  - A user with no finished sync yet (`last_sync_at` null, a sync started) → a skeleton timeline (three placeholder rows, `aria-busy="true"`) with the 3-second live refresh, never a spinner-only page.
- [ ] **Step 2:** run them. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** commit `feat: rate-limited, reconnect, demo-down and loading states`.

### Task 11: The judge path at 8 requests (automated)

**Criteria:** P4-03 (automated half), P4-06, P4-07 (evidence for the MVP box "judge path … in 10 or fewer requests").

**Files:** create `src/web/judgePath.test.tsx`.

- [ ] **Step 1: Write the test** (it should pass once Tasks 1–10 are in; if it fails, fix the code it reveals, not the count). Fresh mock account, one org, one channel, an empty queue:
  1. Sign in → **1** row (account).
  2. Redirect to `/` → **1** row (channels + upcoming, aliased). The timeline shows the empty queue and the `/try` link.
  3. `POST /samples` (tee, auto-hold ticked) → **1** row (`t0` + `c0`).
  4. Toggle sold out, await the change queue → **2** rows (re-read, edit with `saveToDraft: true` and the held tag). `/?live=1` shows Held, 0 rows.
  5. Toggle in stock, await → 0 rows (restore waits for "Restore now", D11; §8.4 is unchanged).
  6. `POST /holds/:id/restore` → **2** rows (re-read, edit back to the original `dueAt`).
  7. `POST /samples/delete` → **1** row.

  **Total 8** (`buffer_requests` count, by step). Also assert: no request contains `shareNow` or `shareNext`; the restore `dueAt` equals the original; the mock's copy of the post's text is unchanged at every step.
- [ ] **Step 2:** `npx vitest run src/web/judgePath.test.tsx`. Expected: PASS. Then commit `test: the judge path costs 8 Buffer requests`.

### Task 12: Production readiness

**Criteria:** P4-07 (MVP box "deployed publicly on HTTPS with the production redirect URI registered"), W4.4; deferred 3.29.

**Files:** modify `README.md` (Deploy → "Production checks"), `src/web/app.tsx` (+ test).

- [ ] **Step 1 (deferred 3.29, test first):** "delete my data" holds the user lock from listing the held posts through the restore and the delete, and `runAutoActions` takes the same lock per user, so an automatic hold can't slip in between. Test: an auto-hold started during the restore waits, then finds no user and writes nothing.
- [ ] **Step 2:** a test that sign-in, sync and hold failures log no token, code or secret: run each failure path with `console.error` spied and assert that no logged string contains the mock's access, refresh or client-secret values.
- [ ] **Step 3 (README):** a "Production checks" list: secrets only in `.env.production` on the server (never in the image); production redirect URI registered at Buffer; the scheduler running (an activity row `sync_started` with trigger `scheduled` within the last 3 hours); an uptime monitor on `/health` and the shop tee page; Hetzner backups on, or the latest snapshot date; `harness/reports` in the image (gate open).
- [ ] **Step 4 (user):** set up the uptime monitor and backups, then confirm each line. Record the dates in the phase 4 G4 notes.
- [ ] **Step 5:** commit `fix: hold the user lock across delete my data` and `docs: production checks` (two commits, one per change).

### Task 13: Deploy and timed runs on your own account (real API)

**Criteria:** P4-01 (manual), P4-02, P4-04, P4-06 (end to end), P4-08.

**Cost:** about **5 Buffer requests** (sign-in 1, first sync 1 per org, 2 samples at 1 each, delete 1), plus about 4 if a hold and "Restore now" are tried. **Ask the user first.**

- [ ] Deploy the branch (`bash scripts/deploy.sh root@<ip>`), 0 requests.
- [ ] **P4-04:** sign out, then sign in on your own account (about 50 upcoming posts). Time from the Buffer approve click to the summary showing. Record it with the ledger count.
- [ ] **P4-08:** `curl -w '%{time_total}'` of `/?live=1` with the session cookie, 5 runs, from the server's region. Record the median.
- [ ] **P4-06:** in Buffer, write one post by hand on the throwaway channel. Create 2 samples, then "Delete sample posts": 1 request, both samples gone in Buffer, the hand-made post still there. Delete it afterwards.
- [ ] **P4-01 / P4-02:** toggle each item on the public shop (also from a phone); the 11th toggle in a minute → 429; the hourly reset seen in the logs. With a sample on the tee, time toggle → Held on the timeline (screen recording). Record the seconds.
- [ ] Report the actual ledger count to the user and record it in the G4 notes.

### Task 14: Judge rehearsal 1 on a fresh Buffer account (real API)

**Criteria:** P4-03, P4-07 (emails), L16.

**Cost:** **8 Buffer requests** (≤ 10). **Ask the user first.** Needs the second free Buffer account with one channel (Bluesky or Mastodon).

- [ ] Record the screen (raw material for the video, §17). Start a timer.
- [ ] Run the judge path from Task 11 on production, by hand.
- [ ] Stop the timer at "samples deleted". It must be under 2 minutes.
- [ ] Compare the ledger (operator page or `buffer_requests` for that user) with Buffer's usage counter. Both must be ≤ 10 and equal.
- [ ] **Emails (MVP box):** with the scoped rule on, the hold sends a `held` email to the second account's address. Check Gmail **and** Outlook (L16), and record SPF/DKIM. For `restored`: leave a second sample held with the tee back in stock for 5+ minutes, until the automatic restore emails. For `reconnect`: revoke Lastcall in the second account's Buffer settings, then wait for the next refresh (`invalid_grant` → one email). Stale was checked in phase 3.
- [ ] Record everything in the phase 4 file under "G4 notes": times, request counts, email results, the video file name.

### Task 15: Phase close and G4

**Criteria:** P4-07 and the gate.

- [ ] Bloat review: `git diff --stat main...HEAD`, where every added file is in the file map above; `npx knip`; remove debug and capture code.
- [ ] `safety-reviewer` agent on the diff (it touches Buffer writes, fetching and deletes).
- [ ] `code-review` skill on the branch. Fix or explicitly accept each finding (fixes as `git commit --fixup=<task commit>`).
- [ ] Update `docs/traceability.md` (FR-I1–I4, §15 MVP rows → P4 criteria).
- [ ] `docs/decision-log.md`: the phase 4 rulings, the review fixes that changed behaviour, and the deferred items.
- [ ] `phase-gate-auditor` on G4, which audits every §15 "MVP done" box, including G1 and G3 criteria. Save the report to `docs/gates/G4.md`.
- [ ] On PASS: update the `CLAUDE.md` current-phase line, autosquash, open the PR (no plan vocabulary in it), merge.

## Coverage check

| Criterion | Mandatory | Tasks |
|---|---|---|
| P4-01 | ✅ | 1, 2, 3, 13 |
| P4-02 | ✅ | 3, 8, 13 |
| P4-03 | ✅ | 4, 5, 7, 11, 14 |
| P4-04 | ✅ | 9, 13 |
| P4-05 | | 7, 8, 10 |
| P4-06 | ✅ | 6, 11, 13 |
| P4-07 | ✅ | 11, 12, 14, 15 |
| P4-08 | | 13 |
