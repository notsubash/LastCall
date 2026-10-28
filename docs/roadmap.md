# Lastcall roadmap

Spec: [plans/LASTCALL-REQUIREMENTS.md](../plans/LASTCALL-REQUIREMENTS.md) §18 (milestones), §5 (scope), §15 (acceptance).
This file turns the spec's milestones into a calendar with gates, a critical path, parallel tracks and a cut list. Each phase has its own spec in [phases/](phases/).

## Changes from spec §18

| Change | Why |
|---|---|
| The L11 host probe moves from Oct 30 to **Oct 29 morning**, and the hosting decision (ADR-0002) to Oct 29 noon | §18 needs an OAuth skeleton deployed by Oct 29, but §19 waits for the probe to choose a host. Without this change, phase 0 can't finish on time |
| The probe is re-run with **Lastcall's identifying User-Agent**, not a browser one | FR-D2 requires an identifying UA. The Oct 28 probe used a Chrome UA, so its success rates may be optimistic |
| The **token owner core** (TS-1 to TS-4, TS-6, TS-7) moves to phase 1. Phase 3 keeps the fault-injection tests (TS-5, TS-8, TS-9) | Access tokens last about an hour, so the first scheduled sync in phase 1 already refreshes. A naive refresh there could revoke your own grant |
| A **static demo shop** (every state, no public toggles) moves to phase 2. Phase 4 adds public toggles and the judge flow | Checkers, the harness and phase 3's real end-to-end tests need it as a fixture |
| The **budget governor and request ledger** move to phase 1 | Every Buffer call from the first sync onwards must be counted |

## Calendar

Office hours run Tuesdays and Thursdays (marked ☎). Build-in-public posts are marked 📣 (topics in spec §17).

