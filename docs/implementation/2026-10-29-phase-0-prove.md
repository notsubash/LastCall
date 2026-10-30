# Phase 0 Implementation Plan: scaffold, OAuth sign-in, first deploy, last Buffer facts

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A real Buffer user signs in to a deployed HTTPS Lastcall through the OAuth app client, the token pair is stored encrypted, and the remaining Buffer unknowns (OAuth-token hold, metadata, page size, headers) are measured.

**Architecture:** One Hono app built by `createApp(deps)` with injected `db`, `fetch` and `now`, so tests swap the Buffer and token-endpoint seams for fakes. Pure modules (`config`, `seal`, `pkce`, `guards`) carry table tests. Every Buffer request goes through `buffer/gateway.ts`, which writes a ledger row before sending. A grant row is committed before its access token is used for anything, including the first `account` read.

**Tech Stack:** Node 22, TypeScript (strict, ESM), Hono + `@hono/node-server` (JSX for pages), better-sqlite3, Vitest, tsx (dev and runtime: no build step, no `dist/`). No zod, dotenv, ORM, logger library or frontend build.

**Spec:** [docs/phases/phase-0-prove.md](../phases/phase-0-prove.md) · [plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md) §6 FR-A1–A3, §9.1, §10.2 TS-2 TS-3 TS-7, §14, §19 · [ADR-0002](../decisions/0002-stack-and-hosting.md), [ADR-0003](../decisions/0003-token-ownership.md), [ADR-0005](../decisions/0005-buffer-access-discipline.md) · [docs/reference/buffer-api.md](../reference/buffer-api.md)

**Branch:** `phase-0-prove`. **Gate:** G0, Oct 29 (self-checked). Mandatory: P0-03, P0-04, P0-05.

## Global Constraints

Verbatim from the `CLAUDE.md` non-negotiables that apply to this phase:

1. **Never publish.** Never send `shareNow` or `shareNext`. Never restore to a past time or within 10 minutes of now.
3. **Never change content.** A Buffer edit changes only draft state, `dueAt` and tags. Every `editPost` resends the `text` read from `post(input: {id})` immediately before, in the same job. Never send `assets` or `metadata`.
5. **Log before writing.** Every Buffer write is logged before it's sent and reconciled after. Treat any `__typename` other than `PostActionSuccess` as a failure, and never trust the post fields of a failed edit.
6. **One token owner per grant.** Only the token owner calls `https://auth.buffer.com/token`. Refresh tokens are single-use, and reusing one revokes the whole grant. Persist the new pair (with a version check) before handing it to anyone. Never retry a refresh with the old token. `invalid_grant` is final.
7. **Secrets.** Never commit the client secret, tokens, third-party API keys or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the gateway (ledger and governor). Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.

Phase-0 readings of these rules:
- **No refresh in phase 0.** The code exchange is the only token-endpoint call. An expired access token makes the signed-in page ask the user to sign in again (the token owner arrives in phase 1).
- **Persist before use (6) applies to the first pair too:** the callback commits the sealed grant (with `user_id` still NULL) before the `account` read that tells us who the user is.
- **Governor (8) is phase 1.** Phase 0 writes the ledger and stores the raw `RateLimit` / `RateLimit-Policy` headers so phase 1 can parse a format we've actually seen (Q11).
- **Lean rule:** only what a `P0-nn` criterion needs. Each later phase adds its own columns, config keys and modules. No file "for later".

## Review Focus

Failure modes the spec implies but no criterion names. Each has a test in the task that owns the code.

1. **User clicks "Deny" on Buffer's consent screen.** The callback arrives with `error=access_denied` and a valid `state` → a plain "Sign-in cancelled" page, 400, 0 rows (Task 5).
2. **Callback replayed** (back button, double click, reused link) → the state cookie is cleared on first use, so the second attempt is a 400 with no token-endpoint call (Task 5).
3. **Buffer fails after the code exchange** (the `account` read 5xxs) → the orphan grant row is deleted, an error page shows, and signing in again works (Task 5).
4. **Organization or channel names containing HTML** (`<script>`) render escaped (Task 6).
5. **Access token past `expires_at`** when `/` loads → "Sign in again" link, **0 Buffer requests**, no token-endpoint call (Tasks 4 and 6).

## File map

