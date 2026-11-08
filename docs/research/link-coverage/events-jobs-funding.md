# Link coverage: events, jobs, fundraising, courses, bookings

Research date 2026-10-28. Live probes ran from a home connection with the honest UA `Lastcall/0.1 (+https://subash-pandey.com; link-coverage research)`, `--max-time 10`, 2 MB cap, no cookies, at least 5.5 s between requests to the same host, and no retries with another UA. 148 requests in total, none to api.buffer.com. The raw output and the script are in the scratchpad (`coverage-events-jobs/`), not in the repo.

Probe rows are cited as **[P-label]**. See the probe table at the end.

## Key findings

1. **Ended events still say `EventScheduled`.** Eventbrite (an event that ended in 2024) and Luma (two events from May 2025) all kept `eventStatus: EventScheduled`, and Luma also kept `Offer.availability: InStock` [P-eventbrite-ended, P-luma-past, P-luma-past2]. Spec §7 has no "event is over" rule, so today a post linking to a finished event would read **Fresh**. Proposed fix (needs an ADR): treat a schema.org Event whose `endDate` (or `startDate` when there is no `endDate`) is earlier than the post's `dueAt` as **unavailable: event over**. Eventbrite also exposes `Offer.availabilityEnds` [P-eventbrite-live], which is a schema.org property and supports a "ticket sales ended" rule.
2. **Job ATS feeds are open to an honest UA.** Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee, Personio (XML), Breezy, Teamtailor (RSS) and Workday (`cxs` JSON) all answered 200 [P-disc-*]. Single-job endpoints give a clean 200 for open jobs and 404 for missing ones on Greenhouse, Lever, SmartRecruiters and Workday [P-gh-api-*, P-lever-api-*, P-sr-api-*, P-workday-cxs-*].
3. **Soft 404s are common.** A missing item often redirects to a listing page with status 200: Greenhouse `?error=true` (spec §16.1), Workable `?not_found=true`, Breezy to the board root, Teachable to the school homepage [P-workable-bogus, P-breezy-bogus, P-teachable-bogus]. Posh and Universe return 200 for nonexistent events [P-posh-bogus, P-universe-bogus]. The tier-3 "redirect to listing = moved" rule needs per-host patterns, and a bare 200 must never count as Fresh on single-page-app (SPA) hosts.
4. **Hard walls for an honest UA** (so Can't check): Kickstarter, Indiegogo and Udemy (Cloudflare "Just a moment", 403); AXS and See Tickets (403); Ticketmaster event pages (401 "Let's Get Your Identity Verified"); Indeed (401 "Authenticating"); Welcome to the Jungle (403 from CloudFront); and the one Thinkific school probed (403 "Your request is blocked").
5. **robots.txt disallows LinkedIn and Facebook** for a generic bot, LinkedIn including `/jobs/view/` [P-robots-linkedin, P-robots-facebook]. Classify both as Can't check and don't fetch them.
6. **Zoom webinar links work at tier 3.** A live recurring webinar returned 200; a one-off webinar from Feb 2026 returned 404 "Page Not Found" [P-zoom-webinar, P-zoom-ended?].
7. **Personio caution.** A job listed in Personio's own XML feed returned 404 on both `.de` and `.com` job pages [P-personio-page, P-personio-com]. Until that is explained, don't treat a Personio page 404 as Stale.

## Summary table

Tiers: 1 = official API or feed, 2 = JSON-LD, 3 = HTTP status or redirect, 4 = page hints. Priorities: **MVP** (by Nov 7), **Final** (by Nov 11), **Stretch**, **v2**, **Can't** (Can't check).

