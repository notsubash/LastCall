# Phase 5 Implementation Plan: Final

**Goal:** coverage beyond shops (jobs, WooCommerce), one-click Freeze, per-rule settings, a coverage report, media reachability, a daily digest, an operator page, and a design pass worthy of the Delight award.

**Architecture:** the chain keeps its shape: `sync → check → verdict → action`.
1. **New checkers are parsers plus an adapter.** `core/parse/jobs.ts` and `core/parse/woo.ts` are pure; `checkers/gather.ts` fetches through the polite fetcher. Evidence only.
2. **Freeze reuses the hold engine.** A freeze batch enters `holdChunk` with the reason `frozen`, so the re-read, WAL, tag and retry paths are the ones already tested. Unfreeze is `restore()` in `dueAt` order.
3. **The rest reads what's already stored.** Coverage reads the timeline rows, the operator page reads the ledger, and the digest reads the outbox.

**Tech Stack:** Node 22, TypeScript (strict, ESM), Hono + JSX, better-sqlite3, Vitest, tsx. **No new dependencies.**

**Spec:** [docs/phases/phase-5-final.md](../phases/phase-5-final.md) · [plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md) §5 Final, §6 C4, F5, F6, G3, H4, §7 job and Woo rows, §11 accessibility and operability · [link coverage](../research/link-coverage/) · [buffer-api.md](../reference/buffer-api.md)

**Branch:** `phase-5-final`. **Gates:** G5a stretch (Nov 9), G5 code freeze (Nov 11), audited by `phase-gate-auditor`. Mandatory: P5-03, P5-04, P5-05, P5-08, P5-09, P5-10, P5-11.

**File map note:** this plan has no file map. Task 11 added `src/web/style.ts`, `src/web/live.ts`, `src/web/fonts/`, `DESIGN.md`, `docs/design/`, and the audit tools in `docs/design/tools/`.

## Global Constraints

Verbatim from the `CLAUDE.md` non-negotiables that apply to this phase:

1. **Never publish.** Never send `shareNow` or `shareNext`. Never restore to a past time or within 10 minutes of now.
2. **Never act on Can't check.** Only a verdict of Stale on the latest check can trigger a hold.
3. **Never change content.** A Buffer edit changes only draft state, `dueAt` and tags. Every `editPost` resends the `text` read from `post(input: {id})` immediately before, in the same job. Never send `assets` or `metadata`.
4. **Respect the user.** Re-read before restoring. If the user changed the post in Buffer, release it and log "changed by you in Buffer" (FR-F7).
5. **Log before writing.** Every Buffer write is logged before it's sent and reconciled after. Treat any `__typename` other than `PostActionSuccess` as a failure, and never trust the post fields of a failed edit.
7. **Secrets.** Never commit the client secret, tokens, third-party API keys or `.env`. Tokens are AES-GCM encrypted at rest and never logged. Submissions contain the client ID only.
8. **Rate budget.** The limit is per app client and shared by every user and judge. Every Buffer HTTP request goes through the gateway (ledger and governor). Batch with aliases (max 30 per document). Target 12 or fewer requests per user per day, and 10 or fewer for the whole judge path.
9. **Polite fetching.** Identify Lastcall in the User-Agent with a contact URL. At most 1 request per domain per 5 seconds, 10-second timeout, 2 MB cap, obey `Retry-After`. Never log in, solve challenges or evade blocks. Blocked means Can't check, never Stale.
10. **Deterministic verdicts.** Verdicts follow spec §8 rules exactly, in order. No AI, no scoring. Checkers return evidence, and only the verdict engine decides.

What these rules mean in phase 5:
- **(2):** Freeze is the one hold that isn't caused by a verdict: the user asks for it by hand (FR-F6), and it never runs on a verdict or a timer. Automatic holds still need Stale. A frozen hold never restores on its own.
- **(8):** a freeze of N posts costs `2 × ceil(N / 30)` requests, plus 1 per organization for the sync it runs first, plus 1 the first time the `held: frozen` tag is created. A freeze of 35 in one organization is 5 or 6. Media checks and the digest cost 0.
- **(9):** ATS and Woo requests go through the polite fetcher, so the 2 MB cap applies to them too. A board over the cap answers `oversized`, which is `none`, and the page chain reads the link instead.
- **Real API:** only the P5-03 run, with the user's go-ahead and its stated cost.

## Decisions taken at phase start (2026-11-05)

