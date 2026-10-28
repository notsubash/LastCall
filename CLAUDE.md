# Lastcall

Lastcall watches the links in a user's scheduled Buffer posts. When what a post points at stops being true (sold out, job closed, event cancelled, page gone, video removed), it notifies the user or holds the post as a Buffer draft, then puts it back at its original time when the link is fresh again.

**One promise:** *Everything in your queue is still true when it publishes.*

Built for the Buffer Commit contest. **Hard deadline: 2026-11-13, 11:59pm PT. Submit by midday PT.** Submissions can't be edited. The app must stay public and usable through judging (into December 2026).

## Where things are (read in this order)

| File | What it is | Authority |
|---|---|---|
| [plans/LASTCALL-REQUIREMENTS.md](plans/LASTCALL-REQUIREMENTS.md) | The spec: contest rules, FR IDs, verdict rules (§8), API facts (§9), token safety (§10), invariants (§11), risks (§12) | **Source of truth.** If anything below conflicts with it, stop and ask |
| [docs/decisions/](docs/decisions/) | ADRs: decisions that refine the spec | Binding once `Accepted` |
| [docs/roadmap.md](docs/roadmap.md) | Calendar, gates, critical path, cut list | |
| [docs/phases/](docs/phases/) | One spec per phase: scope by FR ID, acceptance criteria (`P<n>-<nn>`), exit gate | What "done" means for a phase |
| [docs/implementation/](docs/implementation/) | Task-level TDD plans, one per phase, written at phase start | What to do next |
| [docs/traceability.md](docs/traceability.md) | Every FR / TS / invariant → phase → acceptance criterion | Coverage check |
| [docs/open-questions.md](docs/open-questions.md) | Questions for Buffer, pending decisions, cheap experiments | Check before assuming |
| [docs/reference/buffer-api.md](docs/reference/buffer-api.md) | Verified Buffer API facts and GraphQL templates | Read before touching any Buffer call |
| [docs/architecture.md](docs/architecture.md) | Module boundaries, data model, job flows | |
| [plans/lastcall-hold-test.mjs](plans/lastcall-hold-test.mjs), [plans/probe/](plans/probe/) | Day-1 research scripts and raw results. Reference only; not product code | |

**Current phase: 0 (Prove the risky bits).** Update this line when a phase gate passes.

## Non-negotiables

These come from spec §10 and §11. Each one has a test. Never weaken one to make something else pass.

1. **Never publish.** Never send `shareNow` or `shareNext`. Never restore to a past time or within 10 minutes of now.
2. **Never act on Can't check.** Only a verdict of Stale on the latest check can trigger a hold.
3. **Never change content.** A Buffer edit changes only draft state, `dueAt` and tags. Every `editPost` resends the `text` read from `post(input: {id})` immediately before, in the same job. Never send `assets` or `metadata`.
4. **Respect the user.** Re-read before restoring. If the user changed the post in Buffer, do nothing and log "changed by you in Buffer" (FR-F7).
5. **Log before writing.** Every Buffer write is logged before it's sent and reconciled after. Treat any `__typename` other than `PostActionSuccess` as a failure, and never trust the post fields of a failed edit.
6. **One token owner per grant.** Only the token owner calls `https://auth.buffer.com/token`. Refresh tokens are single-use, and reusing one revokes the whole grant. Persist the new pair (with a version check) before handing it to anyone. Never retry a refresh with the old token. `invalid_grant` is final.
7. **Secrets.** Never commit the client secret, tokens or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the ledger and governor. Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.
9. **Polite fetching.** Identify Lastcall in the User-Agent with a contact URL. At most 1 request per domain per 5 seconds, 10-second timeout, 2 MB cap, obey `Retry-After`. Never log in, solve challenges or evade blocks. Blocked means Can't check, never Stale.
10. **Deterministic verdicts.** Verdicts follow spec §8 rules exactly, in order. No AI, no scoring. Checkers return evidence, and only the verdict engine decides.

## Working rules

- **Starting a phase:** use the `start-phase` skill. It reads the phase spec, checks entry criteria and writes the TDD implementation plan with `superpowers:writing-plans`.
- **TDD always** (`superpowers:test-driven-development`). The verdict engine, URL normalisation, slot calculation and budget governor are pure functions with table-driven tests.
- **Buffer API code:** use the `buffer-api` skill. **Checkers:** use the `new-checker` skill.
- **Before merging anything** that touches Buffer writes, tokens, verdicts or fetching, run the `safety-reviewer` agent on the diff.
- **Before declaring a phase done,** run the `phase-gate-auditor` agent. It checks each `P<n>-<nn>` criterion against evidence.
- **Real Buffer API calls cost shared budget.** Automated tests use recorded responses and a mock token server with real rotation semantics. Run scripts against the real API only with the user's go-ahead. Say how many requests they'll cost, and report the actual count afterwards.
- **Test channels only.** Real-API tests use the throwaway Bluesky or Mastodon channels, with posts dated 6 or more months ahead and deleted after each run.
- **Scope:** spec §5. Stretch work only after every MVP and Final acceptance test passes by the Nov 9 gate. When behind, cut in the order given in [docs/roadmap.md](docs/roadmap.md).
- **Spec changes:** if implementation reveals that the spec is wrong, update the spec section and add an ADR. Don't silently diverge.
- **Branding:** never put "Buffer" in the app name, logo or look. "Built on the Buffer API" is fine.
- **Commits:** conventional commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), small and frequent. Branch per phase (`phase-1-sync`, …). Commit only when asked.

## Vocabulary

- **Verdicts** (per link): Fresh, Fresh (page loads), Stale, Checking (first tier-3 sighting), Can't check. A post's verdict is its worst link's: Stale > Can't check > Fresh.
- **Badges** (per post, in the UI): Fresh, Stale, Held, Restored, Can't check, No link.
- **Evidence:** `{tier, source, says: available|unavailable|gone|moved|none, detail, rawExcerpt, fetchedAt}`.
- **Tiers:** 1 platform feed (Shopify `.js`, ATS APIs, oEmbed, Woo Store API); 2 schema.org JSON-LD; 3 HTTP status or redirect; 4 page hints (confirm only, never acts).
- **Hold:** `editPost(text, saveToDraft: true, tagIds + held:<reason>)`. **Restore:** `editPost(text, saveToDraft: false, mode: customScheduled, dueAt, original tagIds)`.
- **Pre-flight:** posts due within 20 minutes are re-checked every 5 minutes. This costs no Buffer requests.
- **Ledger / governor:** the ledger counts every Buffer HTTP request. The governor widens sync intervals above 70% of any window and pauses scheduled syncs above 90%.

## Commands

_Fill in when ADR-0002 (stack) is accepted in phase 0: install, dev server (HTTPS localhost), unit tests, contract tests, e2e (real API, costs requests), accuracy harness, deploy._