| Platform | Link shapes | Stale states | Best signal | Tier | Probe result | Auth | Recommendation | Effort |
|---|---|---|---|---|---|---|---|---|
| Eventbrite | `eventbrite.<tld>/e/<slug>-tickets-<id>` | cancelled, sold out, sales ended, event over | JSON-LD Event + Offer (`availabilityEnds`); API `GET /v3/events/{id}/` | 2 (1 optional) | 200, Event JSON-LD; ended event still Scheduled; bad ID 404 | API: free private token | **MVP** via JSON-LD + event-over rule; API Stretch | S |
| Luma | `lu.ma/<slug>`, `luma.com/<slug>` | event over, cancelled, sold out (unverified) | JSON-LD Event + Offer | 2 | 200 JSON-LD; past events Scheduled + InStock; bad slug 404 | API: Luma Plus, own calendar only | **MVP** (JSON-LD + event-over) | S |
| Meetup | `meetup.com/<group>/events/<id>` | cancelled, event over | JSON-LD Event | 2 | 200 JSON-LD; bad ID 404 | GraphQL needs OAuth | **MVP** | S |
| Ticketmaster | `ticketmaster.<tld>/<slug>/event/<id>` | canceled, postponed, rescheduled, offsale | Discovery API `dates.status.code` | 1 | pages 401 identity wall; API 401 without key | free key, 5000/day | **Final** if ToS fits, else Can't | M |
| Universe | `universe.com/events/<slug>-<ID>` | as Ticketmaster | Discovery API (covers Universe) | 1 | SPA, bad slug 200 | TM key | with Ticketmaster | S |
| Dice | `dice.fm/event/<id or slug>` | event over, sold out | HTTP status | 3 | 200, no JSON-LD; bad ID 404 | none | **MVP** (generic HTTP) | S |
| Tito | `ti.to/<account>/<event>` | event over, sold out | HTTP; tickets load in a JS widget | 3 | 200 (one timeout); past event still 200; bad 404 | Admin API is owner-only | **MVP** (HTTP only) | S |
| Humanitix | `events.humanitix.com/<slug>` | as above | HTTP status | 3 | SPA 200; bad slug 404 | API key, organiser-scoped | **MVP** (HTTP) | S |
| Partiful | `partiful.com/e/<id>` | deleted, cancelled | HTTP status | 3 | 200, no Event JSON-LD; bad ID 404 | none | **MVP** (HTTP) | S |
| Posh | `posh.vip/e/<slug>` | as above | none reliable (soft 404) | 4 | live and bad both 200 | none | **v2** (Can't check) | – |
| See Tickets | `seetickets.com/event/...` | sold out, cancelled | – | – | 403 | – | **Can't** | – |
| AXS | `axs.com/events/<id>/...` | sold out, cancelled | – | – | 403 Cloudflare | – | **Can't** | – |
| Zoom | `*.zoom.us/webinar/register/WN_*`, `/meeting/register/` | webinar over or deleted | HTTP 404 | 3 | live 200; ended 404; bad 404 | none | **MVP** (HTTP) | S |
| Facebook Events | `facebook.com/events/<id>` | cancelled, over | – | – | login wall; robots disallows | Events API closed | **Can't** | – |
| Greenhouse | `boards.greenhouse.io`, `job-boards.greenhouse.io/<board>/jobs/<id>`, `?gh_jid=` | closed | `boards-api.greenhouse.io/v1/boards/<b>/jobs/<id>` | 1 | 200 / bad 404 | none | **MVP** (as spec) | S |
| Lever | `jobs.lever.co/<site>/<uuid>` (`jobs.eu.lever.co`) | closed | `api.lever.co/v0/postings/<site>/<id>` | 1 | 200 / bad 404; one 10 s timeout | none | **MVP** | S |
| Ashby | `jobs.ashbyhq.com/<org>/<uuid>` | closed | posting-api job-board list | 1 | list 200; bad page 404 | none | **MVP** | S |
| SmartRecruiters | `jobs.smartrecruiters.com/<company>/<id>[-slug]` | closed | `api.smartrecruiters.com/v1/companies/<c>/postings/<id>` (`active`) | 1 | 200 `active:true`; bad 404 | none needed in probe | **Built** (Nov 8, decision log 5.81) | S |
| Workable | `apply.workable.com/<acct>/j/<code>`, `apply.workable.com/j/<code>`, `<acct>.workable.com/jobs/<n>` | closed | `apply.workable.com/api/v1/accounts/<a>/jobs/<code>` (`state`) | 1 (undocumented) | 200 `state:published`; bad page redirects to `?not_found=true` | none | **Final** (redirect rule + API) | S |
| Recruitee | `<co>.recruitee.com/o/<slug>` or custom domain `/o/<slug>` | closed | `<co>.recruitee.com/api/offers/` | 1 | 200; page redirects to custom domain; bad 404 | none | **Built** for `*.recruitee.com/o/<slug>` (Nov 8, 5.81) | S |
| Teamtailor | `<co>.teamtailor.com/jobs/<id>-<slug>` or custom domain | closed | HTTP 404; `jobs.rss` | 3 (1) | page 200 (small shell); bad 404; RSS 200 | API key for full API | **Final** (HTTP) | S |
| Personio | `<co>.jobs.personio.de/job/<id>` (`.com`) | closed | `/xml` feed | 1 | XML 200; listed job page 404 (!) | none | **Stretch** (feed only, never page 404) | S |
| Breezy HR | `<co>.breezy.hr/p/<id>-<slug>` | closed | `<co>.breezy.hr/json`; bad page redirects to root | 1 | 200; bad page redirects to board | none | **Stretch** | S |
| Workday | `<t>.wd<n>.myworkdayjobs.com/[<lang>/]<site>/job/<loc>/<title>_<req>` | closed | `/wday/cxs/<t>/<site>/job/...` JSON | 1 (undocumented) | page shell 200; cxs 200 `posted:true`; bad 404 | none | **Final** (biggest enterprise ATS) | M |
| iCIMS | `careers-<co>.icims.com/jobs/<id>/job` | closed | HTTP status (unverified) | 3 | bad tenant 404 | no public API | **v2** | – |
| BambooHR | `<co>.bamboohr.com/careers/<id>` | closed | `/careers/list` (undocumented) | 1? | not probed | – | **v2** | – |
| JazzHR | `<co>.applytojob.com/apply/<id>` | closed, account inactive | HTTP + page text | 3/4 | inactive account: 200 "no longer active" | API key | **v2** | – |
| LinkedIn Jobs | `linkedin.com/jobs/view/<id>` | closed | – | – | robots disallows | – | **Can't** | – |
| Indeed | `indeed.com/viewjob?jk=`, `/rc/clk` | closed | – | – | 401 bot wall | – | **Can't** | – |
| Wellfound | `wellfound.com/jobs/<id>-<slug>` | closed | JSON-LD JobPosting + HTTP 404 | 2/3 | 200 JobPosting; bad 404 | none | **Final** (HTTP) | S |
| Welcome to the Jungle | `welcometothejungle.com/<lang>/companies/<c>/jobs/<slug>` | closed | – | – | 403 CloudFront | – | **Can't** | – |
| Kickstarter | `kickstarter.com/projects/<creator>/<slug>` | ended, cancelled, suspended | – | – | 403 Cloudflare (page and oEmbed) | no public API | **Can't** | – |
| Indiegogo | `indiegogo.com/projects/<slug>` | ended | – | – | 403 Cloudflare | – | **Can't** | – |
| GoFundMe | `gofundme.com/f/<slug>` | removed, donations off (unverified) | HTTP 404 | 3 | 200 (slug redirect); bad 404 | no public API | **MVP** (HTTP) | S |
| Patreon | `patreon.com/<name>`, `/c/<name>`, `/cw/<name>` | deleted or suspended creator | HTTP 404 | 3 | 200 (redirect to `/cw/`); bad 404 | API is creator OAuth | **MVP** (HTTP) | S |
| Teachable | `<school>.teachable.com/p/<slug>`, `/courses/<id>`, custom domains | unpublished, enrolment off | redirect to homepage; `enrollments_enabled` in page | 3/4 | 200; bad slug redirects to `/` | owner API | **Final** (redirect rule) | S |
| Thinkific | `<school>.thinkific.com/courses/<slug>` | unpublished | – | – | 403 "request is blocked" | owner API | **Can't** (re-test another school) | – |
| Kajabi | `<site>.mykajabi.com/...`, custom domains | offer removed | HTTP 404 | 3 | bad subdomain 404 | owner API | **MVP** (generic HTTP) | S |
| Podia | `<store>.podia.com/<slug>` | removed | HTTP 404 | 3 | bad subdomain 404 | – | **MVP** (generic HTTP) | S |
| Maven | `maven.com/<instructor>/<course>` | course removed, cohort closed (text) | HTTP 404 | 3 | 200, no JSON-LD; bad 404 | none | **MVP** (HTTP) | S |
| Udemy | `udemy.com/course/<slug>/` | course retired | – | – | 403 Cloudflare | affiliate API closed to new clients | **Can't** | – |
| Calendly | `calendly.com/<user>/<event>`, `/d/<id>` | event type off or deleted, user gone | HTTP 404 | 3 | live is a 1 KB SPA shell; bad user 404; bad event 404 | owner API | **MVP** (HTTP), "turned off" unverified | S |
| Cal.com | `cal.com/<user>/<event>` (307 to `i.cal.com`) | event deleted | HTTP 404 | 3 | 200; bad event 404 | owner API key | **MVP** (HTTP) | S |

## Events

**Eventbrite.** JSON-LD on live pages has `eventStatus`, `startDate`, `endDate` and `AggregateOffer` with `availability` and `availabilityEnds` [P-eventbrite-live, P-eventbrite-live2]. A 2024 event still says `EventScheduled` with no offers in its JSON-LD. Only the page text ("Sales ended", "Event ended") and an embedded non-schema field `salesStatus: "sales_ended"` reveal the end [P-eventbrite-ended]. A bad ID returns 404 [P-eventbrite-bogus]. robots.txt allows `/e/` [P-robots-eventbrite].

The official API exposes `GET /events/{event_id}/` (https://www.eventbrite.com/platform/api). Per the API terms, the limit is 1000 calls per hour per OAuth token; you may not store data about past events; you must link to the Eventbrite event page; and you may not build a product that competes with Eventbrite (https://www.eventbrite.com/support/articleredirect?anum=8483). Event status values and `ticket_availability` are unverified here because the docs page did not render them, and no token was used. Scale: about 4.6 million events and 258 million tickets in 2025 (https://www.sec.gov/Archives/edgar/data/1475115/000147511526000005/eb-20251231.htm). Buffer's own guides recommend promoting events on social (https://buffer.com/library/social-media-event-marketing/).

**Luma.** Pages carry Event + Offer JSON-LD [P-luma-live]. Past events keep `EventScheduled` + `InStock` [P-luma-past]. The official API needs Luma Plus and is scoped to your own calendar (https://docs.luma.com/reference/getting-started-with-your-api), so it doesn't fit. `api.lu.ma/url` answered but is undocumented; don't use it. Usage evidence: weak (no public figures found).

**Meetup.** Event JSON-LD with `eventStatus` and dates [P-meetup-live]. A bad ID returns 404 [P-meetup-bogus]. The GraphQL API needs an OAuth token and allows 500 points per 60 s (https://www.meetup.com/api/guide/). Whether cancelled events emit `EventCancelled` is unverified.

**Ticketmaster and Universe.** Event pages return 401 with an identity-verification wall to the honest UA [P-tm-live, P-tm-cancelled]. The listing page did carry `EventCancelled` in JSON-LD [P-disc-ticketmaster], but event pages can't be read. The Discovery API needs a key, gives 5000 calls a day at 5 per second (https://developer.ticketmaster.com/products-and-docs/apis/getting-started/), has `/discovery/v2/events/{id}`, uses `dates.status.code` values onsale, offsale, canceled, postponed and rescheduled, and covers Universe (https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/). Read the Partner/General Terms before use (unverified). Map canceled to unavailable; postponed and rescheduled to informational, as in spec §7.

**Dice, Tito, Humanitix, Partiful.** None had Event JSON-LD on the probed pages. All return 404 for bad IDs [P-dice-bogus, P-tito-bogus, P-humanitix-bogus, P-partiful-bogus], so tier 3 catches deleted events. Tito's past (Sept 2026) event page still returned 200 [P-tito-past], so "over" needs the dates, which Tito does not expose in structured form. Humanitix has a read-only API with a per-account `x-api-key`, so it only works for organisers' own events (https://help.humanitix.com/en/articles/8888275-public-api-documentation).

**Posh, Universe pages.** These are SPAs that return 200 for nonexistent slugs [P-posh-bogus, P-universe-bogus], so no checker can work from the page.

**See Tickets, AXS.** Both return 403 even on the homepage [P-disc-seetickets, P-disc-axs]. Can't check.

**Zoom.** The register page for a live recurring webinar is 200, with `registerVO` JSON on the page [P-zoom-webinar]. A Feb 2026 one-off webinar is 404 [P-zoom-ended?]. Whether Zoom 404s at the end time or later on deletion is unverified, so the check proves "gone" but not exactly when.

**Facebook Events.** The page is a login wall and robots.txt disallows generic bots [P-facebook-event, P-robots-facebook]. Public event access through the Graph API was removed in April 2018 (https://developers.facebook.com/blog/post/2018/04/04/facebook-api-platform-product-changes/).

## Jobs

**Greenhouse, Lever, Ashby.** The board API GET endpoints are public; a single job is at `/v1/boards/{board_token}/jobs/{job_id}` (https://docs.greenhouse.io/job-board.html). Lever's base is `api.lever.co/v0/postings/`, with an EU host at `api.eu.lever.co`, and `GET /v0/postings/SITE/POSTING-ID` returns a single posting (https://github.com/lever/postings-api). The Ashby API returns "all currently published Job Postings" and includes `isListed`, so unlisted jobs reachable only by direct link may appear with `isListed:false` (https://developers.ashbyhq.com/docs/public-job-posting-api). Lever's page and API each timed out once at 10 s and then answered [P-lever-page, P-lever-page-retry]: a timeout must mean Can't check. Lever and Wellfound JobPosting JSON-LD has `datePosted` but no `validThrough` [P-lever-page-retry, P-wellfound-job].

**SmartRecruiters.** Documented endpoints: `GET https://api.smartrecruiters.com/v1/companies/{companyIdentifier}/postings` and `.../postings/{postingId}` (https://developers.smartrecruiters.com/docs/endpoints). In the probe these answered with no key: `active:true`, `visibility:PUBLIC`, and 404 for a bad ID [P-sr-api-job, P-sr-api-bogus]. The docs mention API key or OAuth auth for the Posting API (https://developers.smartrecruiters.com/docs/posting-api), so keyless access may change. Ownership: SAP acquired SmartRecruiters in 2025 (vendor blog, unverified).

**Workable.** The help centre documents public `www.workable.com/api/accounts/{subdomain}` for published jobs (https://help.workable.com/hc/en-us/articles/115012771647). In the probe it redirected to `apply.workable.com/api/v1/widget/accounts/…` [P-disc-workable-doc]. The single-job `api/v1/accounts/<a>/jobs/<code>` returned `state: "published"` [P-workable-api-job] but is undocumented. A bad job page redirects to `/<acct>/?not_found=true`, which is a reliable "moved" pattern [P-workable-bogus].

**Recruitee.** `GET https://{company}.recruitee.com/api/offers/` takes no auth and returns `status`, `careers_url` and `slug` (https://docs.recruitee.com/reference/offers). Pages redirect to the company's custom domain; a bad slug returns 404 [P-recruitee-page, P-recruitee-bogus]. Match by host `*.recruitee.com` or by path `/o/<slug>` together with the feed.

**Teamtailor.** A bad job returns 404 and the RSS feed is public [P-teamtailor-bogus, P-teamtailor-rss]. RSS documentation not found (unverified).

**Personio.** XML feed at `myaccount.jobs.personio.de/xml` (https://developer.personio.de/docs/retrieving-open-job-positions). See finding 7.

**Breezy.** The `/json` feed answered [P-disc-breezy]. It is undocumented: third parties disagree on its URL (https://jobspipe.dev/sources/breezy.md). A bad page redirects to the board root [P-breezy-bogus].

**Workday.** The page is a JS shell, but the `cxs` JSON gives `posted`, `canApply` and `startDate`, and a bad ID returns 404 [P-workday-cxs-job, P-workday-cxs-bogus]. robots.txt allows both [P-robots-workday]. The API is undocumented. Workday runs on over 40% of the Fortune 500 (Jobscan 2026: https://www.jobscan.co/blog/fortune-500-use-applicant-tracking-systems/).

**BambooHR, JazzHR, iCIMS.** BambooHR has no official public jobs API; `/careers/list` is undocumented (https://jobspipe.dev/sources/bamboohr.md). JazzHR's inactive-account page returns 200 with "This account is no longer active" [P-jazz-page]. Neither JazzHR nor iCIMS has a public jobs API (unverified).

**LinkedIn, Indeed, WTTJ.** See findings 4 and 5. Wellfound job pages are fetchable [P-wellfound-job].

**ATS share** (evidence is mixed by method). Across 13,130 companies in Jobscan's data: Greenhouse 19.0%, Workday 17.5%, Lever 15.6%, iCIMS 14.4% (https://www.jobscan.co/blog/fortune-500-use-applicant-tracking-systems/). Among 800 top employers: Workday 29.4%, Greenhouse 22.0%, Ashby 5.1% (https://resumegeni.com/research/ats-market-share-2026; vendor research, weak). How often these links appear in Buffer posts: no data found. Buffer's resources cover event promotion but not job posts (https://buffer.com/library/social-media-event-marketing/).

## Fundraising and memberships

**Kickstarter, Indiegogo.** Both return 403 Cloudflare, including Kickstarter's oEmbed [P-kickstarter-project, P-kickstarter-oembed, P-indiegogo-project]. This matches spec §16.1. Can't check.

**GoFundMe.** A renamed slug redirects to the new slug with 200; a bad slug returns 404 "Fundraiser not found" [P-gofundme-live, P-gofundme-bogus]. There is no Donation or Offer JSON-LD, and no "donations off" field was found in the HTML (unverified). Use tier 3.

**Patreon.** `/name` redirects to `/cw/name` with 200 and ProfilePage JSON-LD; a bad name returns 404 [P-patreon-live, P-patreon-bogus]. Tier 3.

## Courses and booking

**Teachable.** A bad `/p/` slug redirects to the school homepage [P-teachable-bogus], so add a redirect rule. The live page embeds `enrollments_enabled` (tier 4 only) [P-teachable-live].

**Thinkific.** 403 on the one school probed [P-thinkific-live]. **Kajabi, Podia.** A bad subdomain returns 404 [P-kajabi-bogus, P-podia-bogus]. A real deleted offer is unverified.

**Maven.** No JSON-LD; a bad course returns 404 [P-maven-live, P-maven-bogus].

**Udemy.** 403 Cloudflare. New Affiliate API access was reportedly closed on 2025-01-01 (third-party: https://apis.io/providers/udemy/).

**Calendly.** A bad user and a bad event type both return 404 server-side [P-calendly-bogus-user, P-calendly-bogus-event]. The live page is a 1 KB SPA shell. A turned-off event type shows an "invalid link" page per a community thread (https://community.calendly.com/how-do-i-40/no-longer-available-2573); its status code is unverified. Help centre: turning off an event type stops bookings (https://calendly.com/help/how-to-organize-and-manage-your-event-types).

**Cal.com.** 307 redirect to `i.cal.com`; live 200; bad event 404 [P-cal-live-retry, P-cal-bogus-retry].

## Recommended priority

- **MVP (Nov 7):** keep Greenhouse, Lever, Ashby and JSON-LD as specced, and **add the event-over rule** plus `Offer.availabilityEnds` (finding 1). The generic tier-3 checker covers Zoom, Calendly, Cal.com, Dice, Tito, Humanitix, Partiful, Meetup, Maven, GoFundMe, Patreon, Kajabi, Podia and Wellfound with no extra code. Add a host deny-list (LinkedIn, Facebook) and a list of hosts known to be walled, which always return Can't check.
- **Final (Nov 11):** SmartRecruiters, Workday `cxs`, Workable (API + `?not_found=true`), Recruitee feed, Teamtailor; per-host soft-404 redirect patterns (Workable, Breezy, Teachable, Greenhouse); and the Ticketmaster Discovery API if its terms allow it.
- **Stretch:** Eventbrite API (`salesStatus`, sold out), Breezy `/json`, Personio XML.
- **v2:** BambooHR, iCIMS, JazzHR, Posh, Universe pages, Humanitix and Luma organiser APIs.
- **Can't check:** Kickstarter, Indiegogo, Udemy, Thinkific (one school tested), AXS, See Tickets, Ticketmaster pages, Indeed, LinkedIn, Facebook, Welcome to the Jungle.

**Risks.** SPA hosts return 200 for garbage, so a bare 200 must map to "Fresh (page loads)", never to Fresh, on SPA hosts. Undocumented endpoints (Workday `cxs`, Workable v1, Breezy, BambooHR) can change without notice. 10 s timeouts happened on Lever and Tito. Event-over timezone and multi-day edge cases need table tests.

## Live probe table (2026-10-28)

| Label | URL (shortened) | Status | Final URL (if different) | Structured data | Challenge |
|---|---|---|---|---|---|
| eventbrite-live | eventbrite.com/e/…-1991730730230 | 200 | – | EducationEvent, AggregateOffer; Scheduled; InStock; availabilityEnds | none |
| eventbrite-live2 | eventbrite.com/e/…-2002391067586 | 200 | – | SocialEvent; Scheduled; InStock | none |
| eventbrite-ended | eventbrite.com.au/e/…-914938765477 | 200 | – | EducationEvent; **Scheduled**, 2024 dates; no offers; `salesStatus:sales_ended` | none |
| eventbrite-bogus | eventbrite.com/e/…-1000000000001 | 404 | – | – | none |
| luma-live | luma.com/7w6gubxp | 200 | – | Event, Offer; Scheduled; InStock | none |
| luma-past | lu.ma/pefid7ro | 200 | luma.com/pefid7ro | Event; **Scheduled + InStock**, May 2025 | none |
| luma-past2 | lu.ma/rt3juzrm | 200 | luma.com/rt3juzrm | same as above | none |
| luma-bogus | luma.com/zzlastcallzz | 404 | – | – | none |
| meetup-live | meetup.com/…/events/315723375 | 200 | trailing `/` | Event; Scheduled; dates | none |
| meetup-bogus | meetup.com/nepalcloudpro/events/999999999 | 404 | – | – | none |
| disc-ticketmaster | ticketmaster.com/discover/concerts | 200 | – | MusicEvent; includes EventCancelled | none |
| tm-live / tm-cancelled / tm-past-cancelled | ticketmaster.com/…/event/<id> | 401 | – | – | identity-verification wall |
| tm-api-nokey | app.ticketmaster.com/discovery/v2/events/<id>.json | 401 | – | – | key required |
| dice-live | dice.fm/event/6a96e4d7… | 200 | dice.fm/event/923aad-ally-pally-… | none | none |
| dice-bogus | dice.fm/event/000… | 404 | – | – | none |
| tito-live | ti.to/eeca/eeconf-2026 | timeout, then 200 | – | none | none |
| tito-past | ti.to/rtcon/rtcon-2026 (Sept 2026) | 200 | – | none | none |
| tito-bogus | ti.to/zzlastcallzz/zz-2026 | 404 | – | – | none |
| humanitix-live / bogus | events.humanitix.com/… | 200 / 404 | – | none | none |
| partiful-live / bogus | partiful.com/e/… | 200 / 404 | – | BreadcrumbList only | none |
| universe-bogus | universe.com/events/lastcall-test-ABC123 | **200** | – | none (SPA) | none |
| posh-live / posh-bogus | posh.vip/e/… | 200 / **200** | – | none | AWS WAF script present, not blocking |
| disc-seetickets / seetickets-event | seetickets.com | 403 | – | – | blocked |
| disc-axs / axs-event | axs.com | 403 | – | – | Cloudflare |
| zoom-webinar | us02web.zoom.us/webinar/register/WN_419z… | 200 | – | `registerVO` JSON | none |
| zoom-ended? | scarboroughschools.zoom.us/webinar/register/WN_HRfk… (Feb 2026) | 404 | – | – | none |
| zoom-bogus | us02web.zoom.us/webinar/register/WN_zzz… | 404 | – | – | none |
| facebook-event | facebook.com/events/1234567890123456/ | 200 | – | none | login wall; robots disallow |
| gh-api-job / gh-api-bogus | boards-api.greenhouse.io/v1/boards/discord/jobs/… | 200 / 404 | – | JSON | none |
| lever-page | jobs.lever.co/palantir/6ed76ce8… | timeout, then 200 | – | JobPosting, datePosted, no validThrough | none |
| lever-api-job / lever-api-bogus | api.lever.co/v0/postings/palantir/… | timeout, then 200 / 404 | – | JSON | none |
| ashby-bogus | jobs.ashbyhq.com/linear/0000… | 404 | – | – | none |
| sr-page | jobs.smartrecruiters.com/smartrecruiters/744000158214075 | 200 | – | none | none |
| sr-api-job / sr-api-bogus | api.smartrecruiters.com/…/postings/<id> | 200 / 404 | – | `active`, `visibility` | none |
| workable-page | apply.workable.com/huggingface/j/81B46579FE/ | 200 | – | none (SPA) | none |
| workable-bogus | apply.workable.com/huggingface/j/0000000000/ | 200 | …/huggingface/?not_found=true | – | none |
| workable-api-job | apply.workable.com/api/v1/accounts/huggingface/jobs/81B46579FE | 200 | – | `state: published` | none |
| disc-workable-doc | www.workable.com/api/accounts/huggingface | 200 | apply.workable.com/api/v1/widget/accounts/huggingface | JSON | none |
| recruitee-page | vandebron.recruitee.com/o/manager-backoffice | 200 | werkenbij.vandebron.nl/o/… | none | none |
| recruitee-bogus | vandebron.recruitee.com/o/zz-… | 404 | werkenbij.vandebron.nl/o/… | – | none |
| teamtailor-page / bogus | career.teamtailor.com/jobs/… | 200 / 404 | – | none | none |
| teamtailor-rss | career.teamtailor.com/jobs.rss | 200 | – | RSS | none |
| disc-personio | personio.jobs.personio.de/xml | 200 | – | XML (job 1834171) | none |
| personio-page / personio-com | personio.jobs.personio.{de,com}/job/1834171 | **404** | – | – | none |
| breezy-page | breezy.breezy.hr/p/98323abf2296-employee-12 | 200 | – | none | none |
| breezy-bogus | breezy.breezy.hr/p/000…-zz | 200 | breezy.breezy.hr/ | – | none |
| workday-page | nvidia.wd5.myworkdayjobs.com/en-US/…_JR2028777 | 200 | – | JS shell | none |
| workday-cxs-job / bogus | …/wday/cxs/nvidia/NVIDIAExternalCareerSite/job/… | 200 / 404 | – | `posted`, `canApply` | none |
| jazz-page | jazzhr.applytojob.com/apply | 200 | – | text "no longer active" | none |
| icims-page | careers-icims.icims.com/jobs/1/job | 404 | – | – | none |
| linkedin-job | linkedin.com/jobs/view/4000000000/ | 404 | – | – | robots disallow (not fetched again) |
| indeed-job | indeed.com/viewjob?jk=… | 401 | – | – | "Authenticating..." wall |
| wellfound-job / bogus | wellfound.com/jobs/4105623-… | 200 / 404 | – | JobPosting, datePosted | none |
| wttj-jobs | welcometothejungle.com/en/companies/…/jobs | 403 | – | – | CloudFront |
| kickstarter-project / oembed | kickstarter.com/projects/elanlee/exploding-kittens | 403 | – | – | Cloudflare |
| indiegogo-project | indiegogo.com/projects/… | 403 | – | – | Cloudflare |
| gofundme-live | gofundme.com/f/2026-wildfire-relief-fund | 200 | gofundme.com/f/wildfire-relief-fund-2026 | WebPage, Organization | none |
| gofundme-bogus | gofundme.com/f/zz-… | 404 | – | – | none |
| patreon-live / bogus | patreon.com/ReShadeGOD | 200 / 404 | patreon.com/cw/ReShadeGOD | ProfilePage | none |
| teachable-live | gpn.teachable.com/p/digital-funnel-academy | 200 | – | `enrollments_enabled` in page | none |
| teachable-bogus | gpn.teachable.com/p/zz-… | 200 | gpn.teachable.com/ | – | none |
| thinkific-live | course-site.thinkific.com/courses/example-flagship | 403 | – | – | "request is blocked" |
| kajabi-bogus / podia-bogus | zzlastcallzz.{mykajabi,podia}.com | 404 | – | – | none |
| maven-live / bogus | maven.com/parlance-labs/… | 200 / 404 | – | none | none |
| udemy-course | udemy.com/course/the-web-developer-bootcamp/ | 403 | – | – | Cloudflare |
| calendly-guess | calendly.com/calendly-demo/30min | 200 | – | 1 KB SPA shell | none |
| calendly-bogus-user / bogus-event | calendly.com/… | 404 / 404 | – | – | none |
| cal-live-retry / cal-bogus-retry | cal.com/peer, cal.com/peer/zz-… | 200 / 404 | i.cal.com/peer/15?user=peer; i.cal.com/… | – | none |

## Open questions

1. **Event-over rule (ADR needed).** Does a post whose link points at an event that has already ended count as Stale, Informational, or a new "Over" reason? Compare against `dueAt` or now? Use `endDate`, or `startDate` + N hours when `endDate` is missing?
2. Does Eventbrite's JSON-LD show `SoldOut` for sold-out events, or does sold-out appear only in `salesStatus`? There was no sold-out sample (unverified).
3. Ticketmaster Discovery API terms: is checking event status for a user's own posts allowed? Is attribution needed? Free key approval time?
4. Why does Personio 404 a job that is in its XML feed? Try a second customer before using Personio pages.
5. What status does Calendly return for a turned-off (not deleted) event type? This needs a test account.
6. Does Zoom return 404 at the webinar's end, or only later when the webinar is deleted?
7. Should Lastcall obey robots.txt globally? Recommended: yes, and add it to spec §11 fetch etiquette.
8. Do SmartRecruiters' keyless posting endpoints carry terms that forbid this use? The docs mention key or OAuth auth.
