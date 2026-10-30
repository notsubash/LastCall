# Lastcall

**Everything in your queue is still true when it publishes.**

Scheduled social posts point at things that can change before the post goes out: a product sells out, a job closes, an event is cancelled, a video is taken down. Lastcall watches the links in your scheduled posts. When one goes stale, it tells you, or it holds the post as a draft and later puts it back at its original time once the link is fresh again. Every decision comes with the evidence behind it.

Built on the Buffer API for the Buffer Commit contest (2026).

## Status

These parts work today:
- Buffer sign-in (OAuth + PKCE), with the token pair encrypted at rest.
- A signed-in page that lists your organizations and channels.
- One gateway that every Buffer API call goes through. It logs each request before sending it and refuses anything that could publish.

Next up: token refresh, queue sync, link checks, and holding and restoring posts. The plan is in [docs/roadmap.md](docs/roadmap.md).

## Requirements

- **Node 22.x** (`node --version`)
- **Git Bash** on Windows (the `certs` script uses `bash` and `openssl`, which ship with Git for Windows)
- A **private Buffer app client** (Buffer → Settings → API → App Clients) with:
  - permissions `account:read`, `posts:read` and `posts:write`;
  - redirect URI `https://localhost:3443/auth/callback`, exactly. Buffer requires HTTPS even on localhost.

## Quick start

```bash
npm ci                 # install exact pinned versions
npm run certs          # one-off: self-signed cert in certs/ (gitignored)
cp .env.example .env   # then fill it in (see below)
npm run dev            # https://localhost:3443
```

Open `https://localhost:3443` and accept the self-signed certificate warning once. Then click **Sign in with Buffer**.

### `.env`

| Key | What to put | Notes |
|---|---|---|
| `BUFFER_CLIENT_ID` / `BUFFER_CLIENT_SECRET` | From your app client | The secret lives only here and in the host's secret store. Never commit it |
| `REDIRECT_URI` | `https://localhost:3443/auth/callback` | Must match the registered URI character for character |
| `APP_BASE_URL` / `PORT` | `https://localhost:3443` / `3443` | An `https://localhost…` base URL turns on local HTTPS |
| `TOKEN_ENC_KEY` | `openssl rand -base64 32` | AES-256-GCM key for tokens at rest. Changing it makes stored tokens unreadable: everyone signs in again |
| `SESSION_SECRET` | `openssl rand -base64 48` | Signs the session cookie (32+ characters) |
| `DATABASE_PATH` | `./data/lastcall.sqlite` | Created on first run (gitignored) |
| `BUFFER_API_KEY`, `CHANNEL_ID` | Personal API key; your throwaway test channel's ID | Only the real-API test scripts below use these |

The app checks its config at boot and refuses to start if anything is missing or invalid. The error names the variable, never its value.

## Commands

| Command | What it does | Buffer requests |
|---|---|---|
| `npm test` | Runs the full test suite once (Vitest) | 0 |
| `npx vitest` | Watch mode while you're coding | 0 |
| `npx vitest run src/buffer/gateway.test.ts` | One test file (or add `-t "<test name>"`) | 0 |
| `npm run typecheck` | `tsc --noEmit` over src, tests and scripts | 0 |
| `npm run certs` | Makes the localhost certificate | 0 |
| `npm run dev` | Runs the app with reload on change, reading `.env` | 1 per sign-in, 2 per load of `/` (cached 5 min) |
| `npm start` | Runs the app the way production does (`tsx src/server.ts`, no build step) | same as `dev` |

**Before you push:** `npm test && npm run typecheck`. Both must be clean, and so must every commit on its own.

### Tests never touch the network

All tests run against fakes: an injected `fetch`, in-memory SQLite, and a mock token server that enforces PKCE and single-use codes. **No test sends a real Buffer request,** so you can run the suite as often as you like. Tests sit beside the code as `*.test.ts(x)`. Shared helpers are in `test/support/` and recorded response shapes in `test/fixtures/`.

### Scripts that hit the real Buffer API

The Buffer rate limit is **per app client and shared by every user and judge**. Run these only deliberately, on a throwaway channel, and check Buffer's usage counter afterwards.

| Command | What it checks | Cost |
|---|---|---|
| `npx tsx --env-file=.env scripts/oauth-hold-test.ts` | With your **OAuth** token, it creates a post far in the future on `CHANNEL_ID`, holds it as a draft, restores it, and deletes it. The text must be unchanged. Sign in locally first; it uses the single stored grant | 7 |
| `METADATA_TEST=1 node --env-file=.env plans/lastcall-hold-test.mjs` | Does a Bluesky link card survive a hold and restore? (personal key) | 9 (5 if there's no card) |
| `PAGE_SIZE_TEST=1 node --env-file=.env plans/lastcall-hold-test.mjs` | Largest `posts(first:)` page Buffer accepts | 3 |
| `ALIAS_CHANNELS_TEST=1 node --env-file=.env plans/lastcall-hold-test.mjs` | Can channels and posts share one request? | 2 |

Run one flag at a time. Every script prints its request count and always deletes the posts it creates.

## How it's put together

```
src/
  config.ts          env validation (server.ts passes process.env in, once)
  server.ts          boot: HTTPS locally, plain HTTP behind the host's TLS
  auth/              seal.ts (AES-GCM) · pkce.ts · oauth.ts (authorize URL, code exchange)
  buffer/            gateway.ts (the only door to api.buffer.com) · guards.ts · documents.ts
  db/                db.ts (SQLite + migrations) · accounts.ts (users and grants)
  web/               app.tsx (routes) · pages.tsx (JSX views)
migrations/          numbered SQL, applied once at boot
scripts/             certs.sh · oauth-hold-test.ts (real API)
plans/               spec and day-1 research scripts (reference, not product code)
docs/                roadmap, architecture, decisions, API reference
```

Rules that keep it safe (the full list is in [CLAUDE.md](CLAUDE.md#non-negotiables)):
- **Every Buffer request goes through `src/buffer/gateway.ts`.** It writes a ledger row before sending and rejects `shareNow`/`shareNext`. Its errors never contain tokens. Don't call `fetch` on Buffer anywhere else.
- **Tokens are encrypted before they're stored, and never logged.** A new token pair is saved before anything uses it.
- **Lastcall never publishes and never changes post content.** It only moves posts between scheduled and draft.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| The browser warns about the certificate | Expected with the self-signed cert. Accept it once for `localhost:3443` |
| Buffer says the redirect URI is invalid | `REDIRECT_URI` doesn't match the registered URI exactly (scheme, port, path, trailing slash) |
| "Sign-in expired, try again" | You started sign-in more than 10 minutes ago, or on a different host from `REDIRECT_URI` |
| "Your Buffer session expired" | The access token is past its expiry. Token refresh isn't built yet, so sign in again |
| Startup error naming a variable | That `.env` key is missing or invalid. Fix it and restart |
| `bash: $'\r': command not found` from `npm run certs` | CRLF line endings. Re-checkout the file (`.gitattributes` pins LF for `*.sh`) |

## Read more

- [The spec](plans/LASTCALL-REQUIREMENTS.md)
- [Docs index](docs/README.md): roadmap, architecture, decisions, Buffer API reference
- [Glossary](GLOSSARY.md)
- [Contributor and agent guide](CLAUDE.md)
