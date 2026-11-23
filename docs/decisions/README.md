# Architecture decision records

An ADR records one decision that refines or changes the spec ([plans/LASTCALL-REQUIREMENTS.md](../../plans/LASTCALL-REQUIREMENTS.md)). Once `Accepted`, it's binding. To reverse one, write a new ADR that supersedes it. Write one only when a decision is hard to reverse, surprising without context, and the result of a real trade-off.

| # | Title | Status |
|---|---|---|
| [0001](0001-hold-is-draft.md) | Hold = Buffer draft, with text resent | Accepted (Oct 28) |
| [0002](0002-stack-and-hosting.md) | Stack and hosting: Node 22 + Hono JSX/htmx/SSE + SQLite on one Hetzner server (Docker Compose) | Accepted (Oct 28) |
| [0003](0003-token-ownership.md) | One token owner per grant, lease and versioned writes | Accepted (design) |
| [0004](0004-deterministic-tiered-verdicts.md) | Deterministic, tiered verdicts (amended: marketplaces → Can't check) | Accepted |
| [0005](0005-buffer-access-discipline.md) | Buffer access discipline: one transport, ledger, WAL, aliases | Accepted |
| [0006](0006-restore-strength-matches-hold.md) | Restore evidence must be as strong as the evidence that caused the hold | Accepted (Oct 28) |
| [0007](0007-sync-cadence.md) | Scheduled sync every 3 hours, not hourly | Accepted (Oct 30) |
| [0008](0008-freeze-covers-the-sync-window.md) | Freeze covers the 30-day sync window, holds edited posts and syncs first | Accepted (Nov 7) |
| [0012](0012-chat-alerts.md) | Chat alerts: one Discord or Slack webhook per user, tested, sealed, no pings | Accepted (Nov 8) |
| [0013](0013-retention-and-usage-counts.md) | Retention, deletion of shared check results, first-party usage counts | Accepted (Nov 24) |

Template: Context → Decision → Consequences → Evidence. Keep each under a page.