| File | Responsibility | Task |
|---|---|---|
| `package.json`, `tsconfig.json`, `scripts/certs.sh` | Scaffold, scripts, localhost certificate | 1 |
| `src/server.ts` | Boot: HTTPS on `https://localhost…`, plain HTTP behind Caddy | 1 |
| `src/web/app.tsx` | `createApp(deps)`: every route | 1, 5, 6 |
| `src/config.ts` | Validated env, phase-0 keys only | 2 |
| `src/auth/seal.ts`, `src/auth/pkce.ts` | AES-256-GCM seal/open; PKCE verifier, challenge, state | 3 |
| `migrations/001-init.sql`, `src/db/db.ts`, `src/db/accounts.ts` | Schema, migration runner, user and grant repository | 4 |
| `src/buffer/documents.ts`, `src/buffer/guards.ts`, `src/buffer/gateway.ts` | Named GraphQL documents, publish guard, the one door to Buffer | 4 |
| `src/auth/oauth.ts`, `test/support/mockTokenServer.ts` | Authorize URL, code exchange; the fake token endpoint | 5 |
| `src/web/pages.tsx` | Home (signed in / out), privacy, about-checker | 6 |
| `test/fixtures/buffer/*.json` | Account and channels responses (hand-built, then replaced by recordings in Task 7) | 4, 7 |
| `scripts/oauth-hold-test.ts` | W0.6 real-API hold repeat through the gateway | 8 |
| `plans/lastcall-hold-test.mjs` | W0.4 flags (research script, not product code) | 9 |

Tests sit beside their source as `*.test.ts(x)`.

---

### Task 0: Accounts, keys and `.env` (you, ~20 min, 0 requests)

**Criteria:** enables P0-03, P0-04.

- [ ] **Register the app client** (Buffer → Settings → API → App Clients): **private** client, name `Lastcall`, a logo that doesn't look like Buffer, permissions `account:read`, `posts:read`, `posts:write`. Redirect URI now: `https://localhost:3443/auth/callback`. Add the production URI in Task 10. Privacy URL: leave blank or use the production URL once Task 10 deploys (it serves `/privacy`).
- [ ] **Record the client ID** in [open-questions.md](../open-questions.md) → Facts. Never paste the secret anywhere except `.env` and the server's `/opt/lastcall/.env`.
- [ ] **Create `.env`** from `.env.example`. Fill `BUFFER_CLIENT_ID`, `BUFFER_CLIENT_SECRET`, and generate both secrets in Git Bash:
  ```bash
  openssl rand -base64 32   # → TOKEN_ENC_KEY
  openssl rand -base64 48   # → SESSION_SECRET
  ```
- [ ] **Done when:** `.env` exists, and `git status` doesn't list it (it's gitignored).

### Task 1: Scaffold, `/health`, local HTTPS

**Criteria:** none directly. Enables everything.

**Files:** create `package.json`, `tsconfig.json`, `scripts/certs.sh`, `src/server.ts`, `src/web/app.tsx`, `src/web/app.test.tsx`.

**Interfaces:**
- Produces: `createApp(deps: AppDeps): Hono` in `src/web/app.tsx`. `AppDeps = { config: Config; db: Database; fetch: typeof fetch; now: () => Date }`. In this task only `/health` exists, and `deps` may be a partial cast in the test until Task 2 defines `Config`.

- [ ] **Step 1: Install.** `npm init -y`, then pin exact versions: `npm i -E hono @hono/node-server better-sqlite3 tsx` and `npm i -DE typescript vitest @types/node @types/better-sqlite3`.
- [ ] **Step 2: `package.json`.** `"type": "module"`, `"engines": {"node": ">=22"}`, scripts:
  - `dev`: `tsx watch --env-file=.env src/server.ts`
  - `start`: `tsx src/server.ts`
  - `test`: `vitest run` · `typecheck`: `tsc --noEmit`
  - `certs`: `bash scripts/certs.sh`
- [ ] **Step 3: `tsconfig.json`.** `strict`, `target: ES2023`, `module: ESNext`, `moduleResolution: Bundler`, `jsx: react-jsx`, `jsxImportSource: hono/jsx`, `noEmit: true`, `include: ["src", "test", "scripts"]`.
- [ ] **Step 4: `scripts/certs.sh`.** `mkdir -p certs` then one `openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout certs/localhost.key -out certs/localhost.crt`.
- [ ] **Step 5: Failing test** `app.test.tsx` → `GET /health` returns 200 and `{ ok: true }` via `app.request('/health')`. Run `npm test`: FAIL (no module).
- [ ] **Step 6: Implement** `createApp` with `/health`. `src/server.ts`: `serve({ fetch: app.fetch, port })`. When `APP_BASE_URL` starts with `https://localhost`, pass `createServer: https.createServer` and `serverOptions: { key, cert }` from `certs/`. Otherwise use plain HTTP (the host terminates TLS). Until Task 2, read `process.env` directly here.
- [ ] **Step 7: Verify.** `npm test` passes, `npm run typecheck` is clean, and `npm run certs && npm run dev` then `curl -k https://localhost:3443/health` → `{"ok":true}`.
- [ ] **Step 8: Commit** `chore: scaffold Hono app with health route and localhost HTTPS`.

