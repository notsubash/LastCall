# Open questions, decisions and experiments

Update this file as answers arrive. Before assuming anything listed here, check its status.

## Facts to record
| Fact | Value |
|---|---|
| App client ID (public) | _phase 0, W0.1_ |
| Production domain | _phase 0, W0.2_ |
| Throwaway channels | Bluesky ✅ (run 1), Mastodon _todo_ |
| Second Buffer account (judge or other user) | _todo_ |

## Questions for Buffer (Discord `#buffer-commit-support` or office hours, Tue and Thu)

| # | Question | Why it matters | Priority | Status / answer |
|---|---|---|---|---|
| Q1 | Is there a reuse grace window for refresh tokens, so a retry after a lost response is safe? | TS-5: without one, a timeout forces "uncertain" then reconnect | High | Open |
| Q2 | What's the exact access-token lifetime? Is it always 3600 seconds? | Refresh cadence, TS-9 threshold (30 per day) | Med | Open |
| Q3 | Does revoking a grant also invalidate access tokens already issued? | Detecting revocation; TS-8 | Low | Docs say "all tokens invalidated" on user revoke; confirm for reuse-revocation |
| Q4 | Is `saveToDraft` on a scheduled post the intended way to unschedule it? Does restoring keep a queue-slot post in its slot? | ADR-0001, L7 | Med | Open |
| Q5 | `editPost` rejects edits without `text`, though the reference says omitted fields are kept. Is that intended? Must `assets` or `metadata` be resent? | Invariant 3, L21, L22 | Med | Open (run 5: assets survive text-only edits) |
| Q6 | Will tags (experimental) change before or during judging (through December)? | L12 | Med | Open |
| Q7 | Can judges' usage be excluded from, or reset in, the app client's shared limits during judging? | L13 | High | Open. Ask again before Nov 13 |
| Q8 | **New.** `createTag` requires organization admin. Does *attaching* an existing tag (`tagIds` on `editPost`) also require admin? What do non-admin team members see? | P3-11 tagless fallback; agency persona | High | Open |
| Q9 | **New.** What's the maximum `first` for `posts`? | Sync cost (P1-02) | Med | Test in W0.5 |
| Q10 | **New.** Can channels be fetched in the same query as organizations (nested), to save a request on sign-in? | Judge path budget (9 vs 8 requests) | Low | Test in W0.5 |
| Q11 | **New.** Do `RateLimit` and `RateLimit-Policy` headers report the **app client's** shared pool (vs the user's)? | Budget governor accuracy | Med | Observe in W0.5 |
| Q12 | **New.** On channels requiring approval, `needsApproval` conflicts with `saveToDraft: false`. How should an app restore a held post there? | Restore failures on approval channels | Med | Open |

## Decisions pending (yours)

| # | Decision | Recommendation | Deadline | Status |
|---|---|---|---|---|
| D1 | Stack and hosting | ADR-0002 option A (Node + Hono + SQLite on Fly or Railway), unless the probe favours Workers | Oct 29 noon | Open |
| D2 | Marketplaces (Amazon answers 200 with no data) → "Fresh (page loads)" per §8 rule 7, or Can't check per §3? | A host list (`amazon.*`, `etsy.com`, `kickstarter.com`, …) forces **Can't check** with the reason "marketplace blocks checks". Amend §8 rule 7 | Phase 2 start (Nov 1) | Open |
| D3 | How the judge sees "Held" when auto-hold is off by default | A pre-ticked sample-post option creates an auto-hold rule **scoped to the demo-shop host** | Phase 4 start (Nov 6) | Open |
| D4 | The checker User-Agent must identify Lastcall (FR-D2); the probe used a Chrome UA | Re-probe with the Lastcall UA (W0.3). Accept the coverage it gives; never spoof | Oct 29 | Open |
| D5 | Product name and domain (Lastcall, Sellby, Keepfresh, Stalecheck) | Whichever has a clean `.com` or `.app` and no trademark clash | Oct 28–29 | Open |
| D6 | Email provider | Resend (free tier is enough; has a Claude plugin) or Postmark | Oct 29 | Open |
| D7 | Repo visibility | Public from G1, for build-in-public credibility. Secrets are never in the repo either way | Oct 31 | Open |
| D8 | Phase-0 sequencing (spec §18 vs §19 conflict) | Probe on Oct 29 morning, decide by noon (adopted in the roadmap) | — | Adopted |
| D9 | Token owner timing | Core in phase 1, fault injection in phase 3 (adopted in the roadmap) | — | Adopted |
| D10 | Static demo shop timing | Static in phase 2 as a fixture, public toggles in phase 4 (adopted) | — | Adopted |
| D11 | The judge path vs §8.4 (restore needs 2 Fresh checks ≥ 5 minutes apart, but the path must take < 2 minutes) | The judge uses "Restore now" (a manual restore is allowed by §8.4). Keep §8.4 unchanged | Phase 4 start | Open |
| D12 | Where the nightly accuracy harness runs | A cron job on the production host (no extra service) writing reports to storage; GitHub Actions if the repo is public | Phase 2 | Open |

## Cheap experiments still to run

| # | Experiment | Cost | Phase | Result |
|---|---|---|---|---|
| E1 | Bluesky link card or thread `metadata` survives a text-only hold and restore | ~6 req | 0 (W0.5) | |
| E2 | Queue-slot post (`QUEUE_TEST=1`): same time and `shareMode` after hold and restore? | ~8 req | 0 (W0.5) | |
| E3 | Hold and restore with the OAuth app token | ≤ 8 req | 0 (W0.7) | |
| E4 | `posts(first: 100/250)` page size | 2 req | 0 | |
| E5 | Organizations + channels in one query | 1 req | 0 | |
| E6 | YouTube oEmbed for a private and a deleted video on your channel (401 vs 403 vs 404) | 0 Buffer req | 0–2 | |
| E7 | Probe from host egress, browser UA vs Lastcall UA | 0 Buffer req | 0 (W0.3) | |
| E8 | Free plan allows 3 channels | 0 | 0 | |
| E9 | Squarespace and Wix product pages: JSON-LD availability present? (spec §16.1 context) | 0 | 2 | |
