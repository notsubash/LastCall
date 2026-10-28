---
name: buffer-api
description: Use when writing, changing, reviewing or debugging any Lastcall code that calls the Buffer GraphQL API (api.buffer.com) or OAuth endpoints (auth.buffer.com), including GraphQL documents, editPost/createPost/deletePost/createTag calls, sync queries, token refresh, rate limits, and recorded fixtures for Buffer responses.
---

# Calling the Buffer API in Lastcall

Facts live in `docs/reference/buffer-api.md`. Read it before writing a document. This skill holds the rules for using it.

## Rules (each one exists because something broke or would break)

1. **Go through the transport.** Never `fetch('https://api.buffer.com')` directly. The transport adds the token (from the token owner), the ledger row, the `shareNow`/`shareNext` guard, the `deletePost` guard, 429 handling and rate-limit headers.
2. **Never refresh tokens yourself.** Call `tokenOwner.getAccessToken(grantId)`. On a 401, call `reportUnauthorized(grantId, versionUsed)`. Reusing a refresh token revokes the user's grant.
3. **Every `editPost` resends `text`** read with `post(input: {id})` in the same job, immediately before the write. Edits without text fail with `InvalidInputError` (run 1). Never send `assets` or `metadata`.
4. **Select the full union on every mutation:** `__typename`, `... on PostActionSuccess { post { … } }`, `... on MutationError { message }`, `... on InvalidInputError { message }`. Anything but the success type is a failure. Never read post fields from a failed result.
5. **Batch with aliases.** Up to 30 aliases per document. Check each alias's result separately. One HTTP request costs one unit of budget, whatever its alias count.
6. **Request only the fields you use.** Add fields to the named document constant, not inline.
7. **Hold** = `{id, text, saveToDraft: true, tagIds: before ∪ held}`. **Restore** = `{id, text, saveToDraft: false, mode: customScheduled, dueAt, tagIds: before}`. Never `shareNow` or `shareNext`. Never a `dueAt` earlier than now + 10 minutes.
8. **Log before writing:** WAL row → send → per-alias result → reconcile. A mutation is never retried blindly. Re-read first.
9. **429:** reads retry once only if `Retry-After ≤ 5s`. Otherwise surface the wait. Mutations: re-read, then decide.
10. **Tags need organization admin** for `createTag`. On failure, hold without a tag (`tagless`), and explain it in the email and timeline.
11. **Times are UTC ISO 8601** to and from Buffer. Convert to the channel's `timezone` only for display and slot maths.

## Testing
- Automated tests use **recorded responses** in `test/fixtures/buffer/`, replayed by the mock Buffer server. Record by capturing a real response once, removing tokens and personal data, and saving it with the GraphQL document name.
- The mock token server implements **real rotation**: a reused refresh token revokes every token for the grant.
- Real-API runs (the end-to-end script, rehearsals) happen only with the user's go-ahead. State the request cost first, and afterwards compare the ledger with Buffer's usage counter (Settings → API).
- Test posts: throwaway channel only, `dueAt` 6+ months ahead, deleted in a `finally` block.

## Before you finish
- [ ] No direct `fetch` to Buffer.
- [ ] Every mutation selects `__typename` and the error fragments.
- [ ] Every edit resends just-read text and nothing else of the content.
- [ ] Ledger cost per user per day is still ≤ 12 (state the new number if you changed sync or actions).
- [ ] The `safety-reviewer` agent has run on the diff.
