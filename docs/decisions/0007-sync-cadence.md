# ADR-0007: Scheduled sync every 3 hours, not hourly

**Status:** Accepted, 2026-10-30 · **Spec:** §6 FR-B3, §9.4 (both amended) · **Phase:** 1 (W1.4, W1.5, P1-02)

## Context
FR-B3 and phase 1 (W1.4) set an hourly base sync. §9.4 and P1-02 (mandatory) cap a user at 12 Buffer requests a day, including 3 app opens. Hourly means 24 syncs a day, and even at 1 request per sync that's 24 requests, so the two rules can't both hold. §9.4's own "typical day" already assumed 6 syncs.

## Decision
- Scheduled sync base interval: **3 hours**. Above 70% of any budget window: 6 hours. Above 90%: scheduled and app-open syncs pause. Holds and restores are always allowed.
- An app-open sync (at most once per 5 minutes) **resets** the scheduled timer, so it replaces a scheduled sync rather than adding to it.
- Organizations (`account`) and channels refresh with the first sync after 24 hours. Steady-state sync is 1 request per organization per page.
- Worst case for one organization with ≤ 1 page: 8 scheduled + 3 app opens + 1 daily account read = **12**.

## Consequences
- A post added in Buffer appears in Lastcall within 3 hours, or at once when the user opens the app. Link checks (0 Buffer requests) and the pre-flight window (FR-D4) are unaffected, since they run on indexed links.
- P1-02's "simulated day at hourly cadence" now reads "at the governed cadence".
- Revisit if Buffer resets limits for judging (Q7) or the user count stays small enough for a shorter interval.
