# Phase 4: Judge-ready (MVP gate)

**Dates:** Nov 7 (Nov 8 is the spill-over buffer) · **Gate:** G4 (MVP), Nov 7 (audited) · **Spec:** §4, §6 I, §15 "MVP done", L13, §17 video outline
**Outcome:** a judge with a fresh Buffer account and one channel can connect, create a sample post, watch it go Stale then Held as they toggle the demo product, watch it return, and clean up. It takes under 2 minutes and 10 or fewer Buffer requests, on the public production URL.

## Entry criteria
- G3 passed.
- The production domain, HTTPS and production redirect URI work (from phase 0).
- Implementation plan written.

## Requirements in scope
FR-I1 (public toggles), FR-I2, FR-I3, FR-I4, the first-scan summary (§4 step 2), empty, loading and error states for the judge path, production deployment, and spec §15 "MVP done".

## Decided: D3 (how the judge sees "Held") and D11 (how the judge restores)
- **D3:** the sample-post screen has a pre-ticked option, "Hold automatically if this sample goes stale". It creates an auto-hold rule **scoped to `SHOP_HOST` only**, and the user's global rules stay off. The timeline explains this.
- **D11:** the judge restores with **"Restore now"** (a manual restore, allowed by §8.4). §8.4's two-checks-5-minutes-apart rule stays unchanged for every host, the demo shop included.

## Work

### W4.1 Demo shop public toggles (FR-I1, FR-I4, L18)
- Each demo page has a visible toggle (in stock / sold out; on sale / sold out / cancelled; open / closed; restore deleted).
- State is shared per demo item. Rate limited (e.g. 10 toggles per minute per IP). The shop resets every hour to its default state.
- Toggles affect only demo URLs and never touch Lastcall user data directly.
- **Immediate check (FR-I4):** a toggle publishes a "demo item changed" event. The checker re-checks every indexed link with that match key (bypassing the 5-minute cache for demo-shop hosts only), and the verdict and actions run right away.
- Target: ≤ 10 seconds from toggle to the timeline showing Stale and then Held.
- The demo shop is visually its own brand (a fictional shop), and clearly says it's a demo.

### W4.2 Sample post path (FR-I2)
- "Try it with a sample post":
  - Choose a channel (connected ones only). Choose a demo product.
  - Create the post: `schedulingType: automatic, mode: customScheduled, dueAt: now + 6 months`.
  - **Decided 2026-10-31 (decision log 4.1):** tracked sample IDs are read with `post(input:{id})` aliased into the per-org sync document. *Was open (found 2026-10-30):* sync reads `upcoming` only for `dueAt` now → +30 days (FR-B1), so a +6-month sample post never comes back from sync. Decide at phase start, for example by reading tracked `sample_posts` IDs with `post(input:{id})` aliased into the same per-org sync document (0 extra requests).
  - Text: `Lastcall test post. Safe to delete. <demo product URL>`.
- **Request economy:** alias `createPost` with `createTag(held: sold out)` in the same mutation document when the tag doesn't exist yet. Insert the created post into the cache from the mutation result (no re-sync).
- "Delete sample posts" deletes every post Lastcall created as a sample (tracked by ID), aliased into one request.

### W4.3 First-scan summary and states
- Copy shape: "18 upcoming posts, 14 with links. We can read stock or status on 11. 3 link to sites that block checks." Show it within 60 seconds of connecting.
- An empty queue leads straight to the sample-post path.
- Loading: a skeleton timeline, no spinner-only screens.
- Errors: Buffer rate-limited (with the wait time), needs reconnect, demo shop unreachable.

### W4.4 Production readiness
- Secrets live in the host's secret store. The production redirect URI is registered.
- Scheduled jobs run in production. An uptime monitor watches the app and the demo shop.
- Logs redact secrets. Backups or durability are confirmed for the database volume.

### W4.5 Judge rehearsal 1 (Nov 7)
Use the second free Buffer account. Run the whole path while timing it and reading the ledger. Record the screen (it's raw material for the video).

## Judge path request ledger (budget: 10)

| # | Step | Buffer HTTP requests | Notes |
|---|---|---|---|
| 1 | Sign in: account and organizations | 1 | `account { id email organizations { id name } }` |
| 2 | Channels + first sync | 1 | `channels` and `upcoming` aliased in one document (no held tags exist yet). `Organization` has no nested channels (Q10), but aliasing gives the same saving |
| 3 | Create sample post + create `held: sold out` tag | 1 | Two aliased mutations |
| 4 | Toggle sold out → hold: batched re-read | 1 | |
| 5 | Hold: `editPost` | 1 | |
| 6 | Toggle back → "Restore now" (D11): re-read | 1 | Manual restore |
| 7 | Restore: `editPost` | 1 | |
| 8 | Delete sample | 1 | |
| | **Total** | **8** | 2 spare for app-open syncs |

Rows 1 and 2 above replace the earlier three-step sign-in (organizations, channels, sync), saving one request.

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P4-01 | Demo toggles work publicly, are rate limited, reset hourly, and affect only demo URLs | Integration test plus a manual check | ✅ |
| P4-02 | A toggle leads to Stale and Held in the timeline within 10 seconds (when the scoped auto-hold is on) | Timed manual run, logged | ✅ |
| P4-03 | The full judge path on a **fresh** Buffer account costs ≤ 10 requests (ledger and Buffer's usage counter agree) and takes < 2 minutes | Rehearsal 1 record | ✅ |
| P4-04 | The first-scan summary appears ≤ 60 seconds after connect, for an account with 50 upcoming posts | Timed run on your own account | ✅ |
| P4-05 | Empty queue → sample-post path offered. Rate-limited, reconnect and demo-down states all render with clear next steps | Manual walkthrough | |
| P4-06 | "Delete sample posts" removes every sample post in 1 request, and leaves non-sample posts untouched | End-to-end script | ✅ |
| P4-07 | **Every spec §15 "MVP done" box is checked** with evidence | phase-gate-auditor report | ✅ |
| P4-08 | The timeline loads in < 2 seconds from cache (50 posts, production host) | Timed measurement | |

## Risks watched
L9, L13, L18, and L16 (the judge's email must arrive: test with Gmail and Outlook).

## G4 notes

Provisional audit 2026-11-02: [G4 report](../gates/G4.md). 1002 tests pass and typecheck is clean, and every automated half passes. Record each live check here with its date, what was done, what was seen, and the ledger count (list in [backlog](../backlog.md) §1):

- Deploy and README → Production checks (uptime monitor, backups, newest harness report at 100%):
- P4-01 live toggles (phone, 11th → 429, hourly reset in the logs):
- P4-02 toggle → Held, seconds:
- P4-04 first-scan summary, seconds, requests:
- P4-06 delete sample posts end to end:
- P4-03 rehearsal 1 (fresh account, time, ledger = Buffer counter):
- P4-07 emails held, restored, reconnect (Gmail and Outlook):
- P4-05 walkthrough, P4-08 timing (median of 5):
