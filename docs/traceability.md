# Traceability: spec → phase → acceptance criteria

Every requirement in [plans/LASTCALL-REQUIREMENTS.md](../plans/LASTCALL-REQUIREMENTS.md) maps to at least one acceptance criterion in [phases/](phases/). The `phase-gate-auditor` agent uses this table. Update it at G4 and G6 (lean gates), not on every commit. Last re-mapped 2026-10-28 for the tracer-bullet order; checked at G4 (2026-11-02): phase 4 rows unchanged, the manual P4 checks still to record (see [backlog](backlog.md)).

## Functional requirements (§6)

| ID | Summary | Scope | Phase | Acceptance criteria |
|---|---|---|---|---|
| FR-A1 | OAuth code + PKCE S256, 4 scopes | M | 0 | P0-04 |
| FR-A2 | List organizations and channels, show disconnected | M | 0–1 | P1-01, P1-08 |
| FR-A3 | Tokens per §10 | M | 1, 3 | P1-06, P3-09 |
| FR-A4 | Grant lost → needs reconnect, stop, email once, keep settings | M | 1, 3 | P1-06, P3-08, P3-09 |
| FR-A5 | Disconnect and delete (offer restore first) | M | 3 | P3-10 |
| FR-B1 | Windowed, sorted, paginated scheduled-post read | M | 1 | P1-01, P1-02 |
| FR-B2 | Read Lastcall's held drafts by tag | M | 1, 3 | P1-02, P3-11 |
| FR-B3 | Sync cadence within budget | M | 1 | P1-02, P1-09 |
| FR-B4 | Change detection | M | 1 | P1-03 |
| FR-C1 | Extract from text and metadata | M | 1 | P1-04 |
| FR-C2 | Normalise, shorteners, tracking parameters, keep variant | M | 1, 2 | P1-05, P2-15 |
| FR-C3 | Post verdict = worst link | M | 1–2 | P1-04, P2-03 |
| FR-C4 | Media reachability and signed-URL expiry | F | 5 | P5-06 |
| FR-C5 | Route each link to a checker | M | 1–2 | P1-16, P2-13 |
| FR-D1 | Evidence shape; checkers never decide | M | 1–2 | P1-16, P2-01 |
| FR-D2 | Polite fetching | M | 2 | P2-05 |
| FR-D3 | Never evade blocking; blocked → none | M | 2 | P2-05 |
| FR-D4 | Pre-flight every 5 minutes within 20 minutes of `dueAt` | M | 2 | P2-08 |
| FR-E1 | §8 rules exactly (rules 1, 2, 8 in phase 1) | M | 1–2 | P1-16, P2-03, P2-04, P2-12 |
| FR-E2 | Store verdict with evidence | M | 2 | P2-10 |
| FR-F1 | Notify (default) | M | 3 | P3-15, P3-08 |
| FR-F2 | Hold (batched, re-read, tag, record first) | M | 1 (one post), 3 | P1-14, P1-15, P3-01, P3-06, P3-11 |
| FR-F3 | Restore (original time or next slot, never immediately) | M | 1 (original time), 3 | P1-14, P1-15, P3-02, P3-03 |
| FR-F4 | Manual hold, restore, ignore | M | 1 (buttons), 3 | P1-14, P3-16 |
| FR-F5 | Auto-hold rules per reason, default off | M/F | 3, 5 | P3-13, P5-04 |
| FR-F6 | Freeze and unfreeze | F | 5 | P5-03 |
| FR-F7 | Respect manual changes | M | 1, 3 | P1-15, P3-05 |
| FR-F8 | Never delete user posts | M | 1, 3 | P1-10, P3-17 |
| FR-G1 | Email per change | M | 3 | P3-08 |
| FR-G2 | Email content and action links | M | 3 | P3-08, P3-16 |
| FR-G3 | Daily digest | F | 5 | P5-07 |
| FR-G4 | Slack | S | 5 (stretch) | Spec written at G5a |
| FR-H1 | Timeline grouped by day | M | 1 | P1-08 |
| FR-H2 | Evidence drawer | M | 2 | P2-10 |
| FR-H3 | Summary bar | M | 1–2 | P1-08, P2-10 |
| FR-H4 | Coverage report | F | 5 | P5-05 |
| FR-H5 | Phone width, keyboard, text badges | M | 1, 5 | P1-08, P5-10, P5-11 |
| FR-I1 | Demo shop pages and toggles | M | 1 (one product), 2, 4 | P1-14, P2-11, P4-01 |
| FR-I2 | Sample post 6 months ahead; delete samples | M | 4 | P4-03, P4-06 |
| FR-I3 | Judge path ≤ 10 requests, < 2 minutes | M | 4, 6 | P4-03, P6-02 |
| FR-I4 | Toggle triggers an immediate check | M | 4 | P4-02 |
| FR-J1 | Activity log, 30 days, visible | M | 1, 3 | P1-12, P3-07 |
| §8.4 / ADR-0006 | Restore strength matches hold tier | M | 2 | P2-04 |
| D2 | Platform coverage; walled hosts → Can't check | M/F | 1–2, 5 | P1-16, P2-13 (scope from the link-coverage review) |

