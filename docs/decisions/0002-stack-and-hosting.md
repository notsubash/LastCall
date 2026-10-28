# ADR-0002: Stack and hosting

**Status:** **Proposed.** Decide by 2026-10-29 noon, after the host probe (phase 0, W0.3) · **Spec:** §19, §10.2 TS-1, §11 Cost, L11

## Context
The system needs a web app (OAuth, timeline), a scheduler (hourly syncs, 5-minute pre-flight, 15-minute checks), outbound fetching with per-domain politeness shared app-wide, exactly one token owner per grant, a small database and transactional email. It has to run cheaply and reliably through December, built by one person in about 2 weeks.

The biggest unknown is **L11**: whether shops and job boards block the host's egress IPs, and Lastcall's identifying User-Agent, more often than a home connection.

## Options

| | A. Node service (Fly.io or Railway) + SQLite on a volume | B. Cloudflare Workers + D1 + Durable Objects + Cron |
|---|---|---|
| Token owner (TS-1) | In-process single-flight + DB lease (the lease covers rolling-deploy overlap) | A Durable Object per grant: a natural single owner |
| Per-domain politeness | In-memory bucket (single instance) + `domain_state` table | A coordinator Durable Object (per domain or sharded) |
| Scheduler | In-process (cron library); always on | Cron Triggers + Durable Object alarms |
| Fetch limits | None beyond our own | Subrequests per invocation and CPU time are capped (tighter on free; the paid plan is about $5/month). 2 MB HTML parsing needs streaming (HTMLRewriter) |
| Egress | Data-centre IPs (Fly or Railway ranges) | Cloudflare edge. Requests to Cloudflare-fronted sites (many Shopify stores) carry a `CF-Worker` header: effect unknown |
| Local development and tests | Plain Node; easy fault injection | Wrangler and the Workers test pool; Durable Object tests are more involved |
| Cost through December | About $5/month (Railway Hobby, or a small Fly machine + 1 GB volume) | Free, or $5/month paid Workers |
| Risk for a solo 2-week build | Lower: one process, familiar model | Higher: platform limits and Durable Object coordination |

## Recommendation: option A, unless the probe shows Cloudflare egress is materially better for tier-1 feeds

- **Language:** TypeScript, ESM, strict. **Runtime:** Node 24 LTS (22 minimum, matching Buffer's starter app).
- **HTTP framework: Hono.** It runs on both Node and Workers, so moving to B later costs a rewrite of adapters, not the app. Pages are server-rendered with a little client JavaScript; there's no SPA.
- **Database:** SQLite (WAL mode) on a persistent volume. It keeps SQL portable to D1. Migrations live as plain SQL files.
- **Tests:** Vitest. Real-response fixtures. A mock Buffer server and a mock token server with rotation semantics. An end-to-end script against the real API, run by hand only.
- **Email:** Resend (free tier: 3,000 per month and 100 per day; plenty for the contest) or Postmark. Requires the domain's SPF and DKIM.
- **Single instance**, with the DB lease kept anyway, so a deploy overlap can't double-refresh.
- **OAuth:** port the flow from `bufferapp/buffer-sample-apps/samples/app-client-starter-app`. Its environment names: `BUFFER_CLIENT_ID`, `BUFFER_CLIENT_SECRET`, `SESSION_SECRET`, `REDIRECT_URI`, `PORT`. Store tokens server-side (not in a sealed cookie as the sample does), because background jobs need them.

## Decision rule (applied to the probe results)
1. If tier-1 feeds (Shopify `.js`, ATS APIs, oEmbed) from host A with Lastcall's UA succeed within one sample of home → choose **A**.
2. If A is materially worse and B is not → choose **B**, and redo the module mapping for Durable Objects.
3. If both are worse → choose A, and accept more Can't check results (blocked never means Stale). Document the coverage hit in the summary.

## Decision
_To fill in: chosen option, probe table, date._

## Consequences
_To fill in: plugins to enable (`railway` or `cloudflare`, plus `typescript-lsp`), the `CLAUDE.md` Commands section, and changes to architecture.md._