### Task 2: Config

**Criteria:** P0-03 (secrets come only from env, and errors never echo values).

**Files:** create `src/config.ts`, `src/config.test.ts`. Modify `src/server.ts` to use it.

**Interfaces:**
- Produces: `loadConfig(env: Record<string, string | undefined>): Config`, where `Config = { clientId; clientSecret; redirectUri; appBaseUrl; port: number; sessionSecret; tokenKey: Buffer /* 32 bytes */; databasePath }`. Keys: `BUFFER_CLIENT_ID`, `BUFFER_CLIENT_SECRET`, `REDIRECT_URI`, `APP_BASE_URL`, `PORT` (default `3443`), `SESSION_SECRET`, `TOKEN_ENC_KEY`, `DATABASE_PATH`. Nothing else: later phases add their own keys.

- [ ] **Step 1: Failing tests** (`describe('loadConfig')`, one table):
  - Missing `BUFFER_CLIENT_SECRET` → throws a message containing `BUFFER_CLIENT_SECRET`.
  - For every invalid case, the thrown message never contains the value supplied (use a sentinel like `"s3cr3t-sentinel"`).
  - `REDIRECT_URI=http://…` → throws (`must start with https://`).
  - `TOKEN_ENC_KEY` decoding to 31 bytes → throws (`32 bytes`).
  - `SESSION_SECRET` under 32 characters → throws.
  - A valid env → `tokenKey.length === 32`, `port === 3443` when `PORT` is unset, and `port === 8080` when `PORT=8080`.
- [ ] **Step 2: Run** `npx vitest run src/config.test.ts` → FAIL.
- [ ] **Step 3: Implement** with plain checks that collect every error and throw one `Error` listing variable names only.
- [ ] **Step 4: Run** → PASS. Wire `server.ts` to `loadConfig(process.env)`.
- [ ] **Step 5: Commit** `feat: validated env config`.

### Task 3: Token sealing and PKCE

**Criteria:** P0-04 (unit tests for PKCE and sealing), TS-7.

**Files:** create `src/auth/seal.ts`, `src/auth/seal.test.ts`, `src/auth/pkce.ts`, `src/auth/pkce.test.ts`.

**Interfaces:**
- Produces: `seal(plaintext: string, key: Buffer): string` → `v1.<iv>.<ciphertext>.<tag>` (base64url, AES-256-GCM, random 12-byte IV). `open(sealed: string, key: Buffer): string` throws on any tampering, a wrong key or a wrong version prefix.
- Produces: `createVerifier(): string` (64 chars from the RFC 7636 unreserved set), `challengeFor(verifier: string): string` (base64url SHA-256, no padding), `createState(): string` (32 random bytes, base64url).

