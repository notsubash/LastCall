# ADR-0001: Hold = Buffer draft, with text resent

**Status:** Accepted, 2026-10-28 · **Spec:** §6 FR-F2, FR-F3; §9.2; §14 runs 1–5; L1, L21, L22

## Context
Lastcall has to take a scheduled post out of the publishing queue and later put it back exactly as it was. The candidate mechanisms were a draft (`saveToDraft`), parking the post far in the future, or delete-and-recreate.

## Decision
- **Hold:** one `editPost` with `{id, text: <read immediately before>, saveToDraft: true, tagIds: before ∪ {held tag}}`.
- **Restore:** one `editPost` with `{id, text: <read immediately before>, saveToDraft: false, mode: customScheduled, dueAt, tagIds: before}`.
- Never send `assets` or `metadata`.
- The edit input is built by one pure function, `holdEdit(post, mechanism)` / `restoreEdit(post, hold, dueAt)`. That function is the "one interface" FR-F2 asks for. **Parking** (`mode: customScheduled, dueAt: +1 year`) is the tested fallback, kept as a `mechanism: 'park'` branch in that function, not as a second adapter class. Don't build a pluggable mechanism layer unless draft holds actually break. Delete-and-recreate is a last resort only (FR-F8), because of the duplicate-detection bug.

## Evidence
- Run 1: every edit without `text` fails with `InvalidInputError: Post must have either text or media`, even though the reference says omitted fields are kept.
- Run 2: with text resent, draft hold → `draft`; restore → `scheduled` at the exact original time, `shareMode: customScheduled`; tags in the same edit work; two aliased edits in one HTTP request both apply.
- Run 5: an image post keeps its image, source and alt text through a text-only hold and restore. Resending assets rebuilt from a read also works.

## Consequences
- Every write needs a fresh read in the same job (L21: about a 1-second window in which a user's edit could be overwritten). Compare with the cached text hash. If it changed since the verdict, re-verify before acting.
- Still to confirm in phase 0 (W0.5): `metadata` survival (link cards, threads), queue-slot posts (`shareMode` after restore), and the same behaviour with an OAuth app token (W0.7).
- Approval-required channels: `needsApproval` conflicts with `saveToDraft: false`. Restore may fail there; detect it and notify (open question Q12).
