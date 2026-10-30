# Phase 0: Prove the risky bits

**Dates:** Oct 28–29 · **Gate:** G0, Oct 29 end of day (self-checked) · **Spec:** §14, §18, §19, L1, L11, L22
**Outcome:** every remaining unknown that could change the architecture is answered. A real Buffer user can sign in to a deployed HTTPS Lastcall through the OAuth app client, and their token pair is stored safely.

## Already done (Oct 28)

- Hold-test runs 1–5. Hold = draft with text resent. Images survive text-only edits. Two aliased edits work in one request. Decision gate passed. See [ADR-0001](../decisions/0001-hold-is-draft.md).
- Real-page probe from a home connection ([plans/probe/results.json](../../plans/probe/results.json)).
- Planning grill: stack, build order, gates, restore rule, D2/D3/D6/D11 and domains decided ([roadmap](../roadmap.md#decisions-locked-on-oct-28-planning-grill)). **ADR-0002 accepted.**
- Docs fact check: `Account.email` exists; `Organization` has no nested `channels` (Q10 answered).
- Link-coverage review of major platforms ([docs/research/link-coverage.md](../research/link-coverage.md)).
- No code was written on Oct 28 (planning only). The implementation plan was rewritten leaner on Oct 29: [2026-10-29-phase-0-prove.md](../implementation/2026-10-29-phase-0-prove.md).

## Entry criteria

- [x] Spec written and decision gate passed.
- [x] Stack decided (ADR-0002).
- [x] A throwaway Bluesky channel exists (from run 1). Mastodon is optional for now.

## Work

### W0.1 Register the app client (you: Buffer → Settings → API → App Clients)

- **Private (confidential)** client. Name "Lastcall" (no Buffer branding). A logo that doesn't look like Buffer. Privacy policy URL: `https://<APP_HOST>/privacy` (the scaffold serves a stub).
- Permissions: `account:read`, `posts:read`, `posts:write`. `offline_access` is requested in the authorize URL's `scope`.
- Redirect URIs, each exact to the character:
  - `https://localhost:3443/auth/callback`
  - `https://<APP_HOST>/auth/callback`
- Record the **client ID** in [open-questions.md](../open-questions.md) under Facts (it's public). Put the **secret** only in local `.env` (gitignored) and the server's `/opt/lastcall/.env` (never in the repo).

### W0.2 Subdomains and email (you, with the steps below)

- Pick `APP_HOST` (the app) and `SHOP_HOST` (the demo shop), both single-level subdomains of `subash-pandey.com`, for example `lastcall.subash-pandey.com` and `lastcall-shop.subash-pandey.com`.
- On the Hetzner server: Caddy gets the certificate for each host automatically once an A record points at the server IP.
- In Vercel → Domains → `subash-pandey.com` → DNS: add the two `CNAME` records. Your portfolio on the apex is unaffected.
- In Resend: add the domain `APP_HOST`. Copy its records (an MX and TXT on `send.<APP_HOST>`, a DKIM TXT on `resend._domainkey.<APP_HOST>`) into Vercel DNS. Add `_dmarc.<APP_HOST>` TXT `v=DMARC1; p=none;`.

### W0.3 Scaffold (Oct 29, first thing)

TypeScript, Hono, better-sqlite3, Vitest, a `certs` script for localhost HTTPS, `/health`, `/privacy` and `/about-checker` stubs, the env schema, and the first pure modules under test (token sealing, PKCE, authorize URL). Then fill in the Commands section of `CLAUDE.md`. Tasks are in the implementation plan.

### W0.4 Cheap remaining Buffer tests (personal key, ≤ 20 requests, throwaway channel)

| Test | Question it answers | Spec ref |
|---|---|---|
| Bluesky post with a link card (`metadata`) → text-only hold and restore → read back `metadata` | Does `metadata` survive? | L22, §14 |
| `QUEUE_TEST=1` | Does a queue-slot post keep its time and `shareMode` after hold and restore? | L7, §14 #6 |
| `posts(first: 100)` and `first: 250` | Maximum page size, which drives sync cost | Q9 |
| `channels` aliased with `posts` in one document | Confirms the 8-request judge path | Q10 follow-up |
| Read `RateLimit` and `RateLimit-Policy` headers on any response | Can the governor use the server's count? | Q11 |
| Observe `status` of a draft post (from the hold), and of a sent or error post if any exist | The real `PostStatus` filter values | §14 #7 |

Record the results in spec §14 under "Results so far" (run 6), and in [docs/reference/buffer-api.md](../reference/buffer-api.md).

### W0.5 OAuth skeleton on deployed HTTPS

- Authorize redirect: `response_type=code`, `scope=account:read posts:read posts:write offline_access`, a random `state` (tied to the browser via a short-lived HttpOnly cookie), PKCE S256 (`code_verifier` 43–128 characters).
- Callback: verify `state`, then exchange the code (form-encoded, with `client_secret` and `code_verifier`).
- Store the token pair encrypted (AES-GCM, key from `TOKEN_ENC_KEY`), with `version = 1` and `expiresAt = now + expires_in − 60s`. Signing in again replaces the user's grant (one live grant per user).
- A minimal signed-in page that lists the account email, organizations and channels (FR-A2 preview). This costs 1 request for `account`, plus 1 per organization for `channels`.
- Deploy to Hetzner on `APP_HOST` with the production redirect URI.

### W0.6 OAuth repeat of the hold test (≤ 8 requests)

Using the **OAuth access token** from W0.5, on the throwaway channel: create a far-future post, hold it, read it back, restore it, read it back, delete it. This confirms an app token behaves like the personal key (spec §14 #8).

### W0.7 Host probe (measurement, not a gate)

After the first deploy, run the probe with the Lastcall User-Agent from Hetzner and from home. Fill in the table in ADR-0002. Costs no Buffer requests.

### W0.8 Questions to Buffer (Thursday office hours, Oct 29)

Ask the open questions in [open-questions.md](../open-questions.md), highest priority first: Q1 (refresh grace window), Q8 (tags need admin), Q12 (approval channels), Q7 (judge usage).

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P0-01 | ADR-0002 is `Accepted` | ADR file | ✅ done |
| P0-02 | The probe table in ADR-0002 is filled in (home vs Hetzner, browser vs Lastcall UA). Every tier-1 regression is listed as an expected Can't check | ADR plus `plans/probe/results-*.json` | |
| P0-03 | The app client is registered. The client ID is recorded. `git log -p` and `git grep` find no secret, token or `.env` content | Manual check plus a grep for the secret's first 8 characters | ✅ |
| P0-04 | On the deployed HTTPS URL, Buffer sign-in completes. The consent screen shows only the 4 scopes. A callback with a wrong `state` returns 400 and stores nothing. The stored token row is encrypted (no plaintext token in a DB dump), `version = 1`, and `expiresAt` is set as specified | Unit tests for state/PKCE/sealing, plus a manual run and a DB inspection noted here | ✅ |
| P0-05 | W0.6 passes with the OAuth token: every mutation returns `PostActionSuccess`, text is identical after hold and restore, and the post is deleted. ≤ 8 requests, matching Buffer's usage counter | Script output plus the usage counter | ✅ |
| P0-06 | W0.4 results are recorded (spec §14 run 6 and the API reference). The queue test may slip to phase 1 | Spec diff | |
| P0-07 | Both subdomains resolve to Hetzner over HTTPS. Resend shows the domain verified (SPF and DKIM) | DNS lookup plus the Resend dashboard | |
| P0-08 | Questions asked. Answers, or "asked, waiting", are logged with dates | open-questions.md | |

## Self-check notes (G0)

_Add one dated line of evidence per mandatory criterion here._

**2026-10-30, evidence:**
- **P0-03 ✅**
  - The client ID is recorded in open-questions.md.
  - The user ran `git log -p --all | grep -c <first 8 chars of the secret>` → 0.
  - Git tracks only `.env.example`. The history has 0 token-like `access_token`/`refresh_token` values.
  - `.env.production` is gitignored, and the server copy is mode `600`.
- **P0-04 ✅ (unit and deployed) / ⏳ (deployed DB row)**
  - Unit tests cover:
    - state, PKCE and sealing;
    - wrong state → 400 with 0 rows;
    - the sealed row has `version = 1` and `expires_at = now + expires_in − 60 s`.
  - Local sign-in worked on 2026-10-29 (orgs and 3 channels listed).
  - On `https://lastcall.subash-pandey.com`:
    - `/health`, `/privacy`, `/about-checker` and `/` return 200 over a valid certificate;
    - HTTP redirects to HTTPS (308);
    - `/auth/callback?code=fake&state=wrong` → 400 "Sign-in expired, try again";
    - `/auth/login` → 302 to `auth.buffer.com` with the production redirect URI.
  - Still to do: one sign-in on the deployed site, then the grant-row check (`version 1`, `active`, prefix `v1.`).
- **P0-05 ✅** `scripts/oauth-hold-test.ts` ran with the OAuth token on 2026-10-30 01:32 UTC. The local ledger shows 7 `oauth-hold-test` requests, all HTTP 200.
- **Deployed on Hetzner Cloud** ([ADR-0002 amendment](../decisions/0002-stack-and-hosting.md)): Docker Compose with `app` and `caddy` both running, and the firewall allowing only 22, 80 and 443.
- **Repo checks:** 94 tests and typecheck pass at every commit. `knip` flags only the standalone `plans/` research scripts.
- **Non-mandatory, carried into phase 1:**
  - P0-02 (host probe);
  - P0-06 (W0.4 research runs; the flags are ready);
  - P0-07 (`SHOP_HOST` and Resend DNS; `APP_HOST` is live);
  - P0-08 (office-hours questions);
  - a real public contact address for `/privacy` and `/about-checker`.

## Carried into phase 1 (from the phase 0 reviews)
- **Ledger:**
  - Sign-in ledger rows have `user_id` NULL. Add `buffer_requests.grant_id` and backfill on attach (governor work).
  - A ledger status of `0` means "sent, outcome unknown". For writes, the reconciler must treat it as uncertain and re-read, never as failed.
- **Grants:**
  - Delete orphan pending grants (`user_id IS NULL`, older than 10 min) from the scheduler.
  - A 401 shows "Sign in again" but doesn't yet mark the grant `needs_reconnect` (FR-A4).
- **Static check:** `api.buffer.com` appears only in `src/buffer/gateway.ts`, and `auth.buffer.com/token` only in `src/auth/oauth.ts` and the token owner.
- **Publish guard:** narrow it to `mode` fields if real post text containing "shareNow" ever trips it.
- **Responses:** validate Buffer response shapes, which the code currently trusts.
- **Pages:**
  - The `/` page cache (per grant, 5 min) is a stopgap. Sync data replaces it.
  - `<!doctype html>` on pages.
  - More than 30 organizations fails the aliased channels query: chunk it in sync.
- **Deploy (Task 10):** start sign-in only on the host in `REDIRECT_URI`. Otherwise the state cookie lands on the wrong host.

## Out of scope

Sync, checkers, the timeline, and any UI beyond the signed-in account, organization and channel list.

## Risks watched

L11 (data-centre IPs), L1 and L7 (queue slot), L22 (metadata), L5 (token storage must be right from the first token).