- [ ] **Step 1: Failing tests.**
  - seal: round trip; flipping one character in the ciphertext and, separately, in the tag → `open` throws; a different 32-byte key → throws; `seal(x) !== seal(x)`; `seal(t)` doesn't contain `t` for `t = "access-token-abc123"`.
  - pkce: `challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk') === 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'` (RFC 7636 App. B); 1,000 verifiers all match `/^[A-Za-z0-9\-._~]{43,128}$/`; two `createState()` results differ and are ≥ 43 chars.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with `node:crypto` only. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: AES-GCM token sealing and PKCE helpers`.

### Task 4: Database, grant store and Buffer gateway

**Criteria:** P0-04 (encrypted row, `version = 1`, `expiresAt`), TS-2, TS-3 groundwork, L20, non-negotiables 1, 5, 8.

**Files:** create `migrations/001-init.sql`, `src/db/db.ts`, `src/db/accounts.ts`, `src/db/accounts.test.ts`, `src/buffer/documents.ts`, `src/buffer/guards.ts`, `src/buffer/guards.test.ts`, `src/buffer/gateway.ts`, `src/buffer/gateway.test.ts`, `test/fixtures/buffer/account.json`, `test/fixtures/buffer/channels.json`.

**Schema (`001-init.sql`), only what phase 0 reads or writes:**
- `users(id INTEGER PK, buffer_account_id TEXT UNIQUE NOT NULL, email TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`
- `grants(id INTEGER PK, user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE /* NULL until the account read */, access_enc TEXT NOT NULL, refresh_enc TEXT NOT NULL, version INTEGER NOT NULL, expires_at TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('active','uncertain','needs_reconnect')), created_at TEXT NOT NULL)`. The lease and refresh-counter columns come in phase 1's migration.
- `buffer_requests(id INTEGER PK, user_id INTEGER, purpose TEXT NOT NULL, status INTEGER /* HTTP status; NULL while in flight */, ratelimit TEXT, ratelimit_policy TEXT, at TEXT NOT NULL)`
- `schema_migrations(name TEXT PK, applied_at TEXT NOT NULL)`

**Interfaces:**
- Produces (`db.ts`): `openDb(path: string): Database`. It applies WAL mode and `foreign_keys = ON`, then applies each `migrations/NNN-*.sql` not yet in `schema_migrations`, in name order, each in a transaction. `':memory:'` works for tests.
- Produces (`accounts.ts`), `userId` first where a user exists:
  - `insertPendingGrant(db, pair: TokenPair, key: Buffer, now: Date): number`, where `TokenPair = { access_token; refresh_token; expires_in: number }`. It seals both tokens, sets `version = 1`, `status = 'active'` and `expires_at = now + expires_in − 60 s` (ISO UTC), with `user_id` NULL, and returns the grant ID.
  - `attachGrant(db, grantId, account: { id: string; email: string }, now): number` runs one transaction: upsert the user by `buffer_account_id` (updating the email), delete that user's other grants, set `grants.user_id`, and return the user ID.
  - `deleteGrant(db, grantId): void`.
  - `getGrantForUser(db, userId): { id; version; expiresAt: Date; status } | undefined`.
  - `getUser(db, userId): { id; email; sessionEpoch } | undefined`.
- Produces (`documents.ts`): `ACCOUNT` = `query Account { account { id email organizations { id name } } }`, and `channelsDocument(orgIds: string[]): string`, one query that aliases `o0…oN: channels(input: {organizationId: $o0}) { id name service isDisconnected }`. It throws when there are more than 30 orgs.
- Produces (`guards.ts`): `assertSafe(document: string, variables: unknown): void`. It throws `UnsafeRequestError` when `shareNow` or `shareNext` appears anywhere in the document text or in any string value nested in `variables`.
- Produces (`gateway.ts`): `request<T>(deps: { db; fetch; now; tokenKey }, grantId: number, document: string, variables: Record<string, unknown>, purpose: string): Promise<T>`. Steps, in order:
  1. `assertSafe`.
  2. Load the grant. If `expires_at ≤ now` or `status ≠ 'active'`, throw `SignInAgainError` (no HTTP, no ledger row).
  3. Insert the ledger row (`user_id` from the grant, possibly NULL).
  4. `POST https://api.buffer.com` with `Authorization: Bearer <open(access_enc)>` and JSON `{query, variables}`.
  5. Update the row with `status`, `RateLimit` and `RateLimit-Policy`.
  6. A non-2xx response or a non-empty `errors` → throw `BufferError(status, message)`. The message never includes headers or the token.
  7. Return `data`.

- [ ] **Step 1: Failing tests, `accounts.test.ts`** (`openDb(':memory:')`, fixed `now = 2026-10-29T12:00:00Z`):
  - `openDb` twice on the same file path (a temp dir) → no error, one `schema_migrations` row.
  - `insertPendingGrant(pair = {access_token:'AT-plain', refresh_token:'RT-plain', expires_in:3600})` → `SELECT *` from `grants`: no column value contains `AT-plain` or `RT-plain`; `version === 1`; `expires_at === '2026-10-29T12:59:00.000Z'`; `user_id` is NULL.
  - `attachGrant` twice for the same Buffer account with two grants → 1 user, 1 grant (the second), email updated.
  - Users A and B each signed in → `getGrantForUser(A).id !== getGrantForUser(B).id`, and each grant's `user_id` matches.
- [ ] **Step 2: Failing tests, `guards.test.ts`:** a document containing `mode: shareNow` → throws; variables `{input: {mode: 'shareNext'}}` (nested) → throws; `customScheduled` and `ACCOUNT` → pass.
- [ ] **Step 3: Failing tests, `gateway.test.ts`** (fake `fetch` returning `account.json` with headers `RateLimit: limit=100, remaining=99, reset=900` and `RateLimit-Policy: 100;w=900`):
  - **Ledger before send:** inside the fake `fetch`, `SELECT count(*) FROM buffer_requests` is already 1 and that row's `status` is NULL. After the call, `status = 200` and both header strings are stored.
  - Authorization header equals `Bearer AT-plain`, the URL is exactly `https://api.buffer.com`, and the method is `POST`.
  - A guard violation → throws before `fetch` is called (fake call count 0) and adds no ledger row.
  - **Review Focus 5:** with `now` past `expires_at` → `SignInAgainError`, `fetch` call count 0, ledger count 0.
  - A GraphQL `errors` array or an HTTP 500 → `BufferError`, whose message doesn't contain `AT-plain`.
  - `channelsDocument(['a','b'])` → contains `o0: channels` and `o1: channels`; 31 orgs → throws.
