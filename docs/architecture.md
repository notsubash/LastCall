# Lastcall architecture

Status: **accepted for the contest build**, 2026-10-28. The stack is [ADR-0002](decisions/0002-stack-and-hosting.md): one Node 22 process on Hetzner running Hono, SQLite through better-sqlite3, an in-process scheduler, server-rendered JSX with htmx and SSE. Domain terms are in [GLOSSARY.md](../GLOSSARY.md).

## Principles

1. **Pure core, thin adapters.** URL handling, value mapping, parsers, the verdict engine, restore eligibility, slot calculation, edit-input building and the budget governor are pure functions over plain data. Table tests cover them with no network, clock or database.
2. **Evidence, then verdict, then action.** Checkers produce evidence. Only the verdict engine decides. Only the hold engine writes to Buffer.
3. **Every Buffer request through one door.** The Buffer gateway owns the token, the ledger, the guards, 429 handling and union normalisation.
4. **Log before writing.** WAL row → send → per-alias result → reconcile.
5. **Every query scoped by user.** Repository functions take `userId` as their first argument.
6. **Derive work from state.** The scheduler stores no queue. Each tick asks the database what's due, so a restart loses nothing.
7. **Seams only where something varies.** Real seams (two adapters each): Buffer HTTP (real or recorded replay), the token endpoint (real or the mock rotation server), the clock (real or fake), outbound HTTP (real or the local fixture server), the mailer (Resend or in-memory). Nothing else gets an interface "just in case".

## Process shape

```
                 ┌──────────────────────── one Node process (Hetzner) ────────────────────────┐
 browser ──HTTPS─►  Hono app ── Host = APP_HOST ──► web routes (JSX pages, htmx fragments, SSE)   │
 fetcher ──HTTPS─►           └─ Host = SHOP_HOST ─► demo shop routes                             │
                 │  scheduler (tick every 30 s) ─► sync jobs · check jobs · pre-flight · reconciler │
                 │  event bus (in-process) ─► SSE streams, demo-toggle → immediate check          │
                 │  SQLite (WAL mode) on the Docker volume                                       │
                 └────────────────────────────────────────────────────────────────────────────────┘
```

## Source layout

```
src/
  core/                      pure, no I/O; each folder has *.test.ts beside it
    url/                     extractLinks(text, metadata) · matchKey(url) · route(url) → CheckerId
    parse/                   parseShopifyJs · parseJsonLd · parseOEmbed · parseAtsList · parseWoo · detectChallenge → Evidence[]
    verdict/                 decide(evidence[], previous, now) · postVerdict(linkVerdicts) · restoreEligible(history, hold, now)
    schedule/                nextFreeSlot(postingSchedule, tz, occupied, notBefore)
    budget/                  budgetState(counts, headers, users, now) · syncIntervalFor(state)
    edits/                   holdEdit(post, heldTagId, mechanism) · restoreEdit(post, hold, dueAt) → EditPostInput
    policy/                  actionFor(postVerdict, rules, hold, dueAt, now) → 'notify' | 'hold' | 'restore' | 'none'
  auth/
    oauth.ts                 authorizeUrl() · handleCallback()      (PKCE S256, state cookie)
    pkce.ts, seal.ts         PKCE pair · AES-GCM seal/open
    tokenOwner.ts            getAccessToken(grantId) · reportUnauthorized(grantId, version)
  buffer/
    gateway.ts               request(userId, doc, vars, purpose) → per-alias results   (token, ledger, guards, 429)
    guards.ts                pure: rejects shareNow/shareNext, early dueAt, non-sample deletePost
    documents.ts             every GraphQL document as a named constant
    client.ts                syncOrg · readPosts(ids) · editPosts(inputs) · ensureTag · createSample · deleteSamples
  fetcher/fetcher.ts         politeFetch(url, opts) → FetchResult    (UA, per-domain spacing, timeout, cap, cache, redirects)
  checkers/                  one adapter per source: fetcher + core/parse → Evidence[]
  sync/sync.ts               syncUser(userId): account → per org [channels + upcoming + held] → diff → link index
  actions/
    holdEngine.ts            hold(userId, postIds, reason) · restore(userId, holdIds, how) · release
    freeze.ts                freeze(orgId) · unfreeze(orgId)
  scheduler/                 tick(): due syncs, due checks, pre-flight, reconciler, retention
  notify/                    event → email (HTML + text), dedupe, digest
  web/                       routes, pages (JSX), fragments, SSE, sessions, CSRF, operator page, static pages
  demo/                      demo shop routes, items, toggles, hourly reset
  db/                        connection, migrations runner, repositories (userId-first)
  config.ts                  env schema, shortener list, tracking params, marketplace hosts, cadences
  server.ts                  boots HTTPS (local) or HTTP (Caddy terminates TLS), mounts both hosts, starts the scheduler
migrations/                  NNN-name.sql
test/
  fixtures/buffer/           recorded GraphQL responses (tokens and personal data removed)
  fixtures/checkers/<src>/   saved real responses (from plans/probe and new captures)
  support/                   mockBuffer, mockTokenServer (real rotation semantics), fakeClock, fixtureHttpServer, memoryMailer
harness/                     corpus.json, run.ts, reports/
scripts/                     certs.sh, oauth-hold-test.ts, e2e-real.ts (real API: asks first, prints its request count)
```

