# ADR-0002: Stack and hosting

**Status:** **Accepted**, 2026-10-28 · **Spec:** §19, §10.2 TS-1, §11 Cost, L11

## Context
The system needs a web app (OAuth, timeline), a scheduler (hourly syncs, 5-minute pre-flight, 15-minute checks), outbound fetching with per-domain politeness shared app-wide, exactly one token owner per grant, a small database and transactional email. It must run cheaply through December, be built by one person in about 2 weeks, and doesn't need to outlive the contest.

The original plan waited for a host probe (L11) before choosing. That probe can't change the answer: a block means Can't check on any host, and Workers' Durable Object coordination and per-invocation fetch limits add risk without fixing blocking. Waiting would also block all scaffolding until Oct 29 noon.

## Decision

| Concern | Choice |
|---|---|
| Language | TypeScript, ESM, `strict` |
| Runtime | **Node 22 LTS** (installed locally; Railway supports it) |
| Server | **Hono** on `@hono/node-server`. HTTPS on localhost through Node's `https` server with a self-signed certificate in `certs/` |
| UI | **Server-rendered Hono JSX**, **htmx** for fragment swaps, one **Server-Sent Events** stream per signed-in user for live badge changes. Hand-written CSS with design tokens. htmx is vendored and served from `/static` (strict CSP, no CDN). No frontend build |
| Database | **SQLite** in WAL mode through **better-sqlite3** (synchronous, so transactions are simple). Plain SQL migrations in `migrations/`. No ORM |
| Tests | **Vitest**. Fake clock, a mock Buffer server replaying recorded responses, a mock token server with real rotation semantics, a local fixture HTTP server for checkers |
| Email | **Resend** (free tier: 3,000 a month, 100 a day). Sending domain `APP_HOST` (SPF and DKIM records sit under it, not on it, so they don't clash with its CNAME) |
| Hosting | **One Railway service** (Hobby, about $5 a month) with a 1 GB volume for SQLite. Always on. A single instance, with the DB lease kept anyway so a deploy overlap can't double-refresh |
| Domains | Two subdomains of the user's own `subash-pandey.com` (Vercel DNS) as CNAMEs to Railway: **`APP_HOST`** for the app and **`SHOP_HOST`** for the demo shop. The user picks the names. No domain purchase |
| Demo shop | The **same Hono app**, routed by `Host` header. A toggle emits an in-process event (FR-I4). The fetcher still reaches it over public HTTPS like any other site |
| Time maths | **Luxon** for IANA timezone and DST conversion in the slot calculator. UTC everywhere else |
| OAuth | Ported from `bufferapp/buffer-sample-apps` `app-client-starter-app` (PKCE S256), but tokens are stored server-side, encrypted, because background jobs need them |

Why not a React SPA built with Vite: Hono serves pages either way. The UI is a timeline, a drawer and settings, with little client state. Server-rendered pages are less code and accessible by default. If one widget ever needs rich client logic, a Vite-built island can be mounted into a Hono page without changing the server.

## Host probe (L11), now a measurement, not a gate
After the first deploy, run `plans/probe/probe.mjs` with Lastcall's User-Agent from Railway, and from home for comparison. Record per source (Shopify `.js`, ATS APIs, oEmbed, JSON-LD pages, marketplaces) answered / blocked / changed in `plans/probe/results-<host>-<ua>.json`, and summarise it below. Regressions become expected Can't check results, and the coverage report and summary say so.

| Source | Home, browser UA | Home, Lastcall UA | Railway, Lastcall UA |
|---|---|---|---|
| _to fill after the first deploy_ | | | |

## Consequences
- `CLAUDE.md` Commands section filled in from `package.json`.
- Plugins: enable `railway` and `typescript-lsp` (see [tooling.md](../tooling.md)).
- Railway volumes attach to one instance. A redeploy may briefly overlap or stop the old instance first. The DB lease (ADR-0003) and the WAL reconciler (startup) make both safe.
- The scheduler runs in-process. Work is derived from database state on every tick (due syncs, due checks, unreconciled writes), so a restart loses nothing.
- Cloudflare Workers is not revisited for the contest.