- [ ] **Step 4: Fixtures.** Hand-build `account.json` (`{data:{account:{id,email,organizations:[{id,name}]}}}`) and `channels.json` (`{data:{o0:[{id,name,service,isDisconnected}, …one disconnected…]}}`) from the reference schema. Task 7 replaces them with redacted recordings.
- [ ] **Step 5: Run** → FAIL. **Step 6: Implement** the four modules. **Step 7: Run** → PASS, and `npm run typecheck` is clean.
- [ ] **Step 8: Commit** `feat: SQLite grant store and Buffer gateway with ledger and publish guard`.

### Task 5: OAuth sign-in (login and callback)

**Criteria:** P0-04 (4 scopes, wrong `state` → 400 and nothing stored), FR-A1, TS-2, TS-7.

**Files:** create `src/auth/oauth.ts`, `src/auth/oauth.test.ts`, `test/support/mockTokenServer.ts`. Modify `src/web/app.tsx`, `src/web/app.test.tsx`.

**Interfaces:**
- Produces (`oauth.ts`):
  - `SCOPES = 'account:read posts:read posts:write offline_access'`.
  - `authorizeUrl(config, state, challenge): string` → `https://auth.buffer.com/auth?client_id…&redirect_uri…&response_type=code&scope=<SCOPES>&state…&code_challenge…&code_challenge_method=S256&prompt=consent`.
  - `exchangeCode(config, fetch, code, verifier): Promise<TokenPair>` sends a form-encoded `POST https://auth.buffer.com/token` with `client_id, client_secret, grant_type=authorization_code, code, redirect_uri, code_verifier`. On a non-2xx it throws `OAuthError(error)`, carrying only the `error` field, never the body.
- Produces (`mockTokenServer.ts`): `createMockTokenServer()` → `{ fetch: typeof fetch; issueCode(challenge: string): string; calls: number }`. Its `fetch` serves `https://auth.buffer.com/token` (code exchange only): an unknown or reused code, or a `code_verifier` whose S256 doesn't equal the issued challenge, returns `400 {error:'invalid_grant'}`. Otherwise it returns `{access_token, refresh_token, expires_in:3600, token_type:'Bearer', scope:SCOPES}`. Other URLs fall through to a supplied Buffer fake. Phase 1 adds refresh with real rotation here.
- Routes:
  - `GET /auth/login` → 302 to `authorizeUrl`. It sets cookie `lc_oauth` = `seal(JSON.stringify({state, verifier}), tokenKey)` with `HttpOnly; Secure; SameSite=Lax; Path=/auth; Max-Age=600`.
  - `GET /auth/callback`, in order:
    1. Read and open `lc_oauth`, then clear it.
    2. A missing cookie, `state` mismatch or `open` failure → 400 "Sign-in expired, try again".
    3. `error` param → 400 "Sign-in cancelled".
    4. `exchangeCode`.
    5. `insertPendingGrant` (commit).
    6. `gateway.request(grantId, ACCOUNT, {}, 'sign-in')`.
    7. `attachGrant`.
    8. Set the signed session cookie `lc_session` = `<userId>.<sessionEpoch>` (`setSignedCookie` with `sessionSecret`, `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`).
    9. 302 to `/`.

    If step 4 fails → 502 page, 0 rows. If step 6 fails → `deleteGrant`, then a 502 page.

- [ ] **Step 1: Failing tests, `oauth.test.ts`:** the URL's query has exactly the 8 parameter names above; `scope` split on spaces is exactly the 4 scopes; `exchangeCode` posts `application/x-www-form-urlencoded` with all 6 fields; an `invalid_grant` response → `OAuthError` whose message has no `client_secret` value.
- [ ] **Step 2: Failing tests, `app.test.tsx`** (in-memory DB, mock token server, Buffer fake serving `account.json`):
  - `/auth/login`: the `Set-Cookie` header has `HttpOnly`, `Secure`, `SameSite=Lax` and `Max-Age=600`. The test `open`s the cookie to get `{state, verifier}`, then asserts:
    - the raw cookie value doesn't contain the verifier;
    - the redirect's `code_challenge === challengeFor(verifier)`;
    - its `state` matches.
  - **Wrong `state`** → 400, `grants` and `users` counts are 0, token-server `calls === 0`.
  - **Missing cookie** → 400, 0 rows.
  - **Review Focus 1:** `?error=access_denied&state=<valid>` → 400 "Sign-in cancelled", 0 rows, `calls === 0`.
  - **Token endpoint `invalid_grant`** (wrong verifier) → 502, 0 rows.
  - **Success** → 302 `/`, exactly 1 user and 1 grant (`version = 1`, `user_id` set), `lc_oauth` cleared (`Max-Age=0`), `lc_session` set, and the ledger has 1 row with purpose `sign-in`.
  - **Review Focus 2:** replaying the same callback request (same cookie and code) after success → 400, with token-server `calls` still 1.
  - **Review Focus 3:** Buffer fake returns 500 on `account` → 502, and the `grants` count is 0.
  - **No secrets in output:** spy on `console.log/warn/error` across all the above. No captured line contains the access token, refresh token, code, or `clientSecret`.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement** (`hono/cookie` for `setCookie`, `setSignedCookie`, `getSignedCookie`, `deleteCookie`). **Step 5: Run** → PASS, and typecheck is clean.
