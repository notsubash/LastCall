# Lastcall architecture

Status: **proposed, independent of the stack.** The host (Node or Workers) is decided in [ADR-0002](decisions/0002-stack-and-hosting.md). This document holds on either: the core is pure, and host-specific parts sit behind adapters.

## Principles

1. **Pure core, thin adapters.** URL handling, value mapping, the verdict engine, restore eligibility, slot calculation and the budget governor are pure functions over plain data. Table tests cover them with no network, clock or database.
2. **Evidence, then verdict, then action.** Checkers produce evidence. Only the verdict engine decides. Only the action engine writes to Buffer, and only through the hold or restore engines.
3. **Every Buffer request through one door.** A single transport owns the token, the ledger, the transport guard (no `shareNow` or `shareNext`), 429 handling and union normalisation.
4. **Log before writing.** WAL row → send → per-alias result → reconcile.
5. **Every query scoped by user.** Repositories take `userId` as a required argument.

## Modules

```
core/                pure, no I/O
  url/               extract(text, metadata) → RawLink[]; normalise(url) → {matchKey, display}; route(url) → CheckerId
  evidence/          Evidence type; schema.org value mapping (§7)
  verdict/           decide(evidence[], previous, now) → VerdictRecord; postVerdict(); restoreEligible()
  schedule/          nextFreeSlot(postingSchedule, tz, occupied, notBefore) → Date | null
  budget/            budgetState(ledger, headers, users, now); syncIntervalFor(state)
  parse/             parseShopifyJs, parseJsonLd, parseOEmbed, parseAtsList, parseWoo, detectChallenge (body → Evidence)

buffer/              the single transport to api.buffer.com
  transport          token from auth/, ledger row before and after, guard, 429, RateLimit headers
  documents          every GraphQL document as a named constant (see reference/buffer-api.md)
  client             typed calls: listOrgs, listChannels, syncWindow, readPosts(ids), holdBatch, restoreBatch, createTag, createSample, deletePosts

auth/
  oauth              authorize URL (PKCE S256, state), callback, code exchange
  tokenOwner         getAccessToken(grantId), reportUnauthorized(grantId, version); lease plus versioned writes (ADR-0003)
  crypto             AES-GCM seal and open for token fields

fetcher/             polite outbound HTTP (FR-D2, FR-D3): UA, per-domain bucket, timeout, size cap, redirects, cache
checkers/            fetcher + core/parse; one module per source; returns Evidence[]
sync/                syncUser(userId): orgs and channels → windowed posts (+ held) → diff → link index
scheduler/           sync cadence (governor), check cadence, pre-flight (≤ 20 min, every 5 min), reconciler, retention
actions/
  holdEngine         hold(posts, reason) via HoldMechanism (draft | park)
  restoreEngine      restore(hold) with the FR-F7 re-read and nextFreeSlot
  freeze             freeze(orgId), unfreeze(orgId)
  policy             §8.3: verdict + rules → notify | hold | nothing
notify/              event → email (HTML + text), dedupe, digest
web/                 sessions, timeline, evidence drawer, settings, sample post, disconnect, operator page, /privacy, /about-checker
demo-shop/           separate app on shop.<domain>: pages, JSON-LD, /products/<handle>.js, jobs JSON, toggles, hourly reset
harness/             corpus builder, runner, report
test/fixtures/       recorded Buffer responses, probe pages, token-server mock
```

## Data model

Every table except the shared ones has `user_id`.

