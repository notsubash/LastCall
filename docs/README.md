# Lastcall docs

| Doc | Purpose |
|---|---|
| [../plans/LASTCALL-REQUIREMENTS.md](../plans/LASTCALL-REQUIREMENTS.md) | **The spec** (source of truth) |
| [roadmap.md](roadmap.md) | Calendar, gates, critical path, parallel tracks, cut list, request budget |
| [phases/](phases/) | Phase specs 0–6: scope by FR ID, work items, acceptance criteria `P<n>-<nn>`, exit gates |
| [traceability.md](traceability.md) | Every FR, TS, invariant and NFR → phase → acceptance criterion |
| [architecture.md](architecture.md) | Modules, data model, key flows (independent of the stack) |
| [decisions/](decisions/) | ADRs 0001–0005 |
| [reference/buffer-api.md](reference/buffer-api.md) | Verified Buffer API facts, measured behaviour, GraphQL templates |
| [open-questions.md](open-questions.md) | Questions for Buffer, pending decisions, cheap experiments |
| [tooling.md](tooling.md) | Claude Code skills, agents and plugins, and when to use them |
| [implementation/](implementation/) | Task-level TDD plans, one per phase (written at phase start) |
| [gates/](gates/) | Gate reports from the `phase-gate-auditor` agent |

## Phases

| # | Phase | Dates | Gate |
|---|---|---|---|
| 0 | [Prove the risky bits](phases/phase-0-prove.md) | Oct 28–29 | G0 |
| 1 | [See the queue](phases/phase-1-see-the-queue.md) | Oct 30 – Nov 1 | G1 |
| 2 | [Know the truth](phases/phase-2-know-the-truth.md) | Nov 1–4 | G2 |
| 3 | [Act safely](phases/phase-3-act-safely.md) | Nov 4–6 | G3 |
| 4 | [Judge-ready](phases/phase-4-judge-ready.md) | Nov 6–7 | G4 (MVP) |
| 5 | [Final](phases/phase-5-final.md) | Nov 8–10 | G5a, G5 |
| 6 | [Freeze and ship](phases/phase-6-freeze-and-ship.md) | Nov 11–13 | G6 (submit) |
