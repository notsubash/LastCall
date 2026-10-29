# Lastcall

Lastcall watches the links in a user's scheduled Buffer posts. When what a post points at stops being true (sold out, job closed, event cancelled, page gone, video removed), it notifies the user or holds the post as a Buffer draft, then puts it back at its original time when the link is fresh again.

**One promise:** *Everything in your queue is still true when it publishes.*

Built for the Buffer Commit contest. **Hard deadline: 2026-11-13, 11:59pm PT. Submit by midday PT.** Submissions can't be edited. The app must stay public and usable through judging (into December 2026). It's a contest build: prefer the cheapest, simplest option that meets the spec.

## Where things are (read in this order)

| File | What it is | Authority |
|---|---|---|
| [plans/LASTCALL-REQUIREMENTS.md](plans/LASTCALL-REQUIREMENTS.md) | The spec: contest rules, FR IDs, verdict rules (§8), API facts (§9), token safety (§10), invariants (§11), risks (§12) | **Source of truth.** If anything below conflicts with it, stop and ask |
| [GLOSSARY.md](GLOSSARY.md) | Domain terms (Post, Link, Evidence, Verdict, Hold, Restore, Release, Grant, …) | Use these words exactly in code, docs and UI copy |
| [docs/decisions/](docs/decisions/) | ADRs: decisions that refine the spec | Binding once `Accepted` |
| [docs/roadmap.md](docs/roadmap.md) | Strategy (tracer bullet), calendar, lean gates, critical path, cut list | |
| [docs/phases/](docs/phases/) | One spec per phase: scope by FR ID, acceptance criteria (`P<n>-<nn>`), exit gate | What "done" means for a phase |
| [docs/implementation/](docs/implementation/) | Task-level TDD plans, one per phase, written at phase start | What to do next |
| [docs/architecture.md](docs/architecture.md) | Process shape, source layout, deep modules, data model, hold lifecycle, concurrency, flows | |
| [docs/research/link-coverage.md](docs/research/link-coverage.md) | Which platforms Lastcall can check, with which legitimate signal, at which tier and phase | Read before adding or routing a checker |
| [docs/reference/buffer-api.md](docs/reference/buffer-api.md) | Verified Buffer API facts and GraphQL templates | Read before touching any Buffer call |
| [docs/open-questions.md](docs/open-questions.md) | Questions for Buffer, decisions, cheap experiments | Check before assuming |
| [docs/traceability.md](docs/traceability.md) | Every FR / TS / invariant → phase → acceptance criterion | Updated at G4 and G6 |
| [plans/lastcall-hold-test.mjs](plans/lastcall-hold-test.mjs), [plans/probe/](plans/probe/) | Day-1 research scripts and raw results. Reference only; not product code | |

**Current phase: 0 (Prove the risky bits), on branch `phase-0-prove`.** Stack locked ([ADR-0002](docs/decisions/0002-stack-and-hosting.md)). Plan: [phase 0 plan](docs/implementation/2026-10-29-phase-0-prove.md). Update this line when a phase gate passes.

## Non-negotiables

These come from spec §10 and §11. Each one has a test. Never weaken one to make something else pass.

1. **Never publish.** Never send `shareNow` or `shareNext`. Never restore to a past time or within 10 minutes of now.
2. **Never act on Can't check.** Only a verdict of Stale on the latest check can trigger a hold.
3. **Never change content.** A Buffer edit changes only draft state, `dueAt` and tags. Every `editPost` resends the `text` read from `post(input: {id})` immediately before, in the same job. Never send `assets` or `metadata`.
4. **Respect the user.** Re-read before restoring. If the user changed the post in Buffer, release it and log "changed by you in Buffer" (FR-F7).
5. **Log before writing.** Every Buffer write is logged before it's sent and reconciled after. Treat any `__typename` other than `PostActionSuccess` as a failure, and never trust the post fields of a failed edit.
6. **One token owner per grant.** Only the token owner calls `https://auth.buffer.com/token`. Refresh tokens are single-use, and reusing one revokes the whole grant. Persist the new pair (with a version check) before handing it to anyone. Never retry a refresh with the old token. `invalid_grant` is final.
7. **Secrets.** Never commit the client secret, tokens, third-party API keys or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the gateway (ledger and governor). Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.
9. **Polite fetching.** Identify Lastcall in the User-Agent with a contact URL. At most 1 request per domain per 5 seconds, 10-second timeout, 2 MB cap, obey `Retry-After`. Never log in, solve challenges or evade blocks. Blocked means Can't check, never Stale.
10. **Deterministic verdicts.** Verdicts follow spec §8 rules exactly, in order. No AI, no scoring. Checkers return evidence, and only the verdict engine decides.

## Working rules

- **Build order is a tracer bullet:** phase 1 drives one real post through sync → check → verdict → hold → restore before phases 2–3 widen each stage. Keep the chain working end to end after every task.
- **Starting a phase:** use the `start-phase` skill. It reads the phase spec, checks entry criteria, writes the TDD implementation plan and **always creates the phase branch** `phase-<N>-<slug>` from an up-to-date `main`. No phase work happens on `main`.
- **Lean code:** write only what a `P<N>-<nn>` criterion needs. No file, column, config key, dependency or abstraction "for later": the phase that needs it adds it.
- **Ending a phase (before the gate):** a bloat review, then a code review.
  - `git diff --stat main...HEAD`: every added file maps to the plan's file map.
  - `npx knip` (a one-off run, not a dependency): remove unused files, exports and dependencies.
  - Remove debug and capture code.
  - Run the `code-review` skill on the branch.
  - Fix or explicitly accept each finding.
  - Then the gate, then merge to `main`.
- **TDD always** (`superpowers:test-driven-development`, or `mattpocock-skills:tdd`). The verdict engine, URL normalisation, slot calculation, edit building and budget governor are pure functions with table-driven tests.
- **Buffer API code:** use the `buffer-api` skill. **Checkers:** use the `new-checker` skill.
- **Before merging anything** that touches Buffer writes, tokens, verdicts or fetching, run the `safety-reviewer` agent on the diff.
- **Gates are lean:** run the `phase-gate-auditor` agent at G2, G4, G5 and G6. G0, G1 and G3 are self-checked against their mandatory criteria in the phase file.
- **Real Buffer API calls cost shared budget.** Automated tests use recorded responses and a mock token server with real rotation semantics. Run scripts against the real API only with the user's go-ahead. Say how many requests they'll cost, and report the actual count afterwards.
- **Test channels only.** Real-API tests use the throwaway Bluesky or Mastodon channels, with posts dated 6 or more months ahead and deleted after each run.
- **Scope:** spec §5. Stretch work only after every MVP and Final acceptance test passes by the Nov 9 gate. When behind, cut in the order given in [docs/roadmap.md](docs/roadmap.md).
- **Spec changes:** if implementation reveals that the spec is wrong, update the spec section and add an ADR. Don't silently diverge.
- **Branding:** never put "Buffer" in the app name, logo or look. "Built on the Buffer API" is fine.
- **Repo is private.** No build-in-public work.
- **Commits:** conventional commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), small and frequent. Branch per phase (`phase-1-tracer`, …). Commit only when asked.

## Commands

_No code yet. Phase 0 task T14 fills this in from `package.json`. Cache only what `package.json` can't tell you: which scripts hit the real Buffer API (they ask first and print their request count) and how to run them._
