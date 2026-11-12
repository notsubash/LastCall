// The timeline: a departures board for the queue. The board answers first (the headline, the posts that need you, the
// counts and the clock), then the queue as a list or a calendar. A Stale row carries a violet rule; a Held row lifts
// out of the queue and leaves a dashed gap where it sat, like the logo. A status that just changed flaps over.
// Overlays use the shared .pop (base.ts); the artwork (.ill-*) is shared with Insights.
export const TIMELINE = `:root { --col-time: 7rem; --col-note: 19rem; --day-top: 0px; }

/* The board. */
.board { display: grid; gap: 1.5rem; margin-bottom: 2rem; }
.board-head { max-width: 52rem; }
.headline { font-size: clamp(2.25rem, 1.6rem + 2.4vw, 3.5rem); line-height: 1.04; letter-spacing: -0.04em; }
.scan { display: flex; flex-wrap: wrap; gap: 0.375rem 1.25rem; margin: 0.875rem 0 0; padding: 0; list-style: none; color: var(--fg-2); font-size: 0.9375rem; font-variant-numeric: tabular-nums; }
.scan li { display: inline-flex; align-items: center; gap: 0.375rem; }
.scan .i { width: 1rem; height: 1rem; color: var(--fg-3); }
.scan-link { display: inline-flex; align-items: center; gap: 0.25rem; white-space: nowrap; font-weight: 600; }
.scan-link .i { color: currentColor; }

.needs { display: grid; grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr)); gap: 0.75rem; margin: 0; padding: 0; list-style: none; }
.need { position: relative; display: flex; flex-direction: column; gap: 0.5rem; height: 100%; padding: 1rem 1rem 0.75rem 1.25rem; color: var(--fg); text-decoration: none;
  background: var(--surface); border: 1px solid color-mix(in srgb, var(--stale) 40%, var(--line)); border-radius: var(--r); overflow: hidden; box-shadow: var(--e-raised);
  transition: border-color 150ms ease, background-color 150ms ease, transform 160ms var(--spring); animation: rise 420ms var(--out) both; }
.need::before { content: ""; position: absolute; inset: 0 auto 0 0; width: 4px; background: var(--stale-dot); }
.need:active { transform: scale(0.99); }
.needs li:nth-child(2) .need { animation-delay: 60ms; }
.needs li:nth-child(n + 3) .need { animation-delay: 120ms; }
.needs-top { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.needs-when { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 1.125rem; font-weight: 650; color: var(--stale); font-variant-numeric: tabular-nums; --tint: var(--stale); --tint-o: 0.3; }
.needs-what { font-size: 0.8125rem; font-weight: 650; color: var(--stale); background: var(--stale-bg); padding: 0.125rem 0.5rem; border-radius: 999px; }
.needs-what::first-letter { text-transform: uppercase; }
.needs-post { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 1rem; line-height: 1.5; color: var(--fg); }
.needs-go { display: flex; align-items: center; gap: 0.5rem; margin-top: auto; padding-top: 0.5rem; border-top: 1px solid var(--line); font-size: 0.875rem; color: var(--fg-2); }
.needs-go span:not(.brand-tile) { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.needs-go .i { width: 1rem; height: 1rem; color: var(--fg-2); transition: transform 200ms var(--out); }

/* At a glance: the counts (each a link to its first post), then the clock, Sync with Buffer and Check links now. */
.glance { container: glance / inline-size; padding: 1rem 1.25rem; box-shadow: var(--e-raised); }
.glance-bare { padding: 0; box-shadow: none; }
.tally { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0 0 1rem; padding: 0; list-style: none; font-variant-numeric: tabular-nums; }
.tally .chip { min-height: 2rem; padding-inline: 0.5rem 0.75rem; font-size: 0.875rem; }
.tally .is-nolink { padding-left: 0.5rem; box-shadow: inset 0 0 0 1px var(--line); }
.tally a.chip { text-decoration: none; transition: box-shadow 150ms ease, transform 150ms var(--out, ease); }
.tally a.chip:hover { box-shadow: inset 0 0 0 1px currentColor; }
.tally a.chip:active { transform: scale(0.97); }
.glance-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.glance-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem 1rem; padding-top: 0.75rem; border-top: 1px solid var(--line); }
.glance-bare .glance-foot { padding-top: 0; border-top: 0; }
.times { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0; margin: 0; max-width: none; font-size: 0.875rem; color: var(--fg-3); }
.times > .i { width: 1rem; height: 1rem; margin-right: 0.5rem; }
.times > span + span::before { content: "·"; margin: 0 0.5rem; color: var(--edge); }
.times time { color: var(--fg-2); text-decoration: underline dotted var(--line-2); text-underline-offset: 0.2em; cursor: help; }
.check-now button { min-height: 36px; }
.check-now:disabled { color: var(--fg-3); }
.notice-frozen { --tint: var(--held); }
.notice-frozen > .i { color: var(--held); }
@container glance (max-width: 36rem) {
  .times { flex-direction: column; align-items: flex-start; gap: 0.25rem; }
  .times > span + span::before { content: none; }
  .times > .i { display: none; }
}

/* List or calendar: a segmented switch that names the current view. */
.view-switch { display: inline-flex; gap: 2px; margin: 0 0 0.5rem; padding: 3px; border: 1px solid var(--line); border-radius: 10px; background: var(--raised); }
.view-switch a { display: inline-flex; align-items: center; gap: 0.5rem; white-space: nowrap; overflow-wrap: normal; min-height: 36px; padding: 0 0.875rem; border-radius: 7px; font-size: 0.9375rem; font-weight: 600; color: var(--fg-2); text-decoration: none; transition: background-color 150ms ease, color 150ms ease; }
.view-switch a .i { width: 1.125rem; height: 1.125rem; }
.view-switch a[aria-current="page"] { color: var(--fg); background: var(--surface); box-shadow: var(--e-raised); --tint: var(--accent); --tint-o: 0.9; }

/* The calendar: a departures board for the month. Each date is a split-flap tile; today is lit. */
.cal-wrap { container: cal / inline-size; margin-top: 1rem; }
.cal-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0.5rem 1rem; margin-bottom: 0.75rem; }
.cal-head h2 { font-size: 1.5rem; letter-spacing: -0.02em; }
.cal-count { margin: 0; color: var(--fg-2); font-size: 0.9375rem; font-variant-numeric: tabular-nums; }
.cal-count b { color: var(--fg); font-weight: 650; }
.cal-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 0.375rem; margin-right: auto; }
.cal-nav .button.small { min-height: 44px; min-width: 44px; justify-content: center; }
.cal-jump { gap: 0.375rem; }
.cal-gap { visibility: hidden; }
/* The month name keeps one width, so the arrows beside it never shift as the name changes */
.cal-head h2 { min-width: 11ch; }
.cal-head { align-items: center; }
/* Changing month (UI_SCRIPT, data-swap): the old board leaves over the new one, so the wrap holds it; what's on the new
   board arrives with its rows, not with its own entrances. A part the live page swaps in (live.ts) is quiet too: its
   entrances played when the page opened, and replaying them on a redraw reads as a blink. */
.cal-wrap { position: relative; }
.cal-head h2 { transform-origin: 50% 50%; backface-visibility: hidden; }
.cal-head h2:focus { outline: none; }
.swap-quiet .cal-chip, .swap-quiet .cal-day.is-today .cal-dn, .swap-quiet .need { animation: none; }
.cal > li { backface-visibility: hidden; }
.cal-note, .cal-empty { margin: 0 0 0.75rem; color: var(--fg-2); font-size: 0.875rem; }
.cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; margin: 0; padding: 0; list-style: none; background: var(--line); border: 1px solid var(--line); border-radius: var(--r); overflow: hidden; }
.cal-day { display: flex; flex-direction: column; gap: 0.5rem; min-width: 0; min-height: 6.5rem; padding: 0.5rem; background: var(--surface); }
.cal-day.is-weekend { background: color-mix(in srgb, var(--surface) 95%, var(--fg)); }
/* The days of the month before and after: there, but quiet */
.cal-day.is-out { background: color-mix(in srgb, var(--surface) 88%, var(--bg)); }
.cal-day.is-out .cal-dn, .cal-day.is-past:not(.is-today) .cal-dn { color: var(--fg-3); font-weight: 500; background: none; box-shadow: none; }
.cal-date { display: flex; align-items: center; gap: 0.375rem; margin: 0; font-size: 0.75rem; color: var(--fg-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.cal-wd { margin-right: auto; font-weight: 500; }
.cal-dn { position: relative; display: inline-grid; place-items: center; min-width: 1.75rem; height: 1.75rem; padding: 0 0.25rem; border-radius: 5px; font-size: 0.9375rem; font-weight: 650; color: var(--fg);
  background: linear-gradient(var(--hover) 0 calc(50% - 0.5px), var(--bg) calc(50% - 0.5px) calc(50% + 0.5px), var(--subtle) calc(50% + 0.5px)); box-shadow: inset 0 0 0 1px var(--line); }
.cal-mon { font-weight: 600; color: var(--fg-2); }
.cal-day.is-quiet .cal-dn { color: var(--fg-3); font-weight: 500; }
.cal-day { position: relative; }
/* Today's ring is its own rounded shape inside the cell, so it agrees with the calendar's curves wherever the cell sits */
.cal-day.is-today::after { content: ""; position: absolute; inset: 3px; border-radius: calc(var(--r) - 4px); box-shadow: inset 0 0 0 1.5px var(--accent); pointer-events: none; }
.cal-day.is-today { background: color-mix(in srgb, var(--accent) 6%, var(--surface)); }
.cal-day.is-today .cal-wd { color: var(--accent); font-weight: 650; }
.cal-day.is-today .cal-dn { color: var(--on-accent); background: linear-gradient(var(--accent-2) 0 calc(50% - 0.5px), color-mix(in srgb, var(--accent) 55%, #000) calc(50% - 0.5px) calc(50% + 0.5px), var(--accent) calc(50% + 0.5px)); box-shadow: none;
  transform-origin: 50% 50%; animation: flap 640ms var(--spring) 200ms both; }
.cal-links { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; margin: 0; padding: 0; list-style: none; }
.cal-chip { position: relative; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 0.125rem 0.375rem; width: 100%; min-height: 44px; padding: 0.3125rem 0.5rem 0.3125rem 0.625rem; border: 0; border-radius: 6px;
  font: 500 0.8125rem/1.2 var(--sans); text-decoration: none; text-align: left; color: var(--fg); background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); overflow: hidden; cursor: pointer;
  transition: background-color 150ms ease, box-shadow 150ms ease, transform 160ms var(--spring); animation: rise 320ms var(--out) both; }
.cal-chip::before { content: ""; position: absolute; inset: 5px auto 5px 0; width: 3px; border-radius: 0 3px 3px 0; background: var(--quiet); }
.cal-chip.is-stale::before { background: var(--stale-dot); }
.cal-chip.is-fresh::before { background: var(--fresh-dot); }
.cal-chip.is-held::before { background: var(--held); }
.cal-chip.is-stale { background: var(--stale-bg); }
.cal-chip.is-held { background: var(--held-bg); }
.cal-chip > .i { width: 0.875rem; height: 0.875rem; margin: 0; }
.cal-chip.is-fresh > .i { color: var(--fresh); }
.cal-chip.is-stale > .i { color: var(--stale); }
.cal-chip.is-held > .i { color: var(--held); }
.cal-chip.is-query > .i, .cal-chip.is-pending > .i, .cal-chip.is-ignored > .i { color: var(--quiet); }
.cal-chip.is-ignored { color: var(--fg-3); box-shadow: inset 0 0 0 1px var(--line); }
.cal-chip.is-ignored::before { background: var(--line-2); }
.cal-chip .brand-mark, .cal-chip .brand-tile { width: 0.875rem; height: 0.875rem; font-size: 0.625rem; }
.cal-chip time { flex: none; font-weight: 650; font-variant-numeric: tabular-nums; }
.cal-host { grid-column: 1 / -1; grid-row: 2; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fg-2); font-size: 0.75rem; }
.cal .cal-chip-link { display: none; }
@supports not selector(:popover-open) { .cal li > button.cal-chip, .cal li > button.cal-more { display: none; } .cal .cal-chip-link { display: grid; } }
.cal-more { display: flex; align-items: center; width: 100%; min-height: 28px; padding: 0 0.625rem; border: 1px dashed var(--line-2); border-radius: 6px; background: none; font-size: 0.8125rem; font-weight: 600; color: var(--fg-2); text-decoration: none; }

/* Over the calendar: a post as a card, or a busy day as a list. */
.post-card .pc-head, .day-card .pc-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 0.75rem; }
.pc-when { display: flex; align-items: baseline; gap: 0.5rem; margin: 0; white-space: nowrap; color: var(--fg-2); font-size: 0.875rem; }
.pc-when time { white-space: nowrap; font-size: 1.5rem; font-weight: 650; letter-spacing: -0.02em; color: var(--fg); font-variant-numeric: tabular-nums; }
.post-card .excerpt { margin: 0.875rem 0 0.5rem; font-size: 1.0625rem; }
.post-card .stakes { margin-top: 0.5rem; }
.pc-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; margin-top: 1rem; padding-top: 1rem; border-top: 1px solid var(--line); }
.pc-close { width: 40px; padding: 0; margin-left: auto; color: var(--fg-2); }
.day-card h3 { font-size: 1.125rem; }
.day-items { display: grid; gap: 4px; margin: 0.75rem 0 0; padding: 0; list-style: none; }
.day-item { display: grid; grid-template-columns: 3.25rem minmax(0, 1fr); gap: 0.125rem 0.75rem; width: 100%; min-height: 48px; padding: 0.625rem 0.75rem; border: 0; border-radius: var(--r-sm);
  text-align: left; white-space: normal; background: var(--subtle); color: var(--fg); font: 400 0.9375rem/1.4 var(--sans); box-shadow: inset 3px 0 0 var(--quiet); }
.day-item.is-stale { box-shadow: inset 3px 0 0 var(--stale-dot); }
.day-item.is-fresh { box-shadow: inset 3px 0 0 var(--fresh-dot); }
.day-item.is-held { box-shadow: inset 3px 0 0 var(--held); }
.day-item time { grid-row: 1 / 3; font-weight: 650; font-variant-numeric: tabular-nums; }
.day-words { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.day-meta { display: flex; align-items: center; gap: 0.375rem; font-size: 0.8125rem; font-weight: 600; color: var(--fg-2); }
.day-meta .i { width: 0.875rem; height: 0.875rem; }

@container cal (max-width: 44rem) {
  .cal { grid-template-columns: minmax(0, 1fr); gap: 0; background: none; border: 0; border-radius: 0; overflow: visible; }
  .cal-day { flex-direction: row; align-items: flex-start; gap: 0.75rem; min-height: 0; padding: 0.75rem 0; background: none; border-top: 1px solid var(--line); }
  .cal-day.is-weekend { background: none; }
  .cal-day.is-today { background: none; }
  .cal-day.is-today::after { display: none; }
  .cal-day.is-quiet:not(.is-today), .cal-day.is-out { display: none; }
  .cal-date { flex: none; flex-direction: column; align-items: flex-start; gap: 0.25rem; width: 3rem; }
  .cal-wd { margin: 0; }
  .cal-links { flex: 1; min-width: 0; }
  .cal-chip { grid-template-columns: auto auto minmax(0, 1fr) auto; min-height: 40px; font-size: 0.875rem; }
  .cal-host { grid-column: 3; grid-row: 1; font-size: 0.8125rem; }
  .cal-chip > .i { grid-column: 4; }
  .cal-more { min-height: 40px; }
}

/* The empty board. One 1.5 stroke, the page's own colours, the logo's lifted square in pink, motion that plays once. */
.tl-empty { display: grid; grid-template-columns: 16rem minmax(0, 1fr); align-items: center; gap: 2.5rem; margin: 0; padding: 2rem; box-shadow: var(--e-raised); }
.tl-empty .button { margin-top: 1.25rem; }
.empty-lead { margin: 0; font-size: 1.25rem; line-height: 1.3; font-weight: 600; letter-spacing: -0.01em; }
.tl-empty .quiet { margin-top: 0.5rem; }
.ill { display: block; width: 100%; height: auto; overflow: visible; fill: none; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.ill-card { fill: var(--raised); stroke: var(--line-2); }
.ill-line, .ill-hand { stroke: var(--fg-2); }
.ill-hand { transform-box: view-box; transform-origin: 24px 24px; animation: ill-tick 1400ms var(--out) 200ms both; }
.ill-ink { fill: var(--fg); }
.ill-soft { fill: var(--line-2); }
.ill-perf { stroke: var(--edge); stroke-dasharray: 2 4; }
.ill-tile rect { fill: var(--surface); stroke: var(--line-2); }
.ill-tile path { stroke: var(--line-2); }
.ill-tile { transform-box: fill-box; transform-origin: 50% 50%; animation: ill-flap 560ms var(--spring) both; }
.ill-row-0 .ill-tile { animation-delay: 150ms; }
.ill-row-1 .ill-tile { animation-delay: 270ms; }
.ill-row-2 .ill-tile { animation-delay: 390ms; }
.ill-colon { fill: var(--fg-3); }
.ill-gap { stroke: var(--edge); stroke-dasharray: 3 3; }
.ill-link { stroke: var(--fg-3); stroke-dasharray: 4 3; }
.ill-lift rect { fill: var(--accent-hi); }
.ill-lift { --lx: -11px; --ly: 16px; transform-box: fill-box; transform-origin: 30% 90%; animation: ill-lift 900ms var(--spring) 750ms both; }
.cover-ill .ill-lift { --lx: -3px; --ly: 20px; }
.ill-scan { fill: var(--accent-hi); animation: ill-scan 1800ms var(--travel) 300ms both; }
@keyframes ill-tick { from { transform: rotate(-300deg); } }
@keyframes ill-flap { from { transform: scaleY(0.08); opacity: 0.4; } }
@keyframes ill-lift { from { transform: translate(var(--lx), var(--ly)) rotate(-12deg); } }
@keyframes ill-scan { from { transform: translateX(0); } 85% { opacity: 1; } to { transform: translateX(146px); opacity: 0; } }

/* The list: a day header that stays in view, then the departures. */
.day { container: queue / inline-size; margin-top: 1.5rem; }
.day + .day { margin-top: 1.75rem; }
.day-head { position: sticky; top: var(--day-top); z-index: 4; display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; margin: 0; padding: 0.75rem 0 0.5rem;
  background: color-mix(in srgb, var(--bg) 64%, transparent); backdrop-filter: saturate(1.4) blur(14px); -webkit-backdrop-filter: saturate(1.4) blur(14px); border-bottom: 1px solid var(--line-2); font-size: 1.125rem; font-weight: 650; }
.day-date { font-weight: 400; color: var(--fg-2); }
.day-count { flex: none; font-size: 0.875rem; font-weight: 500; color: var(--fg-3); font-variant-numeric: tabular-nums; }
ul.posts { list-style: none; margin: 0; padding: 0; isolation: isolate; }

.post { position: relative; display: grid; grid-template-columns: var(--col-time) minmax(0, 1fr) var(--col-note); gap: 0 1.5rem; padding: 1rem 1rem 0.75rem 1.25rem;
  border-bottom: 1px solid var(--line); scroll-margin-top: calc(var(--day-top) + 4rem); view-transition-name: var(--vt);
  transition: background-color 150ms ease; }
.post::before { content: ""; position: absolute; left: 0; top: 1rem; bottom: 1rem; width: 4px; border-radius: 0 3px 3px 0; background: transparent; }
.post:target { background: var(--raised); }
.time { margin: 0; display: flex; flex-direction: column; gap: 0.25rem; }
.time time { font-size: 1.375rem; font-weight: 600; line-height: 1.1; letter-spacing: -0.02em; color: var(--fg); }
.until { font-size: 0.875rem; font-weight: 500; color: var(--fg-2); }
.last-call { display: inline-flex; align-items: center; gap: 0.25rem; width: fit-content; margin-top: 0.375rem; padding: 0.125rem 0.5rem 0.125rem 0.375rem; border-radius: 999px; background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); font-size: 0.75rem; font-weight: 700; white-space: nowrap; }
.last-call .i { width: 0.875rem; height: 0.875rem; }
.copy { min-width: 0; }
.excerpt { margin: 0; max-width: 60ch; font-size: 1.0625rem; line-height: 1.55; letter-spacing: -0.005em; color: var(--fg); }
.url { color: var(--fg-2); }
.cut { color: var(--fg-3); }
.mark { color: var(--fg); text-decoration: underline 2px var(--stale-dot); text-underline-offset: 0.22em; text-decoration-skip-ink: none; }
.byline { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 1rem; margin: 0.5rem 0 0; max-width: none; font-size: 0.875rem; color: var(--fg-2); }
.channel { display: inline-flex; align-items: center; gap: 0.5rem; min-width: 0; }
.channel .brand-mark, .channel .brand-tile { width: 1.125rem; height: 1.125rem; }
.tag { padding: 0 0.5rem; border-radius: 999px; font-size: 0.75rem; font-weight: 600; line-height: 1.5rem; color: var(--accent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 45%, transparent); }

.note { min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 0.5rem; }
.verdict { margin: 0; max-width: 100%; }
.verdict .chip { white-space: normal; text-align: left; min-height: 2rem; padding: 0.25rem 0.75rem 0.25rem 0.5rem; font-size: 0.875rem; }
.stakes { margin: 0; font-size: 0.9375rem; line-height: 1.45; color: var(--fg-2); }
.restored { display: inline-flex; align-items: center; gap: 0.375rem; margin: 0; font-size: 0.875rem; font-weight: 600; color: var(--fresh); --tint: var(--fresh); animation: rise 360ms var(--out) 300ms both; }
.problem { margin: 0; font-size: 0.875rem; line-height: 1.45; color: var(--fg-2); }
.problem a { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 40px; font-weight: 600; }
.problem-bad { color: var(--danger); }
.note form { margin-top: 0.25rem; }

.post-stale::before { background: var(--stale-dot); }
.post-stale .until { color: var(--stale); font-weight: 650; }
.post-stale .stakes { color: var(--fg); font-weight: 500; }
.post-held { margin: 1rem 0.5rem 1rem 0; border: 1px solid color-mix(in srgb, var(--held) 35%, var(--line)); border-radius: var(--r);
  background: var(--raised); box-shadow: var(--e-pop); left: 0.5rem; top: -0.5rem; view-transition-name: none; }
.post-held::before { background: var(--held); }
.post-held::after { content: ""; position: absolute; inset: -1px; z-index: -1; border: 1.5px dashed var(--edge); border-radius: var(--r); translate: -0.5rem 0.5rem; pointer-events: none; }
.post-held .time time { color: var(--fg-3); text-decoration: line-through 1.5px var(--held); }
.post-held .excerpt { color: var(--fg-2); }
.post-held .mark { text-decoration-color: var(--held); }

/* Evidence: a disclosure under the words. A sentence first; the details behind their own disclosure. */
.post details { margin-top: 0.25rem; }
.post summary, .ev-more > summary { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 40px; padding: 0 0.75rem 0 0.625rem; margin-left: -0.625rem; border-radius: var(--r-xs);
  font-size: 0.875rem; font-weight: 600; color: var(--fg-2); cursor: pointer; list-style: none; transition: background-color 150ms ease, color 150ms ease; }
.post summary::-webkit-details-marker { display: none; }
.post summary::after { content: "" / ""; width: 0.4rem; height: 0.4rem; margin-left: 0.125rem; border: solid currentcolor; border-width: 0 1.5px 1.5px 0; transform: translateY(-2px) rotate(45deg); transition: transform 220ms var(--spring); }
.post details[open] > summary { color: var(--fg); }
.post details[open] > summary::after { transform: translateY(1px) rotate(-135deg); }
.drawer { display: grid; gap: 0.75rem; margin-top: 0.25rem; max-width: 44rem; animation: rise 260ms var(--out) both; }
.link-evidence { padding: 0.875rem 1rem; background: var(--raised); border: 1px solid var(--line); border-radius: var(--r-sm); font-size: 0.9375rem; line-height: 1.5; color: var(--fg-2); }
.link-evidence p { margin: 0; max-width: none; }
.ev-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem 1rem; }
.ev-url { min-width: 0; font-size: 0.875rem; color: var(--fg-2); overflow-wrap: anywhere; text-decoration: underline var(--line-2); text-underline-offset: 0.2em; }
.ev-url:hover { color: var(--fg); text-decoration-color: currentColor; }
.ev-url .i { width: 0.875rem; height: 0.875rem; margin-left: 0.25rem; vertical-align: -0.125em; }
.ev-head .button { flex: none; margin-right: -0.5rem; }
.ev-says { display: flex; gap: 0.625rem; align-items: flex-start; margin-top: 0.5rem !important; font-size: 1rem; color: var(--fg); }
.ev-says .i { flex: none; margin-top: 0.15rem; width: 1.125rem; height: 1.125rem; color: var(--fg-3); }
.v-stale .ev-says .i { color: var(--stale); }
.v-fresh .ev-says .i { color: var(--fresh); }
.v-ignored .ev-says { color: var(--fg-2); }
.ev-ignored { display: inline-flex; margin-top: 0.5rem !important; padding: 0 0.5rem; border-radius: 999px; font-size: 0.75rem; font-weight: 650; line-height: 1.5rem; color: var(--fg-2); box-shadow: inset 0 0 0 1px var(--line-2); }
.ev-note { margin-top: 0.5rem !important; padding: 0.375rem 0.625rem; color: var(--fg); background: var(--subtle); border-radius: var(--r-xs); font-size: 0.875rem; }
.ev-more { margin-top: 0.25rem; }
.ev-count { padding: 0 0.375rem; border-radius: 4px; box-shadow: inset 0 0 0 1px var(--line-2); font-size: 0.75rem; font-weight: 600; line-height: 1.25rem; color: var(--fg-3); font-variant-numeric: tabular-nums; }
/* The link's facts: one strip of labelled cells split by hairlines; a redirect takes its own row. */
.ev-facts { display: flex; flex-wrap: wrap; margin: 0.5rem 0 0; font-size: 0.875rem; border: 1px solid var(--line-2); border-radius: var(--r-xs); background: var(--surface); overflow: hidden; }
.ev-facts > div { flex: 1 1 auto; display: flex; flex-direction: column; justify-content: center; gap: 0.125rem; min-width: 0; padding: 0.5rem 0.75rem; box-shadow: -1px 0 0 var(--line-2), 0 -1px 0 var(--line-2); }
.ev-facts .ev-fact-wide { flex-basis: 100%; }
.ev-facts dt { font-size: 0.75rem; font-weight: 600; color: var(--fg-3); }
.ev-facts dd { margin: 0; color: var(--fg); font-variant-numeric: tabular-nums; }
.ev-wrap { overflow-wrap: anywhere; }
/* The sources. The one the verdict rests on leads, the only one in the verdict's colour (a solid edge, a faint wash);
   the rest follow under "Also read", quieter, strongest tier first. Colour means the verdict and nothing else: no pink
   here, since pink is Lastcall acting. */
.ev-trail { display: grid; gap: 0.5rem; margin: 0.75rem 0 0; padding: 0; list-style: none; }
.ev-also { margin: 1rem 0 0 !important; font-size: 0.75rem; font-weight: 600; color: var(--fg-3); }
.ev-also + .ev-trail { margin-top: 0.375rem; }
.ev-src { --edge-c: var(--line-2); min-width: 0; padding: 0.75rem 0.875rem 0.75rem 1rem; background: var(--surface); border: 1px solid var(--line-2); border-left: 2px solid var(--edge-c); border-radius: var(--r-xs); animation: rise 280ms var(--out) both; }
.ev-also + .ev-trail .ev-src:nth-child(2) { animation-delay: 50ms; } .ev-also + .ev-trail .ev-src:nth-child(3) { animation-delay: 100ms; }
.v-fresh .is-used { --edge-c: var(--fresh); background: color-mix(in srgb, var(--fresh) 4%, var(--surface)); }
.v-stale .is-used { --edge-c: var(--stale); background: color-mix(in srgb, var(--stale) 5%, var(--surface)); }
.ev-src-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.25rem 0.75rem; }
.ev-src-name { margin: 0; font-size: 0.8125rem; font-weight: 600; color: var(--fg-2); }
.ev-used, .ev-hint { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.75rem; font-weight: 650; }
.ev-used { color: var(--fg); }
.ev-used .i { width: 1rem; height: 1rem; }
.v-stale .ev-used { color: var(--stale); --tint: var(--stale); }
.v-fresh .ev-used { color: var(--fresh); --tint: var(--fresh); }
.ev-hint { font-weight: 500; color: var(--fg-3); }
/* Inside a card: the detail as its headline with what the source says beside it, the excerpt as code, then tier,
   source and time on one quiet line. Every field keeps its label for screen readers. */
.evidence { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1.25rem; margin: 0.25rem 0 0; font-size: 0.875rem; }
.evidence dd { margin: 0; font-variant-numeric: tabular-nums; }
.ev-detail, .ev-says-chip { display: contents; }
.ev-detail dt, .ev-says-chip dt { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.ev-detail dd { flex: 1 1 12rem; min-width: 0; font-size: 1.0625rem; font-weight: 650; letter-spacing: -0.01em; color: var(--fg); }
.ev-src:not(.is-used) .ev-detail dd { font-size: 0.9375rem; font-weight: 600; color: var(--fg-2); }
/* What the source says: filled on the deciding card, outlined on the rest, so only one chip carries weight. */
.ev-says-chip dd { --c: var(--quiet); flex: none; display: inline-flex; align-items: center; gap: 0.375rem; padding: 0 0.5rem; border-radius: 4px; font-size: 0.75rem; font-weight: 650; line-height: 1.375rem; color: var(--c); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 45%, transparent); }
.ev-says-chip dd::before { content: ""; width: 0.375rem; height: 0.375rem; border-radius: 1px; background: currentColor; }
.says-available dd { --c: var(--fresh); }
.says-unavailable dd, .says-gone dd, .says-moved dd { --c: var(--stale); }
.is-used .says-available dd { background: var(--fresh-bg); box-shadow: none; }
.is-used .says-unavailable dd, .is-used .says-gone dd, .is-used .says-moved dd { background: var(--stale-bg); box-shadow: none; }
.is-used .says-none dd { background: var(--quiet-bg); box-shadow: none; }
.ev-raw { flex-basis: 100%; min-width: 0; border: 1px solid var(--line-2); border-radius: 4px; background: var(--raised); overflow: hidden; }
.ev-raw dt { padding: 0.25rem 0.625rem; border-bottom: 1px solid var(--line); font-size: 0.6875rem; font-weight: 600; color: var(--fg-3); }
.ev-raw dd.raw { padding: 0.5rem 0.625rem; font: 0.8125rem/1.55 var(--mono); color: var(--fg); white-space: pre-wrap; overflow-wrap: anywhere; }
.ev-src:not(.is-used) .ev-raw dd.raw { color: var(--fg-2); }
.ev-meta { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 0.8125rem; }
.ev-meta dt { color: var(--fg-3); }
.ev-meta dd { color: var(--fg-2); }
/* The tier as strength: four rising bars, tier 1 lighting all four, tier 4 one. */
.ev-tier { --on: var(--fg-2); --off: var(--line-2); --b2: var(--on); --b3: var(--on); --b4: var(--on); }
.ev-tier[data-tier="2"] { --b4: var(--off); }
.ev-tier[data-tier="3"] { --b3: var(--off); --b4: var(--off); }
.ev-tier[data-tier="4"] { --b2: var(--off); --b3: var(--off); --b4: var(--off); }
.ev-tier dt::before { content: ""; display: inline-block; width: 14px; height: 10px; margin-right: 0.375rem; vertical-align: -1px;
  background: linear-gradient(var(--on), var(--on)) 0 100% / 2px 4px no-repeat, linear-gradient(var(--b2), var(--b2)) 4px 100% / 2px 6px no-repeat,
    linear-gradient(var(--b3), var(--b3)) 8px 100% / 2px 8px no-repeat, linear-gradient(var(--b4), var(--b4)) 12px 100% / 2px 10px no-repeat; }
.v-fresh .is-used .ev-tier { --on: var(--fresh); }
.v-stale .is-used .ev-tier { --on: var(--stale); }
.ev-sub { display: flex; align-items: center; gap: 0.375rem; margin: 0 !important; font-size: 0.8125rem; font-weight: 600; color: var(--stale); --tint: var(--stale); }
.ev-conflicts { margin-top: 0.75rem; padding: 0.625rem 0.75rem; border: 1px solid color-mix(in srgb, var(--stale) 40%, transparent); border-radius: var(--r-xs); background: var(--stale-bg); }
.ev-conflicts ul { margin: 0.25rem 0 0; color: var(--fg); font-size: 0.875rem; }
.link-evidence form { margin-top: 0.5rem; }
.link-evidence form button { margin-left: -0.625rem; }
.ev-buffer { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; margin: 0; font-size: 0.875rem; color: var(--fg-2); }
.ev-cut { margin: 0; font-size: 0.8125rem; color: var(--fg-3); }

/* While the first sync runs: rows the shape of the real ones, with a light passing over them. */
.skeleton { display: grid; grid-template-columns: var(--col-time) minmax(0, 1fr) var(--col-note); gap: 0 1.5rem; align-items: start; min-height: 6rem; padding: 1.375rem 1rem 1.25rem 1.25rem; border-bottom: 1px solid var(--line); }
.skeleton::before, .skeleton::after { content: ""; background: linear-gradient(90deg, var(--subtle) 30%, var(--hover) 50%, var(--subtle) 70%) 0 0 / 300% 100%;
  animation: shimmer 1600ms ease-in-out calc(var(--i, 0) * 140ms) infinite; }
.skeleton::before { width: 4rem; height: 1.5rem; border-radius: var(--r-xs); }
.skeleton::after { grid-column: 2 / -1; height: 4rem; border-radius: 4px; -webkit-mask: linear-gradient(#000 0 0) 0 0 / 52% 1.125rem no-repeat, linear-gradient(#000 0 0) 0 1.75rem / 36% 1.125rem no-repeat, linear-gradient(#000 0 0) 0 100% / 22% 0.75rem no-repeat, linear-gradient(#000 0 0) calc(100% - var(--col-note) + 9rem) 0 / 9rem 1.75rem no-repeat; mask: linear-gradient(#000 0 0) 0 0 / 52% 1.125rem no-repeat, linear-gradient(#000 0 0) 0 1.75rem / 36% 1.125rem no-repeat, linear-gradient(#000 0 0) 0 100% / 22% 0.75rem no-repeat, linear-gradient(#000 0 0) calc(100% - var(--col-note) + 9rem) 0 / 9rem 1.75rem no-repeat; }
/* Quick Swap: under a held post's dead link, a field for another one. */
.swap { display: grid; gap: 0.375rem; margin: 0.5rem 0 1rem; padding: 0.875rem 1rem; border-radius: var(--r-sm); background: var(--held-bg); box-shadow: inset 3px 0 0 var(--held); }
.swap label { display: inline-flex; align-items: center; gap: 0.5rem; font-weight: 650; color: var(--fg); --tint: var(--held); }
.swap label .i { color: var(--held); }
.swap-why { margin: 0; font-size: 0.875rem; color: var(--fg-2); }
.swap-row { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.25rem; }
.swap-row input { flex: 1 1 16rem; min-width: 0; }

/* Skeletons: the page's own shapes, shimmering, while the first sync runs. */
.sk { display: block; border-radius: var(--r); background: linear-gradient(90deg, var(--subtle) 30%, var(--hover) 50%, var(--subtle) 70%) 0 0 / 300% 100%; animation: shimmer 1600ms ease-in-out calc(var(--i, 0) * 140ms) infinite; }
.sk-glance { height: 5.5rem; margin-bottom: 1.5rem; }
.cal-sk .cal-day { min-height: 6.5rem; }
.sk-dn { width: 1.75rem; height: 1.75rem; margin-left: auto; border-radius: 5px; }
.sk-chip { height: 44px; border-radius: 6px; }
@media (prefers-reduced-motion: reduce) { .sk { animation: none; } }
@keyframes shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }

/* Moments: a link that has just gone Stale, a hold, a restore, the first scan arriving. */
.post-new::before, .post-out::before { animation: grow 420ms var(--spring) both; transform-origin: top; }
.post-new .mark { animation: underline 600ms var(--out) 200ms both; }
.post-new .stakes, .post-out .stakes { animation: rise 360ms var(--out) 420ms both; }
.post-out { animation: lift 640ms var(--spring) both; }
.post-out::after { animation: fade 400ms ease 200ms both; }
.post-back .time time { animation: fade-to 900ms ease both; }
@keyframes grow { from { transform: scaleY(0); } }
@keyframes underline { from { text-decoration-color: transparent; } }
@keyframes lift { from { left: 0; top: 0; box-shadow: none; } }
@keyframes fade-to { from { color: var(--fresh); } }
main.arrive .post, main.arrive .day-head { animation: rise 420ms var(--out) both; }
main.arrive .post:nth-child(2) { animation-delay: 50ms; }
main.arrive .post:nth-child(3) { animation-delay: 100ms; }
main.arrive .post:nth-child(4) { animation-delay: 150ms; }
main.arrive .post:nth-child(n + 5) { animation-delay: 200ms; }

@media (hover: hover) {
  .need:hover { border-color: var(--stale-dot); background: color-mix(in srgb, var(--stale-bg) 50%, var(--surface)); }
  .need:hover .needs-go .i { transform: translateX(3px); }
  .post:hover { background: var(--raised); }
  .post-held:hover { background: var(--raised); }
  .post summary:hover, .ev-more > summary:hover { background: var(--subtle); color: var(--fg); }
  .view-switch a:hover:not([aria-current]) { color: var(--fg); background: var(--hover); }
  button.cal-chip:hover { box-shadow: inset 0 0 0 1px var(--edge); background: var(--hover); }
  button.cal-chip.is-stale:hover { background: color-mix(in srgb, var(--stale-bg) 60%, var(--hover)); }
  button.cal-chip.is-held:hover { background: color-mix(in srgb, var(--held-bg) 60%, var(--hover)); }
  .cal-more:hover { color: var(--fg); border-color: var(--edge); background: none; }
  .day-item:hover { background: var(--hover); }
}
button.cal-chip:active, .day-item:active { transform: scale(0.98); }

@media (max-width: 60rem) { :root { --day-top: var(--head); } }
@container queue (max-width: 52rem) {
  .post, .skeleton { --col-note: 15rem; grid-template-columns: 5.5rem minmax(0, 1fr) var(--col-note); gap: 0 1rem; }
  .time time { font-size: 1.375rem; }
}
@container queue (max-width: 38rem) {
  .post { grid-template-columns: minmax(0, 1fr) auto; gap: 0.5rem 0.75rem; padding: 1rem 0.75rem 1rem 1rem; }
  .copy, .note { display: contents; }
  .post > * > *, .post > * { grid-column: 1 / -1; }
  .post > .time { grid-column: 1; grid-row: 1; flex-direction: row; align-items: baseline; gap: 0.625rem; }
  .post .verdict { grid-column: 2; grid-row: 1; align-self: center; justify-self: end; max-width: 13rem; }
  .post details { order: 9; margin-top: 0; }
  .note form { margin: 0; }
  .byline { margin-top: 0; }
  .excerpt { font-size: 1.125rem; }
  .skeleton { grid-template-columns: minmax(0, 1fr); gap: 0.75rem; }
  .skeleton::after { grid-column: 1; }
  .post-held .verdict { grid-row: 2; grid-column: 1 / -1; justify-self: start; max-width: none; }
}
@media (max-width: 44rem) {
  .tl-empty { grid-template-columns: minmax(0, 1fr); gap: 1.5rem; padding: 1.5rem 1.25rem; }
  .tl-empty .ill { max-width: 15rem; }
  .glance.card { padding: 1rem; }
  .ev-head { flex-wrap: wrap; }
  .view-switch { display: flex; }
  .view-switch a { flex: 1; justify-content: center; }
}
.ev-docs { margin: 0.75rem 0 0; }
`;
