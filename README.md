<a href="https://lastcall.subash-pandey.com"><img src="docs/brand/png/lastcall-banner-1600x640.png" alt="Lastcall: everything in your queue is still true when it publishes. A queue of scheduled posts, one held because its link sold out." width="100%"></a>

# Lastcall

**Everything in your queue is still true when it publishes.**

Scheduled social posts point at things that can change before the post goes out: a product sells out, a job closes, an event is cancelled, a video is taken down. Lastcall watches the links in your scheduled posts. When one goes stale, it tells you, or it holds the post as a draft and later puts it back at its original time once the link is fresh again. Every decision comes with the evidence behind it.

Built on the Buffer API for the Buffer Commit contest (2026).

> **Retired.** Lastcall ran from October to December 2026 as a solo entry for Buffer Commit, and was shut down on 24 December 2026. Held posts whose links were Fresh again went back in their queues, its test posts were deleted, and then every user's data. The showcase at [lastcall.subash-pandey.com](https://lastcall.subash-pandey.com) shows what it did. The code still runs: to deploy it yourself you need your own Buffer app client and server (see [Deploy](#deploy-hetzner-cloud)).

## What's in the app

Sign in with Buffer, and Lastcall reads your scheduled posts and checks the links in them. Everything below worked until it was retired.

