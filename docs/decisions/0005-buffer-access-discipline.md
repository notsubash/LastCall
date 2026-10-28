# ADR-0005: Buffer access discipline

**Status:** Accepted, 2026-10-28 · **Spec:** §9, §11 invariants 1, 3, 5; L13, L15, L21

## Context
The rate limit is per app client and shared by every user and judge. Rate-limit numbers came from Buffer's Discord, Oct 27 (100 + 10 per user per 15 minutes; 500 + 25 per user per 24 hours; 15,000 + 100 per user per 30 days). Buffer's limiter counts HTTP requests, not operations. Mutations return unions. Buffer has no webhooks.

## Decision
- **GraphQL only** (`POST https://api.buffer.com`). No legacy REST, which has brownouts on Nov 11 and Dec 9.
- **One transport** for every call:
  - token from the token owner;
  - a ledger row before and after;
  - a guard that rejects `shareNow` and `shareNext`;
  - 429 handling (reads retry once if `Retry-After ≤ 5s`; mutations never retry blindly);
  - `RateLimit` and `RateLimit-Policy` headers parsed into the governor.
- **Every document is a named constant** in `buffer/documents`. It requests only the fields Lastcall uses, and every mutation selects `__typename`, the success type, `... on MutationError { message }` and `... on InvalidInputError { message }`.
- **Batch with aliases:** reads of several posts and edits for one scan go in one document, max 30 aliases.
- **Writes:** WAL row → send → per-alias result → reconcile. Anything other than `PostActionSuccess` is a failure. Never trust the post fields of a failed edit.
- **Every edit resends the just-read `text`.** It never sends `assets` or `metadata` (ADR-0001).
- **Budget targets:** ≤ 12 requests per user per day in steady state; ≤ 10 for the judge path; ≤ 30 per real end-to-end run.

## Consequences
- Developers can't call `fetch('https://api.buffer.com')` directly. Lint, or a code-review rule in the `safety-reviewer` agent, enforces it.
- Tests use recorded responses. Real-API runs are deliberate and counted.
