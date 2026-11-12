// Activity: a status page for the queue. The state now in one line, a row of daily bars per watched link (one bar per
// UTC day, the worst verdict that day), then the history by day. Bars draw in left to right; phones show 14 days.
export const ACTIVITY = `.status-banner { display: flex; align-items: center; gap: 1rem; padding: 1.25rem 1.5rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); animation: rise 420ms var(--out) both; }
.status-banner time { white-space: nowrap; }
.status-banner h2 { font-size: 1.375rem; letter-spacing: -0.02em; }
.status-banner p { margin: 0.125rem 0 0; color: var(--fg-2); font-size: 0.9375rem; font-variant-numeric: tabular-nums; }
.status-icon { display: grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; border-radius: 50%; color: var(--quiet); background: var(--quiet-bg); --tint: currentColor; --tint-o: 0.3; animation: pop 420ms var(--spring) 120ms both; }
.status-icon .i { width: 1.5rem; height: 1.5rem; }
.tone-fresh .status-icon { color: var(--fresh); background: var(--fresh-bg); }
.tone-stale { border-color: color-mix(in srgb, var(--stale-dot) 45%, transparent); }
.tone-stale .status-icon { color: var(--stale); background: var(--stale-bg); }

.watched, .history { margin-top: 3rem; }
.section-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.5rem 1.5rem; }
.section-head .quiet { margin: 0; }
.watched > .quiet { margin: 0.25rem 0 1rem; }

.legend { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; margin: 0; padding: 0; list-style: none; font-size: 0.8125rem; color: var(--fg-2); }
.legend li { display: inline-flex; align-items: center; gap: 0.375rem; }
.legend .bar { display: inline-block; width: 0.375rem; height: 0.875rem; }

.watch-list { margin: 0; padding: 0; list-style: none; overflow: hidden; }
.watch { position: relative; display: grid; grid-template-columns: 8.25rem minmax(0, 1fr) minmax(9rem, 16rem) 5.25rem auto; grid-template-areas: "status name bars share act"; align-items: center; gap: 0.25rem 1rem; min-height: 3rem; padding: 0.375rem 1rem 0.375rem 1.25rem; border-top: 1px solid var(--line); }
.watch:first-child { border-top: 0; }
.watch > .chip { grid-area: status; justify-self: start; }
.watch-name { grid-area: name; display: flex; align-items: baseline; gap: 0.625rem; min-width: 0; }
.watch-url { position: relative; flex: 0 4 auto; min-width: 2.5rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; text-decoration-line: none; }
.watch-url:hover { text-decoration-line: underline; }
.watch-meta { flex: 0 1 auto; min-width: 4.25rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-3); font-size: 0.8125rem; }
.watch > .bars { grid-area: bars; }
.watch-share { grid-area: share; font-size: 0.8125rem; color: var(--fg-2); font-weight: 500; font-variant-numeric: tabular-nums; white-space: nowrap; }
.watch > form { grid-area: act; justify-self: end; margin: 0; }
.watch.is-quiet { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "name act"; }
.bars { display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); gap: 3px; height: 1.375rem; }
.bar { border-radius: 2px; background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); transform-origin: 50% 100%; transition: transform 160ms var(--spring), filter 160ms ease; }
.bars .bar { animation: bar-in 460ms var(--out) calc(var(--row, 0) * 70ms + var(--i) * 12ms) backwards; }
@keyframes bar-in { from { opacity: 0; transform: scaleY(0.2); } }
.bar.v-fresh { background: var(--fresh-dot); box-shadow: none; }
.bar.v-stale { background: var(--stale-dot); box-shadow: none; }
.bar.v-checking { background: color-mix(in srgb, var(--stale-dot) 50%, var(--subtle)); box-shadow: none; }
.bar.v-cant_check { background: var(--edge); box-shadow: none; }

.log-day { margin-top: 1.25rem; }
.log-day h3 { margin: 0 0 0.5rem; font-size: 0.9375rem; color: var(--fg-2); }
.log { margin: 0; padding: 0.25rem 0; list-style: none; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); }
.log > li { display: grid; grid-template-columns: 3.5rem 2rem minmax(0, 1fr) auto; align-items: center; gap: 0 0.625rem; padding: 0.625rem 1.25rem; border-top: 1px solid var(--line); }
.log > li:first-child { border-top: 0; }
.log-time { color: var(--fg-3); font-size: 0.875rem; font-weight: 600; }
.log-kind { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: var(--r-sm); color: var(--fg-2); background: var(--subtle); --tint: currentColor; --tint-o: 0.25; }
.log-kind .i { width: 1.125rem; height: 1.125rem; }
.log-key .log-entry { font-weight: 600; }
.log-key .log-time { color: var(--fg-2); }
.t-held .log-kind, .t-accent .log-kind { color: var(--held); background: var(--held-bg); }
.t-fresh .log-kind { color: var(--fresh); background: var(--fresh-bg); }
.t-stale .log-kind { color: var(--stale); background: var(--stale-bg); }
.t-stale { box-shadow: inset 3px 0 0 var(--stale-dot); }
.log-routine { padding-block: 0.3rem !important; font-size: 0.875rem; color: var(--fg-3); }
.log-routine .log-kind { width: 2rem; height: 1.5rem; background: none; color: var(--fg-3); }
.log-routine .log-time { font-weight: 500; color: var(--fg-3); }
.repeats { display: inline-block; margin-left: 0.5rem; padding: 0 0.375rem; border-radius: 999px; background: var(--subtle); color: var(--fg-2); font-size: 0.75rem; font-weight: 600; font-variant-numeric: tabular-nums; }
.log .chip { justify-self: end; }

.log > .log-run, .log > .log-hidden { display: block; padding: 0; }
.log-run summary { display: flex; align-items: center; gap: 0.625rem; min-height: 40px; padding: 0 1.25rem 0 calc(1.25rem + 3.5rem + 0.625rem); font-size: 0.875rem; color: var(--fg-3); cursor: pointer; list-style: none; }
.log-run summary::-webkit-details-marker { display: none; }
.log-run summary .i { width: 1rem; height: 1rem; margin-inline: 0.5rem 0.375rem; transition: transform 200ms var(--out); }
.log-run details[open] summary .i { transform: rotate(90deg); }
.log-span { margin-left: auto; font-variant-numeric: tabular-nums; }
.log-run .log { border: 0; border-radius: 0; background: var(--raised); border-top: 1px dashed var(--line-2); animation: fade 240ms ease both; }
.log-hidden { padding: 0.625rem 1.25rem 0.625rem calc(1.25rem + 3.5rem + 0.625rem) !important; font-size: 0.875rem; color: var(--fg-3); }
.log-hidden a { color: var(--fg-2); }

.view-switch { display: inline-flex; padding: 3px; gap: 2px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); }
.view-switch a { display: inline-flex; align-items: center; min-height: 34px; padding: 0 0.875rem; border-radius: 999px; font-size: 0.8125rem; font-weight: 500; color: var(--fg-2); text-decoration: none; transition: background-color 150ms ease, color 150ms ease; }
.view-switch a[aria-current] { color: var(--fg); background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); }
.history > .quiet { margin: 0.25rem 0 0; }

.empty-state { display: flex; align-items: center; gap: 1.5rem 2.5rem; margin-top: 1rem; padding: 2rem 2.5rem; }
.empty-state h3 { font-size: 1.125rem; }
.empty-state p { color: var(--fg-2); margin: 0.375rem 0 1.25rem; }
.empty-board { flex: none; width: 22rem; max-width: 100%; height: auto; fill: none; stroke-width: 2; stroke-linecap: round; }
.eb-frame { stroke: var(--line-2); }
.eb-label { stroke: var(--edge); }
.eb-slot { stroke: var(--edge); stroke-dasharray: 3 3; animation: eb-flick 4.8s ease-in-out calc(var(--i) * 90ms) infinite; }
@keyframes eb-flick { 0%, 70%, 100% { opacity: 1; } 78% { opacity: 0.25; } }
.eb-block { fill: var(--fg); stroke: none; }
.eb-gap { stroke: var(--edge); stroke-dasharray: 5 4; }
.eb-lift { fill: var(--accent-hi); stroke: none; transform-box: fill-box; transform-origin: 30% 90%; animation: eb-bob 3.2s var(--spring) infinite; }
@keyframes eb-bob { 0%, 55%, 100% { transform: none; } 70% { transform: translate(1px, -5px) rotate(8deg); } }

@media (hover: hover) {
  .bars .bar:hover { transform: scaleY(1.12); filter: brightness(1.12) saturate(1.1); }
  .view-switch a:not([aria-current]):hover, .log-run summary:hover { color: var(--fg); }
}
@media (max-width: 40rem) {
  .status-banner { padding: 1rem; }
  .watch { grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: "status name act" "bars bars share"; padding: 0.5rem 0.75rem 0.625rem 1rem; }
  .watch .toggle-word { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .watch-name { gap: 0.5rem; }
  .watch-url { flex-shrink: 1; }
  /* The link is the row's name: on a phone it gets the line, and the post count waits for a wider screen */
  .watch-meta { display: none; }
  .bars { grid-template-columns: repeat(14, minmax(0, 1fr)); }
  .bars .bar:nth-child(-n + 16) { display: none; }
  .log > li { grid-template-columns: 2.75rem 2rem minmax(0, 1fr); align-items: start; padding: 0.625rem 1rem; }
  .log-time { line-height: 2rem; }
  .log-routine .log-time { line-height: 1.5rem; }
  .log .chip { grid-column: 3; justify-self: start; margin-top: 0.375rem; }
  .log-run summary, .log-hidden { padding-left: calc(1rem + 2.75rem + 0.625rem) !important; }
  .empty-state { flex-direction: column; align-items: flex-start; padding: 1.5rem 1.25rem; }
  .empty-board { width: 100%; }
}
`;
