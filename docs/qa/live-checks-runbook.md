# Live checks runbook (G4, G5 and the end-to-end runs never done live)

Work top to bottom. Each step says what to do, what passing looks like, and its Buffer cost. Note the result (time, count, pass or fail, a screenshot name) in the box, then paste this file's results back so they can be recorded in `docs/phases/phase-4-judge-ready.md` (G4 notes) and `docs/gates/G5.md`, and the gates re-audited.

**Total Buffer cost:** about 35 requests for parts 0 to C, plus about 45 for B1 (Hush of 35 posts). Spread over two days if you can. Never more than about 60 inside one 15-minute window.

**Accounts you need:**
- **A:** your own Buffer account, with the throwaway Bluesky or Mastodon channel.
- **B:** a second, fresh Buffer account with one channel. Use it for the judge rehearsal only.

**Also needed:** a phone, and a screen recorder (OBS, or the Xbox Game Bar's Win+Alt+R).

---

## 0. Before you start (once)

**Which build?** G4 was meant to run on the phase 4 build. That build no longer exists: `main` now carries phase 5 and the redesign, and production already serves it. Running the checks on the build that will be judged is the only result that counts. Recommended: merge `phase-5-lock` into `main`, deploy that once, then run everything below on it.

| # | Do | Pass | Cost | Result |
|---|---|---|---|---|
| 0.1 | Push `phase-5-lock` and open a PR. Wait for CI | Both jobs green (`test`, `secrets`) | 0 | |
| 0.2 | Hetzner console → server → **Snapshots → Take snapshot**. Also turn on **Backups** | A dated snapshot exists | 0 | |
| 0.3 | Merge the PR, `git checkout main && git pull`, then `bash scripts/deploy.sh root@91.99.103.47` | The script ends with `docker compose ps` showing app and caddy `Up` | 0 | |
| 0.4 | `ssh root@91.99.103.47 "cd /opt/lastcall && docker compose logs --tail 50 caddy"` | No `Error` lines; certificates loaded for both hosts | 0 | |
| 0.5 | `curl -sI -H 'accept-encoding: gzip' https://lastcall.subash-pandey.com/` | Shows `content-encoding: gzip` (or zstd), `strict-transport-security`, `x-frame-options: DENY`, `x-content-type-options: nosniff` | 0 | |
| 0.6 | Sign in on account A. Open **Activity** | A sync row succeeds. This is the first real run of the sync query with `assets { source }` (backlog 1b.4) | 1 | |
| 0.7 | `ssh … "cd /opt/lastcall && docker compose exec -T app sh -c 'ls -a /app; ls harness/reports | tail -3'"` | No `.env*` in `/app`. The newest `report-*.json` has `"stalePrecision": 1` (open it with `cat`) | 0 | |
| 0.8 | Make a free UptimeRobot (or Better Stack) account: two HTTP monitors, `https://lastcall.subash-pandey.com/health` and `https://lastcall-shop.subash-pandey.com/products/lastcall-tee`, alerting your email | Both green | 0 | |
| 0.9 | Buffer → Settings → Apps/API → your app client | The redirect URI is `https://lastcall.subash-pandey.com/auth/callback` | 0 | |

## A. G4 live checks

| # | Criterion | Do | Pass | Cost | Result |
|---|---|---|---|---|---|
| A1 | P4-04 | Account A: sign out (rail) and sign back in. Start a stopwatch when you click **Approve** at Buffer; stop when the first-scan summary sentence shows | ≤ 60 s. Note the seconds and the post count | ~2 | |
| A2 | P4-08 | Signed in on a desktop: DevTools → Network → reload `https://lastcall.subash-pandey.com/?live=1` five times. Read the document request's time | Median ≤ 2 s | 0 | |
| A3 | P4-06 | In Buffer (account A, throwaway channel), write one post by hand. In Lastcall, **Try** → create 2 sample posts → **Delete sample posts** | Both samples are gone in Buffer, the hand-made post is still there. The ledger rises by 1 for the delete. Then delete the hand-made post in Buffer yourself | ~3 | |
| A4 | P4-01 | On your **phone**, open `https://lastcall-shop.subash-pandey.com/products/lastcall-tee` and toggle each demo item: tee, cap, Lastcall Live (event), barista (job). Then press toggles quickly 11 times within a minute | Each page changes state. The 11th answers "Too many toggles" (429) | 0 | |
| A5 | P4-01 | Leave an item toggled (cap sold out) and come back after the next full hour | The page is back to its default state (the reset writes no log line, so look at the page) | 0 | |
| A6 | P4-02 | Account A: create a sample on the tee and set Settings → Sold out → **Hold automatically**. Start a screen recording. On the shop, **Mark sold out**. Watch the timeline | The post shows **Held** ≤ 10 s after the toggle. Note the seconds | ~2 | |
| A7 | P4-03 + emails | **Judge rehearsal on account B** (fresh). Record the screen and start a stopwatch. Sign in → Try → practice run → create a sample → turn on Hold automatically for Sold out → mark the tee sold out → Held → mark it in stock → **Restore post** → **Delete sample posts** | Under 2 min. The operator page's per-user count for B equals Buffer's usage counter, and both are ≤ 10 (8 expected). No post published. The restore kept the original time and text | 8 | |
| A8 | Emails (L16) | During A7 and after: B's inbox gets **held**. For **restored**: make another sample, hold it, mark the tee in stock and wait 10 min (two Fresh checks, 5 min apart) for the automatic restore. For **reconnect**: in B's Buffer settings, revoke Lastcall, then wait up to an hour for the next refresh | Each email arrives in Gmail **and** Outlook, readable in light and dark. In Gmail, "Show original" says `SPF: PASS`, `DKIM: PASS` | ~3 | |
| A9 | Gate | Send the results back | The G4 re-audit is saved to `docs/gates/G4.md` | 0 | |

## B. G5 live checks

| # | Criterion | Do | Pass | Cost | Result |
|---|---|---|---|---|---|
| B1 | P5-03 | Run in two 15-minute windows. Lastcall can make the 35 test posts for you on the throwaway channel (ask, about 3 requests), or make them yourself in Buffer, 6+ months ahead. Edit one by hand in Buffer. Settings → **Hush** → "everything" → confirm | All 34 unedited posts go to drafts with `held: frozen`, in 2 batches (30 + 5). The one you edited is skipped, and Activity says why. **Unhush** restores each to its own time. Then delete all 35 | ~45 | |
| B2 | Hush windows | Repeat small: 3 posts, one due tomorrow, two in 5 days. Hush **next 24 h** | Only tomorrow's post is held | ~3 | |
| B3 | P5-05 | Account A: **Insights** → coverage. Compare the hosts with the newest harness report | Every host listed with its source; the Can't check shares match | 0 | |
| B4 | P5-08 | Signed in as A (the operator, `OPERATOR_BUFFER_ACCOUNT_ID` set on the server): open `/operator`. Then as B | A sees the 4 panels plus per-user use. B gets 404 | 0 | |
| B5 | P5-10 | Windows **Narrator** (Ctrl+Win+Enter) or NVDA: Tab through the timeline, open a post's evidence, hold one, restore it. Then keyboard only: Settings, Hush, Try | Every control is announced by name and state, focus is always visible, and nothing traps focus | 0 | |
| B6 | P5-11 | On your phone: every page (landing, Try, timeline list and calendar, Activity, Insights, Settings, Docs, policies, the shop) | No sideways scroll, nothing cut off, every button reachable | 0 | |

## C. End to end runs never done live

These flows have automated tests but have never run against real Buffer. Run them on account A's throwaway channel with samples.

| # | Flow | Do | Pass | Cost | Result |
|---|---|---|---|---|---|
| C1 | FR-F7, "changed by you" | Hold a sample (tee sold out). In Buffer, edit the held draft's text. In Lastcall, press **Restore post** | Lastcall doesn't restore it. Activity says "Released: changed by you in Buffer". In Buffer, the draft keeps **your** text | ~2 | |
| C2 | Automatic restore | Hold a sample. Mark the tee in stock. Don't touch anything | Restored on its own about 5 to 10 min later, at its original time; restored email | ~2 | |
| C3 | Quick Swap | Hold a sample. On the held post, **Swap in a working link** → paste `https://lastcall-shop.subash-pandey.com/products/night-shift-tee` | Either **swapped** (Buffer's post now has the new link, every other character the same, back at its time) or "the link is also in the link card" (Bluesky made a card; correct refusal). Note which | ~2 | |
| C4 | Team alerts | Settings → Team alerts → connect a Discord webhook (and Slack if you can). Then hold and restore a sample | Each change posts a message. Discord shows the **Lastcall avatar**. Disconnect → nothing more arrives | ~4 | |
| C5 | Notify only | Settings → Sold out → **Notify** only. Mark the tee sold out | A Stale email and alert, the post stays scheduled in Buffer, and the ledger doesn't move | 0 | |
| C6 | Ignore a link | On a Stale sample, **Ignore link** | The post no longer counts as Stale; no hold | 0 | |
| C7 | Check links now | Press **Check links now** twice | The first checks, the second says to wait (5 min). No Buffer request unless an automatic action runs | 0 | |
| C8 | Calendar | Timeline → **Calendar** with a sample | The sample shows under **Later** with its date; its card opens | 0 | |
| C9 | Delete my data | With one sample held: Settings → **Delete my data** | The held sample is restored or deleted first. You're signed out, and signing in again starts fresh | ~3 | |
| C10 | Other browsers | Timeline calendar, post cards, Hush confirm and tooltips in **Firefox** and on **iPhone Safari** (popovers) | Cards open and close; no dead buttons | 0 | |
| C11 | Easter egg | On the phone, on `/jobs/barista`: open the hint, type a wrong guess and press Enter, then the right one | Nudge, then the card, then the hidden role page opens | 0 | |
| C12 | Cold judge run | Someone who has never seen Lastcall does A7's path on prod, with no help, on their own account or B after deleting its data | They finish without asking you anything. Note where they hesitated | 8 | |

## What to send back

The filled Result column, the screen-recording file names, and anything that failed, with the time it happened (the server log is searchable by time).
