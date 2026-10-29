# Phase 0 implementation plan: scaffold, OAuth skeleton, first deploy

**Spec:** [docs/phases/phase-0-prove.md](../phases/phase-0-prove.md) · `plans/LASTCALL-REQUIREMENTS.md` §6 A1–A3, §9.1, §10 TS-2 TS-3 TS-7, §14 · [ADR-0002](../decisions/0002-stack-and-hosting.md), [ADR-0003](../decisions/0003-token-ownership.md), [ADR-0005](../decisions/0005-buffer-access-discipline.md)
**Written:** 2026-10-28 (planning only, no code). **Execute:** Oct 29. **Gate:** G0 (self-checked), mandatory P0-03, P0-04, P0-05.

## Global constraints (verbatim from CLAUDE.md non-negotiables that apply to this phase)

1. **Never publish.** Never send `shareNow` or `shareNext`. Never restore to a past time or within 10 minutes of now.
3. **Never change content.** A Buffer edit changes only draft state, `dueAt` and tags. Every `editPost` resends the `text` read from `post(input: {id})` immediately before, in the same job. Never send `assets` or `metadata`.
5. **Log before writing.** Every Buffer write is logged before it's sent and reconciled after. Treat any `__typename` other than `PostActionSuccess` as a failure, and never trust the post fields of a failed edit.
6. **One token owner per grant.** Only the token owner calls `https://auth.buffer.com/token`. Refresh tokens are single-use, and reusing one revokes the whole grant. Persist the new pair (with a version check) before handing it to anyone. Never retry a refresh with the old token. `invalid_grant` is final.
7. **Secrets.** Never commit the client secret, tokens or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the ledger and governor. Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.

In phase 0 the token owner only **stores** the first pair (refresh comes in phase 1). If a stored access token has expired, the signed-in page asks the user to sign in again. Nothing refreshes yet.

## Branch
`phase-0-oauth` (create only with your go-ahead). Commit per task, conventional commits, only when asked.

## Tasks

Each task: write the failing test → see it fail → implement → see it pass → typecheck. "You" marks steps only the user can do.

### T0. Accounts (you, before T10; ~20 min)
- Register the private app client (phase 0 W0.1). Redirect URIs `https://localhost:3443/auth/callback` and `https://<APP_HOST>/auth/callback`.
- Pick `APP_HOST` and `SHOP_HOST`. Create the Railway project (Hobby plan).
- Put `BUFFER_CLIENT_ID`, `BUFFER_CLIENT_SECRET`, `SESSION_SECRET`, `TOKEN_ENC_KEY` (`openssl rand -base64 32`) in local `.env`.

