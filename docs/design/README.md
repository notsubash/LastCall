# Design pass notes

The evidence for P5-09, P5-10 and P5-11. The design system itself is in [DESIGN.md](../../DESIGN.md).

Audits ran on 2026-11-07 against 44 page states rendered by the real components, with fictional data. That covers every app page, the operator page, the demo shop's pages and eight emails. Screenshots are in [screens/](screens/): every state at 360 px, and the two main pages at 1280 px. Raw results are in [audit-2026-11-07.txt](audit-2026-11-07.txt), and the tools to run it again are in [tools/](tools/).

## Direction

The queue is a shelf rail, each post a ticket, the time where the price would be. The one memorable moment is the logo's own gesture: a held ticket tilts out of the stack and leaves a dashed gap, and a restored ticket drops back.

**Sourcing.** Mobbin refused every search (paid plan needed), so **no Mobbin reference informs this design.** The direction came from impeccable's seeded process. The two real pages looked at were buffer.com, as the look to stay away from (mint pill buttons, a warm white ground), and githubstatus.com, as the category habit to refuse (a big green banner over identical rows). Decision log 5.31.

## P5-09 Design pass

**Audit.** impeccable's detector has no high-severity findings. Its first run came before `DESIGN.md` existed, so it had no system to compare against. Run again afterwards, it raised 19 advisory notes about values `DESIGN.md` didn't list yet. Those values are now documented, and the demo shop is left out of the run because it's deliberately a separate site. The latest run is clean, in the raw results. impeccable's finish review ran inline, by the same agent that built the design, because no separate reviewer was available here. That makes it weaker than an independent review, and G5 doesn't count it as independent proof.

Every finding from the build, the finish review and the G5 audit, all fixed:

| Severity | Finding | Fix |
|---|---|---|
| Critical | The 3-second refresh dropped focus and shut the evidence drawer (axe `meta-refresh`) | Live pages swap in changed rows (decision 5.32) |
| High | The headline said "still true" of posts Lastcall only saw load | Only posts read from a feed or structured data (5.39) |
| High | The demo shop's stacked links were 18 px tall (WCAG 2.5.8) | 44 px (5.46) |
| Medium | "0 upcoming posts" showed while the first sync was still loading | "Reading your queue" |
| Medium | Operator tables broke words mid-way ("Ledg/er") and drew empty tables | Only the first column may break anywhere, and empty tables say so |
| Medium | An open drawer in a Stale row was a panel inside a panel | The drawer loses its fill there and keeps a dashed rule |
| Medium | Checkboxes were 20 px, under the 24 px minimum | 24 px |
| Low | Coverage carried none of the design's language | A square per link above the table |
| Low | Row corners were 8 px against a 6 px system | Rows use the shared radius |
| Low | Tabular numerals made prose look gappy | Limited to tickets, tables, timestamps and evidence |

**States.** P5-09 says every screen. The "Not needed" cells are a judgement the user hasn't accepted yet.

| Screen | Empty | Loading | Error |
|---|---|---|---|
| Timeline | No posts, with the way to a sample post | Ticket-shaped placeholders and "Reading your queue" | Sync failed, Buffer busy, demo shop down |
| Evidence drawer | No drawer on a post without links | Not checked yet | Can't check, with the reason |
| Try it | No channel, or sample limit reached | Lives on the timeline | Form error, demo shop down |
| Freeze | No organizations | Progress bar, with Cancel | The run's error, and posts skipped |
| Coverage | No links yet | Not checked yet per host | Why each host can't be read |
| Activity | Nothing yet | Not needed: reads the cache | The designed 500 page |
| Settings | Not needed | Not needed | Accuracy gate closed |
| Demo shop | Not needed: a fixed catalogue | Not needed | Deleted item, and `/flaky`'s 503 |
| Emails | Digest with nothing to say isn't sent | Not needed | Not needed |
| Operator | No requests, no checks, no errors | Not needed | Errors panel |
| Any page | | | Designed 404 and 500, sign in again, Buffer unavailable, Buffer busy |

## P5-10 Accessibility

| Check | Result |
|---|---|
| Automated: axe-core 4.10, WCAG 2.0 to 2.2 A and AA plus best practice, 44 states at 1280 and 360 px, with one state's drawers open | **0 violations of any severity.** An earlier 38-state run claimed the same, and G5 then found a page it had missed |
| Keyboard: tab order and a visible ring at every stop, on 9 page types | Pass, but scripted: no person has done the walkthrough. Skip link works |
| Targets: at least 24×24 px | Pass, after raising boxes from 20 to 24 px |
| Reduced motion | Pass: no animation |
| Status in text as well as colour | Pass: every badge is words, and the queue map is hidden from screen readers because the legend says the same thing |
| Live updates | Pass, in a real browser: no reload, an open drawer stays open, focus survives, and focus in a changed row moves into the new row |
| Emails | axe clean on the rendered HTML. **Not opened in real mail clients** |
| **Screen reader spot check** | **Not done.** It needs a person with VoiceOver, NVDA or Narrator |

The first run found a critical violation that wasn't cosmetic: the 3-second meta refresh dropped focus and shut the evidence drawer on the judge path. Decision log 5.32 records the fix.

## P5-11 Phone width

All 44 states at 360 px: no horizontal overflow, measured on each page. The main screens were also looked at by eye.

## Still open

1. **Screen reader spot check.** Mandatory for P5-10.
2. Open a real email in Gmail and on a phone.
3. Look at the app on a real phone. Everything above ran in desktop Chrome at phone width.