| Page | What you do there |
|---|---|
| **Landing** (`/`, signed out) | Read the promise and watch a 12-second demo, played on the app's own screens and the real demo shop: a tee sells out, the post goes Stale, you hold it, the tee comes back, the post is restored |
| **Timeline** (`/`) | See what needs you first, then every upcoming post as a List or a 30-day Calendar. Each post shows its time, words, channel and status (Fresh, Stale, Held, Can't check, Checking, Not checked yet, No link). Hold or restore a post, open its evidence, or check its links now |
| **Try it** (`/try`) | Do a practice run in the page (nothing touches Buffer), then the real trial: a sample post 6 months ahead, linked to an item in the demo shop you can break and fix |
| **Insights** (`/insights`) | See how much of your queue Lastcall can read, where your links point, your posting cadence, and what Lastcall caught and held in the last 30 days |
| **Activity** (`/activity`) | A status page: 30 daily bars for each watched link, then the history of what Lastcall did, important entries first |
| **Settings** (`/settings`) | Choose which Stale reasons hold a post automatically, how emails arrive, freeze or unfreeze a whole organization, and delete your data |

Emails go out when a post goes Stale, is held or restored, or needs you. Each one leads with one action.

### Design

- **Black and white, one pink.** Dark is the default theme and light is one click away (kept in a cookie, no script). Pink marks what Lastcall does: the logo, primary actions, a held post. Status colours are separate and always come with an icon and a word: yellow is Stale, pink is Held, green is Fresh, grey is Can't check.
- **A departures board for your queue.** Posts read like departures: a big time, the words, the status. A status that changes flips like a split-flap board, and a held post lifts out of the queue, leaving a dashed gap, the way the logo does.
- **Icons:** [Phosphor](https://phosphoricons.com) duotone (MIT) and channel logos from [Simple Icons](https://simpleicons.org) (CC0), built into one cached sprite by `npx tsx scripts/icons.ts`.
- **No script, except where it earns its place:** live pages refresh what changed, and the landing and Try pages load the demo (React and a copy of the Stageshow kit in `src/demo-stage/kit/`, compiled at build time to `src/web/static/demo.js`). Popovers and dialogs use the browser's own Popover API.
- **Tokens and rules** live in [src/web/css/base.ts](src/web/css/base.ts). Each page adds its own rules in `src/web/css/<page>.ts`.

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
| `npm run build:demo` | Rebuilds the landing and Try demo (`src/demo-stage/` → `src/web/static/`). Commit the output: the server image has no build step | 0 |
| `npx tsx scripts/icons.ts` | Rebuilds the icon and channel-logo sprite (`src/web/icons.svg`) from `ICON_NAMES` and `BRANDS` | 0 |
| `npx tsx scripts/preview.tsx <dir>` | Renders every page with sample data to `<dir>`, in dark and light, for design review | 0 |
| `npm run dev` | Runs the app with reload on change, reading `.env` | 1 per sign-in, 2 per load of `/` (cached 5 min) |
| `npm start` | Runs the app the way production does (`tsx src/server.ts`, no build step) | same as `dev` |
| `npx tsx harness/corpus.ts` | Rebuilds `harness/corpus.json`: real public URLs with known truth (Shopify `products.json`, ATS job lists, `harness/own-items.json`). About 24 polite fetches | 0 |
| `npx tsx harness/run.ts` | Accuracy harness: every corpus URL through the real fetcher, checkers and verdict engine. Writes `harness/reports/report-<date>.{json,md}`; exits 1 if Stale precision is below 100%. About 2 minutes | 0 |

**Before you push:** `npm test && npm run typecheck`. Both must be clean, and so must every commit on its own.

### Tests never touch the network

All tests run against fakes: an injected `fetch`, in-memory SQLite, and a mock token server that enforces PKCE and single-use codes. **No test sends a real Buffer request,** so you can run the suite as often as you like. Tests sit beside the code as `*.test.ts(x)`. Shared helpers are in `test/support/` and recorded response shapes in `test/fixtures/`.

### Scripts that hit the real Buffer API

The Buffer rate limit is **per app client and shared by every user and judge**. Run these only deliberately, on a throwaway channel, and check Buffer's usage counter afterwards.

| Command | What it checks | Cost |
|---|---|---|
| `npx tsx --env-file=.env scripts/oauth-hold-test.ts` | With your **OAuth** token, it creates a post far in the future on `CHANNEL_ID`, holds it as a draft, restores it, and deletes it. The text must be unchanged. Sign in locally first; it uses the single stored grant | 7 |
| `npx tsx --env-file=.env scripts/e2e-real.ts` | **Real API, OAuth token.** The end-to-end run on `CHANNEL_ID`: 3 test posts 190 days ahead (one with an image) linking the demo shop; scan, sold out and job closed → holds, back in stock → restores, then deletes all 3. Lastcall's checks go to an in-process copy of the shop. Prints PASS/FAIL per step and the request count; compare it with Buffer's usage counter. Stop the local server first (the script refuses to run while the port is in use). Ask first | 9–11 |
| `METADATA_TEST=1 node --env-file=.env plans/lastcall-hold-test.mjs` | Does a Bluesky link card survive a hold and restore? (personal key) | 9 (5 if there's no card) |
| `PAGE_SIZE_TEST=1 node --env-file=.env plans/lastcall-hold-test.mjs` | Largest `posts(first:)` page Buffer accepts | 3 |
| `ALIAS_CHANNELS_TEST=1 node --env-file=.env plans/lastcall-hold-test.mjs` | Can channels and posts share one request? | 2 |

Run one flag at a time. Every script prints its request count and always deletes the posts it creates.

## Deploy (Hetzner Cloud)

The hostnames below are the ones the live app used, before it was retired. Use your own.

Production is **one small Hetzner Cloud server** running Docker Compose with two containers:

```
Internet ──443──► caddy (automatic HTTPS) ──► app :8080 (node --import tsx src/server.ts)
                                                └─ volume lastcall_data → /data (SQLite)
```

| File | Role |
|---|---|
| `Dockerfile` | Two-stage Node 22 image. Compilers stay in the build stage. `.dockerignore` keeps `.env`, certificates and the database out |
| `compose.yaml` | The `app` and `caddy` services and the volumes. Reads `/opt/lastcall/.env` on the server |
| `Caddyfile` | `{$APP_HOST}` and `{$SHOP_HOST}` → `app:8080`. Caddy issues and renews the Let's Encrypt certificates |
| `deploy/cloud-init.yaml` | First-boot setup: Docker, and a firewall allowing only 22, 80 and 443 |
| `scripts/deploy.sh` | Ships committed `HEAD` over `ssh` and runs `docker compose up -d --build` |

### First deploy (about 20 minutes, once)

**1. SSH key** (Git Bash, once per laptop). Press Enter for the defaults:

```bash
ssh-keygen -t ed25519
cat ~/.ssh/id_ed25519.pub        # copy this whole line
```

In the Hetzner Console, go to your project → **Security → SSH keys → Add SSH key**, and paste the line.

**2. Create the server.** Hetzner Console → **Create Server**:
- **Location:** any. Ashburn (US) sits closest to Buffer and the judges; an EU location is cheaper.
- **Image:** Ubuntu 24.04 or 26.04 LTS.
- **Type:** the smallest *Shared vCPU* option. Check the monthly price it shows against your credit.
- **Networking:** keep Public IPv4 on.
- **SSH keys:** tick the key from step 1.
- **Cloud config:** paste the whole of `deploy/cloud-init.yaml`.
- **Create**, then copy the server's **IPv4** address. Give it 2–3 minutes to finish its first-boot setup (`ssh root@<ip> cloud-init status` says `done`).

Check it from Git Bash:

```bash
ssh root@<ip> docker --version     # type "yes" to the fingerprint question the first time
```

**3. DNS.** Vercel → Domains → `subash-pandey.com` → DNS records → **Add**: type `A`, name `lastcall`, value `<ip>`. That makes `APP_HOST` = `lastcall.subash-pandey.com`. Check it with `nslookup lastcall.subash-pandey.com` (it can take a few minutes). Add a second `A` record, name `lastcall-shop`, value `<ip>`, for the demo shop: that makes `SHOP_HOST` = `lastcall-shop.subash-pandey.com`.

**4. Secrets.** Create `.env.production` in the repo root. It's gitignored, and it never enters the image. Use **new** keys, so a leaked local `.env` can't decrypt production tokens:

```bash
cat > .env.production <<EOF
BUFFER_CLIENT_ID=<same as local>
BUFFER_CLIENT_SECRET=<same as local>
APP_HOST=lastcall.subash-pandey.com
SHOP_HOST=lastcall-shop.subash-pandey.com
OPERATOR_BUFFER_ACCOUNT_ID=<your Buffer account ID, optional>
APP_BASE_URL=https://lastcall.subash-pandey.com
REDIRECT_URI=https://lastcall.subash-pandey.com/auth/callback
TOKEN_ENC_KEY=$(openssl rand -base64 32)
SESSION_SECRET=$(openssl rand -base64 48)
EOF
scp .env.production root@<ip>:/opt/lastcall/.env
```

**5. Buffer.** Settings → API → your app client:
- add the redirect URI `https://lastcall.subash-pandey.com/auth/callback`, and keep the localhost one;
- set the privacy URL to `https://lastcall.subash-pandey.com/privacy`.

**6. Deploy:**

```bash
bash scripts/deploy.sh root@<ip>
curl https://lastcall.subash-pandey.com/health     # → {"ok":true}
```

The first build takes a few minutes. If `curl` fails at first, Caddy may still be fetching the certificate. Wait 30 seconds and retry.

### Day to day

| Task | Command |
|---|---|
| Deploy the latest commit | `bash scripts/deploy.sh root@<ip>`. Uncommitted changes are not shipped |
| App logs | `ssh root@<ip> "cd /opt/lastcall && docker compose logs -f app"` |
| Certificate or proxy logs | `ssh root@<ip> "cd /opt/lastcall && docker compose logs caddy"` |
| Restart | `ssh root@<ip> "cd /opt/lastcall && docker compose restart app"` |
| Change a secret | Edit `.env.production`, `scp` it again, then run `docker compose up -d` on the server |
| Backup | Hetzner Console → the server → **Snapshots** (take one before risky changes) |
| Nightly accuracy harness | Once, on the server: `crontab -e` and add the line below. It rebuilds the corpus first (stock changes daily, so an old corpus would show false "false Stales"), runs the harness from the server's own network (L11: blocked share by host), and copies the reports out of the container |

```cron
0 3 * * * cd /opt/lastcall && docker compose exec -T app sh -c 'npx tsx harness/corpus.ts && npx tsx harness/run.ts' >> /opt/lastcall/harness.log 2>&1; docker compose cp app:/app/harness/reports/. /opt/lastcall/harness-reports/
```

**Checking stored tokens safely.** This shows the grant row without printing token material:

```bash
ssh root@<ip> "cd /opt/lastcall && docker compose exec -T app node -e \"const D=require('better-sqlite3');const db=new D('/data/lastcall.sqlite',{readonly:true});console.log(db.prepare('select id,user_id,version,expires_at,status,substr(access_enc,1,3) prefix,length(access_enc) len from grants').all())\""
```

Expect `version: 1`, `status: 'active'`, `expires_at` about 59 minutes after sign-in, and `prefix: 'v1.'` (the sealed form). Never select the full `access_enc` or `refresh_enc` columns.

### Production checks (before the judge rehearsal, and after each deploy)

| Check | How |
|---|---|
| Secrets only on the server | `.env.production` exists on the server and nowhere in the image: `docker compose exec -T app sh -c 'ls -a /app'` shows no `.env*` |
| Redirect URI registered | Buffer → Settings → API → the app client lists `https://<APP_HOST>/auth/callback` |
| Scheduler running | The newest `sync_started` row with trigger `scheduled` is under 3 hours old: `docker compose logs --since 3h app` shows no `Scheduler tick failed`, and the activity page of a signed-in user shows a scheduled sync |
| Automatic holds allowed | The newest `harness/reports/report-*.json` inside the container has `summary.stalePrecision: 1`. A nightly run below 1 closes the gate, and the judge's sample would only go Stale, not Held |
| Uptime monitor | A free monitor on `https://<APP_HOST>/health` and `https://<SHOP_HOST>/products/lastcall-tee`, alerting by email |
| Backups | Hetzner automated backups on for the server, or a dated snapshot taken before the deploy |
| Demo shop | Toggling the tee on `https://<SHOP_HOST>/products/lastcall-tee` changes the page, and the 11th toggle in a minute answers 429 |

**Rules:**
- Run **one** app container. Token refresh assumes a single owner per grant.
- Start sign-in only on the host named in `REDIRECT_URI`: the state cookie belongs to that host.

## How it's put together

```
src/
  config.ts          env validation (server.ts passes process.env in, once)
  server.ts          boot: HTTPS locally, plain HTTP behind the host's TLS
  auth/              seal.ts (AES-GCM) · pkce.ts · oauth.ts (authorize URL, code exchange)
  buffer/            gateway.ts (the only door to api.buffer.com) · guards.ts · documents.ts
  db/                db.ts (SQLite + migrations) · accounts.ts (users and grants)
  web/               app.tsx (routes) · pages.tsx (layout, shared views) · one file per page · css/ (design system + page rules)
  demo-stage/        the landing and Try demo (React + Stageshow kit), built into web/static/
migrations/          numbered SQL, applied once at boot
Dockerfile, compose.yaml, Caddyfile   production image, app + HTTPS proxy
deploy/              cloud-init.yaml (first-boot server setup)
scripts/             certs.sh · deploy.sh · oauth-hold-test.ts · e2e-real.ts (real API)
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
| "Your Buffer session expired" | Buffer revoked the grant or the refresh failed for good. Sign in again |
| Startup error naming a variable | That `.env` key is missing or invalid. Fix it and restart |
| `bash: $'\r': command not found` from `npm run certs` | CRLF line endings. Re-checkout the file (`.gitattributes` pins LF for `*.sh`) |

## Read more

- [The spec](plans/LASTCALL-REQUIREMENTS.md)
- [Docs index](docs/README.md): roadmap, architecture, decisions, Buffer API reference
- [Glossary](GLOSSARY.md)
- [Contributor and agent guide](CLAUDE.md)
