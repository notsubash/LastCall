# Lastcall: requirements

**Status:** requirements, ready for phased technical planning. Written 2026-10-28, day 1 of the Buffer Commit build window.
**Working name:** Lastcall. Alternatives: Sellby, Keepfresh, Stalecheck. No "Buffer" in the name or logo.
**One promise:** *Everything in your queue is still true when it publishes.*
**Visual walkthrough:** https://claude.ai/artifact/9SxYUDggA5WChnbcoKuMCd (private until you share it)
**Companion files in this folder:** `lastcall-hold-test.mjs` (day-1 API test), `probe/` (real-page signal probe and its results).

This document is self-contained: contest rules, API facts, product requirements, verdict rules, token safety, risks, testing, acceptance criteria, demo and submission plan. Technology choices are deliberately left to a short section at the end.

---

## 1. The contest

| Item | Detail |
|---|---|
| Ask | A web app or integration that makes creating and publishing content noticeably better, with the Buffer API powering at least one core feature |
| Build window | 2026-10-28 to **2026-11-13, 11:59pm PT**. Submissions are final and cannot be edited |
| Judging | Starts 2026-11-16. Winners announced 2026-12-07 |
| Hard requirements | Works end to end; uses a **Buffer OAuth app client** (not a personal API key); makes real API calls; stays public and usable by judges through judging (plan for December) |
| Submit | Client ID (**never the secret**), public URL, public 2-minute demo video of the real product, 300-word summary (origin, problem, what comes next), team details, optional build-in-public links |
| Judges | Joel Gascoigne (CEO), Amanda Marochko, **Joe Birch** (senior engineer; built Buffer's internal API health dashboard that tracks feature exposure, and the Pokémon-cards app whose stale-post problem Lastcall solves) |
| Criteria | Usefulness; execution and craft (how well it's built on the Buffer API); creativity |
| Awards | Commit Award: up to 16 winners share 10% of August 2026 net profit ($25,600, so $1,600+ each), plus a year of Buffer and a gallery spot. **Delight Award**: most distinctive user experience, judged by the design team. **Build-in-Public Award**: public posts that name Buffer Commit |
| Brand rule | No "Buffer" in the app name or logo, and the app must not look like Buffer. "Built on the Buffer API" is fine |
| Support | Discord `#buffer-commit-support`; engineering office hours every Tuesday and Thursday during the window |
| Language Buffer uses | "solve a real-world problem for the people who post via Buffer every day"; "complement it for specific workflows, not recreate Buffer" |

---

## 2. Problem and evidence

Scheduled posts point at things that change between scheduling and publishing: a product sells out, a job closes, an event sells out or is cancelled, a video is taken down, a page is deleted. Buffer publishes the post anyway, and followers land on a dead end.

- **A judge has the problem.** Joe Birch's Pokémon-cards build post: "Some cards sell before their scheduled posts run, so posts can point to unavailable items." He considered a script to detect stock changes and find the matching Buffer posts, but "hasn't worked out the complexities."
- **A featured builder measured it.** QAJobs: about **42% of clicks** from their social posts landed on expired or closed listings.
- **Nobody automates it.** Zoho Social has a manual pause-all. The closest Zapier template only sends an alert when stock runs out. No scheduler holds and restores the affected posts.
- **Related Buffer roadmap pain:** media deleted from hosting before publish time breaks scheduled posts.

**Other contest entrants nearby (not overlapping):** QueueSense (content-gap and balance dashboard), Media Saver (hosts media for the API). Neither checks whether what a post links to is still true.

---

## 3. Users

| Persona | Links in their posts | What goes stale | Fit |
|---|---|---|---|
| **Small shop owner** (Shopify, WooCommerce, Gumroad) | Product pages | Sold out, discontinued, deleted, price changed | Core |
| **Job board or recruiter** (QAJobs) | Job pages on Lever, Greenhouse, Ashby, or their own site | Job closed | Core |
| **Venue, event or workshop organiser** | Eventbrite, Luma, own pages | Sold out, cancelled, rescheduled | Core |
| **Creator** | Own YouTube videos, Gumroad products, workshops, merch | Video removed or made private, product sold out, event full | Good |
| **Agency** managing the above for clients | All of the above, across many channels | All of the above | Good, multiplies value |

**Not a fit:** posts with no links; links to marketplaces that block automated checks (Amazon, Etsy, Kickstarter). They show as "Can't check", never as broken.

**You (the builder)** don't sell anything or schedule through Buffer, so you won't use Lastcall daily. The judge demo is self-contained. Optionally, recruit one or two small Shopify shops as notify-only real users.

**What Buffer's user base looks like.** Buffer reports about 80,000 paying customers and around 236,000 monthly active users, and markets to small businesses, creators and agencies. There's no public breakdown by segment. Buffer's case studies include many e-commerce brands (Blume, the candle company, Letterbox Gifts, Turn Studio, Daily Harvest), plus publishers and event organisers. Not every Buffer user benefits: Lastcall matters to the ones whose posts link to things that sell out, close or expire.

---

## 4. How it works for a Buffer user

1. **Connect.** The user signs in with Buffer (OAuth) and approves read and write access to posts.
2. **First scan, under a minute.** Lastcall reads upcoming scheduled posts, finds their links, and checks each one. The summary reads like this: "18 upcoming posts, 14 with links. We can read stock or status on 11. 3 link to sites that block checks."
3. **Choose what happens.** The default is **Notify me**. The user can switch any rule to **Hold automatically**, for example "sold out → hold".
4. **Day to day,** nothing changes in how they use Buffer. Lastcall checks links every few minutes and refreshes its copy of the queue a few times a day, and immediately when the user opens the app.
5. **When something goes stale:**
   - *Notify mode:* an email names the post, the time, the reason and the evidence, with a one-click "Hold this post" button.
   - *Auto-hold mode:* the post moves to Drafts in Buffer, gets the tag `held: sold out`, and the email says it was held.
6. **When it comes back** (restocked, page restored), Lastcall puts the post back at its original time, or at the next free slot if that time has passed, removes the tag, and says so.
7. **Inside Buffer** the user sees the held post in Drafts with the tag. They can always override by hand, and Lastcall respects that (FR-F7).
8. **Timeline** in Lastcall: every upcoming post with a badge (Fresh, Stale, Held, Restored, Can't check, No link), the evidence behind each verdict, and one-click hold, restore or ignore.

---

## 5. Scope

### MVP (must have by Nov 7: a judge could use it)
- OAuth connect, token safety (§10), disconnect and delete data.
- Queue sync for all channels of all the user's organizations.
- Link extraction from post text and link metadata.
- Checkers: Shopify platform feed, schema.org structured data (Product, Event, JobPosting), HTTP status with two-step confirmation, YouTube oEmbed.
- Verdict engine exactly as §8.
- Actions: notify, manual hold, auto-hold, auto-restore.
- Email notifications.
- Timeline UI with evidence.
- Demo shop with toggles, plus a "create a sample post" path for judges.
- Activity log.

### Final (should have by Nov 11)
- Job-board platform feeds (Greenhouse, Lever, Ashby open-jobs lists) and WooCommerce Store API.
- **Freeze:** hold every upcoming post in an organization with one click, and unfreeze to restore all. Reuses the hold engine.
- Per-rule settings (which verdict reasons auto-hold).
- Coverage report ("we can read 11 of 14 links").
- Polished empty, error and loading states. Design pass for the Delight award.

### Stretch (only if every MVP and Final acceptance test passes by Nov 9)
- Draft reminders: a draft whose planned time is near but which was never scheduled.
- Failed-post alerts: poll `status: error` and show `error.message` and `supportUrl`.
- Slack notifications.
- Price-change detection, as notify-only.

### Won't do in the contest (v2 list)
- Editing post text, such as changing a price in the caption.
- Shopify or Woo webhooks for instant checks (needs app install per store).
- User-defined CSS or text rules per domain.
- Marketplace support (Amazon, Etsy).
- Checking links inside images or first comments.
- Teams, roles, billing.

---

## 6. Functional requirements

IDs are stable so tests and tickets can reference them. **M** = MVP, **F** = Final, **S** = Stretch.

### A. Connection and account
- **FR-A1 (M)** Sign in with Buffer through OAuth Authorization Code + PKCE (S256) with scopes `account:read posts:read posts:write offline_access`. Ask for nothing more. Tags are covered by `posts:write`.
- **FR-A2 (M)** After sign-in, list the user's organizations and channels. Show disconnected channels as such (`isDisconnected`).
- **FR-A3 (M)** Tokens follow §10 exactly.
- **FR-A4 (M)** When the grant is lost (`invalid_grant`, or a 401 after refresh), mark the account "Needs reconnect", stop all actions for it, email the user once, and keep every setting and the hold log so reconnecting resumes cleanly.
- **FR-A5 (M)** "Disconnect and delete my data" removes tokens, cached posts, logs and settings. It first offers to restore any held posts.

### B. Queue sync
- **FR-B1 (M)** Read upcoming posts with `posts(input: {organizationId, filter: {status: [scheduled], dueAt: {start: now, end: now + 30 days}}, sort: [{field: dueAt, direction: asc}]})`, requesting only the fields Lastcall uses, paginated with `first` and `after`.
- **FR-B2 (M)** Also read posts Lastcall holds itself: drafts carrying a `held:` tag, filtered by `tagIds`.
- **FR-B3 (M)** Sync cadence: on sign-in, when the user opens the app (at most once per 5 minutes), and on a schedule that fits the rate budget in §9.4 (every 3 hours, widening to 6 hours under budget pressure; an app-open sync resets the timer). *Amended 2026-10-30 ([ADR-0007](../docs/decisions/0007-sync-cadence.md)): hourly couldn't meet the 12-requests-per-user-per-day target.*
- **FR-B4 (M)** Detect changes since the last sync (new, edited, deleted, published posts) and update the link index.

### C. Link extraction
- **FR-C1 (M)** Extract URLs from `text` and from each network's link fields in `metadata` (`linkAttachment.url`, Instagram `link`, Pinterest `url`).
- **FR-C2 (M)** Normalise each URL: resolve known shorteners by following redirects (bit.ly, buff.ly and others), drop tracking parameters (`utm_*`, `fbclid`, `gclid`) for matching but keep the original for display, and keep the variant parameter (`?variant=`) because it changes the answer.
- **FR-C3 (M)** One post can have several links. A post's verdict is its worst link verdict: Stale beats Can't check beats Fresh.
- **FR-C4 (F)** Index image and video asset URLs separately, as reachability only: does it load without login, and is it a signed URL that expires before `dueAt` (`X-Amz-Expires`, `Expires=`, `se=`)?
- **FR-C5 (S)** **Link card check** (ADR-0011, added 2026-11-08): every 6 hours, does each linked page still give a card title and a preview image that loads? Shown on the timeline only, no email: never a verdict, never a hold.
- **FR-C5 (M)** Identify the checker for each link by host and shape (§7).

### D. Checkers (outside Buffer, no Buffer API cost)
- **FR-D1 (M)** Each checker returns **evidence**: `{tier, source, says: available | unavailable | gone | moved | none, detail, raw excerpt, fetchedAt}`. Checkers never decide verdicts. *Amended 2026-10-30 ([ADR-0004](../docs/decisions/0004-deterministic-tiered-verdicts.md)): two optional fields, `reason` (the Stale reason shown to the user, such as "sold out") and `notice` (an informational event status, which never holds).*
- **FR-D2 (M)** Fetch politely: identify Lastcall in the User-Agent with a contact URL; no more than 1 request per domain per 5 seconds; 10-second timeout; read at most 2 MB of HTML; obey 429 and `Retry-After`; cache each result for at least 5 minutes.
- **FR-D3 (M)** Never log in, solve challenges, rotate IPs or evade blocking. A blocked fetch is evidence `none` with detail "blocked", which yields Can't check.
- **FR-D4 (M)** Pre-flight, shown as **Last call**: posts due in the next 20 minutes have their links re-checked every 5 minutes, regardless of the normal cadence, so every link is always checked once 10 to 15 minutes before its post is due. The timeline marks those posts "Last call", and the activity log names a check in a post's last 15 minutes "Last call" (2026-11-08).

### E. Verdicts
- **FR-E1 (M)** Implement §8 exactly: deterministic rules, no AI and no scoring models.
- **FR-E2 (M)** Store every verdict with all of its evidence, so the UI can show why.

### F. Actions
- **FR-F1 (M)** **Notify** (default for every rule): email the user, mark the post Stale in the timeline, change nothing in Buffer.
- **FR-F2 (M)** **Hold:** in one aliased GraphQL request for all posts from the same scan (max 30 per request):
  0. Re-read each post (one batched read) to get its current `text`. Abort for any post whose state changed since the verdict.
  1. `editPost(text: <just read>, saveToDraft: true)`.
  2. Add the reason tag (`held: sold out`, `held: job closed`, `held: event cancelled`, `held: page gone`, `held: video removed`, `held: frozen`), creating it on first use.
  3. Record `{postId, originalDueAt, originalShareMode, tagIdsBefore, reason, evidenceId, heldAt}` **before** sending the request.

  The mechanism (draft, or park far ahead) is chosen by the day-1 test (§14). Both are written behind one interface.
- **FR-F3 (M)** **Restore:** when the post's links are all Fresh again (§8.4):
  1. Re-read the post (this is also the FR-F7 check), then `editPost(text: <just read>, saveToDraft: false, mode: customScheduled, dueAt: originalDueAt)`, restoring the original tags.
  2. If `originalDueAt` has passed or is less than 10 minutes away, use the next free slot from the channel's `postingSchedule` in its `timezone`.
  3. Never publish immediately.
- **FR-F4 (M)** Manual hold, restore, and "ignore this link" from the timeline and from the email.
- **FR-F5 (M)** Auto-hold rules per reason, set in settings, all off by default.
- **FR-F6 (F)** **Freeze**, shown as **Hush:** hold every post an organization has scheduled in the next 24 hours, the next 72 hours, or the whole 30-day sync window, as the user chooses (tag `held: frozen`), in batches of 30, edited or not (ADR-0008, ADR-0010). **Unfreeze** (Unhush) restores them in order, skipping posts the user changed by hand.
- **FR-F7 (M)** **Respect manual changes.** Before restoring, re-read the post. If it's no longer a draft, its tags no longer include the `held:` tag, or it was deleted, then do nothing, log "changed by you in Buffer", and drop it from the hold log.
- **FR-F9 (S)** **Quick Swap** (ADR-0009, added 2026-11-08). From the evidence drawer, the user may swap a held post's Stale link for another. Lastcall checks the new link first and proceeds only on Fresh; then re-reads the post (FR-F7), replaces every copy of the old URL in the just-read text and nothing else, and restores the post as FR-F3 does, in one logged edit. A link that isn't in the words (a link card) is refused.
- **FR-F8 (M)** Never delete a user's post, except as the explicitly chosen last-resort hold mechanism (§14), and then only after storing the full post body.

### G. Notifications
- **FR-G1 (M)** Email per change, not per check: stale found, post held, post restored, can't restore (with a reason), reconnect needed. *Amended 2026-11-24 ([ADR-0013](../docs/decisions/0013-retention-and-usage-counts.md)): a held post whose original time passed (once per hold), and a user's first watched link when their welcome found nothing to check (once per user). The welcome says what the first read found.*
- **FR-G2 (M)** Each email names the post (network, scheduled time in the channel's timezone, first 80 characters), the link, the verdict reason, the evidence in one line, and action links that need a signed-in session.
- **FR-G3 (F)** A daily digest option instead of per-change emails.
- **FR-G4 (S)** Slack incoming webhook.

### H. Timeline UI
- **FR-H1 (M)** Upcoming posts grouped by day, showing channel, time, text excerpt, link host, badge, and held details (original time, reason).
- **FR-H2 (M)** Evidence drawer per post: each link, each checker's evidence, and the time of the last check.
- **FR-H3 (M)** Summary bar: counts by badge, last sync time, next check time.
- **FR-H4 (F)** Coverage report: which hosts are readable and which aren't.
- **FR-H5 (M)** Works at phone width. Keyboard reachable. Badges carry text, not colour alone.

### I. Demo shop and judge path
- **FR-I1 (M)** A public demo shop hosted by Lastcall. Pages for: a product in stock or sold out, a product with variants, a deleted product (404), an event on sale, sold out or cancelled, a job open or closed, and a flaky page (random 5xx or timeout). Each page has a public toggle and emits the same shapes as the real platforms: schema.org JSON-LD, a Shopify-shaped `/products/<handle>.js`, and an open-jobs-list JSON.
- **FR-I2 (M)** "Try it with a sample post" creates a scheduled post in the judge's chosen channel, **dated 6 months ahead**, linking to a demo product, with the text marked as a Lastcall test. Also "Delete sample posts".
- **FR-I3 (M)** The whole judge path (connect, sample post, toggle sold out, see held, toggle back, see restored, delete sample) costs **10 or fewer Buffer API requests** and takes under 2 minutes.
- **FR-I4 (M)** The demo shop's toggle triggers an immediate check of matching links for anyone watching that page, so judges don't wait for the cadence.

### J. Activity log
- **FR-J1 (M)** Every check, verdict change and Buffer write is logged per user with a timestamp, kept for 30 days, and visible in the UI.

---

## 7. Sources and checkers

Based on Buffer users' likely links and the real-page probe (§16.1).

| Checker | Matches | Tier | Signal | Status |
|---|---|---|---|---|
| Shopify product feed | `*/products/<handle>` on stores that answer `/products/<handle>.js` | 1 | `available` (any variant); with `?variant=<id>`, that variant's `available` | **M**. 12 of 12 correct in probe |
| WooCommerce Store API | WordPress sites answering `/wp-json/wc/store/v1/products?slug=<slug>` | 1 | `is_in_stock`, `is_purchasable` | **F**. Documented public API; not yet probed |
| Greenhouse open jobs | `boards.greenhouse.io`, `job-boards.greenhouse.io`, `?gh_jid=` | 1 | Job ID present in `boards-api.greenhouse.io/v1/boards/<token>/jobs` | **F**. API answered for 5 of 5 companies |
| Lever open jobs | `jobs.lever.co/<company>/<id>` | 1 | ID present in `api.lever.co/v0/postings/<company>?mode=json` | **F** |
| Ashby open jobs | `jobs.ashbyhq.com/<org>/<id>` | 1 | ID present in `api.ashbyhq.com/posting-api/job-board/<org>` | **F** |
| YouTube oEmbed | `youtube.com/watch`, `youtu.be`, `youtube.com/shorts` | 1 | 200 = available; 404 or 400 = gone; 401 or 403 = to classify (private or embedding off; day-1 test on your channel) | **M** |
| schema.org structured data | Any HTML page | 2 | `Offer.availability` (InStock, OutOfStock, SoldOut, Discontinued, PreOrder, BackOrder, LimitedAvailability); `Event.eventStatus` (EventScheduled, EventCancelled, EventPostponed, EventRescheduled, EventMovedOnline) and event `offers.availability`; `JobPosting.validThrough` | **M**. Present on 11 of 16 Shopify pages, 5 of 5 Lever and Ashby pages, 3 of 3 Eventbrite, Gumroad |
| HTTP response | Any URL | 3 | 404 or 410 = gone; redirect from a product or job URL to a listing or home page (for example Greenhouse `?error=true`) = moved | **M** |
| Page hints | Any HTML page | 4 | `product:availability` and `og:availability` meta; "sold out" text | **M** (confirm only). One real store's meta said out of stock while its feed said in stock |
| Media reachability | Asset URLs | (separate) | 200 without auth; signed-URL expiry vs `dueAt` | **F** |

**Value mapping (must be exact):**
- *Available:* InStock, LimitedAvailability, OnlineOnly, InStoreOnly, PreOrder, PreSale, BackOrder.
- *Unavailable:* OutOfStock, SoldOut, Discontinued.
- *Event unavailable:* EventCancelled, or event `offers.availability` SoldOut.
- *Event informational (notify only):* EventPostponed, EventRescheduled, EventMovedOnline.
- *Job unavailable:* `validThrough` earlier than now.
- *Product groups and variants:* the product is available if **any** offer is available, unless the URL names a variant.
- *Amended 2026-10-30 (ADR-0004):* when a page carries several products, only the one whose `url` or `@id` is the page itself is read; if none is, `none`. `EventCancelled` is checked before "event date passed", and the date is `endDate` when present. A `validThrough` given as a bare date, or as a time with no zone, is read in the latest time zone (UTC+14).

---

## 8. Verdict engine (deterministic)

### 8.1 Inputs
All evidence for one link from its latest checks, plus the previous verdict and its history.

### 8.2 Rules, in order (first match wins)

1. **Platform says unavailable or gone** (tier 1, `unavailable`/`gone`) → **Stale** (reason from the checker).
2. **Platform says available** (tier 1, `available`) → **Fresh**, even if lower tiers disagree. Lower-tier disagreement is logged as a conflict.
3. **Structured data says unavailable** (tier 2) and no tier 1 evidence → **Stale**.
4. **Structured data says available** (tier 2) and no tier 1 evidence → **Fresh**.
5. **Tier 2 conflicts with itself** (two blocks, one in stock and one out, not explained by variants) → **Can't check**. *Amended 2026-10-30 (ADR-0004): rules 3 and 4 apply only when tier 2 agrees with itself. Read literally, rule 3 would turn a conflict into Stale before rule 5 is reached.*
6. **HTTP gone or moved** (tier 3), **confirmed by a second check at least 10 minutes later** → **Stale** (reason "page gone" or "page moved", or "job closed" when the job is also off the board's list, decision 5.4). After the first sighting only: **Checking** (no action). *Amended 2026-10-30 (ADR-0004): "moved" means a product or job URL landing on a non-item page (the site root included) or a soft-404 flag (`?error=true`, `?not_found=true`). A redirect to a sign-in page is `none`. Any other page landing on the root, or a shorter path, is not a move. The markup of a 4xx or 5xx page is never read for stock. A confirmed tier-3 Stale stays Stale on the next sighting.*
7. **HTTP 200 with no tier 1 or 2 evidence** → **Fresh (page loads)**. Shown as "Page loads; stock not readable". Never held on tier 4 alone. *Amended 2026-10-28 (ADR-0004, D2):* a 200 that is a bot wall or an empty shell is not "page loads". Each major platform gets the strongest **legitimate** signal it offers (official API, public feed, oEmbed, JSON-LD), as decided by the link-coverage review ([docs/research/link-coverage.md](../docs/research/link-coverage.md)). Only hosts the review finds have **no** legitimate signal go on the walled-host list, which yields **Can't check** ("this site doesn't allow automated checks").
8. **Anything else** (timeout, 5xx, 403, challenge page, DNS failure, oversized page) → **Can't check**. Two consecutive Can't checks on a post due within 2 hours send one heads-up email.

Event informational statuses (postponed, rescheduled, moved online) produce **Fresh, with a notice**. They never auto-hold.

### 8.3 What triggers an action
- **Stale** + rule set to auto-hold → hold. Otherwise notify.
- **Can't check** → never act. Optionally notify (rule 8).
- A verdict must be **Stale on the latest check** at the time of acting. If a post is due within 20 minutes, act on the first Stale from tier 1 or 2. Tier 3 still needs its confirmation.
  *Amended 2026-10-31 ([ADR-0004](../docs/decisions/0004-deterministic-tiered-verdicts.md)): the first Stale from tier 1 or 2 on the latest check acts whenever the post is due. The 20-minute clause stresses that pre-flight never waits for a later check. Tier 3 Stale still needs rule 6's confirmation.*

### 8.4 Restore rule
A held post is restored when **every** link on it is Fresh on **two consecutive checks at least 5 minutes apart**, from a tier **at least as strong as the tier that caused the hold**, or when the user restores it by hand (amended 2026-10-28, [ADR-0006](../docs/decisions/0006-restore-strength-matches-hold.md)):
- Held for sold out, job closed, event cancelled or sold out, or video removed (tier 1 or 2) → needs Fresh from tier 1 or 2. Tier 3 "page loads" never restores these, because a page can load while still sold out.
- Held for page gone or page moved (tier 3) → Fresh from any tier 1–3, including "page loads". So is a job closed on a tier-3 sighting (off the board's list and its page gone, decision 5.4): the rule follows the causing tier.
- Nothing in an organization restores automatically until Unfreeze has been pressed (ADR-0008).
- Held as frozen → only Unfreeze or a manual restore.

### 8.5 Edge cases that need tests
- A ProductGroup with mixed variants.
- A URL naming a sold-out variant of an in-stock product.
- A shortener that redirects to a sold-out product.
- A link to a collection page, not a product (no Offer → page loads).
- A redirect from a product to a renamed product (200, same product data → Fresh).
- Locale redirects (`/en-gb/products/…`).
- A store that answers `.js` with 404 (custom storefronts) → fall through to tier 2.
- A cached CDN page showing stale stock: the platform feed wins.
- An event whose date has passed: notify ("event date passed") instead of hold.
- Two posts linking to the same URL: one check, both acted on.
- A post edited in Buffer to remove the link while held.
- Daylight-saving change between hold and restore (US ends 2026-11-01).

---

## 9. Buffer API facts this product relies on

### 9.1 Transport and auth
- `POST https://api.buffer.com` with `Authorization: Bearer <access token>`. GraphQL `{query, variables}`.
- Mutations return unions: always select `__typename`, the success type, and `... on MutationError { message }`.
- OAuth endpoints: `https://auth.buffer.com/auth` and `https://auth.buffer.com/token` (form-encoded).
  - Code exchange: `client_id`, `client_secret` (confidential clients), `grant_type=authorization_code`, `code`, `redirect_uri`, `code_verifier`.
  - Refresh: `grant_type=refresh_token`, `refresh_token`, `client_id`, `client_secret`.
  - Response: `access_token`, `refresh_token` (only with `offline_access`), `token_type`, `expires_in` (seconds, about an hour), `scope`.
  - Errors: `{error, error_description}`. `invalid_grant` means expired, used or invalid.
- **Refresh tokens are single-use and rotate.** Reusing an old one **revokes every token for that grant**. Buffer's guide: "Concurrent refreshes collide… one component should own refreshing." No grace period is documented.
- PKCE is required even for confidential clients.
- Redirect URIs must be **HTTPS even on localhost** and match character for character, including trailing slash, port and subdomain.
- There's no revocation endpoint. Users revoke in Buffer settings; handle 401 by asking them to reconnect.
- Reference implementation: `github.com/bufferapp/buffer-sample-apps` → `samples/app-client-starter-app` (Express, PKCE S256, sealed HttpOnly cookie, retries a 429 only when `Retry-After` is 5 seconds or less).

### 9.2 Operations used

| Need | Operation | Notes |
|---|---|---|
| Account and organizations | `account { id email organizations { id name } }` | `Account.email` exists (reference, checked 2026-10-28), so emails go to the Buffer account address without asking |
| Channels | `channels(input: {organizationId})`: `id name service timezone isDisconnected postingSchedule` | `postingSchedule` is read-only for apps. `Organization` has **no nested `channels` field**, but `channels` can be aliased into the same document as the first `posts` sync for that organization |
| Upcoming posts | `posts(first, after, input: {organizationId, filter: {status: [scheduled], dueAt: {start, end}, channelIds?, tagIds?}, sort})` | Status filter takes a list; scheduled posts are status `scheduled` in filters (internally `buffer`) |
| One post | `post(input: {id})` | Used before restore (FR-F7) |
| Post fields | `id status dueAt text channelId channelService shareMode schedulingType tags {id name} metadata assets` | Request only what's needed |
| Hold | `editPost(input: {id, text, saveToDraft: true, tagIds})` | **Confirmed by Buffer: apps can edit scheduled posts.** The reference says `saveToDraft` "saves as a draft instead of keeping it scheduled". Draft posts skip posting-limit checks. **`text` must be resent (see below)** |
| Restore | `editPost(input: {id, text, saveToDraft: false, mode: customScheduled, dueAt, tagIds})` | `needsApproval` conflicts with `saveToDraft: false`, because approval posts are always drafts |
| Park (fallback hold) | `editPost(input: {id, text, mode: customScheduled, dueAt: far future, tagIds})` | Only if drafting fails the day-1 test |
| Tags | `tagsV2`, `createTag(input: {organizationId, tag: {name, color}})`, `deleteTag(input: {id})` | Experimental surface. Needs `posts:write` |
| Sample post (judge path) | `createPost(input: {channelId, text, schedulingType: automatic, mode: customScheduled, dueAt})` | |
| Delete sample | `deletePost(input: {id})` | Confirmed for scheduled posts |
| Stretch: failed posts | `posts(filter: {status: [error]})` → `error {message supportUrl}` | |

**Measured on day 1 (run 1, 2026-10-28, Bluesky channel):** an `editPost` that sends only `{id, saveToDraft}`, `{id, mode, dueAt}` or `{id, tagIds}` **fails** with `InvalidInputError: "Invalid post: Post must have either text or media."` The post stays unchanged. The reference says omitted fields are kept, but the validator checks the edit as a whole post. Rules that follow:
- **Every edit resends the post's current `text`,** read with `post(input: {id})` immediately before the write.
- Asset input is a list, `assets: [{ image: { url, metadata: { altText } } }]` (`altText` is required inside `metadata`) (or `video` or `document`). Posts expose `assets { source mimeType ... on ImageAsset { image { altText } } }`, so assets can be rebuilt from a read if they ever need resending.
- **Assets don't need resending** (run 5): a text-only edit keeps the post's image, source URL and alt text. Resending assets rebuilt from a read also works, as a fallback. `metadata` survival is still to check in phase 1.
- `tagIds: []` clears tags. `assets: []` clears assets.
- The union includes `InvalidInputError` as well as `MutationError`. Always select `__typename` and `message`, and treat anything other than `PostActionSuccess` as a failure. Never trust the post fields of a failed edit.

### 9.3 What the API can't do (design around it)
- No webhooks: poll. Buffer's advice is to filter by status and channel, ask only for needed fields, and query by `dueAt` window for known posts.
- Post notes are read-only: the reason goes in the tag.
- No metrics for app clients, so Lastcall doesn't promise click data.
- No media upload.
- Posting schedule is read-only.
- No queue shuffle.

### 9.4 Rate limits and budget
New policy from Oct 27, per **app client**, shared by every user including judges:

| Window | Limit |
|---|---|
| 15 minutes | 100 + 10 per authorized user |
| 24 hours | 500 + 25 per authorized user |
| 30 days | 15,000 + 100 per authorized user (users counted up to 1,000) |

- The limiter counts **HTTP requests, not operations**. An aliased document with several mutations counts once (max 30 aliases; mind query complexity).
- **Budget rule:** the 30-day pool is about 500 requests a day for the whole app, plus about 3 a day per user.
  - Target: **12 or fewer Buffer requests per user per day** in steady state.
  - Typical day: 8 scheduled syncs (every 3 hours, ADR-0007) + up to 3 app opens + 1 daily account read = up to 12 requests for one organization with one page, plus writes only on change.
  - With 20 users that's under 240 a day, well inside the pool.
- **Degrade gracefully:** a budget governor tracks requests per window. Above 70% of any window it widens sync intervals. Above 90% it pauses scheduled syncs, keeps pre-flight checks (which cost nothing) and allows writes for holds and restores.
- Honour `Retry-After` on 429. Never retry a mutation blindly: re-read state first.
- Buffer offered to reset limits for contest builders. Ask in Discord if the judging period gets tight.

### 9.5 Other API notes
- Legacy REST brownouts on **Nov 11** and Dec 9, 2026 (sunset Feb 1, 2027). Lastcall uses GraphQL only, but expect noise in the ecosystem.
- Known bugs: Pinterest `url` and Instagram `firstComment` silently dropped; duplicate detection blocks after drafts are deleted. This is why delete-and-recreate is the last resort.
- Tags, content items and `movePostInQueue` are experimental and may change mid-contest. Lastcall depends only on tags among these. If tags break, it falls back to holding without a tag and explaining in email and the timeline.

---

## 10. Token safety (risk L5)

### 10.1 The hazard
Refresh tokens are single-use, and reuse revokes the whole grant. Lastcall has several things that need a token at once: scheduled syncs, pre-flight checks that trigger holds, web requests from the user, and the demo-shop trigger. If two of them refresh at the same moment, the second uses a token the first already spent, and the user is locked out until they reconnect.

### 10.2 Requirements
- **TS-1 One owner per grant.** Exactly one component may call the token endpoint for a given grant. Everything else asks the owner for a valid access token and waits.
  - *Serverless:* a per-user actor such as a Durable Object.
  - *Single server:* an in-process lock keyed by user plus a database lease.
  - *Multi-instance:* a database lease row (`grantId, leaseOwner, leaseUntil`) taken with an atomic compare-and-set.
- **TS-2 Save before use.** The new token pair is written durably (database commit) **before** the new access token is handed to anyone, and before the response is considered done.
- **TS-3 Versioned writes.** Each token pair has a version number. A write only succeeds if the stored version is still the one the refresh started from, so a stale writer can't overwrite a newer pair.
- **TS-4 Refresh early, from one place.** The owner refreshes when the access token is within 5 minutes of expiry (store `expiresAt = now + expires_in − 60s`), not on 401. A 401 asks the owner. The owner refreshes only if the stored expiry has passed or the stored version matches the failed one.
- **TS-5 Lost responses.** If the token request times out or the connection drops, the server may already have rotated the token. Lastcall can't know which.
  - *Default:* **don't retry with the old token.** Mark the grant "uncertain", try one normal API call with the current access token while it's still valid, and when it expires mark the grant "Needs reconnect" (FR-A4).
  - *If Buffer confirms a reuse grace window* (§14, question for office hours), retry once inside it.
- **TS-6 `invalid_grant` is final.** Mark "Needs reconnect", stop actions, notify once. Never loop.
- **TS-7 Encryption.** Tokens are encrypted at rest (AES-GCM, key from a secret, not in the database) and never logged. Logs redact `Authorization` headers and token fields.
- **TS-8 Safe failure.** When a grant dies, held posts stay held (the safe state), and the reconnect email lists them so the user can restore them by hand in Buffer if they choose.
- **TS-9 Watch it.** Count refreshes per grant per day. More than 30 a day (expected about 24 with hourly tokens) raises an alert in the operator log.

### 10.3 Tests for token safety
- 50 concurrent callers when the token has expired → exactly **1** token-endpoint call. All 50 get the new token.
- A crash after the token endpoint answers but before commit (fault injection) → on restart the grant is "uncertain", never reused.
- A token-endpoint timeout → no second refresh with the old token.
- `invalid_grant` → account flagged, one email, no further calls.
- A version conflict (a stale writer) → rejected.
- Run the mock token server with real rotation semantics (reuse revokes everything) so these tests fail loudly when the rules are broken.
- One manual real-world test: two browser tabs plus a forced cron run at the moment of expiry, on your own account.

---

## 11. Non-functional requirements

### Safety invariants (never break these; each has a test)
1. Lastcall never publishes anything. It never sets `shareNow` or `shareNext`, never restores to a time in the past, and never restores within 10 minutes of now.
2. Lastcall never acts on Can't check.
3. Lastcall never changes post text, assets or metadata on its own. It only changes draft state, `dueAt` and tags. The one exception is a Quick Swap the user asks for (FR-F9, ADR-0009), which replaces only the copies of one URL in the just-read text. Because Buffer requires `text` on every edit, Lastcall resends exactly the text it read moments before, and never sends assets or metadata (run 5 showed images survive text-only edits). A test asserts text, assets and tags are identical after every hold and restore.
4. Lastcall never restores a post the user changed by hand (FR-F7).
5. Every Buffer write is logged before it's sent and reconciled after it.

### Reliability
- **Checks:** a missed cadence must not miss a post. The pre-flight window (FR-D4) is the safety net.
- **Writes:** idempotent. Re-running a hold on an already-held post is a no-op.
- **Partial batch failure:** each aliased mutation's result is read separately. Failures are retried once after a re-read, then reported.

### Performance
- First scan for 50 posts under 60 seconds.
- Timeline loads in under 2 seconds from cache.

### Privacy and security
- Store only post IDs, due times, the text excerpt shown in the UI, links, tags, verdicts and evidence.
- Delete everything on disconnect (FR-A5). A link another user still schedules keeps its check results for them, with the address scrubbed.
- Retention ([ADR-0013](../docs/decisions/0013-retention-and-usage-counts.md)): posts 30 days after they leave the queue; check results thinned to changes after 5 weeks and dropped with their last post; the request ledger 31 days; the activity log 30 days (FR-J1).
- No analytics trackers on the app. First-party counts only: each user's last-seen hour, and signed-out views per public page per day, with no address, browser or cookie (ADR-0013).
- The client secret stays server-side and is never in the repo.
- Demo-shop toggles are rate limited and can't affect real users.

### Fetch etiquette
FR-D2 and FR-D3. Publish a short "About our checker" page that the User-Agent links to.

### Accessibility
WCAG 2.2 AA for the timeline, settings and emails. Status is shown in text and colour, never colour alone.

### Cost
Fits a free or hobby tier of the chosen host. Page checks are cheap, but cap total checks per user per day (for example 2,000).

### Operability
An operator page (only you) with:
- requests per window against the limits,
- the refresh count,
- checker success rates by host,
- the error list.

---

## 12. Risk register

| # | Risk | L | D | Mitigation | Owner/when |
|---|---|---|---|---|---|
| L1 | Hold mechanism misbehaves (draft or restore loses data, or changes queue mode) | L (was M) | H | **Runs 2 and 5: draft hold and exact-time restore work on Bluesky for text and image posts, with text resent.** Still to confirm: a queue-slot post (`QUEUE_TEST=1`), and one more network. Parking is a tested fallback; delete-and-recreate is the last resort | Oct 29 |
| L2 | False positive holds a good post | M | H | Tier rules (§8). Notify by default. Two-step confirm for HTTP. Tier 4 never acts. Evidence shown. Accuracy harness (§13.4) must reach 100% precision on Stale before auto-hold ships | Ongoing |
| L3 | False negative: no readable data | H | L | Show coverage. "Page loads; stock not readable". v2 user rules | F |
| L4 | Post due between checks, or created just before its time | M | M | Pre-flight window every 5 minutes (free). Sync on app open | M |
| L5 | Refresh-token race revokes a user's grant | M | H | §10 in full, with tests | M, first week |
| L6 | Restore time has passed | M | L | Next free slot; never publish immediately | M |
| L7 | Restored post loses queue-slot behaviour | M | L | Day-1 test, then document it | M |
| L8 | App down while posts are held | L | M | The held state is safe. Tag visible in Buffer. Reconnect email lists held posts | M |
| L9 | No personal use; few real users | Certain | M | Self-contained demo; recruit 2–3 shops; QAJobs and Joe Birch as named cases | Week 1 |
| L10 | Scope creep | H | M | §5 scope; stretch only after Nov 9 gate | Ongoing |
| L11 | **Data-centre IPs get blocked** by shops more than a home connection | M | M | Day-2 test: run the probe from the chosen host. Platform feeds (`.js`, ATS APIs, oEmbed) are less protected than pages. Blocked means Can't check, never Stale | Oct 30 |
| L12 | Buffer changes experimental surfaces (tags) mid-contest | L | M | Hold works without a tag; reason in email and UI | — |
| L13 | Judges exhaust the shared rate pool, or have empty queues | M | H | Judge path at 10 or fewer requests; sample-post flow; budget governor; ask Buffer to reset limits | M |
| L14 | User edits or deletes a held post in Buffer | M | L | FR-F7 re-read before restore | M |
| L15 | Legacy REST brownout on Nov 11 confuses debugging | L | L | GraphQL only; feature freeze that day | Nov 11 |
| L16 | Email deliverability (lands in spam) | M | M | Transactional email provider with SPF and DKIM on your domain; plain-text alternative | M |
| L17 | Sites change markup or feeds | M | L | Checkers isolated per source; nightly accuracy run flags drops | F |
| L18 | Abuse of public demo toggles | L | L | Toggles affect only demo URLs; rate limited; auto-reset every hour | M |
| L19 | DST and timezone mistakes on restore | M | M | Store UTC; compute slots in the channel's timezone; table tests including Nov 1 | M |
| L20 | One user's data seen by another (multi-tenant bug) | L | H | Every query scoped by user; tests with two Buffer accounts | M |
| L21 | **Edits must resend text** (measured), so a user's edit in Buffer between Lastcall's read and write could be overwritten | L | M | Read immediately before the write, in the same job; the window is about a second. Compare with the cached text: if it changed since the verdict, re-verify before acting. Log both versions | M |
| L22 | A text-only edit might drop the post's image or metadata | L (was M) | H | **Run 5: images survive text-only hold and restore**, and resending assets from a read also works. Remaining: check `metadata` (thread, link card) in phase 1, and keep an end-to-end test asserting image posts are identical after hold and restore | Phase 1 |

---

## 13. Testing strategy

### 13.1 Your test setup
- **Your Buffer account:** add two throwaway channels, a new Bluesky account and a new Mastodon account. Both are free, take minutes, and nobody follows them. Confirm the free plan allows 3 channels.
- **Your real channel** only ever gets posts dated at least 6 months ahead, deleted after each run. Lastcall never publishes, so no real post ever goes out during testing.
- **A second free Buffer account** under another email plays "another user" and "a judge" (multi-tenant, OAuth and rate-pool tests).
- **Buffer's usage counter** (Settings → API) is checked after every end-to-end run.

### 13.2 Test layers

| Layer | What | How |
|---|---|---|
| Unit | URL extraction and normalisation, value mapping, verdict rules (§8 table-driven, one test per rule and edge case), slot calculation, budget governor | Pure functions, fixtures |
| Checker contract | Each checker against **saved real responses**: Shopify `.js` and HTML, Woo Store API, ATS lists, oEmbed, Eventbrite and Gumroad JSON-LD, blocked, timeout and oversized pages | Snapshots from `probe/`, refreshed weekly |
| Buffer contract | GraphQL documents against recorded responses from the hold test; schema drift check | Mock server replaying real responses |
| Token safety | §10.3 | Mock token server with real rotation semantics |
| Integration | Sync → extract → check → verdict → action with the mock Buffer and the demo shop | Local |
| End to end (real API) | Scripted: create far-future posts on the throwaway Bluesky channel linking to demo-shop pages, scan, assert no action, flip toggles, assert holds only for strong signals, flip back, assert restores and tags, delete posts | 30 or fewer requests per run; run daily |
| Accuracy harness | §13.4 | Nightly |
| Judge rehearsal | A fresh Buffer account, start to finish, timed, with requests counted | Nov 7 and Nov 11 |

### 13.3 Testing on sites without owning a store

| Source | How to test |
|---|---|
| Your own demo shop | Every signal and toggle (FR-I1). Primary end-to-end fixture |
| Shopify | **Real public stores, read only:** their `/products.json` lists both in-stock and sold-out products, which gives ground truth. A Shopify Partner development store stays password-protected unless you buy a plan, so it isn't useful for public checks |
| WooCommerce | Free local WordPress + WooCommerce (Docker or LocalWP) exposed through a temporary tunnel, so you can mark products out of stock yourself. Also real public Woo stores through the Store API |
| Eventbrite and Luma | Create a free event yourself, then mark it sold out and cancel it. Real cancelled-event JSON-LD |
| YouTube | Upload an unlisted test video to your channel, check oEmbed, make it private, check again, delete it, check again. This settles the 401 vs 404 question |
| Gumroad | Create a free product, check it, set quantity to 0 or unpublish it, check again |
| Jobs | Real public ATS lists give ground truth (open IDs). Old job URLs found by search give real "closed" behaviour |
| Blocked sites | Etsy, Kickstarter and Amazon pages must come out Can't check |

### 13.4 Accuracy harness (proves L2 is under control)
- **Nightly:** pull about 100 real URLs with known truth:
  - Shopify products from `products.json`, both sold out and in stock.
  - ATS open jobs, plus known-closed IDs.
  - Your own Eventbrite, YouTube and Gumroad items in known states.
- Run the checkers and verdict engine. Compare with the truth.
- **Report:**
  - precision of Stale,
  - recall of Stale,
  - share of Can't check by host,
  - checker latency.
- **Gate:** auto-hold rules can be offered to users only while **Stale precision is 100%** on the harness. Any false Stale is a bug with a fixture added.

### 13.5 Manual test checklist before submission
- [ ] Fresh account: connect, first scan, empty state with no posts, sample-post path.
- [ ] Hold and restore on Bluesky, Mastodon and your real channel (far future).
- [ ] Restore after the original time has passed → next slot.
- [ ] Manual edit in Buffer while held → no restore.
- [ ] Freeze and unfreeze 35 posts (two batches).
- [ ] Revoke the app in Buffer settings → "Needs reconnect" flow.
- [ ] Phone-width UI, keyboard only, screen reader spot check.
- [ ] Emails render in Gmail and Outlook, with a plain-text version.
- [ ] Usage counter matches the app's own request count.

---

## 14. Day-1 checks and open questions

### Results so far

**Run 1 (2026-10-28, personal key, throwaway Bluesky channel, 21 requests):**
- `createPost` with `customScheduled` and a far-future `dueAt` works; the status reads `scheduled`.
- **Every edit without `text` failed** with `InvalidInputError: Post must have either text or media`: draft hold, park, tag, and the aliased batch. The script's "keeps text", "restore" and "unpark" passes were false positives, because the post had never changed (the script now checks `__typename`).
- `createTag` and `deletePost` worked; cleanup was complete.
- Draft hold vs parking was still undecided after this run (settled in run 2).

**Run 2 (2026-10-28, same setup, 24 requests): 11 of 12 passed. With `text` resent:**
- `saveToDraft: true` → status `draft`; text and `dueAt` kept.
- Restore (`saveToDraft: false, mode: customScheduled, dueAt`) → back to `scheduled` at the exact original time, `shareMode` `customScheduled`.
- Parking a year ahead and back works.
- `createTag`, adding a tag, **hold + tag in one edit**, and **restore + clear tag in one edit** all work.
- **Two aliased `editPost` mutations in one HTTP request both applied.** Confirm the usage counter went up by 1.
- The media test failed only because the script used the wrong asset input shape. The correct shape is `assets: [{ image: { url, metadata: { altText } } }]` (`altText` is required inside `metadata`), and assets read back with `source` and `... on ImageAsset { image { altText } }`.

**Decision: hold = draft** (`saveToDraft`), with parking as the tested fallback. Each hold or restore is one edit carrying text, the draft flag or time, and tags.

**Run 3 (2026-10-28):** the full suite again; same 11 passes. The image test failed on input shape a second time: `altText` belongs in `image.metadata`, not on `image` (now confirmed from the reference's `ImageAssetInput` and `ImageMetadataInput`).

**API cost of testing so far:** about 70 requests across 3 runs on a personal key (Free plan: 150 per 15 minutes, 600 per 24 hours). Rule for later testing: **run only the part you need** (`MEDIA_ONLY=1` is about 8 requests), and use recorded responses for everything else (§13.2).

**Run 4 (2026-10-28):** the shape was accepted. `createPost` then returned `InvalidInputError: "Invalid post: Image could not be read from its URL."` because Wikimedia answers automated fetchers with HTTP 400. Buffer checks media URLs **when the post is created**, and its hosting guide requires URLs that are public, direct (no redirect), HTTPS, stable until publish, and not blocking bots. Buffer recommends Cloudinary or Cloudflare R2. Consequences:
- Lastcall's media reachability checker (FR-C4) uses the same rules: 200, an `image/*` or `video/*` content type, no redirect, no auth.
- The demo shop serves its own images from its own host.
- The test script now checks the image URL locally before spending a request.

**Run 5 (2026-10-28, `MEDIA_ONLY=1`, 10 requests): 4 of 4 passed.**
- An image post with a direct GitHub-hosted PNG was created.
- **A hold that resends only `text` keeps the image**, and so does a restore. Source URL and alt text are unchanged.
- Resending assets rebuilt from the read also leaves the post identical, so the fallback is proven if Buffer's behaviour ever changes.

**Day-1 conclusion: the hold design is settled.** Each hold or restore is a single `editPost` carrying the just-read `text`, the draft flag or `dueAt`, and the tags. Lastcall never sends assets.

**Still worth one cheap test each, in phase 1:**
- A post with network `metadata` (a Bluesky thread or link card) survives a text-only edit.
- A queue-slot post (`QUEUE_TEST=1`).
- The same flow with the OAuth app token instead of the personal key. It checks that hold and restore keep an image when only text is resent, and that resending assets rebuilt from the read leaves the post identical.

### Run on day 1 (`lastcall-hold-test.mjs` with a personal API key, then repeat key steps with the OAuth app token)
1. `saveToDraft: true` on a scheduled post → status `draft`, text and tags kept?
2. Restore with `saveToDraft: false, mode: customScheduled, dueAt` → back to scheduled at the exact original time?
3. Parking (move `dueAt` a year ahead and back) works and keeps everything?
4. Tags: create, add to a scheduled post, clear with `tagIds: []`?
5. Two aliased `editPost` mutations in one request → both applied; the usage counter goes up by 1?
6. (Throwaway channel only, `QUEUE_TEST=1`) a queue-slot post after hold and restore: same time? Does `shareMode` change?
7. Exact `PostStatus` values seen in responses. Run 1: a scheduled post reads `scheduled`. Still to see: `draft`, `sent`, `error`.
7b. A post with an image: does an edit that resends only `text` keep the image? If not, does resending `assets` work, and in what form can assets be read back (URL field)? Same question for `metadata` (for example Bluesky threads and link cards).
8. An OAuth app token can read posts across every channel in the organization.
9. Free plan allows 3 channels.
10. YouTube oEmbed for a private and a deleted video on your channel.
11. Run `probe/probe.mjs` from the chosen hosting provider (data-centre IP) and compare with the home results.

**Decision gate: passed on Oct 28.** Draft hold, with text resent, works for text and image posts (runs 2 and 5). For reference, the original gate was:
- Draft hold works → build with draft.
- Only parking works → build with parking.
- Neither works → Lastcall becomes notify-only. That's still useful but weaker, so consider switching to the companion plan (Slipdate) by Oct 30.

### Ask Buffer (Discord support thread or office hours)
- Is there a reuse grace window for refresh tokens, so a retry after a lost response is safe? What's the exact access-token lifetime?
- Does a revoked grant also invalidate access tokens already issued?
- Is `saveToDraft` on a scheduled post the intended way to unschedule it, and does restoring keep it in the same queue slot?
- `editPost` rejects edits without `text` ("Post must have either text or media") even though the reference says omitted fields are kept. Is that intended? Must `assets` and `metadata` be resent too?
- Are tags (experimental) expected to change before Nov 16?
- Can judges' usage be excluded from, or reset in, the shared limits during judging?

---

## 15. Acceptance criteria

### MVP done (target Nov 7)
- [ ] A new user connects, sees the first scan summary and the timeline within 60 seconds.
- [ ] The judge path works end to end on a fresh Buffer account with one channel, in 10 or fewer requests.
- [ ] Every rule in §8 has a passing table test. All safety invariants (§11) have tests.
- [ ] Token-safety tests (§10.3) pass.
- [ ] The accuracy harness shows 100% Stale precision on 100 or more URLs.
- [ ] Emails for stale, held, restored and reconnect are sent and readable.
- [ ] Deployed publicly on HTTPS with the production redirect URI registered.

### Final done (target Nov 11, feature freeze)
- [ ] Job-board and Woo checkers in the harness.
- [ ] Freeze and unfreeze verified with 35+ posts.
- [ ] Coverage report; design pass done; phone width verified.
- [ ] Manual checklist (§13.5) complete.
- [ ] Operator page shows request budget and refresh counts.

### Submission done (target Nov 13, midday PT)
- [ ] 2-minute video recorded on the deployed build.
- [ ] 300-word summary.
- [ ] Client ID only, never the secret.
- [ ] Hosting paid or confirmed free through December.

---

## 16. Evidence appendix

### 16.1 Real-page probe, 2026-10-28 (home connection, plain HTTP client; scripts and raw results in `probe/`)

| Source | Sample | Result |
|---|---|---|
| Shopify `/products.json` | 12 stores | 10 answered (2 returned 404 or 429). Gives ground truth, including sold-out products |
| Shopify `/products/<handle>.js` | 16 pages, 9 stores | Answered on 12. **12 of 12 matched the truth**, sold-out included. Custom storefronts returned 404; one store timed out |
| Shopify page JSON-LD | 16 pages | `Offer.availability` on 11, all correct. A ProductGroup page listed both InStock and OutOfStock variants, so the "any variant" rule is needed |
| Shopify page meta | 16 pages | One store's `product:availability` said out of stock while its feed said in stock. This is why tier 4 never acts |
| Lever and Ashby job pages | 5 | JobPosting JSON-LD on 5 of 5 (no `validThrough`). Closed Lever job → 404 |
| Greenhouse job pages | 5 | No JSON-LD in the HTML. Closed job → redirect to the board with `?error=true`. Public open-jobs API answered for all |
| Eventbrite events | 3 | `eventStatus` and offer availability on 3 of 3 |
| Gumroad | 1 | Product and Offer with availability |
| YouTube oEmbed | 3 | 200 for a live video; 400 and 404 for invalid IDs. Private untested |
| Etsy, Kickstarter | 2 | 403 → Can't check |
| Amazon | 1 | 200 with no data → page loads, stock unreadable |

**Context:**
- HTTP Archive's Web Almanac 2024 finds JSON-LD on about 41% of pages overall. Product markup is far rarer across the whole web, but it's standard on store product pages, because Google needs it for product rich results and Merchant listings.
- Shopify's default themes emit Product JSON-LD with availability, and WooCommerce core emits Product JSON-LD on every product page.
- E-commerce platform share varies by method. Among the top 1 million sites, Shopify has about 29%. Counting all sites, WooCommerce is the largest. Squarespace and Wix are next and are not yet probed (add them to the harness in week 1).

### 16.2 What's already built (don't duplicate)
- WriteStack, PostIQ, Receipts (no-login approval links), Coding Kitty, Hiding Elephant, BufferDrop.
- Shivani's Slack recap and post library, Atena n8n reports, TRMNL, Idea Engine, AEO briefs, Reader Chomper, Unstream, QAJobs Daedalus, Joe's card store.
- Buffer's internal Build Week tools: Month Wrap, Discord streak bot, Apple TV dashboard, menu-bar app, WordPress plugin, Postwise, Buffer Pulse.
- Contest entrants: QueueSense, Media Saver, a voice-first AI writer.
- Community: Buffer2iCal, bufferpy.
- Integrations: official MCP server, CLI skills, n8n, Zapier, Make, IFTTT.
- Zapier and IFTTT already forward sent Buffer posts to Discord and Telegram.

---

## 17. Demo, summary and build in public

### 2-minute video outline
1. **0:00–0:15** Joe's quote and QAJobs' 42% on screen. "Your queue goes stale before it publishes."
2. **0:15–0:35** Connect Buffer; the first scan summary.
3. **0:35–1:15** The demo shop: mark the product sold out. The timeline flips to Stale, then Held. Cut to Buffer: the post is in Drafts with `held: sold out`. The email arrives.
4. **1:15–1:35** Mark it back in stock. Restored to the original time; the tag is gone.
5. **1:35–1:50** Evidence drawer: plain rules, tiers, Can't check for Etsy. "No guesses."
6. **1:50–2:00** Freeze in one click. "Everything in your queue is still true when it publishes."

### 300-word summary skeleton
- **Origin:** a Buffer judge and a featured builder named this problem.
- **Problem:** stale links in the queue.
- **What it does:** check, hold, restore, explain.
- **How it's built on the API:** filtered post reads, `editPost` drafts and `dueAt`, tags, batched aliased mutations, the budget governor, token safety.
- **What comes next:** commerce webhooks, user rules, campaign date slips (the Slipdate companion), Slack, teams.

### Build in public
Not pursued (decided 2026-10-28). The repo stays private, and the Build-in-Public award isn't a target.

---

## 18. Milestones (phases, not technical tasks)

Re-planned 2026-10-28 as a **tracer bullet**: phase 1 proves the whole chain on one post before phases 2 and 3 widen it. Details are in [docs/roadmap.md](../docs/roadmap.md).

| Phase | Dates | Outcome |
|---|---|---|
| 0. Prove the risky bits | Oct 28–29 | Day-1 checks done; decision gate passed; stack locked; app client registered; OAuth skeleton deployed on HTTPS |
| 1. One post, end to end | Oct 30–Nov 2 | Token owner, ledger, sync, link extraction, Shopify feed checker, timeline. One real post held and restored from the app |
| 2. Know the truth | Nov 3–5 | Polite fetcher, every MVP checker, full verdict engine, accuracy harness green |
| 3. Act safely at scale | Nov 5–6 | Batched holds, auto-hold, restore eligibility, slots, emails, the full token-safety suite, disconnect |
| 4. Judge-ready | Nov 7 | Demo shop, sample-post path, rehearsal on a fresh account. **MVP gate** |
| 5. Final | Nov 8–10 | Job and Woo checkers, Freeze, coverage, design pass; stretch only after the Nov 9 gate |
| 6. Freeze and ship | Nov 11–13 | Feature freeze Nov 11; checklist; video; summary; submit by midday PT Nov 13 |

---

## 19. Technical notes

- **Shape of the system:** a web app (OAuth, timeline, settings), a scheduler (syncs, checks, pre-flight), a checker pool (outbound fetches), a token owner per grant, a small database, and transactional email.
- **Decided 2026-10-28 ([ADR-0002](../docs/decisions/0002-stack-and-hosting.md)):** TypeScript on Node 22, Hono (server-rendered JSX, htmx, SSE), SQLite through better-sqlite3, Vitest, Resend, one always-on Hetzner Cloud server running Docker Compose (moved from Railway, ADR-0002 amendment). The app and the demo shop are two subdomains of `subash-pandey.com`. The L11 probe becomes a coverage measurement from the deployed host, not a gate.
- **Starting point for OAuth:** the official `app-client-starter-app` sample.
- **Required from day 1:** HTTPS on localhost with a self-signed certificate (redirect URIs must be HTTPS).

## 20. Sources
- Contest: https://buffer.com/api/commit, https://buffer.com/api/commit/terms, the Developer Handbook (user-supplied), Buffer Discord announcements (user-supplied).
- API: https://developers.buffer.com/guides/authentication.html, https://developers.buffer.com/guides/building-apps.html, https://developers.buffer.com/guides/posts-and-scheduling.html, https://developers.buffer.com/guides/content-items.html, https://developers.buffer.com/reference.html, https://developers.buffer.com/examples/create-scheduled-post.html, https://developers.buffer.com/examples/create-tag.html, https://developers.buffer.com/explorer.html
- Buffer Discord support answers (user-supplied, Oct 2026): editing and deleting scheduled posts, batching counts once, no webhooks, notes read-only, new rate limits.
- Problem evidence: https://buffer.com/resources/pokemon-cards/, https://buffer.com/resources/we-built-a-custom-workflow-with-the-buffer-api-and-tripled-our-x-impressions/, https://zapier.com/templates/details/notify-team-when-social-post-runs-out-of-stock
- Web data: https://almanac.httparchive.org/en/2024/structured-data, https://developers.google.com/search/docs/appearance/structured-data/event, https://developer.woocommerce.com/docs/apis/store-api/, https://changelog.shopify.com/posts/important-changes-to-new-development-stores, https://redstagfulfillment.com/shopify-market-share/
- Probe: `probe/gather.mjs`, `probe/probe.mjs`, `probe/results.json` (2026-10-28).