## Deep modules (small interface, most of the behaviour)

| Module | Interface | What it hides |
|---|---|---|
| `tokenOwner` | `getAccessToken(grantId)`, `reportUnauthorized(grantId, version)` | Expiry maths, single-flight, DB lease, versioned commit, `invalid_grant`, uncertain state, refresh counting |
| `buffer/gateway` | `request(userId, doc, vars, purpose)` | Token, ledger rows, guards, 429 policy, rate-limit headers, union normalisation per alias |
| `fetcher` | `politeFetch(url, opts)` | UA, per-domain spacing, `Retry-After` backoff, timeout, 2 MB cap, manual redirects, cache, challenge detection |
| `core/verdict.decide` | `decide(evidence, previous, now)` | §8.2 rules in order, confirmation timing, conflicts, notices |
| `actions/holdEngine` | `hold`, `restore`, `release` | Batching ≤ 30, re-read, change detection, tag ensure and tagless fallback, WAL, per-alias reconcile, slot fallback, FR-F7 |
| `sync` | `syncUser(userId)` | Aliasing, pagination, governor checks, diffing, link indexing |

Tests go through these interfaces. Swap the adapter at the seam (mock Buffer, mock token server, fake clock, fixture server) rather than mocking internals.

## Data model

Every table except the shared ones (`links`, `evidence`, `verdicts`, `domain_state`, `demo_items`) has `user_id`.

This is the **target** model. Migrations add tables and columns only in the phase that needs them. `001-init.sql` (phase 0) has `users`, `grants` (without the lease and refresh-counter columns) and `buffer_requests`, which stores the raw `ratelimit` and `ratelimit_policy` header strings until the governor parses them. Ledger status `0` means a network failure or timeout: sent, outcome unknown.

| Table | Key fields | Notes |
|---|---|---|
| `users` | id, buffer_account_id, email, created_at, session_epoch, digest_mode | `session_epoch` increments on disconnect to kill old cookies |
| `grants` | user_id (unique), access_enc, refresh_enc, version, expires_at, status (`active`/`uncertain`/`needs_reconnect`), lease_owner, lease_until, refreshes_today, refreshes_day | One live grant per user. A new sign-in replaces it |
| `organizations` | user_id, id, name | |
| `channels` | user_id, id, org_id, name, service, timezone, posting_schedule (json), is_disconnected, fetched_at | |
| `posts` | user_id, id, channel_id, org_id, status, due_at (UTC), share_mode, text_excerpt (≤ 80), text_hash, tag_ids (json), updated_at, last_seen_sync, left_queue_at | The full text is never stored |
| `links` | match_key (PK), display_url, resolved_url, checker_id, next_check_at | Shared across users |
| `post_links` | user_id, post_id, match_key, source (`text`/`metadata`), ignored | |
| `evidence` | id, match_key, tier, source, says, reason, notice, detail, raw_excerpt, fetched_at | Shared; pruned after 30 days |
| `verdicts` | id, match_key, verdict, reason, tier_used, conflicts (json), evidence_ids (json), decided_at | History for rule 6 and §8.4 |
| `rules` | user_id, reason, action (`notify`/`hold`), scope_host (nullable) | All `notify` by default. `scope_host = SHOP_HOST` for the sample-post rule (D3) |
| `holds` | id, user_id, post_id, org_id, channel_id, original_due_at, original_share_mode, tag_ids_before (json), reason, causing_tier, evidence_id, mechanism, tagless, state, held_at, updated_at | See the hold lifecycle below |
| `buffer_writes` | id, user_id, post_id, hold_id, kind, request_body (no tokens), sent_at, result, reconciled_at | WAL |
| `buffer_requests` | id, user_id (nullable), purpose, op_count, status, ratelimit_remaining, ratelimit_reset, at | Ledger; input to the governor |
| `sample_posts` | user_id, post_id, channel_id, created_at, deleted_at | The only post IDs `deletePost` may target |
| `notifications` | user_id, post_id, event, dedupe_key, sent_at | Dedupe per change |
| `activity_log` | user_id, at, kind, message, refs (json) | 30-day retention |
| `page_views` | day, page, views | Signed-out views per public page per day, nobody attached (ADR-0013) |
| `domain_state` | domain, next_allowed_at, backoff_until | Politeness, shared |
| `demo_items` | id, kind, state, updated_at | Demo shop only |

## Hold lifecycle

```
           hold()                      edit ok                    restore()                 edit ok
 (none) ─────────► holding ──────────────────────► held ─────────────────────► restoring ─────────► restored
                     │  edit failed / re-read               │  re-read shows a user change            │
                     ▼  shows change                        ▼  (FR-F7)                                ▼ next verdict
                   failed                               released                                  (row kept 30 days)
```