- [ ] **Step 6: Commit** `feat: Buffer OAuth sign-in with PKCE, state cookie and encrypted grant`.

### Task 6: Signed-in page and static pages

**Criteria:** P0-04 (signed-in page), FR-A2 preview, P0-02 groundwork (`/about-checker` resolves for the probe UA).

**Files:** create `src/web/pages.tsx`. Modify `src/web/app.tsx`, `src/web/app.test.tsx`.

**Interfaces:**
- Consumes: `getSignedCookie`, `getUser`, `getGrantForUser`, `gateway.request`, `ACCOUNT`, `channelsDocument`.
- Produces: `GET /`:
  - **Signed out**, or the session's epoch ≠ `users.session_epoch` → a "Sign in with Buffer" link to `/auth/login`.
  - **Signed in** → `ACCOUNT` (1 request), then `channelsDocument(orgIds)` (1 request, aliased). It renders the email, then each organization with its channels (`name · service`, with "disconnected" when `isDisconnected`). **Cost: 2 requests per load.**
  - `SignInAgainError` → a "Your Buffer session expired. Sign in again" link.
- Produces: `GET /privacy`: what's stored (Buffer account ID, email, encrypted tokens, request log), why, that nothing is sold or tracked, and that deletion is on request in phase 0 (FR-A5 lands later). `GET /about-checker`: what Lastcall fetches and why, and contact through the app URL. Plain JSX, no CSS beyond a `<style>` with system fonts.

- [ ] **Step 1: Failing tests:**
  - Signed out → 200 with a link to `/auth/login`, and the Buffer fake's call count is 0.
  - Signed in (sign in through the Task 5 flow first) → the page contains the fixture email, both org names and every channel name; the disconnected channel is labelled "disconnected"; exactly 2 new ledger rows.
  - **Review Focus 4:** a fixture channel named `<script>alert(1)</script>` → the HTML contains `&lt;script&gt;` and not `<script>alert`.
  - **Review Focus 5:** advance `now` past `expires_at` → "Sign in again" with 0 new ledger rows.
  - A tampered `lc_session` → signed-out view.
  - `/privacy` and `/about-checker` → 200.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS, and typecheck is clean.
- [ ] **Step 5: Commit** `feat: signed-in account page and static privacy pages`.
- [ ] **Step 6: Safety review.** Run the `safety-reviewer` agent on `git diff main...HEAD` (tokens, OAuth, gateway). Fix findings before Task 7.

### Task 7: First real sign-in on localhost and recorded fixtures (you + Claude, ~5 requests)

**Criteria:** P0-04 (part: consent screen), FR-A2. **Ask first: ~5 Buffer requests** (1 at callback, 2 at `/`, 2 to record).

- [ ] `npm run dev`, then open `https://localhost:3443/` and accept the self-signed certificate warning once.
- [ ] Click "Sign in with Buffer". **Check that the consent screen lists only the 4 scopes**, and note it for the self-check.
- [ ] Back on `/`: your email, organizations and channels show, including the Bluesky test channel.
- [ ] Wrong-state check by hand: start a login, edit `state` in the callback URL → 400, and the `grants` row count is unchanged.
- [ ] **Record fixtures (2 more requests):** Claude runs a one-off, uncommitted `npx tsx --env-file=.env -e …`. It calls `ACCOUNT` and `channelsDocument` through the gateway with the local grant, redacts the result (email → `user@example.com`, IDs → stable fakes) and overwrites `test/fixtures/buffer/account.json` and `channels.json`. Then re-run `npm test`, and adjust assertions only for names.
- [ ] **Report:** the ledger count (`SELECT count(*) FROM buffer_requests`) and Buffer's usage counter.
- [ ] **Commit** `test: recorded account and channels fixtures`.

### Task 8: W0.6 OAuth hold repeat (P0-05, real API, **7 requests, ask first**)

**Criteria:** P0-05 (mandatory), spec §14 #8, E3.

**Files:** create `scripts/oauth-hold-test.ts`. Modify `src/buffer/documents.ts` (add `CREATE_POST`, `READ_POST`, `EDIT_POST`, `DELETE_POST`; each mutation selects `__typename`, `... on PostActionSuccess { post { id status dueAt text shareMode } }`, `... on MutationError { message }` and `... on InvalidInputError { message }`; check each fragment against the explorer first, per the reference).

