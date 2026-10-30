# Lastcall docs

To run, test or develop the app, start with the [root README](../README.md): setup, commands and the real-API scripts.

| Doc | Purpose |
|---|---|
| [../plans/LASTCALL-REQUIREMENTS.md](../plans/LASTCALL-REQUIREMENTS.md) | **The spec** (source of truth) |
| [../GLOSSARY.md](../GLOSSARY.md) | Domain terms |
| [roadmap.md](roadmap.md) | Strategy (tracer bullet), decisions locked, calendar, lean gates, critical path, cut list, request budget |
| [phases/](phases/) | Phase specs 0–6: scope by FR ID, work items, acceptance criteria `P<n>-<nn>`, exit gates |
| [implementation/](implementation/) | Task-level TDD plans, one per phase (written at phase start) |
| [architecture.md](architecture.md) | Process shape, source layout, deep modules, data model, hold lifecycle, concurrency, flows |
| [decisions/](decisions/) | ADRs 0001–0006 |
| [research/link-coverage.md](research/link-coverage.md) | Which platforms can be checked, how, at which tier and phase (per-area evidence in [research/link-coverage/](research/link-coverage/)) |
| [reference/buffer-api.md](reference/buffer-api.md) | Verified Buffer API facts, measured behaviour, GraphQL templates |
| [open-questions.md](open-questions.md) | Questions for Buffer, decisions, cheap experiments |
| [traceability.md](traceability.md) | Every FR, TS, invariant and NFR → phase → acceptance criterion |
| [tooling.md](tooling.md) | Claude Code skills, agents and plugins, and when to use them |
| [gates/](gates/) | Gate reports (audited gates) and self-check notes |

## Phases

| # | Phase | Dates | Gate |
|---|---|---|---|
| 0 | [Prove the risky bits](phases/phase-0-prove.md) | Oct 28–29 | G0 (self-check) |
| 1 | [One post, end to end](phases/phase-1-one-post.md) | Oct 30 – Nov 2 | G1 (self-check) |
| 2 | [Know the truth](phases/phase-2-know-the-truth.md) | Nov 3–5 | G2 (audited) |
| 3 | [Act safely at scale](phases/phase-3-act-safely.md) | Nov 5–6 | G3 (self-check) |
| 4 | [Judge-ready](phases/phase-4-judge-ready.md) | Nov 7 (+ Nov 8 buffer) | G4 MVP (audited) |
| 5 | [Final](phases/phase-5-final.md) | Nov 8–10 | G5a, G5 code freeze (audited) |
| 6 | [Code freeze and ship](phases/phase-6-freeze-and-ship.md) | Nov 11–13 | G6 submit (audited) |
