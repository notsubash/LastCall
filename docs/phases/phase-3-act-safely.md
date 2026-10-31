# Phase 3: Act safely at scale

**Dates:** Nov 5–6 · **Gate:** G3, Nov 6 (self-checked; G4 audits it) · **Spec:** §6 A4, A5, F, G1, G2, J1; §8.3, §8.4; §10 (TS-5, TS-8, TS-9, §10.3); §11 invariants and reliability; §13.2 end to end
**Outcome:** the single-post manual hold and restore from phase 1 becomes batched, automatic (where the user allows it) and fully reported. Lastcall notifies, holds and restores real Buffer posts without ever losing content, publishing, or overriding the user. Every safety invariant and token-safety rule is pinned by a test, and the real-API end-to-end script passes.

## Entry criteria
- G2 passed: verdicts are trustworthy, and harness Stale precision is 100%.
- The domain's email DNS is verified with the provider.
- Implementation plan written for this phase.

## Requirements in scope
FR-A4 (email), FR-A5, FR-F1 to FR-F5, FR-F7, FR-F8, FR-G1, FR-G2, FR-J1 (complete), §8.3, §8.4 wiring, TS-5, TS-8, TS-9, the full §10.3 suite, invariants 1–5, §11 reliability (idempotent writes, partial batch failure).

## Work

