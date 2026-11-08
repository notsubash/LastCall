# ADR-0010: Hush, a freeze with a chosen window

**Status:** Accepted, 2026-11-08 · **Spec:** FR-F6 (amended) · **Refines:** ADR-0008

## Context
Freeze held every post in an organization's 30-day sync window. In a crisis (bad news, an outage, a mood the queue
no longer fits) a team usually wants to stop the next day or three, not the next month: the posts after that are
probably still fine, and holding them all means unhushing a month of posts later. "Freeze" also read as a technical
word on screen.

## Decision
1. On screen, Freeze is called **Hush** and Unfreeze **Unhush**. Code, routes (`/freeze`, `/unfreeze`), the hold
   reason `frozen` and the Buffer tag `held: frozen` keep their names, so nothing already held changes.
2. Hush asks how far ahead: **the next 24 hours, the next 72 hours, or everything in the 30-day window**. Each choice
   shows its post count. The default is the shortest window with a post in it; an empty window can't be chosen.
3. A hush of N hours holds the scheduled posts due within N hours, by the same rules as ADR-0008 (edited or not, sync
   first). Posts due later stay scheduled and publish as normal.
4. Unhush is unchanged: it restores every frozen hold in the organization, whatever window put it there. ADR-0008 §4
   still applies: nothing in a hushed organization restores on its own until Unhush.

## Consequences
- Cost is unchanged per post: `2 × ceil(N / 30)` plus 1 sync per organization. A shorter window costs less.
- A post that comes inside the window after the hush started is not held. It shows on the timeline as scheduled.
- The activity log names the window: "Hushed 2 of 2 posts due in the next 24 hours".
