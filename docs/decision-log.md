# Decision log

Every decision taken while building Lastcall, phase by phase, in one place, so any of them can be revisited and changed later. Each row says what was decided, why, and what would make it worth changing. The detail lives in the linked source.

**How this file relates to the others**
- [ADRs](decisions/) are the binding, hard-to-reverse decisions. Here each ADR gets one row that points to it.
- [open-questions.md](open-questions.md) holds the `D#` decisions and the questions still waiting on Buffer (`Q#`).
- Each phase's implementation plan has a "Decisions taken at phase start" table. The rows below summarise it.
- Rulings made while implementing (choices the plan left open, or plan defects) are recorded here at phase close. They aren't kept anywhere else.

**Keeping it current.** At phase start, add the phase's decisions here. At phase close, before the gate, add the implementation rulings and any review fixes that changed behaviour. To change a decision: edit its row (date the change), update the spec or ADR it came from, and if it's binding, write a superseding ADR.

**Status values:** `Active` (in force) · `Superseded` (replaced; the row says by what) · `Revisit` (in force, but flagged to reconsider).

---

## Binding decisions (ADRs)

| ADR | Decision | Why | Revisit if | Status |
|---|---|---|---|---|
| [0001](decisions/0001-hold-is-draft.md) | A hold makes the post a Buffer draft; every edit resends the just-read text and never sends assets or metadata | Day-1 runs 1–5: drafts work, edits without text fail, images survive text-only edits | Buffer changes `editPost` validation, or drafts start losing content | Active |
| [0002](decisions/0002-stack-and-hosting.md) | Node 22 + Hono (JSX, htmx, SSE) + SQLite + Vitest + Resend on one Hetzner server (Docker Compose) | Cheapest single box; one process makes token ownership simple. Railway paused signups and Fly declined the card (2026-10-30) | More than one app instance is needed | Active (amended Oct 30) |
| [0003](decisions/0003-token-ownership.md) | One token owner per grant: single-flight plus a DB lease, versioned commit before use, never resend after a lost answer | Buffer refresh tokens are single-use; reuse revokes the grant | Buffer documents a reuse grace window (Q1) | Active |
| [0004](decisions/0004-deterministic-tiered-verdicts.md) | Verdicts are deterministic tiered rules (§8), no AI or scoring; walled hosts are Can't check | False Stale is the worst failure (L2); every verdict must be explainable | — | Active (amended Oct 28, 30, 31) |
| [0005](decisions/0005-buffer-access-discipline.md) | Every Buffer request goes through one gateway: ledger, guards, 429 policy, aliases ≤ 30, WAL for writes | The rate limit is shared by every user and judge | — | Active |
| [0006](decisions/0006-restore-strength-matches-hold.md) | Restore needs Fresh from a tier at least as strong as the one that caused the hold | A page-gone hold could otherwise never restore; a sold-out hold must not restore on "page loads" | — | Active |
| [0007](decisions/0007-sync-cadence.md) | Scheduled sync every 3 hours (6 under budget pressure); an app open resets the timer | Hourly couldn't meet 12 requests per user per day | The rate pool grows, or users need fresher queues | Active |

---

## Phase 0: prove the risky bits (Oct 28–29)

