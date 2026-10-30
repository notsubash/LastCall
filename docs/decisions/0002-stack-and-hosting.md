# ADR-0002: Stack and hosting

**Status:** **Accepted**, 2026-10-28; **amended 2026-10-30** (hosting: Railway → Hetzner Cloud) · **Spec:** §19, §10.2 TS-1, §11 Cost, L11

## Context
The system needs a web app (OAuth, timeline), a scheduler (hourly syncs, 5-minute pre-flight, 15-minute checks), outbound fetching with per-domain politeness shared app-wide, exactly one token owner per grant, a small database and transactional email. It must run cheaply through December, be built by one person in about 2 weeks, and doesn't need to outlive the contest.

The original plan waited for a host probe (L11) before choosing. That probe can't change the answer: a block means Can't check on any host, and Workers' Durable Object coordination and per-invocation fetch limits add risk without fixing blocking. Waiting would also block all scaffolding until Oct 29 noon.

## Decision

| Concern | Choice |
|---|---|
| Language | TypeScript, ESM, `strict` |
| Runtime | **Node 22 LTS** (installed locally; the Docker image uses `node:22-bookworm-slim`) |
| Server | **Hono** on `@hono/node-server`. HTTPS on localhost through Node's `https` server with a self-signed certificate in `certs/` |
| UI | **Server-rendered Hono JSX**, **htmx** for fragment swaps, one **Server-Sent Events** stream per signed-in user for live badge changes. Hand-written CSS with design tokens. htmx is vendored and served from `/static` (strict CSP, no CDN). No frontend build |
| Database | **SQLite** in WAL mode through **better-sqlite3** (synchronous, so transactions are simple). Plain SQL migrations in `migrations/`. No ORM |
| Tests | **Vitest**. Fake clock, a mock Buffer server replaying recorded responses, a mock token server with real rotation semantics, a local fixture HTTP server for checkers |
| Email | **Resend** (free tier: 3,000 a month, 100 a day). Sending domain `APP_HOST` (SPF and DKIM records sit under it, not on it, so they don't clash with its CNAME) |
| Hosting | **One Hetzner Cloud server** (smallest shared-vCPU type, about €4–6 a month, paid from prepaid credit) running Docker Compose: the app container (repo `Dockerfile`) with SQLite on a named volume at `/data`, plus Caddy for automatic HTTPS. Always on. Exactly one app container, with the DB lease kept anyway so a deploy overlap can't double-refresh |
| Domains | Two subdomains of the user's own `subash-pandey.com` (Vercel DNS) as A records to the server IP (Caddy issues the certificates): **`APP_HOST`** for the app and **`SHOP_HOST`** for the demo shop. The user picks the names. No domain purchase |
| Demo shop | The **same Hono app**, routed by `Host` header. A toggle emits an in-process event (FR-I4). The fetcher still reaches it over public HTTPS like any other site |
| Time maths | **Luxon** for IANA timezone and DST conversion in the slot calculator. UTC everywhere else |
| OAuth | Ported from `bufferapp/buffer-sample-apps` `app-client-starter-app` (PKCE S256), but tokens are stored server-side, encrypted, because background jobs need them |

Why not a React SPA built with Vite: Hono serves pages either way. The UI is a timeline, a drawer and settings, with little client state. Server-rendered pages are less code and accessible by default. If one widget ever needs rich client logic, a Vite-built island can be mounted into a Hono page without changing the server.

## Host probe (L11), now a measurement, not a gate
After the first deploy, run `plans/probe/probe.mjs` with Lastcall's User-Agent from the Hetzner server (over `ssh`), and from home for comparison. Record per source (Shopify `.js`, ATS APIs, oEmbed, JSON-LD pages, marketplaces) answered / blocked / changed in `plans/probe/results-<host>-<ua>.json`, and summarise it below. Regressions become expected Can't check results, and the coverage report and summary say so.

| Source | Home, browser UA | Home, Lastcall UA | Hetzner, Lastcall UA |
|---|---|---|---|
| _to fill after the first deploy_ | | | |

## Consequences
- `CLAUDE.md` Commands section filled in from `package.json`.
- Tools: `ssh` and `scripts/deploy.sh`, plus the `typescript-lsp` plugin (see [tooling.md](../tooling.md)).
- The app runs as exactly one container on one server. A redeploy may briefly overlap or stop the old instance first. The DB lease (ADR-0003) and the WAL reconciler (startup) make both safe.
- The scheduler runs in-process. Work is derived from database state on every tick (due syncs, due checks, unreconciled writes), so a restart loses nothing.
- Cloudflare Workers is not revisited for the contest.

## Amendment, 2026-10-30: hosting moves from Railway to Hetzner Cloud
**Why:** Railway paused all new signups after its October 21 security incident, with no reopening date, and Lastcall had no Railway account. Fly.io was tried next, but it declined the available debit card. The user already has a Hetzner Cloud account with prepaid credit.

**Choice:** one small Hetzner Cloud server (Ubuntu 24.04) running Docker Compose with two containers:
- `app`: built from the repo `Dockerfile`, runs `node --import tsx src/server.ts` and serves plain HTTP on 8080, with SQLite on the named volume `lastcall_data` at `/data`;
- `caddy`: terminates TLS for `APP_HOST`, with automatic Let's Encrypt certificates, and proxies to `app`.

`deploy/cloud-init.yaml` installs Docker and a firewall (22, 80, 443 only) on first boot. `scripts/deploy.sh` ships the committed `HEAD` over `ssh` and runs `docker compose up -d --build`. Secrets live only in `/opt/lastcall/.env` on the server. Render (about $7 a month plus a paid disk) was the fallback.

**Consequences:**
- `APP_HOST` (D5) has to be a real hostname from the first deploy, because Caddy needs one for HTTPS. There's no free platform subdomain.
- Operating-system updates are ours. Ubuntu cloud images apply unattended security upgrades by default.
- Backups: the volume lives only on that server. Snapshot the server in the Hetzner console before risky changes.
- Deploys rebuild the container in place, which takes a few seconds of downtime. The DB lease (ADR-0003) and the startup reconciler cover restarts as before.