| Topic | Decision |
|---|---|
| Entry criteria | **G4 isn't passed yet.** Its automated halves pass; its live checks (backlog §1) are the user's, planned for 2026-11-06. The user chose to start phase 5 development now. **Nothing from this branch deploys until G4 passes**, so the checks and rehearsal 1 run on the phase 4 build |
| Commits | The user approved one local commit per task on this branch (2026-11-05). No push, no deploy |
| Design audience | Real user first; the judge path stays fast (user, 2026-11-05). See `PRODUCT.md` |
| Brand | The logo mark stays; colours and typography are open (user, 2026-11-05) |
| Mobbin | The MCP refuses every search without a paid plan. On 2026-11-07 the user asked for the design work anyway, so it ran on impeccable without Mobbin references (decision log 5.31) |
| ATS "absent from the list" | **Refines W5.3 and W5.4.** Lever and Ashby support unlisted jobs that stay reachable by link, so "absent → closed" alone could be a false Stale. When the job isn't on the list, the adapter fetches the job's own page: only if that page is gone or moved does it read as `job closed`, and that stays a tier-3 sighting for rule 6 to confirm. Otherwise the page chain reads it |
| `?gh_jid=` on a company's own domain | Stays on the page chain: the URL doesn't name the board token. Only `boards.greenhouse.io` and `job-boards.greenhouse.io` URLs use the API |
| Boards over the 2 MB cap | Accepted. Notion's Ashby board is 2.7 MB. The cap stays (non-negotiable 9), and the page chain reads those links |
| Woo signals | `is_in_stock: false` → unavailable, checked against a real out-of-stock page. In stock but not purchasable → `none`, because it can mean a catalogue-only item. The parent row is the one that isn't `type: variation` |
| Freeze progress | An in-memory run per user, shown through the timeline's meta refresh, with Cancel between batches. No new table: one container, and a restart only stops the run, leaving finished holds for Unfreeze |
| Freeze emails | None. Manual holds send no email, and a freeze of 35 must not send 35 |

## Tasks

Each task: failing test first, implement, `npm test` and `npm run typecheck` pass, one commit.

- [x] **Task 1: Greenhouse, Lever and Ashby checkers (P5-01).** W5.3, W5.4. Parser, routing, adapter, fixtures from real responses, and the unlisted-job confirmation.
- [x] **Task 2: WooCommerce Store API checker (P5-02).** W5.5. Parser, routing, adapter, real fixtures. Only 4 public stores, and no local run, so P5-02 stays open (decision log 5.22).
- [x] **Task 3: Rule settings copy (P5-04).** W5.2. One sentence per toggle; check the existing behaviour against each part of the criterion.
- [x] **Task 4: Freeze and unfreeze (P5-03).** W5.1. Engine, run tracking, routes, timeline controls. Integration test with 35 posts. The real run waits for the user's go-ahead.
- [x] **Task 5: Coverage report (P5-05).** W5.6. Per-host table, linked from the first-scan summary.
- [x] **Task 6: Operator page (P5-08).** W5.9. Five panels, operator-only. Includes backlog 3.1 (unknown writes).
- [x] **Task 7: Daily digest (P5-07).** W5.8. Setting, 08:00 in the user's zone, reconnect stays immediate.
- [x] **Task 8: Media reachability (P5-06).** W5.7. Pure checks, sync reads asset URLs, notify-only.
- [x] **Task 9: Backlog cleanups.** Backlog 3.2–3.7, each only if it's small and safe.
- [x] **Task 10: Harness run (P5-01).** 0 Buffer requests. Stale precision must stay 100% with the new checkers. Done 2026-11-05: 147 URLs, 100% precision, 94.9% recall, with the corpus rebuilt the same day. The harness checks each URL once, so closed jobs show Checking until rule 6's second sighting, which lowers recall and never precision.
- [x] **Task 11: Design pass (P5-09, P5-10, P5-11).** W5.10, W5.11. Done 2026-11-07, except P5-10's screen reader spot check, which needs a person. Evidence: [docs/design/](../design/README.md).
- [ ] **Task 12: Phase close.** Bloat review, `npx knip`, debug code, `code-review` skill, `safety-reviewer` and squash are done. The G5 audit **failed** on 2026-11-07, so this stays open until the live checks and a re-audit: see [G5](../gates/G5.md).

## Cut order

If time runs out, cut in the [roadmap](../roadmap.md#cut-list-if-behind-cut-in-this-order) order: digest, media, Woo, Lever and Ashby, coverage to one sentence, operator page to JSON, Freeze last.
