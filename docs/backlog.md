# Backlog

Everything left open from phases 0–4, in one list, with where each item came from. The source row (decision log, open questions, gate report) stays the authority. Tick an item here and in its source when it's done. Last gathered 2026-11-05; §1c added 2026-11-09.

## 1. Close G4 (needs you, before Nov 7)

| # | Item | Cost | Source |
|---|---|---|---|
| 1.1 | Check out `main` (phase 4 is merged there), then deploy: `bash scripts/deploy.sh root@91.99.103.47` (applies migration 013). The script ships whatever is checked out | 0 req | Plan task 13 |
| 1.2 | P4-04: sign out and in on your own account (~50 posts); time approve → summary sentence (≤ 60 s) | ~2 req | Plan task 13 |
| 1.3 | P4-08: time `/?live=1` from cache (≤ 2 s), from the browser's network tab | 0 req | Plan task 13 |
| 1.4 | P4-06: one hand-made post plus 2 samples on the throwaway channel → "Delete sample posts"; the samples go, the hand-made post stays | ~3 req | Plan task 13 |
| 1.5 | P4-01/P4-02: toggle every demo item from a phone; the 11th toggle in a minute is refused; sample on the tee: sold out → Held ≤ 10 s (screen-record it) | ~2–4 req | Plan task 13 |
| 1.6 | Uptime monitor on `/health` and the shop's tee page; Hetzner backups on; confirm README → Production checks | 0 req | Plan task 12 |
| 1.7 | Check the newest nightly harness report is 100% Stale precision, or the judge's sample goes Stale but not Held | 0 req | Decision log 4.24 |
| 1.8 | Judge rehearsal 1 on the second Buffer account: time it, read the ledger against Buffer's counter (8 expected), record the screen, and check that the held, restored and reconnect emails arrive in Gmail and Outlook (L16) | 8 req | Plan task 14, P4-03 |
| 1.9 | Re-run the G4 audit with the evidence above, save it to `docs/gates/G4.md`, update the CLAUDE.md phase line | 0 req | Plan task 15 |

## 1b. Phase 5 (needs you)

| # | Item | Cost | Source |
|---|---|---|---|
| 1b.1 | **Screen reader spot check (P5-10, mandatory).** VoiceOver, NVDA or Narrator through the timeline, a hold and the evidence drawer. Also open one real email, and the app on a real phone | Yours | [Design notes](design/README.md) |
| 1b.0 | **G5 failed on 2026-11-07.** Everything in this section feeds its re-audit: see [G5](gates/G5.md) | | [G5](gates/G5.md) |
| 1b.2 | After G4 passes, deploy `phase-5-final` (applies migrations 014 and 015). Not before: the G4 checks must run on the phase 4 build | 0 req | Plan |
| 1b.3 | P5-03 real run: freeze and unfreeze 35 posts on the throwaway channel | About 45 req with setup and clean-up: ask first, and split across two 15-minute windows if the budget is tight | P5-03 |
| 1b.4 | **First sync after deploy:** it adds `assets { source }` to the sync query. The field was read in runs 3–5, but this exact query hasn't run on the real API. Check the first sync succeeds | 1 req | Decision log 5.11 |
| 1b.5 | P5-05: compare the coverage report with the harness on your own account | 0 req | P5-05 |
| 1b.5a | P5-08: sign in as operator (`OPERATOR_BUFFER_ACCOUNT_ID` must be set on the server), and confirm the second Buffer account gets a 404 | 0 req | [G5](gates/G5.md) |
| 1b.6 | P5-02: a local WooCommerce out-of-stock product → Stale, and a fifth public store | 0 Buffer req | P5-02 |

## 1c. QA lockdown, 2026-11-09 (needs you)

