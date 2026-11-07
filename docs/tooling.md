# Claude Code tooling for Lastcall

What's set up in this repo, what to enable later, and when to use each piece.

## Project configuration (`.claude/`)

| Item | Type | Use it when |
|---|---|---|
| `start-phase` | Skill | Beginning a phase: checks the gate and entry criteria, then writes the TDD plan |
| `buffer-api` | Skill | Writing or reviewing any Buffer GraphQL or OAuth code |
| `new-checker` | Skill | Adding or debugging a link checker, or a harness corpus entry |
| `safety-reviewer` | Agent | Before merging anything touching Buffer writes, tokens, verdicts, fetching or deletion |
| `phase-gate-auditor` | Agent | At the audited gates G2, G4, G5, G6 (writes `docs/gates/G<N>.md`) |
| `settings.json` | Permissions | Blocks reading `.env` and keys. Asks before real-Buffer-API scripts, `curl` to Buffer, and `git push` |

## Plugins

| Plugin | Status | Why |
|---|---|---|
| `superpowers` | Enabled | brainstorming, writing-plans, TDD, subagent-driven development, verification-before-completion, systematic debugging |
| `feature-dev` | Enabled | code-explorer, code-architect and code-reviewer agents |
| `skill-creator` | Enabled | Refining the project skills above |
| `context7` | **Enabled now** | Up-to-date library docs (Hono, Vitest, SQLite drivers, the email SDK) without guessing APIs. Remote MCP; nothing to install |
| `security-guidance` | **Enabled now** | Pattern warnings on edits plus diff review. Token handling and OAuth are the riskiest code here. If its Stop-hook review slows you down, disable it in `.claude/settings.local.json` |
| `typescript-lsp` | Enable at phase 0 T1 (ADR-0002 accepted) | Type-aware navigation and diagnostics. Needs `typescript-language-server` installed globally |
| `ssh` + Docker Compose (no plugin) | Phase 0 T10 | `bash scripts/deploy.sh root@<ip>` deploys; `ssh root@<ip>` for logs, the DB check and the host probe |
| `resend` | Enable in phase 3 (D6 decided: Resend) | Email API, deliverability guidance |
| `mattpocock-skills` | Enabled | grilling, domain-modeling (GLOSSARY.md), codebase-design (deep modules), research, tdd, writing-for-agents |
| `playwright` | Enable in phase 4 | Driving the judge path end to end, screenshots at 360px, accessibility checks. Runs through `npx` |
| `pr-review-toolkit`, `commit-commands` | Optional | Useful once the repo is on GitHub with PRs |

## Design tools (phase 5)

- `impeccable`: the design pass (critique, audit, polish, states, accessibility). Installed in the project at `.agents/skills/impeccable/`, so it doesn't appear in the skill list: read its `SKILL.md`. `PRODUCT.md` holds its product context.
- `mobbin` plugin: real-app references through `search_screens`, `search_flows` and `search_sections`. The MCP needs a paid Mobbin plan, so the phase 5 design pass ran without it.

## Skills already available at user level, and when they matter

- `dataviz`: charts on the operator page (phase 5).
- `writing-agent-tests`: when writing tests for the verdict engine, token owner and hold engine. These must catch real bugs, not mirror the implementation.
- `code-review` / `security-review`: before G4 and G5 on the whole branch.
- `superpowers:verification-before-completion`: before claiming any criterion passes.

## Workflow, start to finish

```
start-phase N ─► branch phase-N-<slug> ─► (writing-plans) docs/implementation/<date>-phase-N.md
  ─► execute: subagent-driven-development, or executing-plans (TDD per task)
  ─► buffer-api / new-checker skills while coding
  ─► safety-reviewer on risky diffs
  ─► phase close: bloat review (diff --stat vs file map, npx knip) ─► code-review skill on the branch
  ─► G0/G1/G3: self-check notes in the phase file · G2/G4/G5/G6: phase-gate-auditor ─► docs/gates/G<N>.md
  ─► update CLAUDE.md "Current phase"
```

## MCP servers

None configured in the project (`.mcp.json`), on purpose: everything needed comes from plugins. Gmail, Google Calendar and Drive connectors exist on the account but aren't authorized. They could help later with checking email rendering, or scheduling office hours, but aren't required.