| Date | Day | Phase | Must happen | Also |
|---|---|---|---|---|
| Oct 28 | Wed | 0 | Day-1 hold tests ✅. Repo prepared ✅. Register the app client. Buy the domain | 📣 1 (problem, Joe's quote, 42%) |
| Oct 29 | Thu | 0 | Host probe → **ADR-0002 accepted by noon**. OAuth on deployed HTTPS. Cheap remaining Buffer tests. **Gate G0** | ☎ token and tags questions |
| Oct 30 | Fri | 1 | Store, ledger, token owner, Buffer client | Start shop outreach |
| Oct 31 | Sat | 1 | Sync, change detection, link extraction | 📣 2 (probe results) |
| Nov 1 | Sun | 1 → 2 | Timeline v1 with real posts. **Gate G1**. US DST ends today: capture real slot data | |
| Nov 2 | Mon | 2 | Polite fetcher, checkers (tiers 1–4), static demo shop | |
| Nov 3 | Tue | 2 | Verdict engine and §8.5 edge cases, pre-flight scheduler | ☎ |
| Nov 4 | Wed | 2 → 3 | Accuracy harness green (100% Stale precision). **Gate G2** | 📣 4 (token race design) |
| Nov 5 | Thu | 3 | Hold, restore, WAL, emails | ☎ |
| Nov 6 | Fri | 3 → 4 | Real end-to-end script green. **Gate G3**. Public toggles, sample post | 📣 3 (first real held post) |
| Nov 7 | Sat | 4 | Production deploy, judge rehearsal 1 on a fresh account. **MVP gate (G4)** | |
| Nov 8 | Sun | 5 | Job-board checkers, Woo, Freeze | 📣 5 (rate budget design) |
| Nov 9 | Mon | 5 | **Stretch gate (G5a)**: stretch work only if every MVP and Final test passes | |
| Nov 10 | Tue | 5 | Coverage report, design pass, accessibility audit, operator page | ☎ 📣 6 (toggle GIF) |
| Nov 11 | Wed | 6 | **Feature freeze (G5)**. Buffer's legacy REST brownout (expect noise). Rehearsal 2. §13.5 checklist | |
| Nov 12 | Thu | 6 | Record the video on the deployed build. Write the summary | ☎ last chance for questions |
| Nov 13 | Fri | 6 | **Submit by midday PT (G6)**. Hard deadline 11:59pm PT | 📣 7 (launch) |
| Nov 16 → Dec 7 | | Ops | Judging. Keep it up, keep the demo shop resetting, watch the rate pool and refresh alerts | |

## Gates

A gate passes only when the `phase-gate-auditor` agent reports every mandatory criterion as PASS with evidence.

| Gate | When | Mandatory criteria | If it fails |
|---|---|---|---|
| G0 | Oct 29 end of day | P0-01, P0-03, P0-04, P0-05 | Slip phase 1 by at most half a day. Never skip the token store |
| G1 | Nov 1 | P1-01, P1-02, P1-06, P1-07 | Cut the timeline polish, not sync correctness |
| G2 | Nov 4 | P2-03, P2-05, P2-07, P2-11 | **Auto-hold stays disabled** until P2-07 passes; ship notify-only meanwhile |
| G3 | Nov 6 | P3-02, P3-04, P3-05, P3-06, P3-09, P3-12, P3-15 | No auto-hold in production until it passes |
| G4 (MVP) | Nov 7 | Every box in spec §15 "MVP done" | Phase 5 becomes MVP completion. Use the cut list |
| G5a (stretch) | Nov 9 | Every MVP and Final criterion passing | No stretch work, ever |
| G5 (freeze) | Nov 11 | Spec §15 "Final done" | Freeze anyway. Unfinished Final items are cut |
| G6 | Nov 13 midday PT | Spec §15 "Submission done" | — |

## Critical path

```
App client + HTTPS ─► Token owner ─► Buffer client + ledger ─► Sync ─► Link extraction
   ─► Polite fetcher ─► Checkers ─► Verdict engine ─► Hold/Restore (+ WAL) ─► Sample post + demo toggles
   ─► Production deploy ─► Judge rehearsal ─► Video ─► Submit
```

These are off the critical path and can fill gaps: emails (needed by G3), the timeline UI beyond basics, the operator page, the coverage report, job-board and Woo checkers, Freeze, and the design pass.

## Parallel tracks

| Track | Owner | Milestones |
|---|---|---|
| **Product** | Build | The phases above |
| **Ops** | Build | Domain and email DNS (SPF, DKIM, DMARC) by Oct 30. Hosting paid or confirmed through Dec 31. Uptime monitor before G4. Secrets in the host's secret store |
| **Outreach** | You | Recruit 2–3 small Shopify shops in week 1 (spec L9). Ask QAJobs whether they're willing to be named. Use them as real users from G3 onwards (notify-only) |
| **Build in public** | You | 7 posts naming #BufferCommit (calendar above). Use the `build-in-public` skill to draft them. Collect the links for submission |
| **Buffer relations** | You | Questions in [open-questions.md](open-questions.md) go to Discord or office hours. Ask for a rate-limit reset for judging before Nov 13 |

## Cut list (if behind, cut in this order)

1. All stretch items (spec §5).
2. FR-G3 daily digest.
3. FR-C4 media reachability.
4. WooCommerce Store API checker.
5. Lever and Ashby checkers (keep Greenhouse: its closed jobs redirect, and the HTTP tier misses that).
6. FR-H4 coverage report: reduce it to one sentence in the first-scan summary.
7. FR-F6 Freeze: cut last, because it closes the demo video. If cut, re-cut the video's last 10 seconds.

**Never cut:** token safety, the safety invariants, the judge path, the accuracy gate, emails for held and restored posts, and disconnect-and-delete.

## Request budget for development

The pool is per app client, and development shares it with judges, so spend it deliberately. These are the planned real-API costs:

| Activity | Requests | Frequency |
|---|---|---|
| Phase 0 remaining cheap tests (personal key) | ≤ 20 | once |
| Phase 0 OAuth repeat of hold and restore | ≤ 8 | once |
| Real end-to-end script (phase 3 onwards) | ≤ 30 | daily from Nov 5 |
| Judge rehearsal | ≤ 10 | Nov 7 and Nov 11 |
| Your own account's syncs during development | ≤ 12 per day | continuous |

Check Buffer's usage counter (Settings → API) after every real-API run and compare it with the ledger.