| # | Item | Cost | Source |
|---|---|---|---|
| 1c.1 | Push `phase-5-lock` and watch CI's first run (gitleaks runs only there); then protect `main` (require the CI checks) | 0 req | [QA report](qa/2026-11-09-lockdown.md) |
| 1c.2 | After G4: deploy, then `docker compose logs caddy` (the Caddyfile couldn't be validated locally) and `curl -I` for the new headers and `content-encoding` | 0 req | QA report §4 |
| 1c.3 | A cold judge-path run on prod by someone who has never seen Lastcall: time it, both themes, a phone, and read the ledger count (≤ 10) | ~8 req | QA report §7 |
| 1c.4 | Read-only look at production logs and the database for errors since Nov 7 (blocked for the agent) | 0 req | QA report §7 |
| 1c.5 | The easter egg's "Say hello" link is `https://github.com/notsubash`: swap in a portfolio or LinkedIn if you prefer (`BUILDER_URL` in `src/demo/shop.tsx`) | 0 req | Decision 5.107 |
| 1c.6 | Run `npx tsx harness/claims.ts` again on submission day | 0 req | Decision 5.104 |
| 1c.7 | Make `contact@lastcall.subash-pandey.com` receive mail: ImprovMX alias to Gmail, two MX records and ImprovMX's SPF TXT on `lastcall` in Vercel DNS; send a test | 0 req | Decision 5.137 |
| 1c.8 | After deploying the CSP: `docker compose logs caddy` (the `?Content-Security-Policy` line), then `curl -sI https://<APP_HOST>/` shows the app's full policy, not just `frame-ancestors`; click through the Timeline once with the browser console open | 0 req | Decision 5.142 |

## 1d. Submission day, 2026-11-13 (needs you)

| # | Item | Cost | Source |
|---|---|---|---|
| 1d.1 | **Production is behind `main`**: the live Privacy page still offers "Download my data" (removed in PR #11). Merge `qa-submission`, check out `main`, then `bash scripts/deploy.sh root@<server-ip>` | 0 req | Decision log 5.146–5.151 |
| 1d.2 | After the deploy: `curl -sI https://lastcall.subash-pandey.com/` shows the CSP; the privacy page no longer says "Download my data"; one sign-in on a phone, Hold and Restore a sample, and the toast shows at the bottom | ~8 req | QA 2026-11-13 |
| 1d.3 | Accepted: the app container runs as root. Switching to `USER node` needs the data volume's owner changed on the server first; not worth the risk on submission day | 0 req | Security audit 2026-11-13 |

## 2. Questions for Buffer and experiments

| # | Item | Why it matters | Source |
|---|---|---|---|
| 2.1 | **Q7:** can judges' usage be excluded from the shared limit? Ask at office hours (Tue Nov 3 or Thu Nov 5) | L13: judges share one rate pool | open-questions |
| 2.2 | Q1 refresh-token grace window; Q2 exact token lifetime | Token safety defaults are conservative until answered | open-questions |
| 2.3 | Q4 queue-slot posts after a restore; Q12 approval channels and `needsApproval` | Restore on queue-slot and approval channels | open-questions |
| 2.4 | Q6 will tags change during judging? Q8 does attaching a tag need admin? | Tagless fallback exists; agency users | open-questions |
| 2.5 | E1 Bluesky link card survives hold and restore (~6 req); E2 queue-slot test (~8 req); E4 page size (2 req); E5 channels aliased with posts (1 req) | Confirms invariant 3 and sync cost on the real API | open-questions |
| 2.6 | E6 YouTube oEmbed for a private and a deleted video (0 Buffer req) | Decision 2.1 is a guess until it runs | open-questions, decision log 2.1 |
| 2.7 | E7 probe from Hetzner, browser UA vs Lastcall UA (0 Buffer req) | Coverage numbers for the about page | open-questions |

## 3. Deferred code and content, by when to do it

### Phase 5 (Final, freeze Nov 11)

| # | Item | Source |
|---|---|---|
| 3.1 | (done: errors panel) Unknown tag, post and delete writes only warn on the server log; a lost tag-creation answer can create a duplicate tag (show it on the operator page) | Decision log 3.28 |
| 3.2 | (mostly done: decision log 5.17) The shared link table keeps the first poster's URL (tracking parameters included) after that user deletes their data | Decision log 3.30 |
| 3.3 | (done) A held post whose only link is ignored never auto-restores, and nothing says so | Decision log 3.31 |
| 3.4 | (accepted: decision log 5.18) The email's link line shows the normalised URL, not the one the user wrote | Decision log 3.33 |
| 3.5 | (partly done: decision log 5.20) Small duplications (`hostOf`, the refresh-alert constant); the harness gate reads its folder every tick | Decision log 3.34 |
| 3.6 | (done) "Delete my data" restores held samples before deleting them (2 wasted requests) | Decision log 4.27 |
| 3.7 | `/try` loads the whole timeline to decide whether the demo shop is down | Decision log 4.25 |
| 3.8 | (done, except microdata: decision log 5.21) ATS API checkers (Greenhouse, Lever, Ashby) and the Woo checker, which may need microdata in tier 2 | Decision log 2.3, 2.4; P5-01, P5-02 |
| 3.9 | Harness own items (Eventbrite, YouTube, Gumroad) and a few non-Shopify JSON-LD stores: `harness/own-items.json` is still `[]` | Decision log 2.8, G2 report |
| 3.10 | Demo shop images | Decision log 2.6 (deferred to phase 4, not done) |

### Only if it happens

| # | Item | Source |
|---|---|---|
| 3.11 | A post skipped as "changed in Buffer" isn't auto-held again until a restart | Decision log 3.32 |
| 3.12 | A lost create answer whose recovery read also fails leaves the sample untracked | Decision log 4.23 |
| 3.13 | Deleting samples and making new ones resets the day's sample email quota | Decision log 4.26 |
| 3.14 | The judge path can reach 9–11 requests with app-open syncs or a leftover `held:` tag: check the ledger in rehearsal 1 | Decision log 4.28 |

### Accepted shortcuts (no action unless the shape changes)

| # | Item | Source |
|---|---|---|
| 3.15 | The toggle rate limiter is in memory: fine with one app container | Decision log 4.7 |
| 3.16 | Live updates are a small script with a meta refresh fallback, not SSE (supersedes deferred 1.7) | Decision log 4.2 |
| 3.17 | knip reports the 4 standalone scripts as unused files | Phase 4 bloat review |
| 3.18 | Fetcher DNS rebinding window and missing NAT64 / 6to4 ranges in the private-address check | Decision log 5.64 |
| 3.19 | Quick Swap route tests: 403 without CSRF, `swap_wait` within 30 s, an unconfirmed swap reconciled to restored, a swap under 10 minutes going to the next slot | Safety re-review, 2026-11-08 |
