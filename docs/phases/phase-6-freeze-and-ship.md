# Phase 6: Freeze and ship

**Dates:** Nov 11–13, then judging operations Nov 16 – Dec 7 (and beyond) · **Gate:** G6, submit by **Nov 13 midday PT** (hard deadline 11:59pm PT) · **Spec:** §1, §13.5, §15 "Final done" and "Submission done", §17
**Outcome:** a stable, deployed product with a 2-minute video recorded on the real build, a 300-word summary and a clean submission. The app stays up, within budget and usable by judges through December.

## Entry criteria
- **Feature freeze at the start of Nov 11.** After that, only bug fixes with a failing test first. No new features, no dependency upgrades.
- Expect noise from Buffer's legacy REST brownout on Nov 11. Lastcall is GraphQL-only, so check that before debugging Buffer-side errors.

## Work

### W6.1 Manual checklist (spec §13.5). Every box is checked, with a note
- [ ] Fresh account: connect, first scan, empty state with no posts, sample-post path.
- [ ] Hold and restore on Bluesky, Mastodon and your real channel (far future).
- [ ] Restore after the original time has passed → next slot.
- [ ] Manual edit in Buffer while held → no restore.
- [ ] Freeze and unfreeze 35 posts (two batches).
- [ ] Revoke the app in Buffer settings → "Needs reconnect" flow.
- [ ] Phone-width UI, keyboard only, screen reader spot check.
- [ ] Emails render in Gmail and Outlook, with a plain-text version.
- [ ] Usage counter matches the app's own request count.

### W6.2 Judge rehearsal 2 (Nov 11)
Repeat phase 4's rehearsal on the deployed build with a fresh account. Same budget: ≤ 10 requests, < 2 minutes.

### W6.3 Video (Nov 12). Public, 2 minutes, the real product
Follow the spec §17 outline:

| Time | Content |
|---|---|
| 0:00–0:15 | Joe's quote and QAJobs' 42% |
| 0:15–0:35 | Connect and the first scan |
| 0:35–1:15 | Demo shop: sold out → Stale → Held; cut to Buffer Drafts with the tag; the email |
| 1:15–1:35 | Back in stock → restored to the original time, tag gone |
| 1:35–1:50 | Evidence drawer; Can't check for Etsy; "No guesses." |
| 1:50–2:00 | Freeze in one click; the promise |

- Record on the production URL. No mock-ups.
- Captions on (accessibility, and many judges watch muted).
- Keep the raw recordings in case the video needs a re-cut.

### W6.4 300-word summary
Use the spec §17 skeleton: origin, problem, what it does, how it's built on the API (filtered reads, `editPost` drafts and `dueAt`, tags, aliased batches, budget governor, token safety), what comes next. It must be ≤ 300 words; count with a tool.

### W6.5 Submission package
- The client ID (**never the secret**). Check the secret isn't in the repo, the video or the summary.
- The public URL. The video URL (public). The summary. Team details. Build-in-public links (all 7 posts).

### W6.6 Judging operations (Nov 13 → Dec 7, and beyond)
- Hosting paid, or confirmed free, through **Dec 31, 2026**. The domain is paid.
- An uptime monitor on the app and the demo shop, alerting your phone.
- The operator page checked daily. Ask Buffer in Discord for a rate-limit reset or exemption before judging starts (Nov 16).
- The demo shop's hourly reset works. Sample posts older than 24 hours from judge accounts are cleaned up (only those Lastcall created).
- Buffer's legacy REST brownout on Dec 9 shouldn't affect Lastcall. Watch for it anyway.
- Watch Buffer's experimental tag surface for changes (L12). The tagless fallback exists.

## Acceptance criteria (= spec §15 "Final done" + "Submission done")

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P6-01 | Every §13.5 checklist item is checked with a note | This file, checked boxes | ✅ |
| P6-02 | Rehearsal 2 passes: ≤ 10 requests, < 2 minutes, on the deployed build | Rehearsal record | ✅ |
| P6-03 | The video is ≤ 2:00, public, recorded on the deployed build, captioned | Link plus duration | ✅ |
| P6-04 | The summary is ≤ 300 words and covers origin, problem and what's next | Word count | ✅ |
| P6-05 | The submission contains the client ID and no secret. A repo-wide grep for the secret returns nothing | Grep output | ✅ |
| P6-06 | Hosting and domain confirmed through Dec 31, 2026. The uptime monitor is active | Billing screenshot or note | ✅ |
| P6-07 | Build-in-public links collected (target: 7) | List in this file | |
| P6-08 | Submitted before Nov 13 midday PT | Confirmation | ✅ |

## Build in public
📣 Post 7: the launch, with the video.
