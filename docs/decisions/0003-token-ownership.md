# ADR-0003: One token owner per grant, with a lease and versioned writes

**Status:** Accepted (design), 2026-10-28 · **Spec:** §10 (TS-1 to TS-9), L5

## Context
Buffer refresh tokens are single-use and rotate. Reusing a spent one revokes every token for the grant, and no grace period is documented. Lastcall has several things that need a token at once: scheduled syncs, pre-flight holds, user web requests and demo-toggle checks. A naive "refresh on 401" in each caller will eventually lock a user out.

## Decision
- `tokenOwner.getAccessToken(grantId)` is the **only** path to an access token. Nothing else may call `auth.buffer.com/token` with `grant_type=refresh_token`.
- Refresh when `expiresAt − now < 5 min`, where `expiresAt = issuedAt + expires_in − 60s`.
- Concurrency is controlled in two layers:
  1. An in-process single-flight promise per grant: waiters share one refresh.
  2. A DB lease (`UPDATE grants SET lease_owner = :me, lease_until = now + 30s WHERE id = :g AND (lease_until IS NULL OR lease_until < now)`). It covers a second process during a rolling deploy, or a future second instance.
- **Commit before use:** `UPDATE grants SET access_enc, refresh_enc, version = version + 1, expires_at WHERE id = :g AND version = :v`. Zero rows means a stale writer: discard the result and re-read.
- A 401 calls `reportUnauthorized(grantId, versionUsed)`. That refreshes only if the stored version equals `versionUsed`, or the stored expiry has passed.
- **Lost response** (timeout or dropped connection after sending): `status = uncertain`. Never resend the old refresh token. Use the current access token until it expires, then set `needs_reconnect`. Revisit only if Buffer confirms a grace window (Q1).
- `invalid_grant` → `needs_reconnect`, stop jobs, notify once (TS-6, FR-A4). Holds stay held (TS-8).
- Refresh counter per grant per day. More than 30 → operator alert (TS-9).

## Consequences
- Needs a mock token server with **real rotation semantics** in tests: reuse revokes all tokens for the grant.
- On Workers (if ADR-0002 picks B), a Durable Object per grant replaces both layers, but the versioned-write rule still applies to D1.
- Fault-injection points in the token owner (after response and before commit; timeout) exist for tests only.
