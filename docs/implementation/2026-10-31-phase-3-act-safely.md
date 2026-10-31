# Phase 3 Implementation Plan: act safely at scale

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Phase 1's single-post manual hold and restore becomes batched, automatic where the user allows it, emailed and logged. Lastcall notifies, holds and restores real Buffer posts without losing content, publishing or overriding the user, and every invariant and token-safety rule is pinned by a test.

**Architecture:** The chain keeps its shape: `sync → check → verdict → action`. The check job stays at 0 Buffer requests. A new per-tick step, `runAutoActions`, derives work from state: Stale posts to hold or notify, and held posts eligible to restore. It calls the widened `hold(postIds[])` / `restore(holdIds[])` engines, which batch by organization (≤ 30 aliases), re-read first, write the WAL, read every alias's result separately and retry a failed alias once. Emails go through an outbox (`notifications` rows, deduplicated by key) that a tick step sends through a `Mailer` seam: Resend over `fetch`, or in-memory in tests. Restore times come from a pure slot calculator over the channel's `postingSchedule`.

**Tech Stack:** Node 22, TypeScript (strict, ESM), Hono + JSX, better-sqlite3, Vitest, tsx. **No new dependencies:** Resend is called with `fetch`, time zones use `Intl`, and the property test uses a seeded PRNG.

**Spec:** [docs/phases/phase-3-act-safely.md](../phases/phase-3-act-safely.md) · [plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md) §6 A4, A5, F, G1, G2, J1; §8.3, §8.4; §9.2, §9.4; §10 (TS-5, TS-8, TS-9, §10.3); §11; §13.2 · [ADR-0001](../decisions/0001-hold-is-draft.md), [ADR-0003](../decisions/0003-token-ownership.md), [ADR-0005](../decisions/0005-buffer-access-discipline.md), [ADR-0006](../decisions/0006-restore-strength-matches-hold.md) · [architecture.md](../architecture.md) (hold lifecycle, concurrency) · [buffer-api.md](../reference/buffer-api.md) · `.claude/skills/buffer-api/SKILL.md`

**Branch:** `phase-3-act-safely`. **Gate:** G3, Nov 6 (self-checked against the mandatory criteria; G4 audits it). Mandatory: P3-02, P3-04, P3-05, P3-06, P3-09, P3-12, P3-15.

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
10. **Deterministic verdicts.** Verdicts follow spec §8 rules exactly, in order. No AI, no scoring. Checkers return evidence, and only the verdict engine decides.

What these rules mean in phase 3:
- **(1):** the slot calculator returns a time ≥ `now + 10 min` or `null`; the guard in `buffer/guards.ts` stays the backstop. A `null` slot sends no request.
- **(2):** `runAutoActions` only considers posts whose post verdict (non-ignored links) is `stale`. `cant_check`, `checking` and `unchecked` never reach `hold()`, under any rule.
- **(3):** `createPost` (the end-to-end script only) may carry `assets`; no `editPost` input type has an `assets` or `metadata` field.
- **(5):** `createTag`, `createPost` and `deletePost` get WAL rows too (Task 4), not only hold and restore.
- **(8):** every automated test asserts its exact ledger count (`buffer_requests` rows). Auto actions write only on a change and never retry a failed attempt on the next tick.
- **Real API:** only Task 13's script, with the user's go-ahead and its stated cost. Real email: one send in Task 14 (0 Buffer requests).
- **Lean rule (CLAUDE.md, ponytail):** only what a `P3-nn` criterion or W3.x item needs. A shortcut with a known limit gets `// shortcut: <the limit>, <when to upgrade>`.

## Decisions taken at phase start (2026-10-31)

