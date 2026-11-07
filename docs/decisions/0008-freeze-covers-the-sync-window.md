# ADR-0008: Freeze covers the sync window

**Status:** Accepted (Nov 7)

## Context

FR-F6 said Freeze holds "every upcoming post" in an organization. Lastcall only knows the posts it has synced, and sync reads 30 days ahead (ADR-0007). A post due in 45 days isn't in the cache, so Freeze can't see it.

Code review also found two ways a post inside the window slipped through: Freeze skipped posts edited since the last sync, and its sync before starting was debounced, so a post added in the last 5 minutes wasn't seen.

## Decision

1. **Freeze covers the 30-day sync window.** The Freeze page says so.
2. **Freeze holds every scheduled post in that window, edited or not.** It only leaves a post alone if the re-read shows it's no longer scheduled. Skipping changed posts belongs to Unfreeze (FR-F7): a freeze exists to stop publishing, and an edit is no reason to let a post through. The edit still resends the text just read, so non-negotiable 3 holds.
3. **Freeze syncs first, past the 5-minute debounce.** That costs 1 request per organization, and the budget check still applies. A second press during a run only shows the run.
4. **Nothing in a frozen organization restores on its own until Unfreeze has been pressed.** A post held for "sold out" could otherwise restock and publish mid-freeze. The timeline says so while it applies. A frozen post that failed to restore, through Unfreeze or Restore now, stops counting, so one post with no free slot can't strand the organization.
5. **A manual restore with no free slot still re-reads**, so a post the user scheduled by hand is released (FR-F7) instead of staying stuck. An automatic restore doesn't: it retries, and each try would spend the shared budget.

## Consequences

- A freeze of N posts costs `2 × ceil(N / 30)` requests, plus 1 per organization for the sync, plus 1 the first time the tag is created.
- A post that enters the 30-day window during a long freeze is not frozen. It shows on the timeline as a normal scheduled post, so the user can see it. Reading further ahead for a freeze would cost more sync requests for a rare case, so it's left out of the contest build.
- If the budget governor forbids app-open syncs, Freeze runs on the cached queue.