## Token safety (§10)

| ID | Phase | Acceptance criteria |
|---|---|---|
| TS-1 One owner per grant | 1 | P1-06 |
| TS-2 Save before use | 1 | P1-06 |
| TS-3 Versioned writes | 1 | P1-06 |
| TS-4 Refresh early from one place | 1 | P1-06 (add a test: refresh at expiry minus 4 minutes, and a 401 with a stale version doesn't refresh) |
| TS-5 Lost responses → uncertain | 3 | P3-09 |
| TS-6 `invalid_grant` final | 1 | P1-06 |
| TS-7 Encryption and redaction | 1 | P1-06 |
| TS-8 Safe failure, reconnect email lists holds | 3 | P3-08, P3-09 |
| TS-9 Refresh counter and alert | 3 | P3-09 |

## Safety invariants (§11)

| # | Invariant | Acceptance criteria |
|---|---|---|
| 1 | Never publish; never a past or < 10-minute restore | P1-10, P3-02 |
| 2 | Never act on Can't check | P3-15 |
| 3 | Never change text, assets or metadata | P1-14, P1-15, P3-04 |
| 4 | Never restore a post the user changed | P1-15, P3-05 |
| 5 | Log every write before sending; reconcile after | P1-15, P3-07 |

## Non-functional (§11)

| Area | Acceptance criteria |
|---|---|
| First scan < 60 seconds for 50 posts | P4-04 |
| Timeline < 2 seconds from cache | P4-08 |
| Privacy (stored fields, delete on disconnect, no trackers, secret not in repo) | P1-13, P3-10, P0-03, P6-05 |
| Fetch etiquette and about-checker page | P2-05, P1-13 |
| Accessibility WCAG 2.2 AA | P1-08, P2-10, P5-10 |
| Cost cap per user per day | P2-14 |
| Operator page | P5-08 |
| Rate budget (≤ 12 per user per day; governor) | P1-02, P1-09 |
| Demo toggles rate limited, isolated | P4-01 |
| Reliability: idempotent writes, partial failure | P3-06 |

## Other spec sections and risks

| Spec item | Acceptance criteria |
|---|---|
| §7 value mapping (exact) | P2-02 |
| §13.2 checker contract tests on saved real responses | P2-06 |
| §8.5 #10: same URL in two posts → one check | P2-09 |
| §9.4 429 and `Retry-After` handling | P1-11 |
| L20 tenant isolation | P1-07 |
| §13.2 real end-to-end run; §10.3 manual token test | P3-12, P3-14 |
| §14 day-1 checks, L11 host probe, ADR-0002 | P0-01, P0-02, P0-05, P0-06 |
| L16 email deliverability (DNS) | P0-07 |
| §14 #8 OAuth token behaves like the personal key | P0-05, P1-14 |
| §14 questions to Buffer | P0-08 |
| §4 empty, error and loading states on the judge path | P4-05 |
| §15 MVP checklist as a whole | P4-07 |
| §1 submission (summary, hosting through December, deadline) | P6-04, P6-06, P6-08 |

## Acceptance (§15) → gates

| Spec §15 box | Gate | Phase criteria |
|---|---|---|
| New user sees scan and timeline within 60 seconds | G4 | P4-04 |
| Judge path ≤ 10 requests on a fresh account | G4 | P4-03 |
| Every §8 rule has a table test; every invariant tested | G4 | P2-03, P3-02, P3-04, P3-05, P3-07, P3-15 |
| Token-safety tests pass | G4 | P1-06, P3-09 |
| Harness 100% Stale precision on ≥ 100 URLs | G4 | P2-07 |
| Emails sent and readable | G4 | P3-08 |
| Deployed on HTTPS with the production redirect URI | G4 | P0-04, P4-03 |
| Job-board and Woo checkers in the harness | G5 | P5-01, P5-02 |
| Freeze verified with 35+ posts | G5 | P5-03 |
| Coverage report, design pass, phone width | G5 | P5-05, P5-09, P5-11 |
| §13.5 checklist complete | G5/G6 | P6-01 |
| Operator page shows budget and refreshes | G5 | P5-08 |
| Video, summary, client ID only, hosting | G6 | P6-03 to P6-06, P6-08 |