| Topic | Decision |
|---|---|
| Entry criteria | G2 passed ([report](../gates/G2.md), P2-10 manual note recorded 2026-10-31). Resend sending domain verified (user, 2026-10-31). This plan is the third criterion |
| §8.3 "first Stale" | **The first Stale on the latest check acts, whenever the post is due** (user, 2026-10-31). The "within 20 minutes" sentence is read as emphasis that pre-flight never waits. Tier 3 keeps rule 6's 10-minute confirmation. Recorded in spec §8.3 and an ADR-0004 amendment (Task 1). This keeps D3's judge path fast |
| Tag names | Exactly the spec's six. `event sold out` → `held: sold out`; `page moved` → `held: page gone`. The hold row keeps the true reason |
| Time zones | No Luxon: `Intl.DateTimeFormat` offsets. A wall time that occurs twice (DST end) → the **earlier** instant. A wall time that doesn't exist (DST start) → that slot is skipped. An unknown time zone → `null` (can't restore), never a guess |
| Q1 (refresh grace window) | Still open → TS-5 default, already built: never resend; uncertain until the access token expires |
| Q8 (tag admin) | Covered by the tagless fallback (P3-11) |
| Q12 (approval channels) | A restore Buffer refuses is reported as "can't restore" with Buffer's message. The post stays held |
| Per-sync reconcile (W3.1) | The tick reconciler (every 30 s, rows older than 1 minute) already runs more often than any sync. No extra call in `syncUser` |
| Who gets emails | Automatic actions and system events only: stale found, auto-held, auto-restored, can't restore, reconnect, heads-up. A manual action shows its result on the page, not in an email |
| Retry storms | An automatic hold or restore is tried **once per process** for a given (post, Stale run) or (hold, latest verdicts). A failure emails and waits for a manual action or a state change. Same in-memory pattern as the reconcile backoff |
| Email config | `RESEND_API_KEY` and `EMAIL_FROM` are both set or both unset. Unset (local dev, tests): emails stay queued and the server logs "Email disabled" once |
| Delete my data | Every row with the user's `user_id` is deleted. Ledger rows (`buffer_requests`) are **anonymised** (`user_id = NULL`), because the shared rate pool still counts them. The privacy page says so |
| End-to-end script | Runs locally against the single local grant (like `oauth-hold-test.ts`). Posts link to the public demo-shop URL, so Buffer sees real pages. Lastcall's checks are routed to an in-process demo shop whose state the script sets (public toggles are phase 4). A clock offset covers §8.4's 5-minute spacing. The script caches its 6-month-ahead posts itself (sync's window is 30 days, D17) |
| Demo job state | `demo_items` gains `open`/`closed` for jobs (Task 13). Public toggles stay in phase 4 |
| Holds with no `causing_tier` (phase 1 rows) | Treated as tier 1: the strictest restore rule |

## Review Focus

1. **Alias mix-ups in a batch:** in a batch of 3, each `editPost` alias must carry *its own* post's just-read text, even when Buffer answers the read with aliases out of order. → Task 5 test "each alias resends its own post's text".
2. **Posts from two organizations in one hold call:** one read and one edit document per organization, each with that organization's held tag. → Task 5 test.
3. **A user's post text in an email** containing `<script>`, `&` or a newline must be escaped in the HTML, and the subject must have no CR/LF. → Task 8 test.
4. **A failing automatic hold** (Buffer refuses the alias) must not be retried on the next tick. The next tick makes 0 requests and sends no second email. → Task 9 test.
5. **A held post on a channel whose schedule is empty or fully paused,** whose original time has passed: no request, a "can't restore" outcome, and the post stays held. → Task 6 test.

## File map

| File | Responsibility | Task |
|---|---|---|
| `plans/LASTCALL-REQUIREMENTS.md` §8.3, `docs/decisions/0004-deterministic-tiered-verdicts.md`, `CLAUDE.md` (current phase line) | The §8.3 reading | 1 |
| `src/core/schedule/slots.ts` | `nextFreeSlot`, `restoreTime` | 2 |
| `migrations/006-channel-schedule.sql`, `src/buffer/documents.ts`, `src/sync/parse.ts`, `src/db/queue.ts`, `test/support/mockBuffer.ts` | Posting schedule synced and cached | 3 |
| `migrations/007-wal-kinds.sql`, `src/db/holds.ts`, `src/actions/holdEngine.ts` (`ensureTag`, `reconcile`) | WAL for every write kind | 4 |
| `src/actions/holdEngine.ts` (`hold`), `src/core/edits/edits.ts` (`HELD_TAG`), `src/web/app.tsx` (route call) | Batched hold | 5 |
| `src/actions/holdEngine.ts` (`restore`), `src/db/queue.ts` (`channelForRestore`, `occupiedTimes`), `src/web/app.tsx`, `src/web/timeline.tsx` (notices) | Batched restore, slot fallback | 6 |
| `migrations/008-rules-ignore.sql`, `src/db/rules.ts`, `src/core/policy/rules.ts`, `src/actions/harnessGate.ts`, `src/db/holds.ts`, `src/db/queue.ts`, `src/web/settings.tsx`, `src/web/app.tsx` | Rules, harness gate, ignored links, settings page | 7 |
| `migrations/009-notifications-outbox.sql`, `src/notify/mailer.ts`, `src/notify/emails.tsx`, `src/notify/outbox.ts`, `test/support/memoryMailer.ts`, `src/config.ts`, `.env.example`, `src/scheduler/checkJob.ts` (heads-up row) | Emails | 8 |
| `src/actions/autoActions.ts`, `src/db/holds.ts` (candidate queries), `src/scheduler/tick.ts`, `src/server.ts` | Auto hold, auto restore, notify | 9 |
| `src/web/app.tsx` (`/confirm`, ignore route), `src/web/pages.tsx` (`ConfirmPage`), `src/web/timeline.tsx` | Manual actions from the timeline and email | 10 |
| `migrations/010-refresh-count.sql`, `src/auth/tokenOwner.ts`, `src/web/operator.tsx`, `test/support/mockTokenServer.ts` | TS-9 and the rest of §10.3 | 11 |
| `src/db/accounts.ts` (`deleteUserData`), `src/web/app.tsx`, `src/web/pages.tsx` | Disconnect and delete | 12 |
| `migrations/011-demo-jobs.sql`, `src/demo/shop.tsx`, `src/buffer/documents.ts`, `src/buffer/client.ts`, `src/sync/sync.ts` (export `toQueuePost`), `src/db/queue.ts` (`upsertPosts`), `scripts/e2e-real.ts`, `README.md` | Real end-to-end script | 13 |
| `docs/phases/phase-3-act-safely.md` (G3 notes), `CLAUDE.md` | Manual checks, close, gate | 14 |

Tests sit beside their source as `*.test.ts(x)`. Integration tests use `createMockBuffer` + `createMockTokenServer`, a fake clock and the in-memory mailer.

---

### Task 1: Record the §8.3 reading

**Criteria:** none directly. It removes a spec ambiguity that P3-15 and the judge path (D3) depend on.

**Files:** modify `plans/LASTCALL-REQUIREMENTS.md` §8.3, `docs/decisions/0004-deterministic-tiered-verdicts.md` (Amendments), `CLAUDE.md` (current phase line).

- [ ] **Step 1:** in §8.3, after the 20-minute sentence, add: *"Amended 2026-10-31 (ADR-0004): the first Stale from tier 1 or 2 on the latest check acts whenever the post is due. The 20-minute clause stresses that pre-flight never waits for a later check. Tier 3 Stale still needs rule 6's confirmation."*
- [ ] **Step 2:** add the same decision, with its reason (D3's judge path, and 100% harness precision as the guard), to ADR-0004's Amendments section, dated 2026-10-31, phase 3.
- [ ] **Step 3:** set `CLAUDE.md`'s current-phase line to phase 3, started 2026-10-31, branch `phase-3-act-safely`, linking this plan.
- [ ] **Step 4:** commit this plan with the three edits: `docs: phase 3 plan, and the first-Stale reading of spec 8.3`.

### Task 2: Slot calculator (pure)

**Criteria:** P3-02 (unit and property), P3-03.

**Files:** create `src/core/schedule/slots.ts`, `slots.test.ts`.

**Interfaces:**
- Produces:
```ts
export type Weekday = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type ScheduleDay = { day: Weekday; paused: boolean; times: string[] }; // "HH:MM", channel wall time
export const MIN_RESTORE_LEAD_MS = 10 * 60_000;
export function nextFreeSlot(schedule: ScheduleDay[], timeZone: string, occupied: Date[], notBefore: Date, horizonDays?: number /* 14 */): Date | null;
export function restoreTime(input: { originalDueAt: Date; schedule: ScheduleDay[]; timeZone: string; occupied: Date[]; now: Date }):
  { at: Date; kind: 'original' | 'slot' } | null;
```
- `nextFreeSlot` walks local days from `notBefore`'s local date for `horizonDays` days, skipping paused days and days missing from `schedule`, with each day's times in ascending order. It returns the first instant ≥ `notBefore` whose minute is not in `occupied` (compared after flooring to the minute). Ambiguous wall time → the earlier instant. Nonexistent wall time → skipped. Unknown `timeZone` (`Intl` throws) → `null`.
- `restoreTime`: `original` when `originalDueAt ≥ now + MIN_RESTORE_LEAD_MS`, otherwise `nextFreeSlot(…, notBefore = now + MIN_RESTORE_LEAD_MS)` as `slot`, or `null`.

- [ ] **Step 1: Write the failing tests** (`it.each` table, `nextFreeSlot`, horizon 14):

| Case | tz | schedule | notBefore (UTC) | Expected (UTC) |
|---|---|---|---|---|
| DST end, repeated hour | America/New_York | sun `01:30` | 2026-11-01T00:00Z | 2026-11-01T05:30Z (EDT, earlier) |
| DST end, after | America/New_York | sun `09:00` | 2026-11-01T00:00Z | 2026-11-01T14:00Z (EST) |
| Before DST end | America/New_York | sat `09:00` | 2026-10-31T00:00Z | 2026-10-31T13:00Z |
| London | Europe/London | mon `09:00` | 2026-11-01T12:00Z | 2026-11-02T09:00Z |
| London DST start gap | Europe/London | sun `01:30` | 2027-03-27T12:00Z | 2027-04-04T00:30Z (03-28 skipped, next Sunday in BST) |
| Sydney | Australia/Sydney | mon `09:00` | 2026-11-01T00:00Z | 2026-11-01T22:00Z (AEDT) |
| Kolkata +5:30 | Asia/Kolkata | every day `09:00` | 2026-11-02T04:00Z | 2026-11-03T03:30Z |
| Paused day | UTC | mon paused `09:00`, tue `09:00` | 2026-11-02T00:00Z | 2026-11-03T09:00Z |
| Occupied | UTC | every day `09:00`, `12:00` | 2026-11-02T00:00Z, occupied `2026-11-02T09:00:30Z` | 2026-11-02T12:00Z |
| Same minute as notBefore | UTC | every day `09:00` | 2026-11-02T09:00Z | 2026-11-02T09:00Z |
| No slot in 14 days | UTC | all days paused | any | `null` |
| Empty schedule | UTC | `[]` | any | `null` |
| Unknown zone | `Mars/Olympus` | every day `09:00` | any | `null` |

  `restoreTime`: original 11 minutes ahead → `original`; original 9 minutes ahead → `slot`; original in the past → `slot`; past with no slot → `null`.
  **Property (P3-02):** `it('never returns a time before now + 10 minutes')`. 2,000 cases from a seeded PRNG (mulberry32, seed in the test name). Each case draws a random `now` in 2026–2027, a random zone from the table's six, a random schedule (0–7 days, 0–4 times, random paused), random occupied minutes and a random `originalDueAt` within ±3 days. Each result is `null` or `at ≥ now + 10 min`, and `kind === 'original'` implies `at === originalDueAt`. The failing seed and case go in the message.
- [ ] **Step 2:** `npx vitest run src/core/schedule/slots.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** implement. Local → UTC: guess `Date.UTC(y, m, d, hh, mm)`, read the zone's offset at that instant with `Intl.DateTimeFormat(…, { timeZoneName: 'longOffset' })`, subtract it, then re-read the offset at the result. Two different offsets mean an edge: try both candidates and keep those whose local rendering equals the wall time (none = nonexistent, two = take the earlier). The weekday comes from rendering the local date with `weekday: 'short'`, lowercased.
- [ ] **Step 4:** run again. Expected: PASS.
- [ ] **Step 5:** commit `feat: next free slot and restore time in the channel's time zone`.

### Task 3: Sync the posting schedule

**Criteria:** P3-02 and P3-03 (the data the calculator needs).

**Files:** create `migrations/006-channel-schedule.sql`; modify `src/buffer/documents.ts`, `src/sync/parse.ts`, `src/db/queue.ts`, `test/support/mockBuffer.ts`, tests beside each.

**Interfaces:**
- Migration 006: `ALTER TABLE channels ADD COLUMN posting_schedule TEXT; -- JSON ScheduleDay[]`.
- `syncDocument({channels: true})`'s channels alias selects `postingSchedule { day paused times }` (field shape from `buffer-api.md`: `ScheduleV2 { day: DayOfWeek, paused: Boolean!, times: [String!]! }`).
- `SyncedChannel` gains `postingSchedule: ScheduleDay[]`. Parsing lowercases `day`. A day value that isn't a `Weekday`, or a time that isn't `HH:MM`, is dropped from that day (never a malformed-response error: the schedule only matters for slots).
- `upsertChannels` stores the JSON. Produces `channelForRestore(db, userId, channelId): { timeZone: string; schedule: ScheduleDay[] } | undefined` (a missing schedule reads as `[]`).
- `MockChannel` gains `postingSchedule: ScheduleDay[]` (default `[]` in tests that don't care).

- [ ] **Step 1: Write the failing tests:** `syncDocument({channels: true, held: false})` contains `postingSchedule { day paused times }`. `parseSyncPage` maps `{day: 'MON', paused: false, times: ['09:00', 'nope']}` → `{day: 'mon', paused: false, times: ['09:00']}`. After a sync against the mock with a schedule, `channelForRestore` returns it. Another user gets `undefined` (tenancy).
- [ ] **Step 2:** run the three test files. Expected: FAIL.
- [ ] **Step 3:** implement. Add `channelForRestore` to `tenancy.test.ts`'s signature allowlist check by naming it `(db, userId, …)`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green (the recorded sync fixtures still parse, because a missing `postingSchedule` reads as `[]`).
- [ ] **Step 5:** commit `feat: sync each channel's posting schedule`.

### Task 4: WAL for every Buffer write

**Criteria:** P3-07.

**Files:** create `migrations/007-wal-kinds.sql`; modify `src/db/holds.ts`, `src/actions/holdEngine.ts`; tests in `src/db/holds.test.ts`, `src/actions/holdEngine.test.ts`.

**Interfaces:**
- Migration 007 rebuilds `buffer_writes` (copying rows, as 004 did for `verdicts`): `post_id TEXT` nullable, `hold_id` nullable, `kind CHECK (kind IN ('hold', 'restore', 'createTag', 'createPost', 'deletePost'))`, with the same index.
- Produces in `src/db/holds.ts`:
  - `logWrite(db, userId, kind: 'createTag' | 'createPost' | 'deletePost', body: Record<string, unknown>, now): number` writes a row with `sent_at` and returns its ID. `body` never holds text: the caller passes names and IDs only.
  - `finishLoggedWrite(db, userId, writeId, result: string, now): void`.
  - `WriteKind` widens to the five kinds. `unreconciledWrites` returns `kind` for every row.
- `ensureTag` wraps `createTag` in `logWrite` / `finishLoggedWrite`: `ok:<tagId>` or `failed: <message>`. A thrown network error leaves the row unreconciled.
- FR-J1: each logged write also leaves an activity row ("Created the Buffer tag held: sold out", "Created 3 test posts", "Deleted 3 test posts", or the same with "failed: <message>").
- `reconcile`: a pending row of kind `createTag`, `createPost` or `deletePost` is finished with `reconciled: unknown` and one `console.warn('Unconfirmed <kind> write <id>')`. It is never re-read. Hold and restore rows behave as today.

- [ ] **Step 1: Write the failing tests:**
  - `it('logs a createTag write before sending it')`: in `onRequest('CreateTag')`, `buffer_writes` already has a `createTag` row with `sent_at` and no `reconciled_at`. After the hold, `result` starts `ok:`.
  - `it('a createTag whose answer is lost is reconciled as unknown without a read')` (`failAfterApply('CreateTag')`): `reconcile` → the row's result is `reconciled: unknown`, and 0 extra requests.
  - P3-07 crash test, already present as "resolves a hold whose edit was applied but whose answer was lost": rename it to `'P3-07 a crash after send and before reconcile is fixed on the next reconcile'`, and assert the WAL row existed during `onRequest('EditPosts')`.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: log tag, post and delete writes in the write-ahead log`.

### Task 5: Batched hold

**Criteria:** P3-01, P3-06, P3-11 (hold side), P3-04 (mock part, hold half).

**Files:** modify `src/actions/holdEngine.ts`, `src/core/edits/edits.ts`, `src/web/app.tsx` (route calls `hold(…, [id], 'manual')` and reads `[0]`); tests in `src/actions/holdEngine.test.ts`, `src/core/edits/edits.test.ts`.

**Interfaces:**
- Consumes: `logWrite` (Task 4), `readPosts`, `editPosts`, `createTag`, `startWrite`, `finishWrite`.
- Produces:
```ts
export const HELD_TAG: Record<Reason | 'frozen', string>; // edits.ts. The six exact names; 'event sold out' → 'held: sold out', 'page moved' → 'held: page gone'
export type HoldOutcome = { postId: string } & (
  | { kind: 'held'; holdId: number; tagless: boolean }
  | { kind: 'skipped'; why: 'not stale' | 'already held' | 'changed' | 'not found' }
  | { kind: 'failed'; holdId: number; message: string }
  | { kind: 'uncertain'; holdId: number });
export function hold(deps: HoldDeps, userId: number, postIds: string[], trigger: 'manual' | 'auto'): Promise<HoldOutcome[]>; // in postIds order
```
- Order, under one `withUserLock`:
  1. Without a request: `not found`, `already held` (0 requests, the idempotency rule), `not stale`.
  2. Group by `orgId`, then chunks of ≤ 30.
  3. Per chunk: **one** `readPosts`. Per post: `null` → `not found`; changed (status not `scheduled`, `dueAt` moved, or text hash differs) → `changed`, logged.
  4. `ensureTag` once per distinct `HELD_TAG[reason]` in the chunk (cached tags cost 0).
  5. `startWrite` per post, then **one** `editPosts` with every input. Per alias: ok → `held`; failure → retry list. If the whole request's outcome is unknown, every post in it is `uncertain`.
  6. Retry list: **one** re-read. Still scheduled and unchanged → one more `editPosts` with only those posts (new WAL rows on the same holds). Otherwise, or on a second failure → `failed` with Buffer's message.
- Activity: one `hold` row per held post, as today. `trigger` goes in `refs`.

- [ ] **Step 1: Write the failing tests** (3 Stale posts in one org unless stated, tag not yet cached):
  - `'P3-01 one read, one tag, one edit document for 3 posts'`: ledger = 3; the `EditPosts` request has aliases `e0..e2`; hold rows in `holding` exist when `onRequest('EditPosts')` fires.
  - `'P3-01 35 posts → two chunks of 30 and 5'`: requests in order `ReadPosts(30), CreateTag, EditPosts(30), ReadPosts(5), EditPosts(5)` = 5.
  - `'P3-01 a post changed since the verdict is skipped, the others held'`: the mock's text for post 2 differs → outcomes `held, skipped changed, held`; the edit has 2 aliases.
  - `'P3-06 re-running a hold on held posts makes 0 requests'`.
  - `'P3-06 1 of 3 aliases fails → re-read, retry once, the other 2 not re-sent'`: `failNext('e1', 'InvalidInputError', 'nope')` → requests `ReadPosts, CreateTag, EditPosts(3), ReadPosts(1), EditPosts(1)`; the last edit's only input has post 2's ID; all 3 held.
  - `'P3-06 a second failure is reported'`: fail `e1`, then `e0` of the retry → post 2 `failed`, message `nope`, hold state `failed`, an activity row `Hold failed: nope`.
  - `'each alias resends its own post's text'` (Review Focus 1): the mock answers `ReadPosts` with its aliases in reverse key order. Each `EditPosts` input's `text` equals that post's mock text, and has exactly the keys `id, text, saveToDraft, tagIds`.
  - `'two organizations → one read and one edit document each, each with its own tag'` (Review Focus 2).
  - `'P3-11 a createTag failure still holds, tagless'` (keep the existing test, widened to 2 posts): both held, `tagless = 1`, edit `tagIds` = the posts' own tags.
  - `'event sold out uses the held: sold out tag'` (edits.test.ts, on `HELD_TAG`).
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement. `stillHeld` and the restore's held-tag lookup switch to `HELD_TAG[hold.reason]`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green, including `src/web/app.test.tsx` and `src/db/tenancy.test.ts`.
- [ ] **Step 5:** commit `feat: hold posts in batches of 30 with one re-read and per-alias results`.

### Task 6: Batched restore with the slot fallback

**Criteria:** P3-02 (engine side), P3-05, P3-04 (mock round trip), P3-11 (restore side).

**Files:** modify `src/actions/holdEngine.ts`, `src/db/queue.ts`, `src/web/app.tsx`, `src/web/timeline.tsx` (notices); tests in `src/actions/holdEngine.test.ts`, `src/web/app.test.tsx`.

**Interfaces:**
- Consumes: `restoreTime` (Task 2), `channelForRestore` (Task 3), `HELD_TAG` (Task 5).
- Produces:
  - `occupiedTimes(db, userId, channelId, exceptPostId): Date[]`: `due_at` of the channel's cached `scheduled` posts still in the queue.
  - ```ts
    export type RestoreOutcome = { holdId: number } & (
      | { kind: 'restored'; at: string; slot: boolean }
      | { kind: 'released' }
      | { kind: 'cant_restore'; why: string }
      | { kind: 'not_found' }
      | { kind: 'failed'; message: string }
      | { kind: 'uncertain' });
    export function restore(deps: HoldDeps, userId: number, holdIds: number[], trigger: 'manual' | 'auto'): Promise<RestoreOutcome[]>;
    ```
- Order, under one `withUserLock`:
  1. Without a request: `not_found` (missing, or another user's), `failed` "This post is not held".
  2. `restoreTime` from the cache. `null` → `cant_restore`, why `No free slot in the next 14 days` (or `Unknown channel time zone`), stored as `last_error`. 0 requests (Review Focus 5).
  3. Group by org, chunks ≤ 30, one `readPosts`. FR-F7: deleted, not a draft, or missing its held tag (when not tagless) → `released`, logged `Released: changed by you in Buffer`, no edit.
  4. One `editPosts` of `restoreEdit(read, read.tagIds minus the held tag, at)`. Per alias as in Task 5, including the single retry after a re-read where the post is still held.
  5. A Buffer refusal on the retry → `cant_restore` with Buffer's message (Q12). The hold goes back to `held`.
- `too_soon` disappears. The web route maps `restored` → `restored` (or `restored_slot`, which shows the time in the channel's zone), and `cant_restore` → `cant_restore` (showing `why`).

- [ ] **Step 1: Write the failing tests:**
  - `'P3-02 restores at the original time when it is 10+ minutes away'`: `dueAt` = original, `slot: false`.
  - `'P3-02 restores at the next free slot when the original time has passed'`: the schedule has `09:00` daily, the original was yesterday 09:00, now 08:55 → `dueAt` is tomorrow 09:00 (today's 09:00 is < 10 minutes away), `slot: true`.
  - `'P3-02 no slot → cant_restore with 0 requests'` (empty schedule, original passed; Review Focus 5).
  - `'P3-05 rescheduled by the user'`, `'P3-05 held tag removed by the user'`, `'P3-05 deleted by the user'`: each → `released`, 1 request (the read), 0 edits, activity `Released: changed by you in Buffer`, hold state `released`.
  - `'P3-04 hold then restore leaves text, assets, metadata and tags identical'`: a mock post with an image asset, Bluesky `linkAttachment` metadata and a user tag. After `hold` and then `restore`, the mock post deep-equals its starting state except `updatedAt`, and no sent input has an `assets` or `metadata` key.
  - `'P3-11 a tagless hold is found through the hold log and restored'`.
  - `'3 holds → one read, one edit'`: ledger = 2.
  - Route test: `POST /holds/:id/restore` with no slot → redirect `?notice=cant_restore`.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: restore in batches, at the next free slot when the original time is gone`.

### Task 7: Rules, the harness gate and ignored links

**Criteria:** P3-13, P3-16 (ignore, data side), FR-F5.

**Files:** create `migrations/008-rules-ignore.sql`, `src/db/rules.ts`, `src/core/policy/rules.ts`, `src/actions/harnessGate.ts`, `src/web/settings.tsx` and tests; modify `src/db/holds.ts` (`getPostForHold`), `src/db/queue.ts` (`listTimeline`, `ignoreLink`), `src/db/checks.ts` (`evidenceForPost` marks ignored), `src/web/app.tsx` (`GET`/`POST /settings`, link from the timeline header).

**Interfaces:**
- Migration 008:
```sql
CREATE TABLE rules (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  scope_host TEXT NOT NULL DEFAULT '', -- '' = every host; SHOP_HOST for the sample-post rule (D3, phase 4)
  action TEXT NOT NULL CHECK (action IN ('notify', 'hold')),
  PRIMARY KEY (user_id, reason, scope_host)
);
ALTER TABLE post_links ADD COLUMN ignored INTEGER NOT NULL DEFAULT 0;
```
- `src/db/rules.ts`: `listRules(db, userId): Rule[]`, `setRule(db, userId, reason: Reason, action: 'notify' | 'hold', scopeHost = ''): void`. `type Rule = { reason: Reason; scopeHost: string; action: 'notify' | 'hold' }`.
- `src/core/policy/rules.ts`: `ruleFor(rules: Rule[], reason: Reason, host: string): 'notify' | 'hold'`. It returns `hold` only if a `hold` rule names this reason with `scopeHost` `''` or equal to `host` (lowercased, no port). There's no row by default, so the answer is `notify`.
- `src/actions/harnessGate.ts`: `autoHoldAllowed(reportsDir: string): boolean`. It reads the newest `report-*.json` by file name; true only when `summary.stalePrecision === 1`. Missing, unreadable or malformed → false. Default dir `harness/reports` (the container's cwd is `/app`, where the nightly cron writes).
- `ignoreLink(db, userId, postId, matchKey, now): boolean`: sets `ignored = 1` and logs `link_ignored` "Ignored a link: <host>". Returns false for another user's post or link.
- `getPostForHold` and `listTimeline.linkVerdicts` skip ignored links. The drawer still lists them, marked `ignored: true`.
- Settings page: one checkbox per `Reason` (labels: "Sold out", "Event sold out", "Job closed", "Event cancelled", "Page gone", "Page moved", "Video removed"), "Hold automatically" vs. the default "Notify me". While the gate is false, every checkbox is `disabled`, with the text "Automatic holds are off until Lastcall's accuracy check shows no false Stale verdicts." A POST while the gate is false saves nothing and returns 409. CSRF as on other forms.

- [ ] **Step 1: Write the failing tests:**
  - `ruleFor` table: no rules → notify; `{sold out, '', hold}` → hold for any host; `{sold out, shop.example, hold}` → hold for `shop.example`, notify for `other.example`; a rule for `job closed` doesn't apply to `sold out`.
  - `autoHoldAllowed`: newest report precision 1 → true; newest 0.98 with an older 1 → false; empty dir → false; bad JSON → false.
  - `'P3-16 an ignored Stale link no longer makes the post Stale'`: a post with one Stale and one Fresh link → `getPostForHold().verdict` `fresh` after `ignoreLink`; an activity row `link_ignored`; the drawer still shows the link as ignored.
  - `'P3-13 settings toggles are disabled while the gate is closed'`: render with `gate: false` → every input has `disabled`; `POST /settings` → 409 and no rule rows. Gate open → saving `sold out` = hold stores the row.
  - Tenancy: `listRules` and `ignoreLink` don't cross users.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement. `AppDeps` gains `autoHoldAllowed: () => boolean`; `server.ts` passes `() => autoHoldAllowed('harness/reports')`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: auto-hold rules behind the accuracy gate, and ignored links`.

### Task 8: Emails (outbox, templates, Resend)

**Criteria:** P3-08 (rendering, fields, links, dedupe mechanics; the real send is Task 14), FR-G1, FR-G2.

**Files:** create `migrations/009-notifications-outbox.sql`, `src/notify/mailer.ts`, `src/notify/emails.tsx`, `src/notify/outbox.ts`, `test/support/memoryMailer.ts` and tests; modify `src/config.ts`, `.env.example`, `src/scheduler/checkJob.ts` (heads-up insert carries `post_id`).

**Interfaces:**
- Migration 009: `ALTER TABLE notifications ADD COLUMN post_id TEXT;`, `… ADD COLUMN refs TEXT; -- JSON`, `… ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;`.
- `src/notify/mailer.ts`:
```ts
export type Email = { to: string; subject: string; html: string; text: string };
export type Mailer = { send(email: Email): Promise<void> };
export function resendMailer(opts: { apiKey: string; from: string; fetch: typeof fetch }): Mailer;
```
  `POST https://api.resend.com/emails`, `Authorization: Bearer <key>`, JSON `{from, to: [to], subject, html, text}`, 10 s timeout. Non-2xx → `Error('Resend HTTP <status>')`, never the body or the key.
- `src/notify/emails.tsx`:
```ts
export type EmailEvent = 'stale' | 'held' | 'restored' | 'cant_restore' | 'reconnect' | 'heads_up';
export type PostLine = { network: string; channelName: string; dueAtLocal: string; excerpt: string; link: string; reason: string; evidenceLine: string; postId: string; holdId?: number; matchKey?: string };
export type EmailData = { post?: PostLine; restoredAtLocal?: string; slot?: boolean; why?: string; tagless?: boolean; couldNotHold?: string; heldPosts?: PostLine[] };
export function renderEmail(event: EmailEvent, data: EmailData, appBaseUrl: string): { subject: string; html: string; text: string };
```
  - Subjects: `Stale: <reason> · <channelName>`, `Held: <reason> · <channelName>`, `Restored · <channelName>`, `Can't restore · <channelName>`, `Reconnect Lastcall to Buffer`, `Can't check a post due soon · <channelName>`. CR and LF are stripped from the subject.
  - Body (every post event, FR-G2): network and channel name; the scheduled time in the channel's zone; the excerpt (≤ 80 characters, already cut by sync); the link; the reason; the evidence line (`<source label>: <detail> · checked HH:MM`, channel zone); action links.
  - Action links (GET pages that confirm with a POST, Task 10): `<appBaseUrl>/confirm?action=hold&post=<postId>`, `…?action=restore&hold=<holdId>`, `…?action=ignore&post=<postId>&link=<encoded matchKey>`. `stale` gets Hold and Ignore, `held` gets Restore, `cant_restore` gets Restore with a note that it needs a time set by hand in Buffer, `heads_up` gets none.
  - `held` with `tagless` adds "Buffer didn't let Lastcall add the `held:` tag, so look for this post in Drafts." `reconnect` lists `heldPosts` with "These posts stay in your Buffer drafts until you restore them, here or in Buffer." (TS-8).
  - HTML is JSX rendered to a string (escaped), semantic (`<h1>`, `<p>`, `<a>`), with no images and inline colours of 4.5:1 contrast or better. `text` carries the same content and links.
- `src/notify/outbox.ts`:
```ts
export function enqueue(db, userId: number, event: EmailEvent, dedupeKey: string, postId: string | null, refs: Record<string, unknown>, now: Date): boolean; // INSERT OR IGNORE; true if new
export function sendPending(deps: { db: Database; mailer: Mailer; appBaseUrl: string; now: () => Date }): Promise<number>;
```
  `sendPending` sends up to 20 rows with `sent_at IS NULL AND attempts < 5`, oldest first, to `users.email`. It builds `EmailData` from the DB at send time: post, channel, the link's latest verdict, and the cited evidence (`refs.evidenceId` or the latest verdict's deciding item). On success: `sent_at` and an activity row `email_sent` "Emailed you: <subject>". On error: `attempts + 1` and a `console.error` with the error message only. A row whose post is gone is still sent, without its post block.
- Dedupe keys, one per change: `stale:<postId>:<staleSinceVerdictId>`, `held:<holdId>`, `restored:<holdId>`, `cant-restore:<holdId>:<why>`, `reconnect:<grantId>` (exists), `heads-up:<userId>:<postId>` (exists).
- `config.ts`: `resendApiKey?: string`, `emailFrom?: string`. Both or neither; one alone → a config error naming both. `.env.example` gets both, commented.

- [ ] **Step 1: Write the failing tests:**
  - `renderEmail`: one `it.each` over the 6 events with a fixed `EmailData`. Each HTML and text contains every FR-G2 field and the event's action links, and matches an inline snapshot (`toMatchInlineSnapshot`).
  - `'escapes post text in HTML and strips newlines from the subject'` (Review Focus 3): excerpt `<script>alert(1)</script> & co`, channel name `A\r\nBcc: x` → the HTML has `&lt;script&gt;` and `&amp;`, and the subject has no `\r` or `\n`.
  - `'P3-08 enqueue twice with one key → one row'`.
  - `sendPending` with `memoryMailer`: sends to the user's email, sets `sent_at`, logs `email_sent`. A throwing mailer → `attempts` 1, retried on the next call, and given up after 5.
  - `resendMailer` against a fake `fetch`: URL, method, bearer header, JSON body; HTTP 422 → `Error('Resend HTTP 422')` without the key.
  - Config: only `RESEND_API_KEY` set → error; both → both read.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement. `test/support/memoryMailer.ts` exports `createMemoryMailer(): Mailer & { sent: Email[]; failNext(): void }`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: email outbox with Resend, one email per change`.

### Task 9: Automatic actions

**Criteria:** P3-15, P3-08 (one email per change, end to end), P3-13 (engine side), FR-F1, FR-F3 (automatic), FR-F5, §8.3, §8.4 wiring, FR-A4 (stop actions).

**Files:** create `src/actions/autoActions.ts`, `autoActions.test.ts`; modify `src/db/holds.ts` (candidate queries), `src/db/checks.ts` (`saveCheck` returns the verdict ID), `src/scheduler/tick.ts`, `src/server.ts`.

**Interfaces:**
- Consumes: `hold`, `restore` (Tasks 5–6), `ruleFor`, `listRules`, `autoHoldAllowed` (Task 7), `enqueue` (Task 8), `restoreEligible` (phase 2).
- Produces in `src/db/holds.ts` (shared, every user with an `active` grant):
  - `staleCandidates(db): { userId: number; postId: string; reason: Reason; host: string; matchKey: string; staleSinceVerdictId: number; staleSince: string }[]`. Queued, `scheduled` posts whose post verdict over non-ignored links is `stale`, with the first Stale link's current Stale run (the earliest verdict after its last non-Stale one). A post with any hold row whose `held_at ≥ staleSince` is excluded.
  - `restoreCandidates(db): { userId: number; holdId: number; causingTier: 1 | 2 | 3; frozen: boolean; histories: (Verdict & { decidedAt: Date; id: number })[][] }[]`. Holds in `held`, with the two newest verdicts per non-ignored link. `causing_tier` null → 1. `frozen` = reason `frozen`.
- `src/actions/autoActions.ts`:
```ts
export type AutoDeps = HoldDeps & { autoHoldAllowed: () => boolean };
export function runAutoActions(deps: AutoDeps): Promise<void>; // never throws; per-user errors logged by name
```
  Per user, under the engines' own lock:
  1. Stale candidates, each tried once per process per `(userId, postId, staleSinceVerdictId)`. If `autoHoldAllowed()` and `ruleFor(...) === 'hold'`, the post goes into one `hold(ids, 'auto')` call. `held` → enqueue `held` (with `tagless`). `failed` or `skipped` → enqueue `stale` with `couldNotHold`. The rest → enqueue `stale`.
  2. Restore candidates where `restoreEligible(histories, hold)`, each tried once per process per `(holdId, newest verdict IDs)`, go into one `restore(ids, 'auto')` call. `restored` → enqueue `restored`. `cant_restore` → enqueue `cant_restore`. `released` → activity only (already logged).
- `tick` order: syncs → `checkDueLinks` → `autoActions` → `reconcile` → `sendEmails` → housekeeping. `SchedulerDeps` gains the optional `autoActions` and `sendEmails`. `server.ts` wires both. Without a mailer, `sendEmails` is skipped and "Email disabled" is logged once at boot.

- [ ] **Step 1: Write the failing tests** (mock Buffer, fake clock, real check job against a local Hono demo shop on `127.0.0.1:0` as in `shop.e2e.test.ts`; each asserts the exact ledger count):
  - `'P3-15 Stale with the rule off → Stale badge, one stale email, 0 Buffer writes'`. Then 4 more check + auto-action ticks over 20 minutes → still 1 notification row, 0 requests (P3-08 "5 checks → 1 email").
  - `'P3-15 Can't check → 0 writes under every rule'`: a flaky page with hold rules on for every reason and the gate open → 0 requests, 0 notifications except a heads-up when due within 2 hours.
  - `'P3-15 Checking (first tier-3 sighting) → 0 writes'`: a deleted product with the `page gone` rule on. The first tick → 0 requests. Ten minutes later, confirmed Stale → held.
  - `'Stale with the rule on and the gate open → held in Buffer, one held email'`: requests `ReadPosts, CreateTag, EditPosts`.
  - `'P3-13 a hold rule with the gate closed → notify, 0 writes'`.
  - `'a scoped rule holds only on its host'`.
  - `'a failing automatic hold is not retried on the next tick'` (Review Focus 4): `failNext` on both attempts → `failed`, one stale email with `couldNotHold`. The next tick → 0 requests, still 1 notification.
  - `'auto-restore after two Fresh checks 5 minutes apart, from a strong enough tier'`: sold out, then held, then back in stock. Fresh checks at t and t + 4 min → no restore (4 minutes apart). A third at t + 9 min (5 minutes after the previous) → `restored` at the original time, one restored email. A tier-3 "page loads" pair on the same sold-out hold → no restore (ADR-0006).
  - `'a frozen hold is never auto-restored'` (insert a `frozen` hold directly).
  - `'needs_reconnect stops every automatic action'`: grant `needs_reconnect` → 0 requests, no hold.
  - `'two posts on one Stale link are both acted on'` (§8.5-10): a single hold call with 2 aliases.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: hold, restore and notify automatically from verdicts`.

### Task 10: Manual actions from the timeline and from email

**Criteria:** P3-16, P3-11 (timeline explanation), FR-F4.

**Files:** modify `src/web/app.tsx`, `src/web/pages.tsx` (`ConfirmPage`), `src/web/timeline.tsx`; tests in `src/web/app.test.tsx`, `src/web/timeline.test.tsx`.

**Interfaces:**
- `GET /confirm?action=hold|restore|ignore&post=<id>&hold=<id>&link=<matchKey>`. Signed out → `SignedOutPage` with a sign-in link and no form. Signed in → `ConfirmPage`: one sentence ("Hold this post?" with its excerpt and channel) and a POST form to the existing route, with the CSRF token. An unknown action, or another user's post or hold → 404. GET never changes state.
- `POST /posts/:id/ignore` (form `matchKey`, `csrf`) → `ignoreLink` → redirect `?notice=ignored` ("Ignored that link. The post's badge no longer counts it."). Unknown → 404.
- Drawer: an "Ignore this link" form button per non-ignored link, and an "Ignored" label on ignored links.
- A held row with `tagless` shows "Held without a tag: Buffer didn't let Lastcall add one. It's in your Buffer drafts." `TimelineRow.hold` gains `tagless: boolean`.

- [ ] **Step 1: Write the failing tests:**
  - `'P3-16 email link while signed out shows sign-in, not a form'`.
  - `'P3-16 email link while signed in shows a POST form with CSRF, and changes nothing'`: 0 requests, no hold rows.
  - `'P3-16 hold, restore and ignore POSTs without CSRF → 403, with 0 requests'`.
  - `'P3-16 hold from the timeline'` and `'restore from the timeline'` (existing route tests, updated to the batch API) → notices `held` / `restored`.
  - `'P3-16 ignore removes the link from the post verdict and logs it'`.
  - `'P3-11 a tagless hold says so on the timeline'`.
  - `'another user's post or hold on /confirm → 404'`.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: confirm pages for email actions, and ignoring a link`.

### Task 11: Token safety, complete

**Criteria:** P3-09, TS-5, TS-8, TS-9, FR-A4 (email).

**Files:** create `migrations/010-refresh-count.sql`; modify `src/auth/tokenOwner.ts`, `src/web/operator.tsx`, `test/support/mockTokenServer.ts` (a `hangNext()` mode); tests in `src/auth/tokenOwner.test.ts`, `src/web/operator.test.tsx`.

**Interfaces:**
- Migration 010: `ALTER TABLE grants ADD COLUMN refreshes_today INTEGER NOT NULL DEFAULT 0;`, `ALTER TABLE grants ADD COLUMN refreshes_day TEXT;`.
- The committing `UPDATE` in `spend()` also sets `refreshes_today = CASE WHEN refreshes_day = :day THEN refreshes_today + 1 ELSE 1 END, refreshes_day = :day` (`:day` = UTC `YYYY-MM-DD`). When the new count is exactly 31: `console.warn('Refresh alert: grant <id> refreshed 31 times today')` (the operator log). The operator page shows "Refreshes today" per grant, with the text "Alert" over 30.
- `hangNext()`: the next token request never answers, so the client's timeout fires.

§10.3 → test (existing tests are renamed with a `P3-09` prefix; new ones are marked *new*):

| §10.3 item | Test |
|---|---|
| 50 concurrent → 1 call | `50 concurrent callers at expiry share exactly 1 refresh…` (exists) |
| Crash after answer, before commit → uncertain on restart, never reused | `a refresh that succeeded but could not be stored…` + `an expired lease left by a dead owner…` (exist); *new* `'P3-09 after a crash before commit, a new token owner (restart) never calls the token endpoint'` (a second `createTokenOwner` on the same DB; `refreshCalls` unchanged) |
| Timeout → no second refresh | *new* `'P3-09 a token-endpoint timeout → uncertain, and 10 later callers make no second token call'` (`hangNext`, fake timers) |
| `invalid_grant` → 1 email, no further calls | exists for the notification row; *new* `'P3-09 invalid_grant → exactly one reconnect email listing held posts, and holds untouched'` (`sendPending` with the memory mailer; 2 holds stay `held`; 3 later `getAccessToken` calls → 0 token calls) |
| Stale writer rejected | `a stale writer discards its pair…` (exists) |
| > 30 refreshes a day → alert | *new* `'P3-09 the 31st refresh in a UTC day warns once; the count resets the next day'` |

- [ ] **Step 1:** write the *new* tests and the operator-page test. Rename the existing ones.
- [ ] **Step 2:** run. Expected: the new ones FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: count refreshes per grant per day and finish the token-safety suite`.

### Task 12: Disconnect and delete my data

**Criteria:** P3-10, FR-A5.

**Files:** modify `src/db/accounts.ts`, `src/web/app.tsx`, `src/web/pages.tsx` (`DeleteAccountPage`, privacy copy), `src/web/timeline.tsx` (footer link); tests in `src/db/accounts.test.ts`, `src/web/app.test.tsx`.

**Interfaces:**
- `deleteUserData(db, userId): void`: one transaction that sets `buffer_requests.user_id = NULL` for the user, then deletes the `users` row (every per-user table cascades).
- `GET /account/delete`: lists the user's `held` posts (excerpt, channel, original time) and offers two POST forms, "Restore held posts, then delete" (`restoreFirst=1`) and "Delete without restoring" (`restoreFirst=0`). With no held posts, only the second.
- `POST /account/delete` (CSRF): if `restoreFirst=1`, `restore(deps, userId, heldIds, 'manual')` and wait. Then `withUserLock(userId, () => deleteUserData(...))`, clear the session cookie and render a signed-out page: "Your Lastcall data is deleted. To remove Lastcall's access in Buffer, open Buffer → Settings → Apps." A restore that fails doesn't block the deletion; the page lists the posts left in Drafts.
- Privacy page: one line saying request counts stay, without your account, because the rate limit is shared.

- [ ] **Step 1: Write the failing tests:**
  - `'P3-10 deletes every user-scoped row'`: seed two users with rows in every table (sync, check, hold, write, notification, rule, activity, held tag, sample). Run `deleteUserData(db, a)`. For every table in `sqlite_master` that has a `user_id` column (found by `PRAGMA table_info`, so a new table can't slip past), count rows with `user_id = a` → 0. User b's rows are unchanged. Ledger rows count is unchanged, with `user_id` NULL.
  - `'P3-10 restore first, then delete'`: 2 held posts → 2 requests (read + edit), both restored in the mock, then no rows.
  - `'without CSRF → 403 and nothing deleted'`.
  - `'after deletion the old session cookie is signed out'`.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: disconnect and delete my data, offering to restore held posts first`.

### Task 13: Real end-to-end script

**Criteria:** P3-12, P3-04 (real image post), P3-17.

**Files:** create `migrations/011-demo-jobs.sql`, `scripts/e2e-real.ts`, `scripts/e2e-real.test.ts`; modify `src/demo/shop.tsx`, `src/buffer/documents.ts`, `src/buffer/client.ts`, `src/sync/sync.ts` (export `toQueuePost`), `src/db/queue.ts` (`upsertPosts`), `test/support/mockBuffer.ts` (`CreatePosts`, `DeletePosts`, `E2ERead` handlers), `README.md` (commands table), `.claude/settings.json` (`ask` rule for the script).

**Interfaces:**
- Migration 011 rebuilds `demo_items` with `state CHECK (state IN ('in_stock', 'sold_out', 'open', 'closed'))`, keeps its rows and seeds `('barista', 'job', 'open', now)`. The job page reads that row when one exists: `closed` renders as the static closed job does (`validThrough` yesterday).
- `documents.ts`: `createPostsDocument(n)` (aliases `c0…`, `CreatePostInput!`, `POST_ACTION_RESULT`) and `deletePostsDocument(n)` (aliases `d0…`, `DeletePostPayload` fragments), both capped at 30.
- `client.ts`:
  - `createPosts(gw, grantId, userId, inputs: CreatePostInput[], purpose): Promise<AliasResult<{ id: string }>[]>`: one `logWrite('createPost')`, then on success one `sample_posts` row per created ID.
  - `deletePosts(gw, grantId, userId, ids, purpose)`: one `logWrite('deletePost')`.
  - `type CreatePostInput = { channelId: string; text: string; schedulingType: 'automatic'; mode: 'customScheduled'; dueAt: string; assets?: { image: { url: string; metadata: { altText: string } } }[] }`.
- `upsertPosts(db, userId, orgId, posts: QueuePost[], now)`: the upsert half of `applyPosts` (`applyPosts` calls it). It never marks other posts as left the queue.
- `scripts/e2e-real.ts` `main(deps: GatewayDeps & { channelId: string; shopOrigin: string; imageUrl: string; log }) → Promise<boolean>`:
  1. Exactly one local user with a grant (else exit, as `oauth-hold-test.ts` does). Note the ledger mark.
  2. **Create** 3 posts, 190 days ahead, one `createPosts` call: A links `<shopOrigin>/products/harbour-tee` (the control, stays in stock); B is an **image** post (`imageUrl`, altText "Lastcall e2e image") linking `<shopOrigin>/products/lastcall-tee`; C links `<shopOrigin>/jobs/barista`. Each text starts `[Lastcall test]`. Read them back with the script's own `E2E_READ` document (`text status dueAt tags { id } assets { source mimeType ... on ImageAsset { image { altText } } } metadata { __typename ... on BlueskyPostMetadata { linkAttachment { url } } }`) and snapshot them. Cache them with `toQueuePost` + `upsertPosts`.
  3. **Scan:** an in-process `createShopApp` on `127.0.0.1:0`. `createFetcher`'s `fetch` maps `shopOrigin`'s host to it. `checkDueLinks`, then `runAutoActions` with hold rules set for `sold out` and `job closed` and `autoHoldAllowed: () => true`. Assert 0 new ledger rows.
  4. **Toggle:** `demo_items` `lastcall-tee` → `sold_out`, `barista` → `closed`. Advance the script clock 6 minutes, set the links due, check and run auto actions.
  5. **Assert holds:** `E2E_READ`. B and C are `draft` with `held: sold out` / `held: job closed` added; A is untouched. For all 3, text, assets and metadata equal the snapshot.
  6. **Toggle back**, then check twice 6 script-minutes apart, running auto actions after each. **Assert restores:** `E2E_READ` shows all 3 `scheduled` at their original `dueAt`, tags equal to the snapshot, content identical.
  7. **Always** (in `finally`): `deletePosts` for the 3 IDs and reset `demo_items`. Print `Buffer requests this run: N`. Return false if any assertion failed or N > 30.
- **Expected cost:** create 1 + read 1 + hold (read 1, createTag 0–2, edit 1) + read 1 + restore (read 1, edit 1) + read 1 + delete 1 = **9–11 requests** (the first run creates the 2 tags).
- The script never calls `syncUser` (the posts are outside the 30-day window, D17).

- [ ] **Step 1: Write the failing tests:**
  - `scripts/e2e-real.test.ts`: `main` against the mock Buffer passes, holds exactly B and C, restores them, deletes all 3 and reports ≤ 11 requests. A run where the mock drops B's asset on the hold edit → `main` returns false, and the posts are still deleted.
  - `'P3-17 deletePosts refuses a post Lastcall did not create, before any request'` (client test): `UnsafeRequestError`, ledger 0, no WAL row.
  - `'P3-17 only documents, client and guards mention deletePost'` (static test beside `src/static.test.ts`): `src/**/*.ts(x)`, tests excluded, matching `deletePost` = exactly `src/buffer/documents.ts`, `src/buffer/client.ts`, `src/buffer/guards.ts`.
  - Demo shop: `barista` closed → the job page's JSON-LD `validThrough` is in the past.
- [ ] **Step 2:** run. Expected: FAIL.
- [ ] **Step 3:** implement. Add the README command row (cost 9–11, ask first) and an `ask` rule for `npx tsx --env-file=.env scripts/e2e-real.ts` in `.claude/settings.json`.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: green.
- [ ] **Step 5:** commit `feat: real end-to-end hold and restore script on the throwaway channel`.
- [ ] **Step 6 (real API, ask first):** tell the user "9–11 Buffer requests on the throwaway Bluesky channel, posts 190 days ahead, deleted at the end", and ask them to note Buffer's usage counter (Settings → API) first. On their go-ahead, run `npx tsx --env-file=.env scripts/e2e-real.ts`. Report the printed count. The user then reads the counter again, and the two changes must match. Record both in the phase file's G3 notes (Task 14). If the run fails, fix the cause in a `fixup!` of this task's commit and ask again before rerunning.

### Task 14: Manual checks, phase close and gate

**Criteria:** P3-08 (real send), P3-14, every mandatory criterion's evidence, G3.

- [ ] **Step 1 (manual, user, 0 Buffer requests):** deploy the branch to the server (`bash scripts/deploy.sh root@<ip>`, with `RESEND_API_KEY` and `EMAIL_FROM` set there). Trigger one real stale email to the user's Gmail. In Buffer, schedule a post on the throwaway channel about 3 weeks ahead (inside the sync window, as D17) linking `https://lastcall-shop.subash-pandey.com/products/sold-out-tee`. Leave every rule on Notify. Open the app (1 sync request) and wait for the check (≤ 15 minutes) and the email. Delete the post in Buffer afterwards. In Gmail → "Show original", confirm **SPF: PASS** and **DKIM: PASS**, and that the HTML and plain-text parts both render. Record the date and result in the phase file.
- [ ] **Step 2 (manual, user, P3-14):** on the server DB, set the user's `grants.expires_at` to 4 minutes from now. Open two browser tabs on `/` and reload both at once while a scheduled tick runs. Use the README → Deploy safe DB check. Confirm the user is still connected and the operator page shows refreshes today +1, and record it. Cost: 1 sync request (app opens are debounced to 5 minutes).
- [ ] **Step 3: Bloat review.** `git diff --stat main...HEAD`: every added file is in this plan's file map. `npx knip`: remove unused files, exports and dependencies. Remove debug or capture code.
- [ ] **Step 4: Reviews.** Run the `code-review` skill on the branch. Run the `safety-reviewer` agent on the diff (Opus, medium effort): it touches Buffer writes, tokens and deletion. Fix each finding as a `fixup!` of its task commit, or accept it explicitly in the G3 notes.
- [ ] **Step 5: G3 self-check.** In `docs/phases/phase-3-act-safely.md`, add dated notes: for each mandatory criterion (P3-02, P3-04, P3-05, P3-06, P3-09, P3-12, P3-15), the test names or script output that prove it, plus the `npm test` count and the Step 1–2 manual results.
- [ ] **Step 6:** update `CLAUDE.md`'s current-phase line (G3 passed, next: phase 4). Squash the fixups without an editor (`GIT_SEQUENCE_EDITOR=: git rebase -i --autosquash main`), then `npm test && npm run typecheck` once more.
- [ ] **Step 7:** commit `docs: G3 self-check` and, when the user asks, open the PR. Describe the change itself (batched hold and restore, automatic actions behind the accuracy gate, emails, delete my data, token-safety completion, the end-to-end script), with no phase, task or criterion IDs.
