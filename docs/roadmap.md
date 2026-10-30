# Lastcall roadmap

Spec: [plans/LASTCALL-REQUIREMENTS.md](../plans/LASTCALL-REQUIREMENTS.md) §18 (milestones), §5 (scope), §15 (acceptance).
This file turns the spec's milestones into a calendar with gates, a critical path and a cut list. Each phase has its own spec in [phases/](phases/).

## Strategy: one tracer bullet, then widen

The risky, valuable thing is **holding and restoring a real post through the app**: OAuth token, real sync data, WAL, re-read, edit. In the original plan that happened on Nov 5, with 2 days of slack. Now **phase 1 drives one post through the whole chain by Nov 2**:

```
OAuth grant ─► token owner ─► transport + ledger ─► sync ─► link extraction ─► Shopify feed check
   ─► verdict (tier-1 rules) ─► timeline badge ─► manual Hold ─► Buffer draft ─► manual Restore
```

Phases 2 and 3 then **widen** each stage: every checker and the full verdict engine (phase 2), then batching, automation, emails and the full safety suites (phase 3). From Nov 2 onward there's always a working, demonstrable product. Slipping only removes breadth.

## Decisions locked on Oct 28 (planning grill)

| Decision | Result | Where |
|---|---|---|
| Stack and host | Node 22 + Hono (JSX, htmx, SSE) + SQLite + Vitest + Resend, one Hetzner server (Docker Compose) | [ADR-0002](decisions/0002-stack-and-hosting.md) |
| Build order | Tracer bullet first (above) | This file |
| Process | Lean gates (below) | This file |
| Restore rule | Restore evidence ≥ the tier that caused the hold | [ADR-0006](decisions/0006-restore-strength-matches-hold.md) |
| Platform coverage (D2) | Maximise legitimate coverage; walled-host list only for sites with no signal. Scope set by the link-coverage review | [link-coverage review](research/link-coverage.md) |
| Judge path | Demo-host-scoped auto-hold, pre-ticked on the sample post (D3). Manual "Restore now" (D11) | [phase 4](phases/phase-4-judge-ready.md) |
| Domain | Two subdomains of `subash-pandey.com` (Vercel DNS → Hetzner). No purchase | ADR-0002 |
| Build in public | Not pursued. The repo stays private | — |

## Calendar

Office hours run Tuesdays and Thursdays (☎).

| Date | Day | Phase | Must happen |
|---|---|---|---|
| Oct 28 | Wed | 0 | Day-1 hold tests ✅. Decisions locked ✅. Link-coverage review ✅. Phase 0 implementation plan written. No code today. **You:** register the app client; pick the two subdomains |
| Oct 29 | Thu | 0 | Scaffold, then OAuth on localhost HTTPS. Hetzner deploy on `APP_HOST`. Token pair stored encrypted. W0.4 cheap tests. W0.6 OAuth hold repeat. Resend domain verified. **G0** ☎ |
| Oct 30 | Fri | 1 | Schema v1, transport + ledger + guards, token owner core with the mock rotation server |
| Oct 31 | Sat | 1 | Sync (account → channels + upcoming in one document), change detection, link extraction and normalisation |
| Nov 1 | Sun | 1 | Minimal fetcher, Shopify feed checker, demo shop (one product, state from config), tier-1 verdict, timeline v1. US DST ends today: capture real slot data |
| Nov 2 | Mon | 1 | Single-post hold and restore with WAL and the FR-F7 re-read, from timeline buttons. **Tracer run on Bluesky (≤ 8 requests). G1** |
| Nov 3 | Tue | 2 | Polite fetcher (full etiquette), JSON-LD, HTTP tier 3, YouTube oEmbed, page hints, routing, shorteners ☎ |
| Nov 4 | Wed | 2 | Full verdict engine with §8.5 cases, restore eligibility, pre-flight, full static demo shop, evidence drawer |
| Nov 5 | Thu | 2 → 3 | Harness on ≥ 100 URLs, 100% Stale precision → **G2 (audited)**. Then the action policy and the slot calculator ☎ |
| Nov 6 | Fri | 3 | Batched holds, emails, token fault-injection suite, disconnect and delete, the real end-to-end script → **G3** |
| Nov 7 | Sat | 4 | Public toggles, sample post, first-scan summary, states, production checks, judge rehearsal 1 → **G4 MVP (audited)** |
| Nov 8 | Sun | 5 | Spill-over buffer for G4. Then Freeze, the Greenhouse checker, rule settings |
| Nov 9 | Mon | 5 | **Stretch gate G5a.** Lever, Ashby, Woo, coverage report |
| Nov 10 | Tue | 5 | Design pass, accessibility, operator page ☎ |
| Nov 11 | Wed | 6 | **Code freeze, G5 (audited).** Buffer's legacy REST brownout (expect noise). Rehearsal 2. §13.5 checklist |
| Nov 12 | Thu | 6 | Record the video on the deployed build. Write the summary ☎ last chance for questions |
| Nov 13 | Fri | 6 | **Submit by midday PT, G6 (audited).** Hard deadline 11:59pm PT |
| Nov 16 → Dec 7 | | Ops | Judging. Keep it up, keep the demo shop resetting, watch the budget and refresh alerts |

