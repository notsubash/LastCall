---
name: start-phase
description: Use when beginning work on a Lastcall phase (0–6), or when the user says "start phase N", "next phase" or "plan phase N". It checks entry criteria, closes the open questions the phase depends on, and turns the phase spec into a task-level TDD implementation plan.
---

# Start a Lastcall phase

The phase spec says **what** done means. This skill produces the plan that says **how**, task by task.

## Steps

1. **Read, in full:** `CLAUDE.md`, `docs/phases/phase-<N>-*.md`, the spec sections the phase header cites (in `plans/LASTCALL-REQUIREMENTS.md`), `docs/open-questions.md`, and any ADR the phase links.
2. **Check the previous gate.** Phase N−1's mandatory criteria must be PASS: an auditor report for G2, G4, G5, G6; dated self-check notes in the phase file for G0, G1, G3. If unsure, run the `phase-gate-auditor` agent on phase N−1 first. If it failed, stop and tell the user which criteria are open. Don't start.
3. **Check entry criteria** listed in the phase spec. List any unmet ones to the user.
4. **Find blocking decisions.** List every `D#`, `Q#` or `E#` in open-questions.md whose deadline is this phase, or that a work item depends on. Ask the user to decide open `D#` items (offer the recommendation). Don't silently assume.
5. **Check the stack.** If ADR-0002 isn't `Accepted`, the only phase that may start is 0.
6. **Write the implementation plan** with `superpowers:writing-plans` (if it isn't installed, follow the shape of `docs/implementation/2026-10-28-phase-0-oauth-skeleton.md`: global constraints, then tasks with test first and a done check):
   - The spec is the phase file plus the spec sections it cites. Put both paths in the plan header's **Spec** line.
   - Save to `docs/implementation/<YYYY-MM-DD>-phase-<N>-<slug>.md` (this overrides the skill's default location).
   - **Global Constraints** must copy the `CLAUDE.md` non-negotiables that apply to this phase, verbatim.
   - Each task names the `P<N>-<nn>` criteria it satisfies. Every mandatory criterion must be covered by at least one task.
   - Real-API tasks state their Buffer request cost and require the user's go-ahead.
   - The plan's last task is **Phase close**: the bloat review and code review from `CLAUDE.md` → "Ending a phase", then the gate.
7. **Branch:** always create `phase-<N>-<slug>` (for example `phase-1-tracer`) from an up-to-date `main` (the previous phase merged), with `git switch -c`. The user has given standing approval for this. Never do phase work on `main`.
8. **Update** the `Current phase:` line in `CLAUDE.md`, and add the plan's "Decisions taken at phase start" to `docs/decision-log.md` under a new phase section.
   At phase close, the same section gets the implementation rulings, the review fixes that changed behaviour, and the deferred items.
9. **Hand off** with the execution choice from writing-plans (subagent-driven or native).

## Red flags
- Starting code before the plan exists → stop.
- A task with no `P<N>-<nn>` reference → it's either out of scope or a criterion is missing. Ask.
- A plan step that sends real Buffer requests in an automated test → wrong. Use recorded fixtures.
- A plan that breaks the tracer chain (sync → check → verdict → hold → restore) for more than one task → reorder it so the chain keeps working.
