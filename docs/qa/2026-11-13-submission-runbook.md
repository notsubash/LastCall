# Submission day runbook, 2026-11-13

Everything from "ship the final code" to "submitted", in order. Tick each box as you go and note anything odd beside it.

**Clock (PT):** started at 05:15. **Submit by 12:00** (the plan's target). The hard close is 23:59 and submissions can't be edited.
**Cut-off for code changes: 10:00 PT.** After that, submit whatever is live and working.

| PT | Block | Buffer requests |
|---|---|---|
| 05:15 | 0. Start the video upload (YouTube processes 4K while you do the rest) | 0 |
| 05:25 | A. Ship the final code: PR, CI, merge, snapshot, deploy, checks | 0 |
| 06:15 | B. Live checks on production, including a **second Buffer account** | about 20 |
| 07:15 | C. Tag and GitHub release of exactly what's live | 0 |
| 07:30 | D. Secrets check and the submission package | 0 |
| 08:30 | E. Fill in and send the form | 0 |
| after | F. Judging operations, Nov 13 to Dec 31 | about 1 a day |

## What I found this morning (05:10 PT)

- `main` is green: CI passed on `bbbaf9d` (tests, e2e, gitleaks over the full history, `npm audit`). Locally: 1,719 tests and typecheck pass.
- **Production is behind** `main`**.** The live Privacy page still offers "Download my data", which was removed in PR #11. Block A fixes this.
- **No second Buffer account has ever signed in to production.** [Open questions](../open-questions.md) still says `_todo_`, and judge rehearsal 1 (P4-03) is open in [G4](../gates/G4.md). Judges sign in with their own Buffer accounts. If another account can't authorise the app client, the entry fails the contest's hard rule ("connect through Buffer OAuth"). **B1 is the most important check today.**
- Health, the demo shop, the CSP, HSTS and `X-Frame-Options` are live. The TLS certificate runs to 2027-01-28, and Caddy renews it by itself.
- The ticket tear fix is on branch `fix-ticket-tear` (not committed yet): [decision 5.152](../decision-log.md).
- No 300-word summary exists yet in the repo or the video folder (D3).

---

## 0. Start the video upload first (05:15, 10 min)

4K processing on YouTube can take an hour, so start it now. Follow `Desktop/lastcall-video/final/UPLOAD-CHECKLIST.md`:

- [x] Upload `lastcall-demo-2160p.mp4`. If the 4K version is still processing at 08:30, the 1080p one is the fallback.
- [x] Title, description and chapters, copied from the checklist.
- [x] Subtitles: `lastcall-demo.srt` as English. Thumbnail: `lastcall-thumbnail-1280.jpg`.
- [x] **Visibility: Public** (not unlisted), not "made for kids". Leave it processing and carry on.

## A. Ship the final code (05:25, about 45 min, 0 requests)

All commands run in Git Bash from the repo root.

**A1. Commit the ticket tear fix and open the PR.**

```bash
git switch fix-ticket-tear
git add src/demo/shop.tsx src/demo/shop.test.tsx docs/decision-log.md docs/qa/2026-11-13-submission-runbook.md
git commit -m "fix: the demo ticket tears like paper and tells the truth about the show"
git push -u origin fix-ticket-tear
gh pr create --base main --title "fix: the demo ticket tears like paper and tells the truth about the show" --body "The gig page's stub now tears off the way a paper ticket does: it hangs on the corner still holding and swings away from the ticket (it used to swing through it), then falls. Both pieces keep matching torn edges, and a phone tears along the bottom. The SOLD OUT stamp sits on the ticket, so it no longer floats where the stub was. The torn-ticket line no longer says the link is still good when the show is sold out or cancelled.

Safety: demo shop CSS and copy only. No Buffer calls, tokens, verdicts or fetching. The page's JSON-LD is unchanged.

Testing: a new test covers the torn-ticket line in all three states; the full suite and typecheck pass. Checked frame by frame at 1280 px and 390 px, on sale and sold out."
```

- [x] **A2. Wait for CI** (about 6 minutes: test, e2e, secrets): `gh pr checks --watch`. All green? Then merge it the way PRs #10 to #12 were merged: `gh pr merge --merge --delete-branch`.
- [x] **A3. Update** `main` **locally:**
  ```bash
  git switch main && git pull --ff-only && git status   # clean, up to date with origin/main
  git log -1 --format='%h %s'                            # write this SHA down: it's what you deploy and tag
  ```
- [x] **A4. Snapshot before deploying.** Hetzner Console → the server → **Snapshots** → *Take snapshot*, named `pre-submission-2026-11-13`. Wait for it to finish (a minute or two). This is your rollback, database included.
- [x] **A5. Deploy** (it ships the committed `HEAD`, so stay on `main`):
  ```bash
  bash scripts/deploy.sh root@91.99.103.47
  ```
  The output should end with `docker compose ps` showing **one** `app` and one `caddy`, both `Up`. Migrations run at boot.
- [x] **A6. Post-deploy checks** (0 requests):
  ```bash
  curl -s https://lastcall.subash-pandey.com/health                                   # {"ok":true}
  curl -s https://lastcall.subash-pandey.com/privacy | grep -c "Download my data"      # 0
  curl -sI https://lastcall.subash-pandey.com/ | grep -i content-security-policy       # the full policy, not just frame-ancestors
  curl -s -o /dev/null -w "%{http_code}\n" https://lastcall-shop.subash-pandey.com/products/lastcall-tee   # 200
  ssh root@91.99.103.47 "cd /opt/lastcall && docker compose logs --since 10m app | tail -50"   # no stack traces, no 'Scheduler tick failed'
  ssh root@91.99.103.47 "cd /opt/lastcall && docker compose logs --since 10m caddy | grep -i error"   # nothing
  ssh root@91.99.103.47 "cd /opt/lastcall && docker compose exec -T app sh -c 'ls -a /app'"   # no .env files in the image
  ```
- [x] **A7. Look at the tear on production:** open `https://lastcall-shop.subash-pandey.com/events/lastcall-live` on your phone and on the laptop, then press **Tear here**. Reload to reset it.

**If the deploy breaks the site:** Hetzner Console → the server → Snapshots → `pre-submission-2026-11-13` → **Rebuild from snapshot**. That returns the server to the state it was in this morning. Then submit with that build (it works; it just still shows "Download my data").

## B. Live checks on production (06:15, about 1 hour, about 20 requests)

Before you start, open `https://lastcall.subash-pandey.com/operator` (signed in as you) and note the request count. You'll compare it at the end.

- [x] **B1. The judge path, on a second Buffer account. Most important.**
  1. If you don't have one: create a free Buffer account with another email address (a Gmail `+alias` works), and connect one throwaway channel (Bluesky or Mastodon).
  2. In a **private window**, preferably on your phone, open `https://lastcall.subash-pandey.com`, start a timer, and press **Sign in with Buffer**. Approve on Buffer's consent page.
     - **If Buffer refuses** (for example, the app isn't available to this account): stop. Check Buffer → Settings → API → App Clients for a visibility or "who can connect" setting, and ask in Discord `#buffer-commit-support` straight away. Nothing else today matters as much.
  3. **Try it** → create the sample post. Press **Mark sold out** on the shop. The post shows **Held** within about 10 seconds.
  4. In Buffer (that account): the post is in **Drafts**, tagged `held: sold out`, and its text is unchanged.
  5. Press **Mark in stock** on the shop. The post is **restored** to its original time, and the tag is gone.
  6. **Delete sample posts.** Stop the timer: under **2 minutes**.
  7. Read the ledger for this account on `/operator`: **10 requests or fewer** (8 expected). Compare with Buffer's usage counter if it shows one.
  8. Open `/operator` in this account's window: it must answer **404**.
  9. Write the time, request count and anything odd in [G4](../gates/G4.md) under rehearsal 1, and set "Second Buffer account" in [open questions](../open-questions.md) to ✅ with the date.
- [x] **B2. Your own account, on a phone:** sign in, Hold and then Restore a sample. The toast shows at the bottom. Delete the sample (backlog 1d.2).
- [x] **B3. Emails:** the held and restored emails arrived in Gmail (and Outlook if you have an address there), and each one's button opens the right page.
- [x] **B4. The automatic-hold gate is open.** If the newest nightly accuracy report isn't at 100% Stale precision, a judge's sample only goes Stale and is **not Held**, which breaks the demo:
  ```bash
  ssh root@91.99.103.47 'ls -t /opt/lastcall/harness-reports/report-*.json | head -1 | xargs grep -o "\"stalePrecision\":[0-9.]*"'   # "stalePrecision":1
  ```
  B1 step 3 proves this too: if the sample went Held, the gate is open. Also run `npx tsx harness/claims.ts` locally (backlog 1c.6).
- [x] **B5. The demo shop is back to normal:** the tee, the cap, the gig and the job all read "in stock" or "on sale". The hourly reset does this anyway.
- [x] **B6. Clean up:** no Lastcall sample posts are left in either Buffer account, and neither account has a `held:` post left in Drafts.
- [x] **B7. Budget:** on `/operator`, today's total is well under the app client's daily limit. Write the before and after counts in [G4](../gates/G4.md).

If a check fails: fix it only if the fix is small, with a failing test first, through a PR and CI, then redeploy (back to A3) **before 10:00 PT**. Otherwise write it down and submit what's live.

## C. Tag and GitHub release (07:15, 10 min, 0 requests)

The repo stays private. The release is your own record of exactly what the judges are using, so you can always see or rebuild the submitted version. Tag the SHA that's live (A3).

```bash
git switch main && git pull --ff-only
git tag -a v1.0.0 -m "Buffer Commit submission, deployed 2026-11-13" <SHA from A3>
git push origin v1.0.0
gh release create v1.0.0 --verify-tag --latest --title "Lastcall 1.0" --notes "Lastcall watches the links in your scheduled Buffer posts. When one stops being true (sold out, job closed, event cancelled, page gone, video removed), it tells you, or holds the post as a Buffer draft with a reason tag, and puts it back at its original time when the link is fresh again.

Live at https://lastcall.subash-pandey.com, with the demo shop at https://lastcall-shop.subash-pandey.com.

- Reads: Shopify, WooCommerce, Eventbrite, Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee, YouTube and schema.org pages. Sites it can't read honestly show Can't check.
- Acts: holds and restores with editPost (draft state, dueAt and tags only; the post's words never change), Quick Swap, Hush, and next-free-slot restores.
- Safe: never publishes, encrypts tokens at rest with single-use refresh, logs every Buffer write before it's sent, and keeps a request budget shared by every user.

This is the version submitted to Buffer Commit on 2026-11-13."
```

- [x] `gh release view v1.0.0` shows the release and the right commit.
- [x] Don't attach `.env`, database files, certificates or the video to the release.
- [x] If you deploy again later (a judging hotfix), tag it `v1.0.1` with its own release. Never move `v1.0.0`.

## D. Secrets and the submission package (07:30, about 1 hour)

- [x] **D1. The client secret isn't anywhere in git.** Run this yourself (it never prints the secret). All three numbers must be **0**:
  ```bash
  s=$(grep '^BUFFER_CLIENT_SECRET=' .env.production | cut -d= -f2- | tr -d '\r"')
  echo "length ${#s}"                                                          # not 0, or the grep found nothing to look for
  git log --all -S"$s" --oneline | wc -l                                        # 0: no commit ever added or removed it
  grep -rIlF -- "$s" . --exclude-dir=node_modules --exclude-dir=.git --exclude='.env*' | wc -l   # 0 in the working tree
  unset s
  ```
  Repeat with `TOKEN_ENC_KEY`, `SESSION_SECRET` and `RESEND_API_KEY`. CI's gitleaks run over the full history passed too.
- [x] **D2. Client ID.** `qvc0k6j8tQgExL5nsnXdaA5SErKVZNIFarGCOQHV9JK`. Check it's character-for-character the one in Buffer → Settings → API → App Clients, and the `BUFFER_CLIENT_ID` in `.env.production`. That page also shows the secret: don't screenshot it or copy it anywhere.
- [ ] **D3. The summary, about 300 words** (the contest's terms say "approximately 300"; the plan says ≤ 300). It covers what the terms ask for: the **problem**, the **intended audience**, the **Buffer API surface used**, and **next steps**. The plan's skeleton (spec §17) is:
  - *Origin:* Joe Birch's Pokémon-cards post ("some cards sell before their scheduled posts run"), and QAJobs' 42% of clicks on closed jobs.
  - *Problem and audience:* small shops, recruiters, event organisers and creators whose posts point at things that change before they publish.
  - *What it does:* check, hold, restore, explain. Deterministic rules, evidence for every call, no AI.
  - *Buffer API:* filtered `posts` reads; `editPost` for draft holds, `dueAt` restores and tags, always resending the just-read text; `createTag`; `createPost` and `deletePost` for the sample; aliased batches of up to 30; a request budget shared across every user; OAuth with single-use refresh tokens, encrypted at rest.
  - *Next:* commerce webhooks, user rules, campaign date slips, Slack, teams.
  Count it: paste it into a file and run `wc -w summary.txt`. Read it once aloud. It must not contain the secret, any token or your personal email.
- [ ] **D4. Video check, logged out** (once processing has finished): open the YouTube link in a private window. It plays at 1080p or 4K with sound, the captions work, the length is under 2:00 (1:46), and it's **Public**.
  - Know this before you submit: the terms ask the video to show "the Project working end to end against the live Buffer API". Your video's Buffer consent, Drafts, queue, email and Slack frames are real production captures. The Lastcall screens come from the real app on a mock Buffer (see the honest notes in the upload checklist). That's a judgement you've already made. Just don't describe the whole video as a single live recording anywhere in the form.
- [ ] **D5. Team details:** a solo entry, so you're the **team captain** and the only member. Use the email of the **verified Buffer account you registered for Buffer Commit with**. A registration that can't be matched to a Buffer account can be ruled invalid.
- [ ] **D6. Gather everything in one note**, ready to paste:
  | Field | Value |
  |---|---|
  | App URL | `https://lastcall.subash-pandey.com` |
  | Demo video | the public YouTube link |
  | Summary | from D3 |
  | Buffer app client ID | `qvc0k6j8tQgExL5nsnXdaA5SErKVZNIFarGCOQHV9JK` |
  | Team | you, as captain, with your Buffer account email |
  | Build-in-public links | none (the repo is private by decision) |

## E. Submit (08:30, 20 min)

- [x] **E1.** One last time, in a private window: `/health` is ok, the landing page loads, and the shop's tee page loads.
- [x] **E2.** Go to `https://buffer.com/api/commit/submit`, signed in with your Buffer Commit account. Fill in each field from D6. If the form asks for something not listed here (a repo link, screenshots, categories), it's fine to leave optional fields empty. Don't invent anything.
- [x] **E3.** Before you press submit: open every link from the form in a private window. Check the client ID again. Check the summary pasted in full (some forms cut long text silently).
- [x] **E4.** Take a screenshot of the filled form. Submit. Screenshot the confirmation page and keep the confirmation email.
- [x] **E5.** Record it: in [phase 6](../phases/phase-6-freeze-and-ship.md), tick P6-03 to P6-05 and P6-08 with the time and the video link. Update the CLAUDE.md phase line to "Submitted 2026-11-13 hh:mm PT; judging operations". Commit as `docs: submission record` on a branch with a PR (no code changes).

## F. Judging operations (Nov 13 to Dec 31)

The app must stay public and working until the end of judging. Winners are announced Dec 7; plan for the whole of December.

- [x] **F1. Uptime monitor** (UptimeRobot or Better Stack, free): `https://lastcall.subash-pandey.com/health` and `https://lastcall-shop.subash-pandey.com/products/lastcall-tee`, every 5 minutes, alerting your phone.
- [x] **F2. Paid through Dec 31:** Hetzner's billing shows a valid card or enough credit, and **automatic backups** are on for the server. The `subash-pandey.com` domain renewal date is after Dec 31 (Vercel → Domains).
- [x] **F3. Ask Buffer about the rate pool before judging starts on Nov 16** (Discord `#buffer-commit-support`): can the app client's limits be reset, or judges' usage excluded, during judging? (Q7, L13.)
- [x] **F4. Don't change secrets.** Rotating `TOKEN_ENC_KEY` signs every judge out. Rotating the client secret breaks sign-in until `.env` is updated. Don't remove the production redirect URI in Buffer.
- [x] **F5. Daily, two minutes:** `/operator` (request budget, refresh counts, errors panel) and `docker compose logs --since 24h app | grep -iE "error|failed" | tail`.
- [x] **F6. Deploy only to fix an outage.** Snapshot first, a PR with CI green, then a new tag (`v1.0.1`).
- [x] **F7. Dates to watch:** judging starts Nov 16. Buffer's legacy REST brownout is Dec 9 (Lastcall is GraphQL-only, but watch the logs that day). Buffer's tags are experimental: if they change, the tagless fallback takes over.