| Table | Key fields | Notes |
|---|---|---|
| `users` | id, buffer account id, email, created_at, settings (rules, digest, timezone) | |
| `grants` | user_id, access_enc, refresh_enc, version, expires_at, status (`active`/`uncertain`/`needs_reconnect`), lease_owner, lease_until, refreshes_today | TS-1 to TS-9 |
| `organizations` | user_id, id, name, is_admin? | Admin status matters for tags (Q8) |
| `channels` | user_id, id, org_id, name, service, timezone, posting_schedule (json), is_disconnected | |
| `posts` | user_id, id, channel_id, status, due_at (UTC), share_mode, text_excerpt (80 chars), text_hash, tag_ids, updated_at, last_seen_sync | Full text is never stored (§11 privacy) |
| `links` | match_key (shared), display_url, resolved_url, checker_id | Shared across users |
| `post_links` | user_id, post_id, match_key, source (`text`/`metadata`), ignored | |
| `evidence` | id, match_key, tier, source, says, detail, raw_excerpt, fetched_at | Shared; pruned after 30 days |
| `verdicts` | id, match_key, verdict, reason, tier_used, conflicts, evidence_ids, decided_at | History, used for rule 6 and §8.4 |
| `holds` | user_id, post_id, original_due_at, original_share_mode, tag_ids_before, reason, evidence_id, mechanism, tagless, state, held_at | FR-F2 record |
| `buffer_writes` | id, user_id, post_id, kind, request_body (no tokens), sent_at, result, reconciled_at | WAL |
| `buffer_requests` | id, user_id (nullable), purpose, op_count, status, ratelimit_headers, at | Ledger, input to the governor |
| `notifications` | user_id, post_id, event, verdict_id, sent_at | Dedupe |
| `activity_log` | user_id, at, kind, message, refs | 30-day retention |
| `domain_state` | domain, next_allowed_at, backoff_until | Shared, politeness |
| `demo_items` | id, state, updated_at | Demo shop only |

## Key flows

### Sync (FR-B)
```
scheduler ─► governor allows? ─► buffer.syncWindow(org)       [1 HTTP: upcoming + held aliases]
          ─► diff vs posts ─► upsert posts, post_links ─► activity_log
          ─► new or changed links ─► enqueue checks
```

### Check, then decide
```
scheduler (cadence | pre-flight | demo toggle) ─► fetcher (cache, bucket) ─► checker ─► Evidence[]
   ─► verdict.decide(evidence, previous, now) ─► store verdict ─► changed? ─► actions.policy
```

### Hold (FR-F2)
```
policy: Stale + rule=hold ─► group ≤ 30 ─► buffer.readPosts(ids)          [1 HTTP]
   ─► drop changed posts ─► ensure tag (createTag on first use)          [0–1 HTTP]
   ─► write holds + WAL ─► buffer.holdBatch(aliases)                    [1 HTTP]
   ─► per-alias result ─► reconcile ─► notify
```

### Restore (FR-F3, FR-F7)
```
restoreEligible | manual | unfreeze ─► buffer.readPosts(ids)          [1 HTTP]
   ─► user changed it? ─► release, log "changed by you in Buffer"
   ─► dueAt = original ≥ now+10m ? original : nextFreeSlot(...)
   ─► WAL ─► buffer.restoreBatch                                       [1 HTTP] ─► reconcile ─► notify
```

### Token (ADR-0003)
```
caller ─► tokenOwner.getAccessToken(grant)
   expires_at − now > 5m ─► return access token
   else ─► single-flight lock + DB lease (CAS) ─► POST /token (refresh) ─► UPDATE … WHERE version = v
        ─► commit ─► release ─► return the new token to every waiter
   timeout or drop ─► status = uncertain (never resend the old refresh token)
   invalid_grant ─► needs_reconnect, stop jobs, notify once
```

## Cross-cutting

- **Time:** store UTC everywhere. Convert to a channel's IANA timezone only for display and slot calculation.
- **Config:** shortener list, tracking-parameter list, check cadence, cost cap and demo-shop hosts all live in one config module.
- **Observability:** the activity log (user-facing) is separate from the operator log (errors, alerts, budget).
- **Security:** sessions in HttpOnly, Secure, SameSite=Lax cookies; CSRF tokens on every state-changing POST; no analytics trackers; Content-Security-Policy on app pages.