| # | Decision | Why | Revisit if | Source |
|---|---|---|---|---|
| 0.1 | Build order is a tracer bullet: one real post through sync → check → verdict → hold → restore before widening | Proves the whole chain early | — | [roadmap](roadmap.md), D13 |
| 0.2 | Lean gates: auditor at G2, G4, G5, G6; self-check at G0, G1, G3 | Time | — | [roadmap](roadmap.md), D14 |
| 0.3 | Platform coverage: each platform gets its strongest legitimate signal; only hosts with none are walled (Can't check) | Coverage without evading blocks | A walled host offers a legitimate API | D2, [link-coverage](research/link-coverage.md) |
| 0.4 | Judge path: the sample post gets a pre-ticked auto-hold rule scoped to the demo shop host; judges use "Restore now" | Judges see Held in seconds without waiting for §8.4 | — | D3, D11 |
| 0.5 | Checker User-Agent always names Lastcall; never spoofed | Polite fetching (non-negotiable 9) | — | D4 |
| 0.6 | Name Lastcall on two subdomains of `subash-pandey.com`; email through Resend on the app host | No purchase | — | D5, D6 |
| 0.7 | Repo private; no build in public | Not a target award | — | D7 |
| 0.8 | Token owner core in phase 1, fault injection in phase 3 | Order of risk | — | D9 |
| 0.9 | Demo shop grows by phase: one product (1), all static states (2), public toggles (4) | Only what each phase needs | — | D10 |

## Phase 1: one post end to end (Oct 30)

| # | Decision | Why | Revisit if | Source |
|---|---|---|---|---|
| 1.1 | Shop host `lastcall-shop.subash-pandey.com` | — | — | [phase 1 plan](implementation/2026-10-30-phase-1-tracer.md) |
| 1.2 | Amazon is walled (its terms bar robots) | Terms | An ADR moves it to a 404-only check | D2 |
| 1.3 | Sync every 3 hours, not hourly | Budget | See ADR-0007 | ADR-0007, D16 |
| 1.4 | The tracer post is dated about 3 weeks ahead (inside the 30-day sync window), on the throwaway channel | Sync only reads 30 days ahead | Phase 4 sample posts are +6 months: sync must find them another way | D17 |
| 1.5 | `RateLimit` headers report the app client's shared pool (observed) | Governor accuracy | Buffer changes the header | Q11 |
| 1.6 | The gateway is keyed by grant; everything above it by user | Sign-in has no user yet | — | phase 1 plan |
| 1.7 | Deferred: SSE live badges (to phase 4) | No phase 1 criterion | — | phase 1 plan |

## Phase 2: know the truth (Oct 30)

| # | Decision | Why | Revisit if | Source |
|---|---|---|---|---|
| 2.1 | YouTube oEmbed 401/403 → "private or embedding disabled" (`none`), 400/404 → gone | Until E6 runs on a real private video | E6 shows 401/403 means removed | [phase 2 plan](implementation/2026-10-30-phase-2-truth.md), E6 |
| 2.2 | Rules 3–5: tier 2 must agree with itself; a mixed tier 2 is Can't check, never Stale | The literal order made rule 5 unreachable | — | ADR-0004 amendment |
| 2.3 | No microdata in tier 2 (JSON-LD only) | Spec §7 | The Woo checker (phase 5) needs it | phase 2 plan |
| 2.4 | ATS links (Greenhouse, Lever, Ashby) use the page chain until their API checkers (phase 5) | Scope | — | phase 2 plan |
| 2.5 | The nightly harness runs from a host crontab, not in-process | Simplest | — | D12, README |
| 2.6 | Demo shop images deferred to phase 4 | No phase 2 criterion | — | phase 2 plan |
| 2.7 | "Moved" means a product or job URL landing on a non-item page or a soft-404 flag; sign-in redirects are `none` | Removes false-Stale paths | — | ADR-0004 amendment |
| 2.8 | Own harness items (Eventbrite, YouTube, Gumroad) postponed by the user | Time | Before the G4 audit, to cover non-Shopify tier 2 | G2 report |

## Phase 3: act safely at scale (Oct 31)

### At phase start

| # | Decision | Why | Revisit if | Source |
|---|---|---|---|---|
| 3.1 | **The first Stale on the latest check acts, whenever the post is due** (user). The "within 20 minutes" clause in §8.3 is emphasis; tier 3 still needs its 10-minute confirmation | D3's judge path must show Held within seconds; the 100% harness gate guards against a false hold | False holds appear in real use: require two Stale checks for posts due later than 20 minutes | spec §8.3, ADR-0004 amendment |
| 3.2 | Tag names are exactly the spec's six; "event sold out" uses `held: sold out`, "page moved" uses `held: page gone`. The hold row keeps the true reason | Spec FR-F2 | Users want the finer reason in Buffer | [phase 3 plan](implementation/2026-10-31-phase-3-act-safely.md) |
| 3.3 | Time zones through `Intl`, no date library. A wall time that occurs twice → the earlier instant; one that doesn't exist → skipped; an unknown zone → can't restore | No dependency; never guess a time | — | phase 3 plan |
| 3.4 | Emails only for automatic actions and system events (stale found, auto-held, auto-restored, can't restore, reconnect, heads-up). A manual action shows its result on the page | Avoid emailing users about their own clicks | Users ask for confirmation emails | phase 3 plan |
| 3.5 | An automatic hold is tried once per Stale run; a failing automatic restore waits 6 hours between tries | Rate budget (each try costs 2–4 requests) | 6 hours proves too slow for real restocks | phase 3 plan, review fix |
| 3.6 | `RESEND_API_KEY` and `EMAIL_FROM` are both set or both unset; unset, emails stay queued | Local dev without email | — | phase 3 plan |
| 3.7 | "Delete my data" deletes every user row; ledger rows lose the user and grant but stay (the shared rate pool counts them). Deleted user IDs are retired, never reused | The governor must keep counting; a reused ID let an old cookie open a new account (review fix) | — | phase 3 plan, migration 012 |
| 3.8 | Q1 (refresh grace window) still open → never resend after a lost answer | Safety | Buffer answers Q1 | ADR-0003 |
| 3.9 | Q8 (tag needs admin?) → hold without a tag and explain it | Agency users | Buffer answers Q8 | phase 3 plan |
| 3.10 | Q12 (approval channels) → a restore Buffer refuses is reported "can't restore"; the post stays held | Never publish, never guess | Buffer answers Q12 | phase 3 plan |
| 3.11 | The tick reconciler (every 30 s) replaces a per-sync reconcile run | It already runs more often | — | phase 3 plan |
| 3.12 | Phase 1 holds with no causing tier are treated as tier 1 (strictest restore rule) | Never restore early | — | phase 3 plan |

### While implementing (rulings)

| # | Decision | Why | Revisit if | Source |
|---|---|---|---|---|
| 3.13 | A failed alias is re-read and retried once. A refusal of the whole request (429, guard, lost grant) is reported at once, with no retry | §11 partial-failure rule; never ignore `Retry-After` (review fix) | — | `holdEngine.ts` |
| 3.14 | A second refusal on restore is "can't restore" with Buffer's message | Q12 | — | `holdEngine.ts` |
| 3.15 | Slots handed out within one restore call are tracked per channel, and a slot restore updates the cached due time | Two holds must never share a slot | — | `holdEngine.ts` |
| 3.16 | The reconciler checks a restore against the time it meant to set (the slot, not always the original) | Slot restores | — | `holds.ts` |
| 3.17 | The reconciler emails every settled hold or restore, manual ones included | A lost answer left the user with "will check again" | Users find the extra email noisy | `holdEngine.ts` |
| 3.18 | Notification rows queued before emails existed are marked sent on upgrade (migration 009) | Don't email stale history on the first deploy | — | migration 009 |
| 3.19 | Notification dedupe keys include the user where IDs could repeat across users | Keys are unique across the table | — | `autoActions.ts` |
| 3.20 | Rule scope hosts are compared without a port | `SHOP_HOST` is a bare host | A scoped host on a non-default port | `core/policy/rules.ts` |
| 3.21 | Every Buffer write gets a WAL row, including a delete the guard refuses (settled as "refused") | Non-negotiable 5: log every attempt | — | `client.ts` |
| 3.22 | The operator demo toggle acts on products only | It could set a job to "sold out" | Phase 4 public toggles replace it | `operator.tsx` |
| 3.23 | The real end-to-end script acts only on its own posts, scopes its hold rules to the shop host, cleans up every row it made, and refuses to run while a local server holds the port | It must never touch real posts or race the server (review fix) | — | `scripts/e2e-real.ts` |
| 3.24 | Created test posts are recorded as samples one by one, before a later bad answer can throw | Otherwise Lastcall couldn't delete them | — | `client.ts` |
| 3.25 | An automatic hold that throws still emails every post: held if its hold row says so, stale otherwise | A thrown error lost the email (review fix) | — | `autoActions.ts` |
| 3.26 | One email that can't be rendered counts as a failed attempt, not a stuck outbox | Review fix | — | `outbox.ts` |
| 3.27 | When creating a `held:` tag fails, Lastcall looks the tag up by name (`tagsV2`, first 100) and uses it; only if it isn't there does the hold go tagless. Costs one extra read, only on that failure | The real end-to-end run found `held: sold out` already in the organization (left from an earlier run), so the hold went tagless. Same for a re-signup after "delete my data" | The organization has more than 100 tags | `holdEngine.ts`, `client.ts` |

### Deferred (known, accepted for now)

| # | Item | Revisit when |
|---|---|---|
| 3.28 | Unknown tag, post and delete writes only warn on the server log; a lost tag-creation answer can create a duplicate tag | Operator page work (phase 5) |
| 3.29 | During delete-my-data, an automatic hold between the restore and the delete isn't listed | Before the judge rehearsal |
| 3.30 | The shared link table keeps the first poster's URL (tracking parameters included) after that user deletes their data | Privacy pass (phase 5) |
| 3.31 | A held post whose only link is ignored never auto-restores, and nothing says so | Design pass (phase 5) |
| 3.32 | A post skipped as "changed in Buffer" isn't auto-held again until a restart | If real users hit it |
| 3.33 | The email's link line shows the normalised URL, not the one the user wrote | Design pass (phase 5) |
| 3.34 | Small duplications (`hostOf` four times, the refresh-alert constant twice); the harness gate reads its folder every tick | Phase 5 cleanup |

---

## Phase 4: judge-ready (Oct 31)

### At phase start

| # | Decision | Why | Revisit if | Source |
|---|---|---|---|---|
| 4.1 | Sample posts stay cached because each per-org sync document aliases `post(input:{id})` for the user's tracked samples (user) | They're dated +6 months, outside the 30-day sync window; this costs 0 extra requests and sees edits and deletes in Buffer | — | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.2 | Live updates read `/?live=1`, which renders from the cache and never syncs (user). No htmx or SSE yet. **Changed 2026-11-07 (5.32):** the meta refresh is now only the no-script fallback | P4-02's 10 seconds without JS or a new dependency; reloads cost 0 requests | Design pass wants smoother updates | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.3 | Four demo items get public toggles: tee, gig, job, and a new deletable cap (user) | W4.1's states; the cap's 404 stays tier 3, so it takes 10 minutes to confirm | — | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md), migration 013 |
| 4.4 | The first-scan summary counts routes plus the checks so far, and shows pages not checked yet as "still being checked" (user) | 40 links on one domain take over 3 minutes at 1 request per 5 s; P4-04 asks for 60 s | — | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.5 | At most 3 live sample posts per user, dated now + 183 days | Abuse and budget | Judges ask for more | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.6 | The sample's held tag is aliased into the create only when it isn't cached; if creating it fails, one `findTag` follows (9 requests on that path) | Judge path ≤ 10 | — | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.7 | Toggles: 10 per minute per IP (the last `X-Forwarded-For` entry, written by Caddy), in memory; reset to defaults hourly in housekeeping | L18 | A second container | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.8 | A toggle writes only `demo_items`; its immediate check goes through `checkLink` and `runAutoActions`, and the fetcher's cache is off for `SHOP_HOST` only | FR-I4 without a second action path | — | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.9 | "Delete sample posts" is one aliased request; a live hold on a deleted sample is closed with "sample post deleted"; the scoped shop rules stay | P4-06 | — | [phase 4 plan](implementation/2026-10-31-phase-4-judge-ready.md) |
| 4.10 | Shared demo state between judges is accepted; the hourly reset bounds it | Spec W4.1 | Judges collide in practice | phase 4 spec |
| 4.11 | Q7 (judges and the shared limit) still open; the judge path's 8 requests are the mitigation | L13 | Buffer answers Q7 | open-questions |

### While implementing (rulings and review fixes)

| # | Decision | Why | Revisit if | Source |
|---|---|---|---|---|
| 4.12 | A toggle makes the item's links due at once, then `checkLinksNow(matchKeys)` checks them (the plan named it `checkDemoItem(path)`) | A failed immediate check still leaves the next tick to see the change | — | `checkJob.ts`, `app.tsx` |
| 4.13 | The operator's demo toggle is removed: public toggles replace it (3.22) | One way to change demo state | — | `operator.tsx` |
| 4.14 | The first-scan summary is a pure function over timeline rows (`scanSummary` in `timeline.tsx`), not a SQL query in `queue.ts` | The rows already carry each link's evidence | 50+ posts load slowly | `timeline.tsx` |
| 4.15 | **Automatic actions on sample posts are capped:** at most 6 emails about a user's samples in 24 hours (each automatic hold and restore sends one), so at most 3 hold-and-restore cycles, 12 action requests per user per day, on top of the scheduled syncs (about 8 more; accepted 2026-11-02, safety re-review). Manual actions and real posts are never capped | Review fix (safety, code review): anyone can toggle the shop, and each cycle cost 4 requests per judge, unbounded | Judges need more cycles in a day | `autoActions.ts` |
| 4.16 | Toggles of an item that already has a check queued merge into it | Review fix: unbounded queue and the per-user check cap | — | `app.tsx` |
| 4.17 | `createSample` and `syncUser` run under the per-user lock | Review fix: a double submit passed the 3-sample limit; a sync in flight could drop a just-created sample or bring back a just-deleted one | Syncs become slow enough to delay holds | `samples.ts`, `sync.ts` |
| 4.18 | The gateway's `tolerate` option nulls an error scoped to a named alias; the sample's `t0` uses it, so a tag error never hides the created post. A lost create answer gets one recovery read (the sync document within a minute of that `dueAt`, matched on the channel and the sample's opening words, since Buffer may drop seconds or shorten the link; the sample's `dueAt` is a whole minute) that records the post as a sample and settles its WAL row (safety re-review, 2026-11-02) | Review fix: an orphaned sample would publish to the judge's channel 6 months later | — | `gateway.ts`, `samples.ts` |
| 4.19 | "Delete my data" deletes sample posts in Buffer first (1 request) and names any left | Review fix: nothing could delete them afterwards | — | `app.tsx`, `pages.tsx` |
| 4.20 | A delete answered not-found (alias error or `NotFoundError`) counts as deleted | Review fix: one sample deleted by hand blocked "Delete sample posts" | — | `client.ts` |
| 4.21 | Live refresh: while a sample is live, or for 10 minutes after a sync while a checkable link has no check yet. The skeleton shows only while a sync is actually running | Review fix: an unroutable link or a paused budget looped the page forever | — | `timeline.tsx` |
| 4.22 | Deferred 3.29 fixed: held posts are listed again inside the lock that deletes the data | A hold landing after the restore went unlisted | — | `app.tsx` |

### Deferred (known, accepted for now)

| # | Item | Revisit when |
|---|---|---|
| 4.23 | A lost create answer whose recovery read also fails leaves the post untracked (the WAL row reconciles as unknown) | If it happens in the rehearsal |
| 4.24 | A nightly harness report below 100% Stale precision closes the auto-hold gate, so the judge's sample goes Stale but not Held | Before judging: check the newest report (README production checks) |
| 4.25 | `/try` loads the whole timeline to decide whether the demo shop is down | Design pass (phase 5) |
| 4.26 | The sample email quota counts through `sample_posts`, so deleting samples and making new ones resets it for the day (the user's own 2+ manual requests each time) | If the ledger shows it |
| 4.27 | "Delete my data" with "restore first" restores held samples (2 requests), then deletes them; it could skip them | Phase 5 cleanup |
| 4.28 | The judge path is 8 requests with a frozen clock; app-open syncs after 5 minutes, or a `held:` tag left in Buffer by an earlier account (`findTag`), can take it to 9–11 | Read the ledger in rehearsal 1 |

---

## Phase 5: final (Nov 5)

### At phase start

| # | Decision | Why | Revisit when | Source |
|---|---|---|---|---|
| 5.1 | Start phase 5 development before G4 passes; nothing from this branch deploys until it does | The user's call. G4 has no code left, only live checks, and those must run on the phase 4 build | G4 passes | [Plan](implementation/2026-11-05-phase-5-final.md) |
| 5.2 | Design favours the real user over the judge; the logo mark stays, colours and type are open | The user, 2026-11-05 | Never | `PRODUCT.md` |
| 5.3 | Design decisions wait for Mobbin, which needs a paid plan. **Changed 2026-11-07 (5.31):** the user asked for the design work without it | The user ruled out generic design, so nothing stands in for the research | The plan is bought, or the user chooses another source | Plan |
| 5.4 | A job missing from an ATS list reads as closed only if its own page is gone or moved, and that is a tier-3 sighting rule 6 must confirm (changed 2026-11-05 after the safety review: it was tier 1) | Unlisted jobs stay reachable by link, so absence proves nothing, and one transient 404 must not hold a post. Closed jobs now take 10 minutes to go Stale | Never | W5.3 |
| 5.5 | `?gh_jid=` on a company's own domain stays on the page chain | The URL doesn't name the board token | If a board can be found without guessing | Plan |
| 5.6 | Boards over the 2 MB cap fall through to the page chain | Non-negotiable 9. Notion's Ashby board is 2.7 MB | Never | Plan |
| 5.7 | Woo: `is_in_stock: false` is sold out; in stock but not purchasable is `none` | The first was checked against a real page; the second can mean a catalogue-only item | If the harness shows missed sold-outs | Plan |
| 5.8 | Freeze progress lives in memory; a freeze sends no email | One container. Manual holds send no email either | A second container | Plan |

### While implementing (rulings and review fixes)

| # | Ruling | Why | Revisit when | Source |
|---|---|---|---|---|
| 5.9 | A refusal of a whole request (429, lost grant) stops a freeze or unfreeze run | A 429 on an edit doesn't throw, so the run carried on and ignored Retry-After. A test caught it. Outcomes now carry `final` | Never | `freeze.ts` |
| 5.10 | A restore treats held posts' original times as occupied | `occupiedTimes` only counts scheduled posts, so a past-time post could take a slot another held post comes back to, and both would publish together | Never | `holdEngine.ts` |
| 5.11 | The fetcher gained `peek` (headers only) for media | A real image can pass the 2 MB cap, which would read as `oversized` and say nothing | Never | `fetcher.ts` |
| 5.12 | A media finding names no URL in emails, logs or the activity log | The URL can be a signed one | Never | `mediaJob.ts` |
| 5.13 | A digest goes out only between 08:00 and 08:59 local | A later send would make a change at 10:00 the day's digest and hold back everything after it. If the app is down for that hour, the digest waits a day | If a digest is missed in practice | `outbox.ts` |
| 5.14 | The digest choice has its own route | The rules form answers 409 while the accuracy gate is closed, and an email preference doesn't depend on it | Never | `app.tsx` |
| 5.15 | In digest mode only reconnect is immediate; heads-up emails wait too | The spec names reconnect alone. A heads-up is about a post due within 2 hours, so a digest can deliver it late | Before judging, if the user prefers heads-ups immediate | W5.8 |
| 5.16 | Settings keep all 7 reasons, not the 5 W5.2 lists | `event sold out` and `page moved` are real reasons with their own rules since phase 3 | Never | `settings.tsx` |
| 5.17 | Deleting a user rewrites their current shared links' `display_url` to the match key | Mostly closes 3.2. The match key stays fetchable and has no tracking parameters. A URL they had already edited out of a post keeps its row as it was | If that gap matters | `accounts.ts` |
| 5.23 | Review fix: a freeze run can never reject, and deleting an account cancels and waits for the run | Nothing awaits a run, so a rejection (a user deleted mid-run) would end the process for every user | Never | Safety review |
| 5.24 | Review fix: a failed re-read stops the run too | A 429 on Unfreeze's re-read was swallowed, so each batch read into the 429 | Never | Safety review |
| 5.25 | Review fix: restores plan 2 minutes past the 10-minute rule | One post crossing the line between planning and sending failed its whole document at the guard. A post 10–12 minutes out now takes a slot | Never | Safety review |
| 5.26 | Review fix: `peek` keeps the block rules, and 429 or 5xx is no media finding | Blocks were emailed as media problems | Never | Safety review |
| 5.27 | Review fix: a mailer outage uses up no digest attempts, and one unbuildable row can't block the rest | 5 failures, about 2.5 minutes, lost every row for good | Never | Safety review |
| 5.28 | Review fix: the operator page shows fixed labels, never text Buffer wrote | That text could quote a post | Never | Safety review |
| 5.29 | Review fix: asset URLs leave the database when their post leaves the queue, and media checks run last in a tick | A signed URL shouldn't outlive its post, and a slow media host mustn't delay a pre-flight hold | Never | Safety review |
| 5.30 | Review fix: POST /freeze syncs first. **Changed 2026-11-07:** past the debounce, not debounced like an app open (5.30a) | A post added since the last sync would slip through a freeze. 1 request per organization | Never | Safety review |
| 5.30a | **Changes 5.30 (2026-11-07).** POST /freeze skips the debounce, because a debounced sync missed a post added in the last 5 minutes | Code review | Never | [ADR-0008](decisions/0008-freeze-covers-the-sync-window.md) |
| 5.31 | The design pass ran without Mobbin: every search still answers "requires a paid plan" (2026-11-07). Direction came from impeccable's seeded process, plus real looks at buffer.com and githubstatus.com. No Mobbin reference is claimed | The user asked for the design work anyway, and the G5 criteria need it | If a Mobbin plan appears, compare the timeline against real references | [design notes](design/README.md) |
| 5.32 | **Changes 4.2 (2026-11-07).** Live pages swap in changed rows with a small inline script. The meta refresh stays as the `<noscript>` fallback. Pages that aren't live still carry no script | axe rates a timed meta refresh critical, and P5-10 is mandatory. The harm is real too: a reload every 3 s dropped keyboard focus and shut the evidence drawer on the judge path. Moving the refresh to an HTTP header would pass the tool and keep the harm, so that was rejected | If the user prefers no script at all: drop the script and accept the P5-10 finding, or make watching opt-in | [design notes](design/README.md) |
| 5.33 | Review fix: Freeze holds posts edited since the last sync, and covers the 30-day sync window by name | FR-F6 only skips changed posts on Unfreeze. Skipping them on Freeze let an edited post publish during a freeze | Never | [ADR-0008](decisions/0008-freeze-covers-the-sync-window.md) |
| 5.34 | Review fix: a digest drops a Stale, heads-up or media row that no longer applies, and a held row for a finished hold offers no Restore | A digest goes out up to a day late, so it told users a fixed link was "no longer true" | Never | `outbox.ts` |
| 5.35 | Review fix: a freeze that stops partway logs its count | The run lives in memory, so after a restart nothing said it had stopped with posts still scheduled | Never | `freeze.ts` |
| 5.36 | Review fix: a peek reads an HTML answer, a media expiry needs a real signature, and a media email leaves out the link's reason and evidence | A 200 bot wall read as a broken image, against non-negotiable 9. `?expires=3600` read as an expired link. The link's evidence contradicted the media finding | Never | `fetcher.ts`, `media.ts`, `emails.tsx` |
| 5.37 | Review fix: the operator page lists writes the reconciler found failed | `reconciled: failed` matched neither filter, so the case the panel exists for never showed | Never | `operator.ts` |
| 5.38 | Not changed: Lever and Ashby boards over the 2 MB cap stay on the page chain | Already accepted at phase start. Those links still go Stale, as "page gone" rather than "job closed" | If a real user's board hits it | Plan, phase start |
| 5.39 | Review fix: the headline says "still true" only of posts read at tier 1 or 2. A Fresh post that only loaded reads "whose page loads" | A page can load while sold out, so "All 4 checked posts are still true" claimed what Lastcall never read | Never | `timeline.tsx`, safety review |
| 5.40 | Review fix: automatic restores wait until Unfreeze has been pressed, and the timeline says so. A frozen post Unfreeze couldn't restore stops counting, and a manual restore with no slot re-reads, so a post the user rescheduled is released | A post held for "sold out" could restock and publish during a freeze. Chosen without asking the user: it's the safe direction | If the user wants held posts to restore during a freeze | [ADR-0008](decisions/0008-freeze-covers-the-sync-window.md) |
| 5.41 | Review fix: the first-scan sentence counts a feed link as readable only until its check says otherwise, a 429 or 5xx keeps an earlier media finding, and the 500 page no longer says nothing changed | A non-Woo `/product/` URL has no feed. A busy server proves nothing. An edit can succeed before the error | Never | Safety review |
| 5.42 | §8.4 and ADR-0006 now say a job closed on a tier-3 sighting restores on page loads | The code followed the causing tier and the spec text hadn't caught up with decision 5.4 | Never | Safety review |
| 5.46 | Audit fix: the demo shop's stacked links are 44 px tall, and `/flaky`'s 503 is a real page | G5 found a serious target-size violation on a page the design audit hadn't covered. The audit now covers 44 states | Never | [G5](gates/G5.md) |
| 5.47 | **Design direction changed (2026-11-08).** Black and white with one pink accent, replacing the warm cream design. Dark is the default theme and light is one click away (a cookie, no script; no "system" option). Status colours are separate: yellow Stale, pink Held, green Fresh, grey Can't check | The user rejected the warm design as looking generated, and picked pink and a dark default | If judges or users find dark hard to read | `src/web/css/base.ts`, README → Design |
| 5.48 | Signed-in pages use a fixed left rail (a bottom tab bar on phones) instead of a top nav. The footer is one quiet line when signed in | The top nav moved on every page switch | Never | `src/web/pages.tsx` |
| 5.49 | Icons are Phosphor duotone, and channels show their real logos from Simple Icons, in one cached sprite. LinkedIn and Start Page get a letter tile, never an imitation | Hand-drawn shapes read as placeholders; logos are recognised before they're read | If Simple Icons drops a mark | `src/web/icons.tsx`, `src/web/brands.tsx` |
| 5.50 | The landing and Try demo is React and the Stageshow kit, compiled at build time to `src/web/static/` and committed. React and Vite are devDependencies only. It shows only screens and actions the app really has, plus a simplified Buffer queue so the move to drafts and back is visible | The user asked for the real kit and for a demo that doesn't mislead | If the asset gets too heavy for phones | `src/demo-stage/REHEARSAL.md` |
| 5.51 | Freeze moved into Settings (`/freeze` → 301 `/settings#freeze`), and freezing asks first in a native popover dialog. Unfreeze doesn't ask, because it only puts posts back | Freeze is a rare, heavy action | If someone unfreezes by mistake | `src/web/settings.tsx` |
| 5.52 | Coverage became Insights (`/coverage` → 301 `/insights`): 30 days of holds, 30 days ahead by day, channel and destination, and what Lastcall can read. Only numbers derivable from data already stored; no engagement numbers | The user found Coverage wordy and low value; Buffer's API gives no engagement data | If Buffer exposes analytics | `src/web/coverage.tsx`, `src/db/insights.ts` |
| 5.53 | The Timeline shows a List or a Calendar, one at a time. Evidence lives only in the list drawer; a calendar chip opens a short card that links there. "Open Buffer" goes to Buffer's app, not a post, because the API gives no post URL | Evidence appeared in three places | If Buffer documents a post URL | `src/web/timeline.tsx` |
| 5.54 | "Check links now": a user checks their own links at most every 5 minutes (in-memory cooldown). It is logged and counted against the daily cap for that user only, and its automatic actions touch only that user's posts. 0 Buffer requests for the check | Users asked not to wait 15 minutes. Safety review, 2026-11-08: one user's presses must not spend another's checks or act on their copy of a post | If the cooldown needs to survive restarts | `src/scheduler/checkJob.ts`, `src/actions/autoActions.ts` |
| 5.55 | Review fix: `POST /theme` redirects only to a path made of visible ASCII on this site | Browsers drop tabs and newlines, so `/\t/evil.example` reached another site | Never | Safety review, 2026-11-08 |
| 5.56 | The post text stays capped at 80 characters | The privacy page promises the full text is never stored | Never | `PrivacyPage` |
| 5.57 | Quick Swap: the user may swap a held post's Stale link for another. Lastcall checks it (Fresh only), re-reads, replaces only that URL in the just-read text, and restores, in one logged edit. Non-negotiable 3 now says "on its own" | The user's next step after a hold was a manual edit in Buffer. User decision, 2026-11-08 | If a link card (metadata) needs swapping too | [ADR-0009](decisions/0009-quick-swap.md), `holdEngine.ts` |
| 5.58 | Insights reads only what sync already stores: Buffer posting schedules, channel connection state, due times, and Lastcall's own checks and holds. 0 extra Buffer requests | Buffer gives app clients no metrics, and the rate budget is shared | If Buffer adds analytics for app clients | `src/web/coverage.tsx`, `src/db/queue.ts` |
| 5.59 | "Open Buffer" still opens Buffer's app, and the line beside it names the channel and the time or held tag | Buffer says each post has its own URL but documents no format; a guessed link could break | If Buffer documents a post URL | `src/web/timeline.tsx` |
| 5.60 | Every page carries one small script: tooltips, the rail's fold, the navigation line. Pages still work without it (the rail's button posts to `/rail`) | Native `title` tooltips can't match the design or show on focus | Never | `src/web/pages.tsx` |
| 5.61 | The How it works drawings loop with a rest at the end of each cycle | User asked for them to keep playing | Never | `src/web/css/home.ts`, DESIGN.md |
| 5.63 | Review fixes to Quick Swap: the old link must be the post's own counted Stale link (by match key), no other counted link may be Stale, the URL is replaced by the same tokenizer sync uses, a link also in the Bluesky card is refused, 1 swap per user per 30 s, and a refused swap's reason goes on the hold | Safety review, 2026-11-08: a crafted form could replace words, and the regex matcher could hit part of another URL | Never | `holdEngine.ts`, `links.ts` |
| 5.66 | A link that turns Fresh after Stale is checked again in 5 minutes, not 15, so a held post restores about 5 minutes after the item is back | A manual test waited, then restored by hand: the second Fresh check §8.4 needs came 15 minutes later | Never | `checkJob.ts` |
| 5.67 | The daily cap on automatic actions for sample posts counts only held, restored and can't-restore emails (6, so 3 cycles); stale emails have their own 6. The Timeline says when a held post waits on one more check, or on the cap, until when | The cap counted stale emails, which cost no Buffer request, so a few notify-only tests silently stopped automatic restores for a day | If the judge path changes | `autoActions.ts`, `app.tsx` |
| 5.62 | The landing demo shows four posts on four platforms, and an automatic hold (the Greenhouse job closes; the user's rule holds it, no click) | Show the range of what Lastcall reads, and the rule-based hold | Never | `src/demo-stage` |
| 5.68 | Freeze is **Hush** on screen, with a window: next 24 h, next 72 h or the whole 30 days. Code, routes, reason and the `held: frozen` tag keep "freeze" | A crisis usually needs the next day or three stopped, not a month. User decision (name chosen from four), 2026-11-08 | If users want a custom window | [ADR-0010](decisions/0010-hush-window.md), `freeze.ts`, `settings.tsx` |
| 5.69 | Link card check: each linked page's card title and preview image, every 6 h, shown on the timeline only (no email) | A broken card looks as bad as a broken link. User request, 2026-11-08 | If networks' own card caches make findings misleading | [ADR-0011](decisions/0011-link-card-check.md), `cardJob.ts`, `card.ts` |
| 5.70 | "Last call" names the existing pre-flight (FR-D4): its 5-minute cadence already lands one check 10 to 15 minutes before every post. The timeline marks posts in their last 20 minutes; Activity labels checks in the last 15 | The user asked for an extra check in that window; a test over every cadence state shows pre-flight always makes one, so no new schedule was needed | If pre-flight's cadence changes | FR-D4, `checkJob.ts`, `timeline.tsx` |
| 5.71 | The demo shop is Lastcall's own merch shop (black, white, pink). Tidewater Cap and Harbour Gig became Lastcall Cap and Lastcall Live (migration 016); old URLs answer 301. Toys to find and press, no script: a last-orders bell in the header, colour swatches that recolour the tee or cap, a ticket stub that tears off, flip-on-hover date tiles, a Tea link to a 418 teapot that pours, a friendly 404 | User asked for a Lastcall-branded shop with visible, playful things for judges (2026-11-08: not hidden in the source) | Never | `shop.tsx`, `catalogue.ts` |
| 5.72 | The practice run's next button has a solid pink ring, two pulsing halos, a ghost of Stageshow's pointing hand that glides on and taps it, and a larger pink hint pill; a "Your turn" chip leads the caption. With motion off the ring and the hand stay, still | The dotted guide was easy to miss, and every animation stops when the OS asks for reduced motion | Never | `scene.css`, `Practice.tsx` |
| 5.73 | Declutter: the timeline's summary sentence is a row of icon facts, rows are tighter, settings reasons are one short line each, the Try page drops repeated lines | User asked for less text and more scannable pages | Never | `timeline.tsx`, `settings.tsx`, `try.tsx` |
| 5.75 | Stale is violet, not yellow: `#b9a2ff` on black, `#5b2bc4` on `#f1ecff` in light, in the app, the demo and emails | The yellow fought the black, white and pink; violet is pink's neighbour, still distinct from Held (pink), Fresh (green) and danger (red). User request, 2026-11-08 | If it's confused with Held | `base.ts`, `emails.tsx`, DESIGN.md |
| 5.76 | Hush has its own icon: a face with its mouth zipped shut, drawn on Phosphor's grid (`scripts/icons.ts`) | Phosphor has no "shh"; a slashed bell read as "notifications off", a finger read as a stick. User chose the zip, 2026-11-08 | Never | `scripts/icons.ts` |
| 5.77 | The landing's "What Lastcall can read" shows one icon tile per row, each kind of source in its own colour | Rows with two logos beside rows with one looked uneven | Never | `home.tsx` |
| 5.74 | The demo-stage build no longer empties `src/web/static` | It deleted the tracked `brand/` images on every build | Never | `src/demo-stage/vite.config.ts` |
| 5.78 | Practice run, simplified: the next button wears a still pink ring and the caption names where to press. Cut: the halos, the ghost hand, the hint pill and marching arrow, the spotlight that dimmed the other places, "Your turn". What a press changes flashes once where it lands (the post's row, the shop, the Buffer list), and Buffer says what moved ("Moved here, tagged held: sold out", "Back at 14:30") | Seven devices pointed at one button while the spotlight hid Buffer, the place that proves the hold. Pattern from Linear and Figma onboarding (one line, a quiet mark) and 37signals' "yellow fade" for changes elsewhere. User request, 2026-11-08; replaces 5.72 | If testers miss the next button | `Practice.tsx`, `Scene.tsx`, `scene.css` |
| 5.79 | State kept across switches: the theme switches in place (no reload); without script, theme and rail come back to the Referer on this host, query and all; Timeline remembers list or calendar in `lc_view`; Hold, Restore and Check links now from the calendar come back to the calendar; a live swap keeps drawers as the reader left them and skips a part with an open post card or a typed link | Switching theme on the calendar landed on the list; a live swap could close evidence or wipe a Quick Swap link being typed. User report, 2026-11-08 | Never | `pages.tsx`, `app.tsx`, `live.ts`, `timeline.tsx` |
| 5.80 | Chat alerts: one Discord or Slack incoming webhook per user, tested on save, sealed, posting the email's changes at once | User request, 2026-11-08 | If users ask for one per organization | [ADR-0012](decisions/0012-chat-alerts.md), `webhook.ts`, `outbox.ts` |
| 5.81 | SmartRecruiters (one posting by ID, `active`) and Recruitee (`<co>.recruitee.com/api/offers/`, by slug) join the job feeds. Not active or not listed only marks the job unlisted: closed needs its page gone or moved, confirmed by rule 6, as for Lever and Ashby. Recruitee links on a custom domain stay on the page chain; Workable waits (its single-job API is undocumented) | Both are documented and keyless; "Final" in the coverage research. 7 corpus rows added: 5 open read Fresh, 2 missing read Checking | If SmartRecruiters starts requiring a key | `jobs.ts`, `harness/corpus.json` |
| 5.82 | Practice run, guided: the landing demo's own script and pace, with the demo cursor as the guide. It glides to the next button and waits for your click, then the story plays on (Lastcall reads the shop, a team alert lands, Buffer moves, a rule holds the closed job). Reduced motion keeps the plain click-through. Replaces 5.78's still ring as the default | User preferred the landing demo's pace and cursor; 5.78 still read as unguided. User request, 2026-11-09 | If testers wait for the cursor instead of clicking | `Practice.tsx`, `Story.tsx` (`play`) |
| 5.83 | Chat alerts are named **Team alerts**, with the Discord and Slack marks (Slack from Simple Icons 13.21.0, CC0, in its four colours), per-service setup steps, a preview of the message, paste detection, Send a test and Disconnect. The landing demo shows the Discord alert at the Stale beat | User request, 2026-11-09 | Never | `settings.tsx`, `chatLogos.ts`, `Scene.tsx` |
| 5.84 | Safety review fixes for team alerts: each row is re-checked just before posting (a removed or replaced webhook gets nothing more), at most 5 rows per user and 20 per run, no new post after 15 s, 5 s timeout; an unreadable webhook still shows so it can be disconnected | safety-reviewer, 2026-11-09: all minor, safe to merge | Never | `outbox.ts`, `webhook.ts`, `app.tsx` |
| 5.85 | Insights filters: channel (logo chips, All first) and period (7 or 30 days, both directions), as plain links | User request, 2026-11-09 | If users want custom ranges | `coverage.tsx`, `insights.ts`, `queue.ts`, `activity.ts` |
| 5.86 | Public docs at /docs: Getting started, How Lastcall decides, Holds and restores, Team alerts, Platforms and coverage, Safety and limits. Only what the code does, numbers from the code | User request, 2026-11-09 | When a rule or number changes | `docs.tsx` |
| 5.87 | Landing coverage: a wall of the 22 platforms read by name, grouped by how (own feed, page data, still there), real logos where Simple Icons has one and a letter tile otherwise; SmartRecruiters and Recruitee marked New | User request, 2026-11-09 | When a checker is added | `home.tsx`, `brands.tsx` |
| 5.88 | A switch that reloads the page (List / Calendar, Activity's filter, Insights' filters) keeps the switch where it was on screen | Switching to the calendar jumped to the top. User report, 2026-11-09 | Never | `pages.tsx` (`data-keep-place`) |
| 5.89 | Landing demo: the shop's stock changes on its own, shown in the shop's order feed ("Order #1042: a customer bought the last tee", "The shop restocked 12 tees"); the cursor is the Lastcall user and only presses Hold. The Discord alert carries a small "Also in your inbox" chip. The practice run keeps its Demo control, since there you play the shop | A cursor marking stock implied Lastcall changes the shop. User request, 2026-11-09 | Never | `Story.tsx`, `Scene.tsx` |
| 5.90 | Practice run: the next button gets a departures-board light chase round its edge, and the guide cursor taps it every 2.2 s while waiting | User asked for a distinct animation to guide further. 2026-11-09 | If it reads as noisy | `scene.css`, `Practice.tsx` |
| 5.91 | Docs reached from the app where they answer a question in front of you: the rail (Docs), the evidence drawer (How Lastcall decides), Settings (holds, team alerts, Hush) and Insights (coverage) | User request, 2026-11-09 | Never | `pages.tsx` (`DocLink`) |
| 5.92 | Policies: Terms, Privacy (now names its processors), Cookies (the five cookies the app sets, no settings because none is optional or tracking), AI transparency (no AI decides; AI-assisted coding disclosed). Not added: DSA, Modern Slavery, CCPA, EU-US DPF, Human Rights, Cookie settings: obligations Lastcall doesn't have. An About page | User request, 2026-11-09. Not legal review | Before any paid or larger launch: a lawyer reads Terms and Privacy | `policies.tsx` |
| 5.93 | Docs and info pages (Privacy, Terms, Cookies, AI transparency, About, About the checker) keep the app's rail when signed in: Docs lit for docs, nothing lit for the rest. Signed out, the masthead as before | Docs showed you as signed out, and leaving the rail for a masthead felt like leaving the app. User report, 2026-11-09 | Never | `app.tsx` (`shellFor`), `pages.tsx` (`Shell`) |
| 5.94 | Landing platforms: the names in words, in four groups (Shops, Jobs, Events, Video and more), then "and any page that describes its own product, event or job". No brand marks. *Amended 2026-11-12: the logo cloud went; Simple Icons' CC0 covers the drawings, not the trademarks, and some brand guidelines restrict logo use* | No trademark risk for a public contest entry. User request, 2026-11-12; replaces the 2026-11-09 logo cloud | When a checker is added | `home.tsx` |
| 5.95 | Try page: a two-card map of its parts up top (Practice run, Real trial) linking down to each, and "Now try it on a real post" when the practice run ends. No auto-scroll | The real trial was easy to miss below the practice run. User request, 2026-11-09 | Never | `try.tsx`, `Practice.tsx` |
| 5.96 | Docs articles keep one measure for paragraphs, lists and tables; table headers never wrap mid-word | "Tier" broke as "Tie / r"; paragraphs stopped short of lists. User report, 2026-11-09 | Never | `css/home.ts` |
| 5.97 | Signing out (and in) crossfades the page while the rail slides away and the masthead slides in, instead of the rail vanishing; the landing then says "You’re signed out. Your settings and held posts are kept." A duplicate rule that turned page transitions on under reduced motion is removed | The switch from the app to the landing was jarring. User report, 2026-11-09 | Never | `css/base.ts`, `app.tsx`, `home.tsx` |
| 5.98 | Messages have one shape and three tones: a bold headline that says what happened, then what it means or what to do next; done (green), info (neutral: nothing went wrong, here's why nothing happened) and problem (red, announced as an alert). "Already held", "checked a moment ago" and similar are info, no longer red. A message from the URL can be dismissed and is dropped from the address, so a reload or theme switch doesn't repeat it | Every refusal read as an error, and several said what happened but not what to do. User request, 2026-11-09 | Never | `pages.tsx` (`Notice`), `timeline.tsx` |
| 5.99 | Tooltips explain every status chip (what it means, what happens next), the summary row's jargon, calendar chips (time, status, the post's words) and the masthead theme button. Fixed from an axe audit: a label on a plain span in the demo, and a dimmed time-zone label below 4.5:1 | User request, 2026-11-09; axe-core and an icon-only control scan on 11 pages at 1280 and 390, clean after | Never | `timeline.tsx` (`BADGE_TIP`), `pages.tsx`, `Scene.tsx`, `css/settings.ts` |
| 5.100 | Team alerts: Discord and Slack can both be connected, one webhook each, delivered, retried and capped per service (migration 019). Settings has a row per service | A team may use both. User request, 2026-11-09 | Never | [ADR-0012](decisions/0012-chat-alerts.md) amendment, `outbox.ts`, `rules.ts` |
| 5.101 | Forms check themselves in Lastcall's words under the field (field marked invalid, focused, cleared as you type) instead of the browser's "Please fill out this field"; it runs before the busy state. Without script the browser's check stands, and the server validates either way | The browser bubble looked foreign. User report, 2026-11-09 | Never | `pages.tsx` (UI script), `css/base.ts` |
| 5.102 | Insights' posting schedule follows the period filter (7 or 30 days); at 30 days the columns narrow and the channel names stay put while the days scroll | It was fixed at 7 days while the rest of the page followed the filter. User report, 2026-11-09 | Never | `coverage.tsx` |
| 5.103 | QA lockdown (2026-11-09): CI on GitHub Actions (typecheck, tests, `npm audit --omit=dev`, gitleaks over the full history) | No CI existed; a clean runner is an oracle the author's machine isn't | If the repo goes public or gains contributors | `.github/workflows/ci.yml`, [QA report](qa/2026-11-09-lockdown.md) |
| 5.104 | Platform claims are proven by `harness/claims.ts` (live, 0 Buffer requests), not added to the nightly corpus | Fresh events and jobs drift into being over; a drifted nightly row would read as a false Stale and stop the judge's hold (4.24) | Before submission, run it again | `harness/claims.ts` |
| 5.105 | Caddy sends HSTS, `nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy`, and compresses; deploy recreates Caddy when `Caddyfile` changes | Production had none of these, and Caddyfile edits never reached the server | If a page must be embedded | `Caddyfile`, `scripts/deploy.sh` |
| 5.106 | Team alerts carry Lastcall's avatar on Discord (`avatar_url`); Slack setup links the 1024 px icon to upload (app webhooks can't set one) | User report: no logo, and the light-theme preview was wrong | Never | `src/notify/webhook.ts`, `settings.tsx` |
| 5.107 | Shop tee and hoodie carry no pink (bone accents, no pink swatch; the cap keeps it). The bell is gone; the jobs pages hide the builder's easter egg (type the dream company, or guess in the hint on a phone) leading to `/jobs/the-builder`. The answer is kept reversed so the demo pages never name Buffer | User request | Never | `src/demo/shop.tsx` |
| 5.108 | Mutation testing by a small operator-flip script, not Stryker | Stryker 9's Vitest runner doesn't activate mutants under Vitest 5 (a reported survivor fails 15 tests by hand) | If Stryker supports Vitest 5 | QA report §2 |
| 5.112 | Personal demo copies: each user's samples link their own copy of a demo item (`/products/lastcall-tee~<code>`, the code derived from the session secret and user ID). Its demo control changes only that copy, and only posts linking it are checked again; a copy returns to its default after a day without changes. The plain item pages stay the shared showcase, reset hourly | Several judges at once: one person's toggle held everyone's samples and sent them emails they didn't cause, toggles made holds flap, and the hourly reset could undo someone mid-demo. User decision, 2026-11-09 | If copies pile up in `demo_items` (they're dropped after a day idle) | `src/demo/toggles.ts`, `shop.tsx`, `samples.ts` |
| 5.113 | The jobs easter egg is a Staff only door (CSS only, like the shop's other toys) with a pinned note, leading to a notice that is a real JobPosting and goes Stale the day its builder is hired | The guessing game read as cringe. User request | Never | `src/demo/shop.tsx` |
| 5.114 | Changing month swaps the calendar in place: the next month is fetched on hover or focus as a live reload (0 Buffer requests), the old board leaves before the new rows flip in, the arrows never move, a second press finishes the first; reduced motion swaps without moving | The page reloaded and jumped, and the first in-place version cross-faded two boards. Verified frame by frame at quarter speed | Never | `src/web/pages.tsx`, `css/timeline.ts` |
| 5.115 | Insights trades the posting-schedule grid for two foresight sections: Blind spots this week (the links and platforms Lastcall can't check, grouped by platform: channel disconnected, site blocks checks, last read failed, or page status only; the day-by-day squares went on 2026-11-10 because the next-days chart already shows Can't check) and One link, many posts (links two or more upcoming posts share, as a line through the period with a dot per post; the line and dots draw in from now). `scheduleFill`, `channelSchedules` and `scheduleDates` go | The schedule grid showed slots, not anything to act on. User decision, 2026-11-09; the squares were repetitive, 2026-11-10 | If users ask for the schedule back | `src/web/coverage.tsx` |
| 5.116 | Each blind spot lists the post (its words, time and channel) and opens that post on the timeline. An ignored link is watched again from the post and from Activity, not from Insights. The post stays on the calendar and the list, marked Not tracked, and the link still isn’t checked or counted | Ignoring a link hid the post from the calendar, and there was no way back. The Insights list went the same day: it isn’t an insight. User decision, 2026-11-10 | Never | `src/web/timeline.tsx`, `src/web/activity.tsx`, `src/db/queue.ts` |
| 5.117 | Insights order: next days, the last days, what Lastcall can read, one link many posts, then blind spots last. The per-host Can’t check list leaves What Lastcall can read; Blind spots names those posts. Activity can ignore a watched link, or watch an ignored one again, on every queued post that carries it | The host list repeated Blind spots, and a long blind-spot list buried the shared-link chart. User decision, 2026-11-10 | If the coverage card should name hosts again | `src/web/coverage.tsx`, `src/web/activity.tsx` |
| 5.118 | **Sync with Buffer** on the Timeline (`POST /sync`, trigger `manual`) is the app-open sync on request: same 5-minute pause (shared with reloads), same budget gate, so it never raises FR-B3's or ADR-0007's per-user worst case. Its tooltip says it spends the shared Buffer allowance and when the next automatic sync is. The times line says how far ahead sync reads ("Reads Buffer to 12 Dec"), and so do the empty queue and the calendar's edge month. The 30-day window stays | A post scheduled 30+ days out never appeared, and "Reload syncs in N min" read as broken. The user chose to keep 30 days and explain it (2026-11-12) | A judge reports confusion about the window | `app.tsx`, `timeline.tsx`, `tick.ts` |
| 5.119 | The Timeline's status chips link to the first post with that status (from the calendar, to that post in the list via `?evidence=`, which keeps the remembered view). The evidence drawer's URL and redirect target are the links themselves; the separate Open link button went | User request | Never | `timeline.tsx` |
| 5.120 | **Email off** (`users.email_off`, migration 020): a user may stop alert and digest emails only while a Discord or Slack webhook is connected; removing the last webhook turns email back on. Enforced in `setEmailOff`, the route (400) and the outbox: a change is done unemailed only once chat has posted it; one chat can never post (queued before the webhook, or every webhook gave up after 5 tries) is emailed at once. The sign-in-again and welcome emails always go | Some users want chat only; nobody may end up with no alerts at all (safety review: a webhook deleted on Discord's side would have dropped every alert) | Never | `rules.ts`, `outbox.ts`, `settings.tsx` |
| 5.121 | **Welcome email**: one per user on first sign-in, a `notifications` row keyed `welcome:<user id>` (unique, IDs never reused), sent at once, never digested. Migration 020 marks every existing user as welcomed | User request, new sign-ins only (2026-11-12): no surprise email mid-judging | Never | `emails.tsx`, `app.tsx` |
| 5.122 | Email and chat copy: subjects name the post and the change; first line is the news; one main action; "Why" only where the first line doesn't already give the reason (FR-G2 still met); real links in Slack (`<url\|label>`) and Discord (`[label](<url>)`). `docs/daily-email.md` shows the digest. Slack setup steps follow docs.slack.dev | User request: declutter, more impact | Never | `emails.tsx`, `webhook.ts`, `settings.tsx`, `docs.tsx` |
| 5.123 | Activity: one line per watched link (status, linked URL, posts, bars, share, Ignore); on a phone two lines, the post count hidden. The real trial lists the user's samples with their status and a button to their demo-shop item, the steps say where the demo control is and how restore follows, a held sample keeps its shop link ("Undo it in the demo shop"), and creating a sample lands on the new post | User request: fit more links; guide judges through the real trial | Never | `activity.tsx`, `try.tsx`, `timeline.tsx` |
| 5.124 | **A site that asks Lastcall to wait** (FR-D2): every 429 backs its host off, for its `Retry-After`, or 15 minutes (one check cycle) when it gives none; before, a bare 429 fell through and the page was fetched 5 s later. The fetcher says when the host may be asked again (`retryAt`), and the check job schedules the link's next check no earlier, pre-flight included: a check during the wait sends nothing, yet counts against the day's checks and logs another Can't check. `retryAt` rides on the gathered evidence in memory only: not an Evidence field (ADR-0004), never stored, never read by the verdict. A refusal's status is its excerpt (`HTTP 429`). Verdicts are unchanged: still Can't check, never Stale | A Shopify store (allbirds.com) answered the server's datacenter IP with 429s, so a product that had actually gone (feed 404, page redirected to a collection) showed "Can't check: rate_limited". User report, 2026-11-12 | If one host's waits keep a link unread through its post's time | `fetcher.ts`, `gather.ts`, `checkJob.ts` |
| 5.125 | A fetch error is said in words wherever a person reads it (evidence sentence, heads-up email, Insights, Activity tooltips): `rate_limited` is "the site asked Lastcall to slow down, so it waits before checking again", `blocked` "the site blocks automated checks", and so on (`reasonWords`). Stored details keep their codes; the drawer's raw Detail row shows them | "Can't check: rate_limited" read as a bug. User report, 2026-11-12 | Never | `core/evidence.ts`, `timeline.tsx`, `outbox.ts`, `coverage.tsx`, `activity.tsx` |
| 5.126 | The live page redraws a part only when its HTML changes, so nothing in it may move with the clock between ticks: "Reads Buffer up to" carries the day (`2026-12-09`), not the instant, which redrew the board every 3 s (the blink). A part the live page or a month swap puts in keeps `swap-quiet`, so the Stale cards' and calendar chips' entrances don't replay: dropping it after a month swap was the calendar's second blink | User report, 2026-11-12 | Never | `timeline.tsx`, `live.ts`, `pages.tsx`, `css/timeline.ts` |
| 5.127 | Tables: no word breaks inside a table unless it can't fit (the page's `overflow-wrap: anywhere` squeezed columns to "lc_sessio / n"), and on phones each row stacks, its first cell as the title and each later column labelled from the head (UI_SCRIPT copies it to `data-label`). The proof table keeps its own layout; tier cells read "Tier 1" | Cookies table unreadable on desktop and phone. User report, 2026-11-12 | Never | `css/base.ts`, `css/home.ts`, `pages.tsx`, `policies.tsx`, `docs.tsx` |
| 5.128 | Settings → Emails: the "Discord or Slack only" switch comes first; on, the email choices are disabled with "Emails are off. Changes go to Discord or Slack instead.", in step as it's ticked (`data-disables`), and the saved digest choice is kept for when email comes back on. Activity rows name only how many posts carry a link; the reason is in the bars' tooltips. The demo tee and hoodie wear the logo's pink as a detail again; pink stays out of their "Pick a mood" swatches | User requests, 2026-11-12 | Never | `settings.tsx`, `app.tsx`, `activity.tsx`, `demo/shop.tsx` |

### Deferred (known, accepted for now)

| # | Item | Revisit when |
|---|---|---|
| 5.18 | The email's link line shows the normalised URL (3.4): it hides tracking parameters, and shared rows no longer keep the original | If a user asks |
| 5.19 | `/try` loads the whole timeline to decide whether the demo shop is down (3.7) | Design pass |
| 5.20 | `hostOf` is private in three files with small differences (3.5). The refresh constant is shared now | If a fourth appears |
| 5.21 | Woo product pages with custom permalinks stay on the page chain, and tier 2 doesn't read microdata yet | If the harness shows missed sold-outs on Woo |
| 5.22 | P5-02 has 4 public Woo stores, not 5, and no local WooCommerce run | Before G5, if a fifth store turns up |
| 5.109 | Non-negotiable 8's "ledger and governor" on every request: the ledger is, the governor paces only the scheduled sync (ADR-0007) | If a user action ever spends budget in a loop |
| 5.110 | Live sold-out or cancelled evidence for Eventbrite, Meetup, Luma, Wix and Gumroad (none found); these rest on JSON-LD fixtures | When a real one turns up |
| 5.111 | Slot DST handling has no test across a transition (a mutation survives) | Before March 2027 |

---
| 5.43 | A post whose text contains `shareNow` or `shareNext` trips the publish guard, which refuses that whole document, so a freeze stops at that batch and says "Buffer is busy". The guard stays as it is | If a real user's post hits it | Safety review |
| 5.44 | After a 429, `hold()` and `restore()` still try their next chunk, one read each. Bounded by the chunk count. Freeze and Unfreeze runs stop, including on a no-slot read | If it shows up in the ledger | Safety review |
| 5.45 | If a freeze's edit fails and the user moves that post in the seconds before the retry, the hold keeps the earlier time, so Unfreeze restores to that. It needs a failed alias and a move in the same few seconds | If it's ever seen | Safety review |
| 5.64 | The fetcher resolves DNS for its private-address check and again for the fetch (a rebinding window), and its IPv6 blocklist lacks NAT64 (`64:ff9b::/96`) and 6to4 (`2002::/16`). Quick Swap makes it easier to probe | If the app ever runs next to private services that matter; pin the checked address in the request | Safety review, 2026-11-08 |
| 5.65 | Quick Swap reads only Bluesky's link card; on other networks a link also in a card isn't detected | If Buffer documents other metadata link fields | ADR-0009 |

## Still open (waiting on Buffer or an experiment)

| Item | Current default | Where |
|---|---|---|
| Q1 refresh-token grace window | Never resend after a lost answer | [open-questions](open-questions.md) |
| Q2 exact access-token lifetime | Assume `expires_in` | open-questions |
| Q4 queue-slot behaviour after restore | Restore uses `customScheduled` at the original time | open-questions |
| Q6 tags changing during judging | Tagless fallback exists | open-questions |
| Q7 judges excluded from the rate limit | Ask again before Nov 13 | open-questions |
| Q8 attaching a tag needs admin? | Tagless fallback | open-questions |
| Q12 restoring on approval channels | Report "can't restore" | open-questions |
| E1 Bluesky metadata survives a text-only edit | The real end-to-end run checks it | open-questions |
| E2 queue-slot post through hold and restore | Not run | open-questions |
| E6 YouTube private vs deleted | 401/403 → `none` | open-questions |
