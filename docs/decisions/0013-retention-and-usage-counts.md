# ADR-0013: Retention, deletion of shared check results, and first-party usage counts

**Status:** Accepted, 2026-11-24 · **Spec:** §11 Privacy and security, FR-A5, FR-G1 (amended)

## Context
A production review after the contest (2026-11-23) found that the privacy page promised more than the code did:
- Posts were kept forever after they left the queue (one since Nov 1). The page said "for each upcoming post".
- `evidence` and `verdicts` were never pruned: about 900 rows a day for 6 links, all kept since Oct 30.
- Delete my data left the shared `links`, `evidence` and `verdicts` rows of the links that user scheduled.
- Nobody could tell whether anyone used the app: no visit was recorded, and the one outside sign-up left no trace
  after the first sync.

## Decision
1. **Retention, hourly** (`src/db/retention.ts`):
   - A post is forgotten 30 days after it leaves the queue, with its links and media rows.
   - After 5 weeks, a verdict that repeats the one before it is dropped. Every change and each link's latest two stay:
     `staleCandidates` dates a Stale streak from its first verdict (so a released post is never held again), and the
     restore rule reads the latest two. Insights reads 31 days, inside the 5 weeks.
   - Evidence older than 5 weeks that no kept verdict and no hold cites is dropped.
   - A link no post points at is dropped with its verdicts and evidence (except evidence a hold cites).
   - The Buffer request ledger is kept 31 days (the budget's longest window is 30).
2. **Delete my data drops the user's orphaned links at once**, with their check results. A link another user still
   schedules keeps its results for that user, with the deleted user's address scrubbed (decision 3.30).
3. **First-party usage counts, no trackers**: `users.last_seen_at` (stamped at most hourly on a signed-in request) and
   `page_views (day, page, views)`, counted only for signed-out `GET`s that return an HTML 200 (so scans of missing
   pages add nothing). No address, user agent or cookie is stored. The operator page shows both.
4. **Two new notifications (FR-G1)**: `past_time`, once per hold whose original time passes while it is held (not
   for a freeze), and `first_link`, once per user whose welcome found nothing to check, when their first watched link
   appears. The welcome now says what the first read found.

## Consequences
- The privacy page lists every kept record and its retention. Updated 24 November 2026.
- The first housekeeping run after deploy deletes most of the 14k evidence rows. The latest verdicts stay.
- "No analytics trackers on the app" still holds: the counts are first-party and attached to nobody.
- The usage counts are best-effort: a failed write never costs a visitor their page.

## Evidence
`src/db/retention.test.ts`, `src/db/usage.test.ts`, `src/db/tenancy.test.ts` (deletion), `src/notify/outbox.test.ts`
(past time, welcome, first link), `src/scheduler/tick.test.ts` (wiring), `src/web/app.test.tsx` (counting).