**Interfaces:**
- Consumes: `openDb`, `loadConfig`, `gateway.request`. It uses the single local grant from Task 7 (exits if there are 0 or more than 1 users), and `CHANNEL_ID` from `.env` (the throwaway Bluesky channel). It never touches another channel.

**Flow** (purpose `oauth-hold-test` on every ledger row):
1. `createPost` with `dueAt` = now + 200 days, `mode: customScheduled`, `schedulingType: automatic`, and text `Lastcall OAuth hold test <ISO now>`.
2. `post` read → keep `text₀`, `dueAt₀`.
3. Hold: `editPost {id, text: text₀, saveToDraft: true}`.
4. `post` read → assert `status = draft`, `text = text₀`, `dueAt = dueAt₀`. This read is also the re-read before restore.
5. Restore: `editPost {id, text: <text from step 4>, saveToDraft: false, mode: customScheduled, dueAt: dueAt₀}`.
6. `post` read → assert `status = scheduled`, `text = text₀`, `dueAt = dueAt₀`, `shareMode = customScheduled`.
7. `deletePost` in `finally` (always, even after a failed assertion).

Each mutation asserts `__typename === 'PostActionSuccess'` (for delete, `DeletePostSuccess`) before it reads any post fields. The script prints PASS or FAIL per step, then `ledger rows for this run: N`.

- [ ] **Step 1:** Write the script, and dry-run it against the in-memory fakes from Task 5 by exporting its `main(deps)`. A small test replays the 7 recorded-shape responses and asserts 7 ledger rows and that `deletePost` ran after an injected assertion failure.
- [ ] **Step 2: You approve, then run** `npx tsx --env-file=.env scripts/oauth-hold-test.ts`. Expected: 7 PASS lines, `ledger rows for this run: 7`.
- [ ] **Step 3:** Compare with Buffer's usage counter, and record the result in spec §14 ("Run 7: OAuth app token") and in `docs/open-questions.md` E3.
- [ ] **Step 4: Commit** `test: OAuth-token hold and restore repeat script`.

### Task 9: W0.4 cheap Buffer tests (P0-06, real API, **≤ 14 requests, personal key, ask first**)

**Criteria:** P0-06, E1, E2, E4, E5, Q9, Q11, §14 #7.

**Files:** modify `plans/lastcall-hold-test.mjs` (research script, not product code).

- [ ] Add flags, each an independent block like the existing `MEDIA_ONLY`:
  - `METADATA_TEST=1` (~6): create a Bluesky post whose text holds a URL (link card) → read `metadata` → text-only hold → restore → read `metadata` again → compare it deep-equal with the first read → delete.
  - `PAGE_SIZE_TEST=1` (2): `posts(first: 100)` and `posts(first: 250)` with `status: [scheduled]`. Record success, error message, or the actual `edges.length`.
  - `ALIAS_CHANNELS_TEST=1` (1): one document with `channels(input:{organizationId})` aliased with a `posts(first: 1)` query.
  - Always print the `RateLimit` and `RateLimit-Policy` headers of every response (0 extra requests).
  - The existing `QUEUE_TEST=1` (~5): run it only if the budget allows. It may slip to phase 1 (P0-06 allows that).
- [ ] State the planned total before running. Run each flag separately with your go-ahead, then compare the printed count with Buffer's counter.
- [ ] Record "Run 6" in spec §14, the facts in `docs/reference/buffer-api.md` (max `first`, header format, `PostStatus` values seen, metadata survival), and E1, E2, E4 and E5 in open-questions.md. If metadata does **not** survive, stop: spec L22 and ADR-0001 need an update before phase 1.
- [ ] **Commit** `docs: record Buffer run 6 results`.

### Task 10: Deploy to Hetzner Cloud (P0-04 deployed, P0-07; you + Claude, ~3 requests)

**Criteria:** P0-04 (mandatory: "on the deployed HTTPS URL"), P0-07. Hosting moved to Hetzner Cloud on 2026-10-30, because Railway paused new signups and Fly.io declined the card ([ADR-0002 amendment](../decisions/0002-stack-and-hosting.md)). The repo has `compose.yaml`, `Caddyfile`, `deploy/cloud-init.yaml` and `scripts/deploy.sh`. The step-by-step guide is in README → Deploy.

- [ ] **SSH key (you):** `ssh-keygen -t ed25519`, then paste the `.pub` file's contents into Hetzner → Security → SSH keys.
- [ ] **Server:** Hetzner Console → Create Server:
  - image Ubuntu 24.04, the smallest shared-vCPU type, your SSH key;
  - paste `deploy/cloud-init.yaml` into "Cloud config";
  - note the IPv4 address.
