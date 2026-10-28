# Phase 0: Prove the risky bits

**Dates:** Oct 28–29 · **Gate:** G0, Oct 29 end of day · **Spec:** §14, §18, §19, L1, L11, L22
**Outcome:** every remaining unknown that could change the architecture is answered. A real Buffer user can sign in to a deployed HTTPS Lastcall through the OAuth app client, and their token pair is stored safely.

## Already done (Oct 28)

- Hold-test runs 1–5. Hold = draft with text resent. Images survive text-only edits. Two aliased edits work in one request. Decision gate passed. See [ADR-0001](../decisions/0001-hold-is-draft.md).
- Real-page probe from a home connection ([plans/probe/results.json](../../plans/probe/results.json)).
- Repo, Claude configuration, phase specs and ADRs prepared.

## Entry criteria

- [x] Spec written and decision gate passed.
- [ ] A throwaway Bluesky channel exists (it does from run 1). Mastodon is optional for now.

## Work

### W0.1 Register the app client (Buffer → Settings → API → App Clients)
- **Private (confidential)** client. Name "Lastcall" (no Buffer branding). A logo that doesn't look like Buffer. Privacy policy URL: `https://<domain>/privacy` (a stub page is fine for now).
- Permissions: `account:read`, `posts:read`, `posts:write`. `offline_access` is requested in the authorize URL's `scope`.
- Redirect URIs, each exact to the character:
  - `https://localhost:<port>/auth/callback`
  - `https://<production-domain>/auth/callback`
- Record the **client ID** in [open-questions.md](../open-questions.md) under Facts (it's public). Put the **secret** only in local `.env` (gitignored) and the host's secret store.

### W0.2 Domain and email
- Buy the domain (check name availability: Lastcall, Sellby, Keepfresh, Stalecheck). Decide the subdomains: the app on the apex or `app.`, the demo shop on `shop.`, mail from `mail.` or the apex.
- Choose an email provider (proposal in ADR-0002). Add the SPF, DKIM and DMARC records now, because verification can take hours.

### W0.3 Host probe (spec L11), the input to ADR-0002
- Derive `probe-ua.mjs` from `plans/probe/probe.mjs` with Lastcall's identifying User-Agent (`Lastcall/0.1 (+https://<domain>/about-checker)`). Re-run it **from home** first, to separate "UA effect" from "IP effect".
- Run the same probe from each candidate host's egress:
  - **Node host** (Fly.io or Railway): a one-off machine or job running the script.
  - **Cloudflare Workers**: a minimal Worker that fetches the same URL list and returns statuses, Shopify `.js` results and JSON-LD presence. Note any `CF-Worker` header effects.
- Save `plans/probe/results-<host>-<ua>.json`. Summarise per source (Shopify `.js`, ATS APIs, oEmbed, JSON-LD pages, Etsy, Kickstarter, Amazon) as answered / blocked / changed versus home.

### W0.4 Decide the stack and host. Accept [ADR-0002](../decisions/0002-stack-and-hosting.md)
- Decision rule: prefer the host where tier-1 feeds succeed at least as often as from home. If they tie, take the recommended option in the ADR.
- Fill in the **Commands** section of `CLAUDE.md` once the stack is fixed.
- Enable the matching plugin (`cloudflare` or `railway`) and `typescript-lsp`; see [docs/tooling.md](../tooling.md).

### W0.5 Cheap remaining Buffer tests (personal key, ≤ 20 requests, throwaway channel)
| Test | Question it answers | Spec ref |
|---|---|---|
| Bluesky post with a link card (`metadata`) → text-only hold and restore → read back `metadata` | Does `metadata` survive? | L22, §14 |
| `QUEUE_TEST=1` | Does a queue-slot post keep its time and `shareMode` after hold and restore? | L7, §14 #6 |
| `posts(first: 100)` and `first: 250` | Maximum page size, which drives sync cost | Q9 |
| `account { organizations { id name channels { … } } }` | Can organizations and channels come in one request? | Q10 |
| Read `RateLimit` and `RateLimit-Policy` headers on any response | Can the governor use the server's count? | Q11 |
| Observe `status` of a draft post (from the hold), and of a sent or error post if any exist | The real `PostStatus` filter values | §14 #7 |

Record the results in spec §14 under "Results so far" (run 6), and in [docs/reference/buffer-api.md](../reference/buffer-api.md).

### W0.6 OAuth skeleton on deployed HTTPS
- Authorize redirect: `response_type=code`, `scope=account:read posts:read posts:write offline_access`, a random `state` (tied to the browser via a short-lived HttpOnly cookie), PKCE S256 (`code_verifier` 43–128 characters).
- Callback: verify `state`, then exchange the code (form-encoded, with `client_secret` and `code_verifier`).
- Store the token pair encrypted (AES-GCM, key from a secret env var), with `version = 1` and `expiresAt = now + expires_in − 60s`.
- A minimal signed-in page that lists organizations and channels (FR-A2 preview).
- HTTPS on localhost with a self-signed certificate. The `certs/` folder is gitignored.
- Deploy to the chosen host on the production domain with the production redirect URI.

### W0.7 OAuth repeat of the hold test (≤ 8 requests)
Using the **OAuth access token** from W0.6, on the throwaway channel: create a far-future post, hold it, read it back, restore it, read it back, delete it. This confirms that an app token behaves like the personal key (spec §14 #8, "same flow with the OAuth app token").

### W0.8 Questions to Buffer (Thursday office hours, Oct 29)
Ask Q1–Q12 in [open-questions.md](../open-questions.md), highest priority first: Q1 (refresh grace window), Q8 (tags need admin), Q12 (approval channels), Q7 (judge usage).

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory |
|---|---|---|---|
| P0-01 | ADR-0002 is `Accepted`, with the probe comparison table (home vs each host, browser UA vs Lastcall UA) committed | ADR file plus `plans/probe/results-*.json` | ✅ |
| P0-02 | From the chosen host with Lastcall's UA, tier-1 feeds (Shopify `.js`, Greenhouse/Lever/Ashby APIs, YouTube oEmbed) answer on at least as many samples as from home, minus one. Every regression is listed as an expected Can't check | Probe summary in the ADR | |
| P0-03 | The app client is registered. The client ID is recorded. `git log -p` and `git grep` find no secret, token or `.env` content | Manual check plus a grep for the secret's first 8 characters | ✅ |
| P0-04 | On the deployed HTTPS URL, Buffer sign-in completes. The consent screen shows only the 4 scopes. A callback with a wrong `state` returns 400 and stores nothing. The stored token row is encrypted (no plaintext token in a DB dump), `version = 1`, and `expiresAt` is set as specified | Manual run plus a DB inspection, noted in the gate report | ✅ |
| P0-05 | W0.7 passes with the OAuth token: every mutation returns `PostActionSuccess`, text is identical after hold and restore, and the post is deleted. ≤ 8 requests, matching Buffer's usage counter | Script output plus the usage counter | ✅ |
| P0-06 | W0.5 results are recorded (spec §14 run 6 and the API reference). The queue test may slip to phase 1 | Spec diff | |
| P0-07 | The domain is bought, and SPF, DKIM and DMARC records are published | DNS lookup | |
| P0-08 | Questions asked. Answers, or "asked, waiting", are logged with dates | open-questions.md | |

## Out of scope

Sync, checkers, the timeline, and any UI beyond the signed-in organization and channel list.

## Risks watched

L11 (data-centre IPs), L1 and L7 (queue slot), L22 (metadata), L5 (token storage must be right from the first token).

## Build in public

📣 Post 1: the problem, Joe Birch's quote, and QAJobs' 42%.