### W3.1 Hold log and write-ahead log (tables and the startup reconciler exist from phase 1; add the per-sync reconciler run)
- `holds`: `{userId, postId, organizationId, channelId, originalDueAt (UTC), originalShareMode, tagIdsBefore[], reason, causingTier, evidenceId, heldAt, mechanism: 'draft'|'park', tagless, state}`. States and transitions are in [architecture.md](../architecture.md#hold-lifecycle).
- `buffer_writes` (WAL): `{id, userId, postId, kind: hold|restore|createTag|createPost|deletePost, requestBody (no tokens), sentAt, result, reconciledAt}`.
- Order: write the WAL row and hold row → send → record the result per alias → reconcile.
- **Reconciler:** on startup and every sync, any WAL row with `sentAt` but no `reconciledAt` is resolved by reading the post and comparing it with the intended state.

### W3.2 Hold engine (FR-F2): widen phase 1's single-post hold to batches ([ADR-0001](../decisions/0001-hold-is-draft.md))
- `hold(posts[], reason)`:
  1. Group by organization, then into chunks of ≤ 30.
  2. **One batched read** (aliased `post(input:{id})`) of current `text`, `status`, `dueAt`, `tags`, `updatedAt`.
  3. Abort per post if its state changed since the verdict (status no longer scheduled, `dueAt` moved, or text hash differs → re-verify before acting).
  4. Ensure the reason tag exists (`createTag` on first use per organization, cached by name).
  5. **One aliased `editPost` document** per chunk: `{id, text: <just read>, saveToDraft: true, tagIds: tagIdsBefore ∪ {heldTag}}`.
  6. Read each alias's `__typename` separately.
- Reason tag names (exact): `held: sold out`, `held: job closed`, `held: event cancelled`, `held: page gone`, `held: video removed`, `held: frozen`.
- **Tag fallback** (L12, Q8): if `createTag` fails (non-admin user, experimental change) → hold without the tag, set `holds.tagless = true`, and explain in the email and timeline. Held drafts without a tag are found through the hold log, not `tagIds`.
- Idempotent: a post already in `holds` with state `held` → no request.
- Partial failure: a failed alias → re-read that post → retry once if it's still scheduled and unchanged → else report "couldn't hold" with the message.

### W3.3 Restore engine (FR-F3, FR-F7): widen phase 1's restore to batches and add the slot fallback
- Triggered by `restoreEligible()` (phase 2, ADR-0006), by a manual restore, or by unfreeze (phase 5).
- Re-read the post. If it's no longer a draft, or no longer carries the `held:` tag (when it had one), or it was deleted → **do nothing**. Log "changed by you in Buffer" and set the hold state to `released`.
- Time: `originalDueAt` if it's ≥ 10 minutes from now; otherwise `nextFreeSlot(channel, now + 10min)`.
- Send `editPost {id, text: <just read>, saveToDraft: false, mode: customScheduled, dueAt, tagIds: tagIdsBefore}`.
- Never `shareNow` or `shareNext` (the transport guard from phase 1 backs this up).

### W3.4 Slot calculator. Pure function
`nextFreeSlot(postingSchedule: ScheduleV2[], timezone: string, occupied: Date[], notBefore: Date, horizonDays = 14) → Date | null`
- Walk days in the channel's IANA timezone, skipping `paused` days. Each `times` entry `HH:MM` is local wall time, converted to UTC with DST rules.
- "Free" = no cached scheduled post on that channel at that minute.
- `null` → a "can't restore" email (no slot within 14 days). The post stays held.

### W3.5 Actions wiring (FR-F1, FR-F4, FR-F5, §8.3)
- Stale + an auto-hold rule for the reason → hold. Otherwise → notify (FR-F1: mark Stale, change nothing in Buffer).
- Can't check → never act. Rule 8 heads-up only.
- Act only if the **latest** check is Stale. Within 20 minutes of `dueAt`, the first tier-1 or tier-2 Stale is enough. Tier 3 still needs confirmation.
- **Demo-host-scoped rule (D3):** an auto-hold rule can be scoped to `SHOP_HOST` only. The sample-post flow (phase 4) creates it pre-ticked. The user's global rules stay off.
- Auto-hold rules are stored per reason and **default off**. They can only be enabled while the latest harness report shows 100% Stale precision (a flag read from the report).
- Manual hold, restore and "ignore this link" from the timeline. An ignored link is excluded from the post verdict and recorded in the log.

### W3.6 Notifications (FR-G1, FR-G2, FR-A4)
- Events: stale found, post held, post restored, can't restore (with a reason), reconnect needed, can't-check heads-up (rule 8).
- One email per change, never per check. Deduplicate per `(postId, event, verdictId)`.
- Content:
  - Network and channel name.
  - Scheduled time in the channel's timezone.
  - The first 80 characters of the text.
  - The link (display form).
  - The reason.
  - One line of evidence ("Shopify feed: all variants sold out · checked 14:05").
  - Action links (Hold, Restore, Ignore). These go to the app, require a signed-in session, and confirm with a POST (CSRF-protected). There's no one-click GET mutation.
- Plain-text alternative. Accessible HTML (semantic, real text, sufficient contrast).
- Reconnect email: sent once. It lists held posts so the user can restore them by hand (TS-8).

### W3.7 Token safety, complete (TS-5, TS-8, TS-9)
- **TS-5:** on a token-endpoint timeout or dropped connection, set `status = uncertain`. Never re-send the old refresh token. Use the current access token while it's valid. Then set `needs_reconnect`. (Revisit if Buffer answers Q1 with a grace window.)
- **TS-8:** on grant death, holds stay as they are. The reconnect email lists them.
- **TS-9:** count refreshes per grant per day. More than 30 → an operator alert row.
- Fault-injection hooks in the token owner, for tests only: crash after the token response but before commit, and a timeout.

### W3.8 Disconnect and delete (FR-A5)
Flow: show held posts → offer "restore all first" (runs the restore engine) → delete every row for the user in every table (tokens, posts, links, evidence the user owns, holds, WAL, logs, settings) → sign out. Shared fetch-cache rows not tied to the user may remain.

### W3.9 Real end-to-end script (§13.2), ≤ 30 requests
Steps, on the throwaway Bluesky channel:
1. Create 3 posts dated 6+ months ahead: one linking to a demo in-stock product, one an **image** post linking to a demo product, one linking to a demo job.
2. Scan and assert no action.
3. Toggle sold out and job closed.
4. Assert holds only on those posts, with the right tags, and text, assets and metadata identical.
5. Toggle back. Assert restores at the exact original times, tags restored, content identical.
6. Delete everything.

Run the script daily from Nov 6. Compare with Buffer's usage counter.

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P3-01 | Hold batch: ≤ 30 aliases per document; one batched re-read first; a changed post is skipped; hold rows exist before the request; each alias result is checked separately | Integration test, mock Buffer | |
| P3-02 | Restore timing: original time when ≥ 10 minutes away; next free slot otherwise. **Never** past, never < 10 minutes, never `shareNow` or `shareNext`. A property test over random clocks and schedules finds no violation | Unit and property tests plus the transport-guard test | ✅ |
| P3-03 | Slot table tests: America/New_York across 2026-11-01 (DST end), Europe/London, Australia/Sydney, Asia/Kolkata (+5:30), a paused day, occupied slots, no slot within 14 days → `null` | Unit tests | |
| P3-04 | **Invariant 3:** after hold then restore, `text`, `assets` (source and alt text), `tags` and `metadata` are identical. Covered by a mock test and by the real end-to-end script with an image post | Integration test plus the end-to-end script | ✅ |
| P3-05 | **FR-F7:** the user rescheduled the post / removed the tag / deleted the post while it was held → no restore request, log "changed by you in Buffer", hold released | Integration tests (3 cases) | ✅ |
| P3-06 | Idempotency and partial failure: re-running a hold → 0 requests; 1 of 3 aliases fails → re-read, retry once, then report; the other 2 are not re-sent | Integration tests | ✅ |
| P3-07 | WAL: every Buffer write has a row before sending. A simulated crash after send and before reconcile → the reconciler fixes the state on the next run | Integration test with fault injection | |
| P3-08 | Emails: 6 event types render (HTML and plain text) with every FR-G2 field; action links require a session plus a POST; one email per change (5 checks of the same Stale → 1 email); SPF and DKIM pass on a real send | Snapshot tests plus a real send to Gmail | |
| P3-09 | Full §10.3 token suite: 50 concurrent → 1 call; crash before commit → `uncertain`, never reused; timeout → no second refresh; `invalid_grant` → 1 email and no more calls; stale writer rejected; > 30 refreshes per day → alert. Runs against the mock token server with rotation semantics | Tests | ✅ |
| P3-10 | Disconnect and delete removes every user-scoped row (the test enumerates every table) after offering to restore | Integration test | |
| P3-11 | A `createTag` failure → the hold still happens without a tag, `tagless` is recorded, and the email and timeline explain it. Restore finds the post through the hold log | Integration test | |
| P3-12 | The real end-to-end script passes on the throwaway channel in ≤ 30 requests. The ledger count equals Buffer's usage counter change | Script output plus the counter | ✅ |
| P3-13 | Auto-hold toggles are disabled in the UI and ignored by the engine whenever the latest harness report has Stale precision < 100% | Unit test plus a UI check | |
| P3-14 | Manual end-to-end check: two browser tabs plus a forced scheduled job at token expiry, on your own account → still connected, refresh count +1 (§10.3 manual) | Manual, noted in the gate report | |
| P3-15 | **Notify default and invariant 2:** Stale with the rule off → Stale badge plus one email, **0 Buffer writes**. Can't check (any cause) → **0 Buffer writes** under every rule setting. Checking (first tier-3 sighting) → 0 writes | Integration tests asserting the ledger | ✅ |
| P3-16 | Manual actions (FR-F4): hold, restore and ignore work from the timeline and from email links (session plus POST). Ignoring a link removes it from the post verdict and logs it | Integration tests | |
| P3-17 | FR-F8: no code path sends `deletePost` except for sample-post IDs Lastcall created. The transport guard rejects any other `deletePost` | Unit test on the guard | |

## Out of scope
Freeze (phase 5), digest (phase 5), Slack (stretch), public demo toggles (phase 4).

## Risks watched
L1, L2, L5, L6, L8, L12, L14, L16, L19, L21, L22.

## G3 self-check (2026-10-31)

**Result: PASSED.** Branch `phase-3-act-safely`, PR #4. `npm test`: 908 passed; `npm run typecheck` clean; every commit passes both on its own. Reviews: `safety-reviewer` and `code-review` (both Opus, medium) on the whole branch; every Critical and Important finding fixed with a failing test first (see [decision log](../decision-log.md), phase 3 rows 3.13–3.27).

| ID | Mandatory | Evidence |
|---|---|---|
| P3-02 | ✅ | `slots.test.ts` "never returns a time before now + 10 minutes (seed 20261031, 2,000 cases)"; `holdEngine.test.ts` "restore time (P3-02)" block; guard tests in `guards.test.ts` |
| P3-04 | ✅ | `holdEngine.test.ts` "P3-04 hold then restore leaves text, assets, metadata and tags identical"; real run below, steps 4d and 5d (image post) |
| P3-05 | ✅ | `holdEngine.test.ts` "releases a post the user changed in Buffer" × 3 (rescheduled, held tag removed, deleted) |
| P3-06 | ✅ | `holdEngine.test.ts` "P3-06 re-running a hold on held posts makes 0 requests", "P3-06 1 of 3 aliases fails → re-read, retry once…", "P3-06 a second failure is reported…" |
| P3-09 | ✅ | `tokenOwner.test.ts` "P3-09 …" tests (50 concurrent, crash before commit and restart, timeout, invalid_grant email, stale writer, 31st refresh alert) |
| P3-12 | ✅ | Real run, 2026-10-31 11:45 UTC, throwaway Bluesky channel: every step PASS, **11 Buffer requests** (create, read, hold re-read, createTag refused as existing, tag lookup, hold edit, read, restore re-read, restore edit, read, delete). The user confirmed Buffer's usage counter matched. The first run (11:38, 8 requests) failed step 4b and found a real bug: an existing `held: sold out` tag made the hold tagless. Fixed (decision log 3.27) before the passing run |
| P3-15 | ✅ | `autoActions.test.ts` "P3-15 Stale with the rule off…", "P3-15 Can't check → 0 writes under every rule", "P3-15 Checking (first tier-3 sighting) → 0 writes…" |

Non-mandatory: P3-01, P3-03, P3-07, P3-10, P3-11, P3-13, P3-16, P3-17 have named tests (see the plan's tasks). Manual parts:
- **P3-08 real send (2026-10-31):** the branch was deployed with `RESEND_API_KEY` and `EMAIL_FROM`; a stale email for a post linking the demo shop's sold-out tee arrived in Gmail with SPF and DKIM PASS, and both the HTML and plain-text parts rendered (user report).
- **P3-14 (2026-10-31):** two tabs reloaded together while a scheduled sync was due, at 4 minutes before the stored expiry. The user stayed connected; the server's grant row shows `status: 'active'` and `refreshes_today: 1` for the day.