## Gates (lean)

Every gate requires its **mandatory** criteria to pass. Only G2, G4, G5 and G6 get a `phase-gate-auditor` report. G0, G1 and G3 are self-checked: tick the mandatory rows in the phase file with a one-line evidence note. G4 re-audits every MVP criterion anyway, including G1 and G3. Non-mandatory criteria are a per-phase checklist: do them if time allows, and they never block.

| Gate | When | Mandatory criteria | Audited | If it fails |
|---|---|---|---|---|
| G0 | Oct 29 end of day | P0-03, P0-04, P0-05 | No | Slip phase 1 by at most half a day. Never skip the token store |
| G1 | Nov 2 | P1-02, P1-06, P1-07, P1-10, P1-14, P1-15 | No | Cut the timeline polish, never the hold/restore tracer |
| G2 | Nov 5 noon | P2-03, P2-05, P2-07, P2-11 | **Yes** | **Auto-hold stays disabled** until P2-07 passes; ship notify-only meanwhile |
| G3 | Nov 6 | P3-02, P3-04, P3-05, P3-06, P3-09, P3-12, P3-15 | No (G4 audits them) | No auto-hold in production until it passes |
| G4 (MVP) | Nov 7 | Every box in spec §15 "MVP done" | **Yes** | Nov 8 is the buffer. Then phase 5 becomes MVP completion. Use the cut list |
| G5a (stretch) | Nov 9 | Every MVP and Final criterion passing | No | No stretch work, ever |
| G5 (code freeze) | Nov 11 | Spec §15 "Final done" | **Yes** | Freeze anyway. Unfinished Final items are cut |
| G6 | Nov 13 midday PT | Spec §15 "Submission done" | **Yes** | — |

[traceability.md](traceability.md) is updated at G4 and G6, not on every commit.

## Critical path

```
App client + HTTPS ─► Token owner ─► Transport + ledger ─► Sync ─► Extraction ─► Shopify feed ─► Hold/Restore (tracer)
   ─► Full checkers + verdicts ─► Harness gate ─► Batched hold + auto-hold ─► Sample post + toggles
   ─► Rehearsal ─► Video ─► Submit
```

These are off the critical path and can fill gaps: emails (needed by G3), timeline polish, the operator page, the coverage report, the job-board and Woo checkers, Freeze, and the design pass.

## Parallel tracks (you, not code)

| Track | When | What |
|---|---|---|
| **Accounts** | Oct 28–29 | Register the app client. Pick `APP_HOST` and `SHOP_HOST`. Add 2 A records in Vercel DNS pointing at the Hetzner server IP. Verify the Resend domain (3 records). Second free Buffer account for judge rehearsals |
| **Hosting** | Oct 30 | Hetzner Cloud, the smallest shared-vCPU server (about €4–6 a month, paid from prepaid credit) through Dec 31. Uptime monitor (free tier of any provider) before G4 |
| **Buffer relations** | ☎ Oct 29, Nov 3, Nov 5, Nov 10, Nov 12 | Questions in [open-questions.md](open-questions.md). Ask for a rate-limit reset for judging before Nov 13 |
| **Real users** (optional) | From G3 | One or two small Shopify shops, notify-only. Nice for the summary, never on the critical path |

## Cut list (if behind, cut in this order)

1. All stretch items (spec §5).
2. FR-G3 daily digest.
3. FR-C4 media reachability.
4. WooCommerce Store API checker.
5. Lever and Ashby checkers (keep Greenhouse: its closed jobs redirect, and the HTTP tier misses that).
6. FR-H4 coverage report: reduce it to one sentence in the first-scan summary.
7. Operator page: reduce it to one JSON endpoint behind the operator check.
8. FR-F6 Freeze: cut last, because it closes the demo video. If cut, re-cut the video's last 10 seconds.

**Never cut:** token safety, the safety invariants, the judge path, the accuracy gate, emails for held and restored posts, and disconnect-and-delete.

## Request budget for development

The pool is per app client, and development shares it with judges, so spend it deliberately.

| Activity | Requests | Frequency |
|---|---|---|
| Phase 0 remaining cheap tests (personal key) | ≤ 20 | once |
| Phase 0 OAuth repeat of hold and restore | ≤ 8 | once |
| Phase 1 tracer run (sync, hold, restore through the app) | ≤ 8 | once or twice |
| Real end-to-end script (phase 3 onwards) | ≤ 30 | daily from Nov 6 |
| Judge rehearsal | ≤ 10 (expected 8) | Nov 7 and Nov 11 |
| Your own account's syncs during development | ≤ 12 per day | continuous |

Check Buffer's usage counter (Settings → API) after every real-API run and compare it with the ledger.