- `holding` and `restoring` exist only between the WAL row and the reconciled result. The reconciler re-reads any row stuck in either state and moves it to the state Buffer actually shows.
- Holding a post already `held` is a no-op (0 requests). Unfreeze never restores a post held for another reason.
- A grant loss leaves every `held` row as it is (TS-8).

## Concurrency

- **One writer per user.** Every job that writes to Buffer for a user (hold, restore, freeze, sample create or delete) runs under an in-process mutex keyed by `userId`. A manual Restore clicked while an auto-hold runs waits, then re-reads.
- **One refresher per grant.** The token owner's single-flight plus DB lease (ADR-0003).
- **Checks are shared.** One check per match key at a time (an in-flight map), and its result fans out to every post and user with that key.
- SQLite with better-sqlite3 is synchronous, so each repository transaction is atomic without extra locking. Long jobs never hold a transaction across an `await`.

## Scheduler

`tick()` runs every 30 seconds and asks the database:
1. Syncs due: `last_sync + syncIntervalFor(budget)` passed, grant `active`. App opens trigger a sync directly (at most one per 5 minutes per user).
2. Checks due: `links.next_check_at ≤ now` (15-minute cadence; 5 minutes for links on posts due within 20 minutes, the pre-flight; immediate for demo toggles).
3. Unreconciled WAL rows older than 1 minute.
4. Hourly: retention, the demo-shop reset, the refresh-count roll-over. Nightly: the accuracy harness (D12).

## Key flows

### Sign-in
```
/auth/login ─► state + PKCE cookie ─► Buffer consent ─► /auth/callback ─► verify state ─► exchange code
   ─► seal and store grant (version 1) ─► account {id email organizations} [1 req]
   ─► upsert user ─► session cookie (signed, user_id + session_epoch) ─► first sync
```

### Sync (FR-B)
```
per org: [channels + upcoming + held] in one document [1 req, + pages]
   ─► diff vs posts ─► upsert posts, post_links ─► activity_log ─► new links get next_check_at = now
```

### Check, then decide
```
due link ─► route ─► checker(s) via politeFetch ─► Evidence[] ─► decide(evidence, previous, now)
   ─► store verdict ─► changed? ─► for each affected post: postVerdict ─► policy.actionFor ─► event bus (SSE, notify, holdEngine)
```

### Hold (FR-F2)
```
user lock ─► group by org, ≤ 30 ─► readPosts(ids) [1 req] ─► drop changed posts ─► ensureTag [0–1 req]
   ─► holds(state=holding) + WAL ─► editPosts(holdEdit…) [1 req] ─► per alias: held | failed ─► reconcile ─► notify
```

### Restore (FR-F3, FR-F7)
```
user lock ─► readPosts(ids) [1 req] ─► user changed it? ─► release, log "changed by you in Buffer"
   ─► dueAt = original ≥ now + 10 min ? original : nextFreeSlot(…) ─► null? ─► "can't restore" email, stay held
   ─► holds(state=restoring) + WAL ─► editPosts(restoreEdit…) [1 req] ─► reconcile ─► notify
```

### Token (ADR-0003)
```
caller ─► getAccessToken(grant)
   expires_at − now > 5 min ─► return the access token
   else ─► single-flight + DB lease (CAS) ─► POST /token ─► UPDATE … WHERE version = v ─► commit ─► every waiter gets the new token
   timeout or drop ─► status = uncertain (never resend the old refresh token)
   invalid_grant ─► needs_reconnect, stop jobs, notify once
```

## Web layer

- **Sessions:** a signed HttpOnly, Secure, SameSite=Lax cookie holding `user_id` and `session_epoch` (30 days). No server session table.
- **CSRF:** a per-session token in every form and in htmx's `hx-headers`. Checked on every POST.
- **Live updates:** one SSE stream per signed-in tab (`/events`). The event bus pushes rendered fragments (a post row, the summary bar), and htmx's SSE extension swaps them in. Reconnects re-render the timeline.
- **CSP:** `default-src 'self'`. htmx and its SSE extension are vendored in `/static`. No inline scripts. No analytics.
- **Email action links** open a confirm page in the app (session required) that POSTs. There are no state-changing GET requests.
- **Operator page:** only for the Buffer account ID in `OPERATOR_BUFFER_ACCOUNT_ID`.

## Cross-cutting

- **Time:** UTC everywhere. Convert to a channel's IANA timezone only for display and slot calculation (Luxon).
- **Config:** one validated module (`config.ts`): env schema, shortener list, tracking parameters, marketplace hosts, cadences, cost cap, hosts.
- **Observability:** the activity log (user-facing) is separate from the operator log (errors, alerts, budget).
- **Redaction:** the logger drops `authorization`, `access_token`, `refresh_token`, `client_secret` and `code` fields wherever they appear.
