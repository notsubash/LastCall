# Architecture decision records

An ADR records one decision that refines or changes the spec ([plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md)). Once `Accepted`, it's binding. To reverse one, write a new ADR that supersedes it.

| # | Title | Status |
|---|---|---|
| [0001](0001-hold-is-draft.md) | Hold = Buffer draft, with text resent | Accepted (Oct 28) |
| [0002](0002-stack-and-hosting.md) | Stack and hosting | **Proposed**, decide Oct 29 noon after the host probe |
| [0003](0003-token-ownership.md) | One token owner per grant, lease and versioned writes | Accepted (design) |
| [0004](0004-deterministic-tiered-verdicts.md) | Deterministic, tiered verdicts | Accepted |
| [0005](0005-buffer-access-discipline.md) | Buffer access discipline: one transport, ledger, WAL, aliases | Accepted |

Template: Context → Decision → Consequences → Evidence. Keep each under a page.