### T1. Scaffold (no criterion; enables everything)
- `package.json` (ESM, `"engines": {"node": ">=22"}`), scripts: `dev` (tsx watch, HTTPS on 3443), `build` (tsc), `start` (node dist), `test` (vitest run), `test:watch`, `typecheck` (tsc --noEmit), `certs` (scripts/certs.sh: openssl self-signed for localhost into `certs/`).
- Dependencies: `hono`, `@hono/node-server`, `better-sqlite3`, `zod`. Dev: `typescript`, `tsx`, `vitest`, `@types/node`, `@types/better-sqlite3`. Pin exact versions at install time.
- `tsconfig.json`: `strict`, `module`/`moduleResolution` `NodeNext`, `jsx: react-jsx`, `jsxImportSource: hono/jsx`.
- Folders per [architecture.md](../architecture.md#source-layout), each empty except where a task fills it.
- `src/server.ts`: Hono app with `GET /health` → `{ok: true}`. Local: Node `https.createServer` with `certs/`. Railway: plain HTTP on `PORT` (Railway terminates TLS).
- **Test:** `GET /health` returns 200 through `app.request()`.
- **Done when:** `npm test`, `npm run typecheck` and `npm run dev` + `curl -k https://localhost:3443/health` all succeed.

### T2. Config (P0-03 support)
- `src/config.ts`: a zod schema over `process.env`: `BUFFER_CLIENT_ID`, `BUFFER_CLIENT_SECRET`, `REDIRECT_URI` (must start with `https://`), `APP_BASE_URL`, `APP_HOST`, `SHOP_HOST`, `PORT`, `SESSION_SECRET` (≥ 32 chars), `TOKEN_ENC_KEY` (base64, decodes to exactly 32 bytes), `DATABASE_PATH`, `CHECKER_CONTACT_URL`, `EMAIL_API_KEY` (optional in phase 0), `OPERATOR_BUFFER_ACCOUNT_ID` (optional).
- **Tests:** a missing secret → an error naming the variable (never its value); an `http://` redirect → error; a 31-byte key → error; a valid env → typed config.

### T3. Token sealing (P0-04, TS-7)
- `src/auth/seal.ts`: `seal(plaintext, key) → string` (AES-256-GCM, random 12-byte IV, `v1.<iv>.<ciphertext>.<tag>` base64url) and `open(sealed, key) → string`.
- **Tests:** round trip; a tampered ciphertext or tag throws; a wrong key throws; two seals of the same text differ (random IV); the sealed string never contains the plaintext.

### T4. PKCE and state (P0-04)
- `src/auth/pkce.ts`: `createVerifier()` (43–128 chars from the RFC 7636 unreserved set), `challengeFor(verifier)` (base64url SHA-256, no padding), `createState()` (32 random bytes, base64url).
- **Tests:** the RFC 7636 Appendix B vector (`dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk` → `E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM`); 1,000 verifiers all match `^[A-Za-z0-9\-._~]{43,128}$`.

### T5. Authorize redirect (P0-04, FR-A1)
- `GET /auth/login` → 302 to `https://auth.buffer.com/auth` with `client_id`, `redirect_uri`, `response_type=code`, `scope=account:read posts:read posts:write offline_access`, `state`, `code_challenge`, `code_challenge_method=S256`, `prompt=consent`. Sets a short-lived (10 min) `HttpOnly; Secure; SameSite=Lax` cookie holding the sealed `{state, verifier}`.
- **Tests:** the URL has exactly those parameters and exactly those 4 scopes; the cookie attributes are present; the cookie value never contains the verifier in plaintext.

### T6. Database and grant store (P0-04, TS-2, TS-3, L20)
- `src/db/`: connection (WAL mode, foreign keys on), a migration runner over `migrations/NNN-*.sql` (applied once, recorded in `schema_migrations`).
- `migrations/001-init.sql`: `users`, `grants`, `buffer_requests` (columns per [architecture.md](../architecture.md#data-model)).
- Repositories, `userId` first: `upsertUserByBufferAccount`, `replaceGrant(userId, pair, now)` (seals both tokens, `version = 1`, `expires_at = now + expires_in − 60s`, `status = active`), `getGrant(userId)`.
- **Tests:** migrations run twice without error; `replaceGrant` → the raw row contains no plaintext token (scan every column), `version = 1`, `expires_at` exact with a fake clock; a second sign-in replaces the row; two users' grants never cross (`getGrant(userA)` can't return B's).

### T7. Callback and code exchange (P0-04, FR-A1, TS-2)
- `test/support/mockTokenServer.ts`: code exchange only for now (`authorization_code` → `{access_token, refresh_token, expires_in: 3600, token_type, scope}`). It checks `code_verifier` against the challenge it was given. Refresh rotation is added in phase 1.
- `GET /auth/callback`: verify `state` against the cookie → exchange (form-encoded, with `client_secret` and `code_verifier`) → **commit the grant before** making any API call → clear the cookie → set the session cookie → redirect to `/`.
- **Tests:** a wrong or missing `state` → 400 and **0 rows written**; a token-endpoint error (`invalid_grant`) → an error page and 0 rows; success → exactly 1 user and 1 grant; the logger output contains no `access_token`, `refresh_token`, `code` or `client_secret` values.

### T8. Buffer gateway v0 and the signed-in page (P0-04, FR-A2 preview, non-negotiable 8)
- `src/buffer/gateway.ts`: `request(userId, document, variables, purpose)` → writes a `buffer_requests` row **before** sending, updates it after (status, `RateLimit` headers). It takes the access token from the stored grant (expired → "sign in again").
- `src/buffer/guards.ts`: rejects `shareNow` and `shareNext` anywhere in the document or variables (P1-10, pulled forward because it's cheap).
- `src/buffer/documents.ts`: `Account` (`account { id email organizations { id name } }`) and `Channels` (`channels(input:{organizationId}) { id name service timezone isDisconnected }`).
- `GET /`: signed in → email, organizations and their channels (disconnected ones labelled). Costs 1 + one per organization. Signed out → a "Sign in with Buffer" button.
- **Tests (mock Buffer replay):** a ledger row exists before the mock receives the request; a guard violation throws before any HTTP; the page lists the recorded organizations and channels.

### T9. Static pages (P1-13 groundwork, privacy policy for the app client)
- `/privacy` (what's stored, retention, deletion, no trackers) and `/about-checker` (the UA string, rate limits, contact). Plain JSX pages.

### T10. Deploy (P0-04, P0-07) (Claude + you)
- Railway: one service from the repo, Node 22, `npm run build` / `npm start`, a 1 GB volume mounted at `/data` (`DATABASE_PATH=/data/lastcall.sqlite`), variables from `.env` (secrets only in Railway).
- You: add `APP_HOST` and `SHOP_HOST` as Railway custom domains → add the 2 CNAMEs in Vercel DNS → wait for Railway's certificates. Add the Resend records (phase 0 W0.2).
- **Manual check (note it in the phase file's self-check):** sign in on `https://<APP_HOST>`; the consent screen shows only the 4 scopes; a tampered `state` → 400; download the DB (`railway ssh` → `sqlite3`) and confirm no plaintext token, `version = 1`, `expires_at` set.

### T11. W0.4 cheap Buffer tests (P0-06) (real API, ≤ 20 requests, personal key; **ask first**)
Extend `plans/lastcall-hold-test.mjs` with flags `METADATA_TEST`, `QUEUE_TEST`, `PAGE_SIZE_TEST`, `ALIAS_CHANNELS_TEST`, `HEADERS_TEST`. State the request count before running and compare it with Buffer's usage counter after. Record run 6 in spec §14 and the API reference.

### T12. W0.6 OAuth hold repeat (P0-05) (real API, ≤ 8 requests; **ask first**)
`scripts/oauth-hold-test.ts` through the gateway with the stored OAuth grant, on the throwaway Bluesky channel: create (6+ months ahead) → hold (re-read, edit with text) → read → restore (re-read, edit) → read → delete in `finally`. Assert `PostActionSuccess` for each and identical text. Print the ledger count.

### T13. W0.7 host probe (P0-02) (0 Buffer requests)
`railway ssh` into the service and run the probe with the Lastcall UA; run the same from home. Fill in the table in ADR-0002.

### T14. G0 self-check
Tick P0-03 (`git grep` for the secret's first 8 characters returns nothing), P0-04 and P0-05 in the phase file with dated evidence. Fill in `CLAUDE.md` Commands. Update `Current phase` to 1.

## Request cost of this plan
T11 ≤ 20 + T12 ≤ 8 + manual sign-ins (≈ 2 each) ≈ **32 requests**, all before any users exist.
