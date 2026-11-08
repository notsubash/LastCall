// Insights: numbers and pictures first, a short label under each. Three sections: the last 30 days, the next 30
// days (cadence, channels, destinations), and what Lastcall can read. The artwork (.ill-*) lives in timeline.ts.
export const COVERAGE = `.ins-section { margin-top: 2.5rem; }
.ins-section:first-of-type { margin-top: 0; }
.ins-section > h2 { margin-bottom: 1rem; font-size: 1.125rem; }
.ins-n { font-size: 2rem; font-weight: 650; line-height: 1; letter-spacing: -0.03em; color: var(--fg); font-variant-numeric: tabular-nums; }

.ins-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr)); gap: 0.75rem; margin: 0; }
.ins-stats > div { display: flex; flex-direction: column-reverse; justify-content: flex-end; gap: 0.5rem; padding: 1rem 1.25rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); box-shadow: var(--e-raised); }
.ins-stats dt { font-size: 0.875rem; color: var(--fg-2); }
.ins-stats dd { margin: 0; }
.ins-stats .ins-sub { order: -1; font-size: 0.8125rem; color: var(--fg-3); }

.ins-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
.ins-grid > .card { padding: 1.25rem; box-shadow: var(--e-raised); }
.ins-cadence { grid-column: 1 / -1; }
.ins-row { display: flex; flex-wrap: wrap; gap: 0.5rem 2.5rem; margin: 0; }
.ins-row > div { display: flex; flex-direction: column-reverse; gap: 0.375rem; }
.ins-row dt { font-size: 0.875rem; color: var(--fg-2); }
.ins-row dd { margin: 0; }
.ins-days { display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); align-items: end; gap: 3px; height: 5rem; margin: 1.25rem 0 0; padding: 0; list-style: none; border-bottom: 1px solid var(--line-2); }
.ins-days li { height: max(var(--h), 3px); border-radius: 3px 3px 0 0; background: var(--fg-2); transform-origin: bottom; animation: bar-up 600ms var(--out) both; }
.ins-days li:first-child { background: var(--accent); }
.ins-days li.is-zero { background: var(--line-2); }
.ins-days li:nth-child(n + 8) { animation-delay: 80ms; }
.ins-days li:nth-child(n + 15) { animation-delay: 160ms; }
@keyframes bar-up { from { transform: scaleY(0); } }
.ins-axis { display: flex; justify-content: space-between; margin: 0.375rem 0 0; max-width: none; font-size: 0.8125rem; color: var(--fg-3); font-variant-numeric: tabular-nums; }

.ins-list h3, .ins-read h3 { margin: 0 0 0.75rem; font-size: 0.9375rem; color: var(--fg-2); font-weight: 600; }
.ins-list ul { display: grid; gap: 0.625rem; margin: 0; padding: 0; list-style: none; }
.ins-list li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(3rem, 30%) auto; align-items: center; gap: 0.75rem; font-size: 0.9375rem; }
.ins-name { display: flex; align-items: center; gap: 0.5rem; min-width: 0; color: var(--fg); }
.ins-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ins-name .brand-mark, .ins-name .brand-tile { width: 1.125rem; height: 1.125rem; }
.ins-bar { display: block; height: 0.5rem; border-radius: 999px; background: var(--subtle); overflow: hidden; }
.ins-bar i { display: block; height: 100%; border-radius: inherit; background: var(--fg-2); transform-origin: left; animation: bar-in 600ms var(--out) both; }
.ins-count { font-size: 0.875rem; color: var(--fg-2); white-space: nowrap; font-variant-numeric: tabular-nums; }
.ins-empty { display: grid; grid-template-columns: 12rem minmax(0, 1fr); align-items: center; gap: 2rem; padding: 1.5rem; }
.ins-empty p { margin: 0; font-size: 1.125rem; font-weight: 600; }

.ins-read { padding: 1.25rem; box-shadow: var(--e-raised); }
.ins-big { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem 1rem; margin: 0; max-width: none; }
.ins-of { font-size: 1.25rem; font-weight: 600; color: var(--fg-3); letter-spacing: 0; }
.ins-line { font-size: 1rem; color: var(--fg-2); }
.cover-bar { display: flex; gap: 3px; height: 0.75rem; margin-top: 1rem; border-radius: 3px; overflow: hidden; }
.cover-bar i { display: block; min-width: 4px; height: 100%; transform-origin: left; animation: bar-in 700ms var(--out) both; }
@keyframes bar-in { from { transform: scaleX(0); } }
.seg-feed { background: var(--fg); }
.seg-structured { background: color-mix(in srgb, var(--fg) 62%, var(--bg)); }
.seg-page { background: var(--edge); }
.seg-pending { background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line-2); }
.seg-query { background: repeating-linear-gradient(-45deg, var(--quiet) 0 2px, transparent 2px 5px), var(--quiet-bg); box-shadow: inset 0 0 0 1px var(--line-2); }
.ins-key { display: flex; flex-wrap: wrap; gap: 0.375rem 1.25rem; margin: 0.75rem 0 1.5rem; padding: 0; list-style: none; font-size: 0.875rem; color: var(--fg-2); }
.ins-key li { display: inline-flex; align-items: center; gap: 0.5rem; }
.ins-key i { display: inline-block; width: 0.75rem; height: 0.75rem; border-radius: 2px; }
.ins-key b { color: var(--fg); font-weight: 650; font-variant-numeric: tabular-nums; }
.ins-blocked { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
.ins-blocked li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.125rem 1rem; padding: 0.75rem 0; border-bottom: 1px solid var(--line); }
.ins-blocked strong { font-weight: 600; overflow-wrap: anywhere; }
.ins-why { grid-column: 1 / -1; font-size: 0.875rem; color: var(--fg-2); }
.ins-note { margin: 0.75rem 0 0; font-size: 0.8125rem; color: var(--fg-3); }

.chip.is-read { color: var(--fg); background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); }
.chip.is-page { color: var(--fg-2); background: none; box-shadow: inset 0 0 0 1px var(--line-2); }

@media (max-width: 52rem) {
  .ins-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 44rem) {
  .ins-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ins-stats > div:last-child { grid-column: 1 / -1; }
  .ins-days { gap: 2px; height: 4rem; }
  .ins-list li { grid-template-columns: minmax(0, 1fr) auto; gap: 0.375rem 0.75rem; }
  .ins-list .ins-bar { grid-column: 1 / -1; grid-row: 2; }
  .ins-empty { grid-template-columns: minmax(0, 1fr); }
  .ins-empty .ill { max-width: 12rem; }
}
`;
