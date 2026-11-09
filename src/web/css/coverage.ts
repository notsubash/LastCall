// Insights: numbers and pictures first, a short label under each. Three sections: the last 30 days, the next 30
// days (cadence, channels, destinations), and what Lastcall can read. The artwork (.ill-*) lives in timeline.ts.
export const COVERAGE = `.ins-section { margin-top: 2.5rem; }
/* Filters: channels as chips with their logos, All first, scrolling sideways on a phone; the period as a two-way
   switch at the end. The chosen chip is lit pink, never colour alone (aria-current and a filled tile). */
.ins-filters { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.75rem 1.5rem; margin: 0 0 2rem; padding: 0.75rem 0; border-block: 1px solid var(--line); }
.ins-filter { display: flex; gap: 0.5rem; min-width: 0; overflow-x: auto; scrollbar-width: none; }
.ins-chip { display: inline-flex; align-items: center; gap: 0.5rem; flex: none; min-height: 2.5rem; max-width: 16rem; padding: 0 0.875rem 0 0.75rem; border-radius: 999px; background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); color: var(--fg-2); font-size: 0.875rem; font-weight: 600; text-decoration: none; transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease; }
.ins-chip:hover { background: var(--hover); color: var(--fg); }
.ins-chip .i, .ins-chip .brand-mark, .ins-chip .brand-tile { width: 1.125rem; height: 1.125rem; }
.ins-chip-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ins-chip[aria-current] { background: var(--accent-bg); color: var(--fg); box-shadow: inset 0 0 0 1.5px var(--accent); }
.ins-period { flex: none; padding: 0.25rem; border-radius: 999px; background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); gap: 0.25rem; }
.ins-period a { display: inline-grid; place-items: center; min-height: 2rem; padding: 0 0.875rem; border-radius: 999px; color: var(--fg-2); font-size: 0.875rem; font-weight: 600; text-decoration: none; font-variant-numeric: tabular-nums; }
.ins-period a:hover { color: var(--fg); }
.ins-period a[aria-current] { background: var(--fg); color: var(--bg); }
.ins-section:first-of-type { margin-top: 0; }
.ins-section > h2, .ins-head h2 { margin-bottom: 1rem; font-size: 1.125rem; }
.ins-head { display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 0.5rem 1rem; }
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

/* Next 30 days, post by post: a column per day, a square per post stacked from the floor, in its status colour.
   The squares are the logo's own: rounded, stacked. Today's date is lit pink; weekends are tinted. */
.ins-queue { padding: 1.25rem; box-shadow: var(--e-raised); }
.qc { position: relative; display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); gap: 4px; margin: 1.25rem 0 0; padding: 0; list-style: none; }
.qc-day { display: flex; flex-direction: column; justify-content: flex-end; gap: 6px; min-width: 0; padding: 4px 0 0; border-radius: 6px; }
.qc-stack { display: flex; flex-direction: column-reverse; align-items: stretch; gap: 3px; min-height: calc(var(--rows, 1) * (var(--sq) + 3px)); --sq: clamp(8px, 1.6vw, 18px); padding: 0 2px; }
.qc-sq { display: block; height: var(--sq, 0.75rem); min-height: 8px; border-radius: 3px; background: var(--fresh-dot); transform-origin: bottom; animation: sq-in 420ms var(--spring) calc(var(--i, 0) * 18ms) both; }
.qc-sq.is-stale { background: var(--stale-dot); }
.qc-sq.is-held { background: var(--held); }
.qc-sq.is-query { background: repeating-linear-gradient(-45deg, var(--quiet) 0 2px, transparent 2px 4px), var(--quiet-bg); box-shadow: inset 0 0 0 1px var(--line-2); }
.qc-sq.is-pending { background: none; box-shadow: inset 0 0 0 1.5px var(--edge); }
.qc-sq.is-nolink { background: var(--line-2); }
a.qc-sq { transition: transform 150ms var(--spring), filter 150ms ease; }
@media (hover: hover) { a.qc-sq:hover { transform: scale(1.12); filter: brightness(1.15); } }
.qc-more { font-size: 0.6875rem; font-weight: 650; color: var(--fg-2); text-align: center; font-variant-numeric: tabular-nums; }
.qc-date { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 6px 0 4px; border-top: 1px solid var(--line-2); font-size: 0.6875rem; color: var(--fg-3); font-variant-numeric: tabular-nums; line-height: 1.2; }
.qc-dn { font-weight: 600; color: var(--fg-2); }
.qc-day.is-today .qc-wd { color: var(--accent); font-weight: 650; }
.qc-day.is-today .qc-dn { display: grid; place-items: center; min-width: 1.375rem; height: 1.375rem; border-radius: 6px; background: var(--accent); color: var(--on-accent); }
.qc-day.is-today .qc-date { border-top-color: var(--accent); }
.ins-key .qc-sq { width: 0.75rem; height: 0.75rem; min-height: 0; animation: none; }
@keyframes sq-in { from { transform: scaleY(0); opacity: 0; } }

/* Check these yourself: the next 3 days' posts Lastcall can't vouch for. */
.ins-soon { margin-top: 0.75rem; padding: 1.25rem; box-shadow: inset 3px 0 0 var(--edge), var(--e-raised); }
.ins-soon h3 { display: flex; align-items: center; gap: 0.5rem; margin: 0; font-size: 1rem; }
.ins-soon h3 .i { color: var(--fg-2); }
.ins-soon > .ins-why { display: block; margin: 0.25rem 0 0.75rem; }
.ins-soon ul { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.ins-soon a { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr) auto; grid-template-areas: "when words chip" "when meta chip"; align-items: center; gap: 0.125rem 1rem; min-height: 48px; padding: 0.625rem 0.75rem; border-radius: var(--r-sm); color: var(--fg); text-decoration: none; background: var(--subtle); transition: background-color 150ms ease; }
@media (hover: hover) { .ins-soon a:hover { background: var(--hover); } }
.ins-soon time { grid-area: when; font-weight: 650; font-variant-numeric: tabular-nums; }
.soon-words { grid-area: words; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.soon-meta { grid-area: meta; display: flex; align-items: center; gap: 0.375rem; min-width: 0; font-size: 0.8125rem; color: var(--fg-2); }
.soon-meta span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.soon-meta .brand-mark, .soon-meta .brand-tile { width: 0.875rem; height: 0.875rem; font-size: 0.5625rem; }
.ins-soon .chip { grid-area: chip; }

/* The posting schedule from Buffer: a channel per row, a day per column, a dot per slot. Taken dots are solid, open
   ones are rings, a paused day is hatched; posts at other times are counted beside. */
.ins-sched { min-width: 0; padding: 1.25rem; box-shadow: var(--e-raised); }
.ins-alert { display: flex; align-items: flex-start; gap: 0.625rem; margin: 0 0 1rem; max-width: none; padding: 0.75rem 1rem; border-radius: var(--r-sm); background: var(--stale-bg); color: var(--fg); font-size: 0.9375rem; --tint: var(--stale); }
.ins-alert .i { flex: none; margin-top: 0.125rem; color: var(--stale); }
.sc-scroll { position: relative; width: 0; min-width: 100%; margin-top: 1.25rem; overflow-x: auto; overscroll-behavior-x: contain; }
.sc { display: grid; grid-template-columns: minmax(9rem, 14rem) repeat(var(--days), minmax(3.5rem, 1fr)); min-width: 36rem; }
.sc > * { padding: 0.625rem 0.5rem; border-bottom: 1px solid var(--line); }
.sc-head { font-size: 0.8125rem; color: var(--fg-3); text-align: center; white-space: nowrap; }
.sc-head b { color: var(--fg-2); font-weight: 650; font-variant-numeric: tabular-nums; }
.sc-name { display: flex; align-items: center; gap: 0.5rem; min-width: 0; padding-left: 0; font-size: 0.9375rem; }
/* Thirty days: narrow columns, the channel names stay put while the days scroll under them. */
.sc-long { grid-template-columns: minmax(8rem, 11rem) repeat(var(--days), minmax(2.25rem, 1fr)); }
.sc-long .sc-head { display: grid; justify-items: center; line-height: 1.25; }
.sc-long .sc-name, .sc-long .sc-corner { position: sticky; left: 0; z-index: 1; background: var(--surface); }
.sc-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sc-name .brand-mark, .sc-name .brand-tile { flex: none; width: 1.125rem; height: 1.125rem; }
.sc-day { display: flex; flex-wrap: wrap; align-content: center; justify-content: center; gap: 4px; }
.sc-day.is-paused { background: repeating-linear-gradient(-45deg, var(--line) 0 1px, transparent 1px 6px); }
.sc-day.is-paused .sc-dot { box-shadow: inset 0 0 0 1.5px var(--line-2); }
.sc-dot { display: inline-block; width: 0.75rem; height: 0.75rem; border-radius: 4px; box-shadow: inset 0 0 0 1.5px var(--edge); }
.sc-dot.is-taken { background: var(--fg); box-shadow: none; animation: sq-in 360ms var(--spring) both; }
.sc-dot.is-off { background: repeating-linear-gradient(-45deg, var(--line-2) 0 1px, transparent 1px 3px); box-shadow: inset 0 0 0 1px var(--line-2); }
.sc-plus { font-style: normal; font-size: 0.75rem; font-weight: 650; color: var(--fg-2); font-variant-numeric: tabular-nums; }
.ins-sched .ins-key { margin-bottom: 0; }

/* Last 30 days: a route line through four stops, each a number. */
.ins-did, .ins-health { display: flex; flex-direction: column; }
.ins-did .ins-row { margin-top: auto; padding-top: 1.25rem; border-top: 1px solid var(--line); }
.route { position: relative; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.5rem; margin: 0.5rem 0 1.25rem; padding: 0; list-style: none; }
.route::before { content: ""; position: absolute; left: 0.4375rem; right: 12%; top: 0.4375rem; height: 2px; border-radius: 2px; background: linear-gradient(90deg, var(--fg-2), var(--stale-dot), var(--held), var(--fresh-dot)); transform-origin: left; animation: bar-in 900ms var(--out) both; }
.route-stop { position: relative; display: flex; flex-direction: column; gap: 0.375rem; min-width: 0; }
.route-dot { width: 1rem; height: 1rem; margin-bottom: 0.5rem; border-radius: 5px; background: var(--surface); box-shadow: inset 0 0 0 2.5px var(--tone); animation: sq-in 420ms var(--spring) calc(200ms + var(--i) * 140ms) both; }
.route-stop.rt-fg { --tone: var(--fg-2); }
.route-stop.rt-stale { --tone: var(--stale-dot); }
.route-stop.rt-held { --tone: var(--held); }
.route-stop.rt-fresh { --tone: var(--fresh-dot); }
.route-label { font-size: 0.875rem; color: var(--fg-2); }

/* Link health day by day: columns as tall as the links checked, split by how they ended the day. */
.hc { position: relative; display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); align-items: end; gap: 3px; height: 5.5rem; margin: 1.25rem 0 0; padding: 0; list-style: none; border-bottom: 1px solid var(--line-2); }
.hc li { display: flex; flex-direction: column-reverse; gap: 1px; height: max(var(--h), 3px); overflow: hidden; border-radius: 3px 3px 0 0; transform-origin: bottom; animation: bar-up 600ms var(--out) calc(var(--i) * 12ms) both; }
.hc li.is-zero { background: var(--line); }
.hc i { display: block; min-height: 2px; }
.hc-fresh { background: var(--fresh-dot); }
.hc-stale { background: var(--stale-dot); }
.ins-health .ins-key i { width: 0.75rem; height: 0.75rem; border-radius: 3px; }
.ins-health .ins-key { margin-bottom: 0; }

/* Read by: each platform with its logo; the ones that can't read stock or status are quiet. */
.ins-list li.is-unread .ins-name { color: var(--fg-2); }
.ins-list li.is-unread .ins-bar i { background: var(--edge); }
.ins-list .ins-name .i { width: 1.125rem; height: 1.125rem; color: var(--fg-2); }

/* Skeleton cards while the first sync runs. */
.ins-loading { display: grid; gap: 0.75rem; }
.sk-card { min-height: 11rem; }
.sk-tall { min-height: 16rem; }

@media (max-width: 44rem) {
  .qc { gap: 2px; }
  .qc-date { font-size: 0.5625rem; }
  .qc { grid-template-columns: repeat(15, minmax(0, 1fr)); row-gap: 0.75rem; }
  .route { grid-template-columns: repeat(2, minmax(0, 1fr)); row-gap: 1.25rem; }
  .route::before { display: none; }
  .ins-soon a { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "when chip" "words words" "meta meta"; }
}

@media (max-width: 52rem) {
  .ins-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 44rem) {
  .ins-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .ins-stats > div:last-child { grid-column: 1 / -1; }
    .ins-list li { grid-template-columns: minmax(0, 1fr) auto; gap: 0.375rem 0.75rem; }
  .ins-list .ins-bar { grid-column: 1 / -1; grid-row: 2; }
  .ins-empty { grid-template-columns: minmax(0, 1fr); }
  .ins-empty .ill { max-width: 12rem; }
}
`;