- [ ] **DNS (D5):** in Vercel DNS, add an A record from `APP_HOST` (for example `lastcall.subash-pandey.com`) to the server's IPv4.
- [ ] **Secrets:** create a local `.env.production` (gitignored) with:
  - the client ID and secret;
  - `APP_HOST`, plus `APP_BASE_URL` and `REDIRECT_URI` built from it;
  - **new** `TOKEN_ENC_KEY` and `SESSION_SECRET`.

  Then `scp .env.production root@<ip>:/opt/lastcall/.env`.
- [ ] **Buffer:**
  - add the redirect URI `https://<APP_HOST>/auth/callback`, and keep the localhost one;
  - set the privacy URL to `https://<APP_HOST>/privacy`.
- [ ] `bash scripts/deploy.sh root@<ip>`, then `curl https://<APP_HOST>/health` → `{"ok":true}`.
- [ ] **Manual P0-04 check (note it in the self-check):**
  - Sign in on the deployed URL; the consent screen shows the 4 scopes.
  - `/auth/login`, then `/auth/callback?code=fake&state=wrong` in the same browser → 400.
  - The README → Deploy DB check: `version = 1`, `status = active`, `expires_at` ≈ sign-in + 59 min, sealed prefix `v1.`. Never print the full token columns.
- [ ] **Later (P0-07, can follow G0):**
  - `SHOP_HOST`: an A record, plus a second site block in `Caddyfile`, when the demo shop lands.
  - Resend: add domain `APP_HOST`, then copy its MX and TXT (`send.<APP_HOST>`), DKIM (`resend._domainkey.<APP_HOST>`) and `_dmarc.<APP_HOST>` TXT `v=DMARC1; p=none;` into Vercel DNS.

### Task 11: Host probe (P0-02, 0 Buffer requests)

- [ ] From home: `node plans/probe/probe.mjs` with the browser UA and with the Lastcall UA (`Lastcall/0.1 (+https://<app-url>/about-checker)`) → `plans/probe/results-home-browser.json` and `results-home-lastcall.json`.
- [ ] From Hetzner:
  1. `scp plans/probe/probe.mjs root@<ip>:/tmp/`
  2. `ssh root@<ip> "docker run --rm -v /tmp:/w node:22-bookworm-slim node /w/probe.mjs"` with the Lastcall UA.
  3. Save the output to `results-hetzner-lastcall.json`.
- [ ] Fill in the ADR-0002 table. List each tier-1 regression as an expected Can't check.

### Task 12: Questions to Buffer (P0-08, Thursday office hours today)

- [ ] Ask, in order: Q1 (refresh grace window), Q8 (attaching tags needs admin?), Q12 (approval channels), Q7 (judge usage), plus Q9 and Q11 if Task 9 didn't answer them. Log each answer, or "asked 2026-10-29, waiting", in open-questions.md.

### Task 13: Phase close: bloat review, code review, G0

**Criteria:** P0-03 (mandatory), the G0 self-check.

- [ ] **Bloat review** (the per-phase rule in `CLAUDE.md`):
  - `git diff --stat main...HEAD`. Every added file must map to a row in this plan's file map.
  - `npx knip` (one-off run, not a dependency) → delete unused files, exports and dependencies.
  - Remove any capture or debug code left from Task 7.
- [ ] **Code review:** run the `code-review` skill on the branch, then `safety-reviewer` on the full diff. Fix or explicitly accept each finding.
- [ ] **P0-03:** `git log -p --all | grep -c "<first 8 chars of the client secret>"` → 0, and the same for both local secrets. `git ls-files | grep -E '\.env$|certs/|\.sqlite'` → empty.
- [ ] **Self-check notes** in the phase file: one dated evidence line each for P0-03, P0-04 and P0-05. Non-mandatory rows: tick what's done, and carry the rest (P0-02, P0-06 queue test, P0-07) into phase 1's entry list.
- [ ] Fill in `CLAUDE.md` → Commands from `package.json`, including which scripts hit the real API (`scripts/oauth-hold-test.ts`, `plans/lastcall-hold-test.mjs`) and their costs. Set `Current phase:` to 1.
- [ ] **Commit** `docs: G0 self-check`, then merge `phase-0-prove` into `main` (with your go-ahead).

## Request cost of this plan

| Task | Buffer requests | Token |
|---|---|---|
| 7 Local sign-in + recording | ~5 | OAuth |
| 8 OAuth hold repeat | 7 | OAuth |
| 9 W0.4 tests | ≤ 14 (+ ~5 if `QUEUE_TEST`) | Personal key |
| 10 Deployed sign-in (Hetzner) | ~3 | OAuth |
| **Total** | **~29–34** | |

Every page load of `/` costs 2 more. Avoid reloading it in phase 0.
