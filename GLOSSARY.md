# Lastcall

Lastcall watches the links in a user's scheduled Buffer posts, decides from evidence whether each link is still true, and holds or restores the posts accordingly.

## Queue

**Post**:
One scheduled or held item in the user's Buffer queue, identified by Buffer's post ID.
_Avoid_: update, item, share

**Queue**:
The user's posts that are scheduled to publish in the next 30 days, plus the posts Lastcall is holding.
_Avoid_: schedule, calendar, feed

**Channel**:
One connected social account in Buffer (a Bluesky profile, an Instagram account). Every post belongs to exactly one channel, and every channel has a timezone and a posting schedule.
_Avoid_: profile, account, network

**Organization**:
A Buffer workspace that owns channels. A user can belong to several.
_Avoid_: workspace, team

**Slot**:
A local wall-clock time in a channel's posting schedule (for example Tue 09:30 in Europe/London).
_Avoid_: queue time, time slot

## Links and truth

**Link**:
A URL found in a post's text or link metadata. One post can have several.
_Avoid_: URL (when the domain concept is meant), target

**Match key**:
The normalised form of a link that decides whether two links point at the same thing. Two posts with the same match key share one check.
_Avoid_: canonical URL, normalised URL

**Check**:
One attempt to learn the current state of a link from the outside world. A check produces evidence and costs no Buffer requests.
_Avoid_: scan (a scan is a whole first pass), probe, fetch

**Scan**:
The first pass over a newly connected user's whole queue.
_Avoid_: sync, check

**Sync**:
Refreshing Lastcall's copy of a user's queue from Buffer. A sync costs Buffer requests.
_Avoid_: refresh, poll, scan

**Evidence**:
What one checker observed about one link at one time: its tier, what it says, and an excerpt of the source. Evidence never contains a decision.
_Avoid_: signal, result, finding

**Tier**:
How much a piece of evidence is trusted: 1 platform feed, 2 structured data, 3 HTTP response, 4 page hints. Lower numbers win.
_Avoid_: level, confidence, score

**Verdict**:
The decision about one link: Fresh, Fresh (page loads), Checking, Stale, or Can't check.
_Avoid_: status, state, result

**Post verdict**:
The worst verdict among a post's links that the user hasn't ignored. Stale beats Can't check, which beats Checking, which beats Fresh.
_Avoid_: post status

**Fresh**:
Tier 1 or 2 evidence says the thing the link points at is still available.

**Fresh (page loads)**:
The page answers normally, but nothing on it says whether the thing is available.
_Avoid_: unknown, probably fine

**Checking**:
A tier-3 "gone" or "moved" was seen once and is waiting for its confirming second sighting. Never acted on.
_Avoid_: pending, suspected

**Stale**:
Evidence strong enough to act on says the thing the link points at is no longer available.
_Avoid_: broken, dead, expired

**Can't check**:
Lastcall couldn't get usable evidence: blocked, timed out, a server error, or a marketplace that doesn't allow checks. Never acted on, and never presented as broken.
_Avoid_: unknown, error, blocked (blocked is one cause)

**Reason**:
The plain-language cause attached to a Stale verdict and to a hold: sold out, job closed, event cancelled, event sold out, page gone, page moved, video removed, frozen.
_Avoid_: cause, code

**Notice**:
Information that changes nothing: event postponed, rescheduled, moved online, or date passed. Shown and emailed, never acted on.
_Avoid_: warning, soft stale

**Ignored link**:
A link the user has told Lastcall to leave out of the post verdict.
_Avoid_: muted, skipped

## Actions

**Notify**:
Tell the user about a Stale post and change nothing in Buffer. The default response to every reason.
_Avoid_: alert, warn

**Hold**:
Take a post out of the publishing queue by turning it into a Buffer draft tagged with its reason, remembering its original time.
_Avoid_: pause, unschedule, park (parking is a fallback mechanism, not the concept)

**Auto-hold rule**:
The user's per-reason choice to hold automatically instead of only notifying. Every rule starts off.
_Avoid_: automation, policy

**Restore**:
Put a held post back in the queue at its original time, or at the next free slot if that time is too close or has passed. Restoring never publishes.
_Avoid_: resume, reschedule, unhold

**Release**:
Lastcall stops tracking a hold without touching the post, because the user changed it in Buffer themselves.
_Avoid_: drop, cancel, abandon

**Freeze**:
Hold every upcoming post in an organization at once (or only those due in the next 24 or 72 hours), with the reason "frozen". **Unfreeze** restores them. On screen these are **Hush** and **Unhush** (ADR-0010); code, routes, the reason and the `held: frozen` tag keep "freeze".
_Avoid_: pause all. Don't use "freeze" for the release-engineering step: that is the **code freeze**.

**Digest**:
One email a day at 08:00 in the user's chosen time zone, listing every change, instead of one email per change. The reconnect email is never held back for it.
_Avoid_: summary, newsletter

**Coverage report**:
Per host, how many links Lastcall has, what reads them, and the Can't check share with its reason.
_Avoid_: health check, audit

**Last call**:
The pre-flight checks (FR-D4): every 5 minutes in a post's last 20 minutes, so each link is checked once 10 to 15 minutes before it publishes, whatever the cadence.

**Link card problem**:
The card a network shows under a post has no title, or its preview image doesn't load (ADR-0011). Shown on the timeline only, no email; it never causes a Hold.
_Avoid_: broken preview, stale card

**Media problem**:
A post's image or video may not publish: it redirects, doesn't answer 200, isn't an image or video, or its signed URL expires before the post is due. Notify-only: it never causes a Hold.
_Avoid_: broken media, stale media

**Pre-flight**:
The extra checks for posts due within 20 minutes, made every 5 minutes.
_Avoid_: last-minute check, final check

## Accounts and budget

**User**:
A person who signed in to Lastcall with Buffer. A user may belong to several organizations.
_Avoid_: account (ambiguous with Buffer's account), customer

**Grant**:
One authorisation a user gave Lastcall through Buffer sign-in, with its current access and refresh tokens. A user has at most one live grant. Signing in again replaces it.
_Avoid_: connection, session, token

**Needs reconnect**:
The state of a user whose grant is lost or uncertain. Lastcall stops acting for them until they sign in again.
_Avoid_: disconnected (that's a channel state), expired

**Token owner**:
The single place allowed to refresh a grant's tokens.
_Avoid_: token service, auth manager

**Budget**:
The shared Buffer request allowance for the whole Lastcall app client, counted over 15-minute, 24-hour and 30-day windows.
_Avoid_: quota, rate limit (that's Buffer's mechanism)

**Ledger**:
Lastcall's own record of every Buffer request it sent.
_Avoid_: usage log, request log

**Governor**:
The rule that slows or pauses syncs as the budget fills.
_Avoid_: throttle, limiter

## Demo

**Demo shop**:
Lastcall's own fictional store, events page and job board, whose items anyone can flip between states to see Lastcall react.
_Avoid_: test shop, sandbox

**Demo item**:
One product, variant, event or job in the demo shop, with a state that can be toggled.

**Sample post**:
A post Lastcall creates in the user's own channel, dated 6 months ahead, linking to a demo item. Lastcall deletes only sample posts, and only on request.
_Avoid_: test post, dummy post

**Judge path**:
The fixed under-2-minute walk-through a judge takes: connect, sample post, toggle sold out, see it held, restore, delete the sample.
_Avoid_: demo flow, happy path

## Badges

A **badge** is the label a post carries in the timeline: Fresh, Stale, Held, Restored, Can't check, No link. Restored shows until the post's next verdict change or until it publishes.
