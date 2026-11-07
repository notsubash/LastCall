# Phase 5: Final

**Dates:** Nov 8–10 · **Gates:** G5a stretch gate (Nov 9), G5 code freeze (Nov 11) · **Spec:** §5 Final, §6 C4, F6, G3, H4; §7 job and Woo rows; §11 accessibility and operability; Delight award
**Outcome:** coverage beyond shops (jobs, WooCommerce), one-click Freeze, per-rule settings, a coverage report, an operator page, and a design pass worthy of the Delight award.

## Entry criteria
- G4 (MVP) passed. If it hasn't, this phase is MVP completion and the cut list applies (see [roadmap](../roadmap.md#cut-list-if-behind-cut-in-this-order)).
- Implementation plan written.

## Requirements in scope
FR-C4, FR-F6, FR-G3, FR-H4, FR-F5 (settings UI), §7 Greenhouse, Lever, Ashby and WooCommerce checkers, WCAG 2.2 AA, operator page, design pass. Stretch (FR-G4, failed-post alerts, draft reminders, price change) only after G5a.

## Work, in cut-list order (last = cut first)

### W5.1 Freeze and unfreeze (FR-F6). Cut last
- "Freeze organization" syncs, then holds every post the organization has scheduled in the 30-day sync window, edited or not, with the tag `held: frozen`, in batches of 30 (each batch with its re-read). See ADR-0008. It shows progress, and lets the user cancel between batches.
- "Unfreeze" restores in `dueAt` order. It skips posts changed by hand (FR-F7). Past times go to the next free slots, assigned so that no two restored posts share a slot (each assignment adds to `occupied`).
- A post already held for another reason keeps that hold. Unfreeze doesn't restore it, and it doesn't restore on its own while the organization is frozen.

### W5.2 Per-rule settings (FR-F5 UI)
Toggles for `sold out`, `job closed`, `event cancelled`, `page gone`, `video removed` → Notify or Hold automatically. All off by default. Each toggle explains what it does in one sentence. The auto-hold toggles are disabled, with an explanation, while the harness gate is failing (P3-13).

### W5.3 Greenhouse checker (tier 1)
`boards.greenhouse.io/<token>/jobs/<id>`, `job-boards.greenhouse.io/…` and `?gh_jid=` → fetch `boards-api.greenhouse.io/v1/boards/<token>/jobs` (cached per board, ≥ 5 minutes). ID present → available. Absent → fetch the job's own page: gone or moved → a tier-3 sighting with the reason `job closed`, which rule 6 confirms, otherwise `none`, because an unlisted job stays reachable by link. API error → `none`.

### W5.4 Lever and Ashby checkers (tier 1)
Same pattern. Lever: `api.lever.co/v0/postings/<company>?mode=json`. Ashby: `api.ashbyhq.com/posting-api/job-board/<org>`.

### W5.5 WooCommerce Store API checker (tier 1)
Detect WordPress product URLs (`/product/<slug>/`). Then fetch `/wp-json/wc/store/v1/products?slug=<slug>`. Use `is_in_stock` and `is_purchasable`. Empty array or 404 → `none` (fall through to tier 2).
Test against a local WordPress + WooCommerce (Docker or LocalWP) exposed through a temporary tunnel, and against ≥ 5 real public Woo stores.

### W5.6 Coverage report (FR-H4)
Per host: number of links, which checker tier reads it, and the Can't check share, with a plain-language explanation ("Etsy blocks automated checks, so we can't read these 3 links"). Linked from the first-scan summary.

### W5.7 Media reachability (FR-C4)
For each asset URL:
- It must answer 200 without auth or redirect, with an `image/*` or `video/*` type (Buffer's media rules, §14 run 4).
- Signed-URL expiry (`X-Amz-Expires` + `X-Amz-Date`, `Expires=`, Azure `se=`) is compared with `dueAt`.
- The result is notify-only, never hold.

### W5.8 Daily digest (FR-G3)
A setting: per-change emails, or one digest at 08:00 in the user's chosen timezone. Holds and restores are still listed. The reconnect email is always sent immediately.

### W5.9 Operator page (spec §11 Operability)
Operator-only (an allowlisted Buffer account or a separate secret). Shows:
- Requests per window against the limits (15 minutes, 24 hours, 30 days), from the ledger and the latest `RateLimit` header.
- Refresh count per grant per day, with the TS-9 alert.
- Checker success rates by host.
- The error list.
- Per-user request use (to spot runaway accounts).

Use the `dataviz` skill for any charts.

### W5.10 Design pass (Delight award)
- Run the `impeccable` skill: critique, audit and polish on the timeline, evidence drawer, settings, first scan, sample-post path, demo shop and emails.
- Decide on one memorable product moment (for example, the post visibly "stepping out of the queue" when held, and back in when restored), and keep everything else calm.
- Every screen has designed empty, loading and error states.
- The app must not look like Buffer (brand rule).

### W5.11 Accessibility (WCAG 2.2 AA)
- Automated accessibility checks show zero serious or critical violations on every page.
- Keyboard-only walkthrough with visible focus. Screen reader spot check (NVDA or Narrator).
- Status is shown in text plus colour. Targets are ≥ 24×24 px. Reduced-motion is respected.

## Acceptance criteria

| ID | Criterion | Verified by | Mandatory for G5 |
|---|---|---|---|
| P5-01 | Greenhouse, Lever and Ashby contract tests (open, closed, API error) pass. The harness includes job URLs and still shows **100% Stale precision** | Contract tests plus harness report | |
| P5-02 | Woo checker contract tests pass; a local Woo out-of-stock product → Stale; 5 public Woo stores checked | Tests plus a manual run | |
| P5-03 | Freeze of 35 posts → 2 batches (30 + 5), all held with `held: frozen`. Unfreeze restores in order. A post changed by hand is skipped. Past-time posts get distinct free slots | Integration test plus a real run on the throwaway channel (§13.5) | ✅ |
| P5-04 | Rule settings: defaults off; persisted; respected by the action engine; disabled while the gate is failing | Unit plus UI tests | ✅ |
| P5-05 | The coverage report lists every host with its tier and Can't check share, and matches the harness data on your own account | Manual check | ✅ |
| P5-06 | Media reachability flags a redirecting image, a 403 image, and a signed URL that expires before `dueAt`; never holds | Unit tests | |
| P5-07 | Digest mode sends one email per day with all events; reconnect is still immediate | Unit tests with a fake clock | |
| P5-08 | The operator page shows the 4 required panels plus per-user use, and is inaccessible to other users | Integration test plus a manual check | ✅ |
| P5-09 | Design pass done: an `impeccable` audit with no high-severity findings left open; every screen has empty, loading and error states | Audit notes in `docs/design/` | ✅ |
| P5-10 | WCAG 2.2 AA: zero serious or critical automated violations; keyboard walkthrough; screen reader spot check; emails pass | Audit notes | ✅ |
| P5-11 | Phone width (360px) verified on every page | Screenshots in `docs/design/` | ✅ |

## Stretch (only after G5a, Nov 9, with every MVP and Final criterion passing)
Failed-post alerts (`status: [error]` → `error {message supportUrl}`), draft reminders, Slack webhook (FR-G4), price-change notify. Each gets its own short spec appended here before work starts.
