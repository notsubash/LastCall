# Open questions, decisions and experiments

Update this file as answers arrive. Before assuming anything listed here, check its status.

## Facts to record
| Fact | Value |
|---|---|
| App client ID (public) | qvc0k6j8tQgExL5nsnXdaA5SErKVZNIFarGCOQHV9JK |
| `APP_HOST` (app) | `lastcall.subash-pandey.com`. Vercel DNS A record → Hetzner server `91.99.103.47` (2026-10-30) |
| `SHOP_HOST` (demo shop) | `lastcall-shop.subash-pandey.com` (chosen 2026-10-30). A record → `91.99.103.47` and a Caddyfile site block: _todo in phase 1, Task 12_ |
| DNS | `subash-pandey.com` uses Vercel DNS (`ns1/ns2.vercel-dns.com`), checked 2026-10-28. an A record to the server is free and don't touch the portfolio |
| `Account` fields | `id email backupEmail avatar createdAt organizations timezone name preferences connectedApps`. **`email` exists**, so emails need no extra prompt (reference, 2026-10-28) |
| `Organization` fields | `id channelCount limits members name ownerEmail shouldEnforce2FASetup`. **No nested `channels`** (reference, 2026-10-28) |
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
| Q8 | `createTag` requires organization admin. Does *attaching* an existing tag (`tagIds` on `editPost`) also require admin? | Tagless fallback; agency persona | High | Open |
| Q9 | What's the maximum `first` for `posts`? | Sync cost (P1-02) | Med | Not in the reference. Test in W0.4 |
| Q10 | Can channels come in the same request as organizations? | Judge path budget | Low | **Answered 2026-10-28:** no nested field, but `channels` can be aliased with the first `posts` query per organization. Judge path = 8 requests |
| Q11 | Do `RateLimit` and `RateLimit-Policy` headers report the **app client's** shared pool? | Governor accuracy | Med | **Answered 2026-10-30 (observed):** yes. Quotas 110 / 525 / 15100 = the app-client formula for 1 user. Format in the API reference |
| Q12 | On channels requiring approval, `needsApproval` conflicts with `saveToDraft: false`. How should an app restore a held post there? | Restore failures on approval channels | Med | Open |

## Decisions

| # | Decision | Result | Status |
|---|---|---|---|
| D1 | Stack and hosting | Node 22 + Hono (JSX, htmx, SSE) + SQLite + Vitest + Resend on one Hetzner server (Docker Compose) (ADR-0002) | **Decided** Oct 28 |
| D2 | Marketplaces and other major platforms | Maximise coverage: each platform gets its strongest legitimate signal (official API, feed, oEmbed, JSON-LD). Only hosts with none go on the walled-host list → Can't check. Which platforms, at which tier and in which phase: the link-coverage review | **Decided** Oct 30 for phase 1: the review's walled list (Etsy, eBay, Walmart, Depop, Payhip, Ko-fi, Redbubble, Stan, Facebook, Instagram, LinkedIn) **plus Amazon** (its terms bar robots). Moving Amazon to a 404-only check would need an ADR |
| D3 | How the judge sees "Held" | Pre-ticked "hold automatically if this sample goes stale", scoped to `SHOP_HOST` | **Decided** Oct 28 |
| D4 | Checker User-Agent | Always the Lastcall UA. Accept the coverage it gives; never spoof. Measure from Hetzner after the first deploy | **Decided** Oct 28 |
| D5 | Name and domain | Lastcall. Two subdomains of `subash-pandey.com`, no purchase. Exact names: see Facts | **Decided**. `APP_HOST` live 2026-10-30, `SHOP_HOST` pending |
| D6 | Email provider | Resend, sending domain `APP_HOST` | **Decided** Oct 28 |
| D7 | Repo visibility | **Private.** No build in public | **Decided** Oct 28 |
| D8 | Phase-0 sequencing | Superseded by D1 (no probe gate) | Closed |
| D9 | Token owner timing | Core in phase 1, fault injection in phase 3 | Adopted |
| D10 | Demo shop timing | One product in phase 1 (tracer), all static states in phase 2, public toggles in phase 4 | Adopted |
| D11 | Judge path vs §8.4 | The judge uses "Restore now". §8.4 unchanged | **Decided** Oct 28 |
| D12 | Where the nightly harness runs | The in-process scheduler on Hetzner, writing `harness/reports/` to the volume. A run on demand from the laptop commits reports for gates | Adopted |
| D13 | Build order | Tracer bullet first (roadmap) | **Decided** Oct 28 |
| D14 | Gate process | Lean gates: audited at G2, G4, G5, G6 | **Decided** Oct 28 |
| D15 | Restore strength | Restore evidence ≥ the hold's causing tier (ADR-0006) | **Decided** Oct 28 |
| D16 | Sync cadence | Every 3 hours, 6 under budget pressure; app opens reset the timer (ADR-0007) | **Decided** Oct 30 |
| D17 | Tracer post date (P1-14) | About 3 weeks ahead, inside the 30-day sync window, on the throwaway channel, deleted after the run. Phase 4 must handle +6-month sample posts | **Decided** Oct 30 |

## Cheap experiments still to run

| # | Experiment | Cost | Phase | Result |
|---|---|---|---|---|
| E1 | Bluesky link card or thread `metadata` survives a text-only hold and restore | ~6 req | 0 (W0.4) | |
| E2 | Queue-slot post (`QUEUE_TEST=1`): same time and `shareMode` after hold and restore? | ~8 req | 0 (W0.4) | |
| E3 | Hold and restore with the OAuth app token | ≤ 8 req | 0 (W0.6) | **Done 2026-10-30:** 7 requests, all 200 (`scripts/oauth-hold-test.ts`) |
| E4 | `posts(first: 100/250)` page size | 2 req | 0 | |
| E5 | `channels` aliased with `posts` in one document | 1 req | 0 | |
| E6 | YouTube oEmbed for a private and a deleted video on your channel (401 vs 403 vs 404) | 0 Buffer req | 0–2 | Open. Until it runs, 401/403 → `none` ("private or embedding disabled"), 400/404 → gone (decided 2026-10-30) |
| E7 | Probe from Hetzner, browser UA vs Lastcall UA | 0 Buffer req | 0 (W0.7) | |
| E8 | Free plan allows 3 channels | 0 | 0 | |
| E9 | Squarespace and Wix product pages: JSON-LD availability present? | 0 | 2 | **Done 2026-10-28** (link-coverage review, commerce.md): Squarespace InStock and OutOfStock correct, Wix InStock on 3 of 3; both read by the generic JSON-LD checker |
