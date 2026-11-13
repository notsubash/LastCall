// The signed-out page and the Try page: the promise, the demo, how it works, the vows; the practice run and the stepped
// sample form. The demo's own styles ship with it (src/demo-stage, /demo.css).
export const HOME = `/* Kept from the old home rules, which every page loads: the timeline and settings columns read these. */
:root { --col-time: 5.5rem; --col-note: 17rem; }
/* The promise, set big with its key words in pink; the pitch and the way in on one row; the whole demo below it, all
   in the first screen at 1280 x 800 and up. */
.hero { margin-top: -1.5rem; padding-bottom: 1rem; }
.promise { font: 650 clamp(2.25rem, 1rem + 3.3vw, 3.5rem)/1.02 var(--sans); letter-spacing: -0.045em; }
.promise .true { font-style: normal; color: var(--accent); }
.hero-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem 2rem; margin-top: 1.25rem; }
.pitch { margin: 0; max-width: 34rem; font-size: 1.125rem; line-height: 1.5; color: var(--fg-2); }
.cta { display: flex; flex-wrap: wrap; gap: 0.75rem; }

/* The demo: the server-rendered poster until the script takes over, then the live stage. */
.demo { margin: 0; }
.demo-frame { position: relative; }
.demo-poster-compact { display: none; }
.demo-frame[data-live] .demo-poster { display: none; }
.demo-poster .ss-fit { margin-inline: auto; }
.demo-poster .ss-cursor { display: none; }
.demo-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 1rem; margin-top: 0.75rem; font-size: 0.875rem; color: var(--fg-3); }
.demo-foot button[aria-pressed="true"] .i { display: none; }
@media (max-width: 71.9375rem) { .demo-poster-wide { zoom: 0.82; } }
@media (max-width: 59.9375rem) { .demo-poster-wide { zoom: 0.66; } }
@media (max-width: 46.9375rem) { .demo-poster-wide { display: none; } .demo-poster-compact { display: block; } }
@media (max-width: 24.3125rem) { .demo-poster-compact { zoom: 0.9; } }

/* How it works: three steps, each with a small drawing in the logo's vocabulary. */
.how { padding: 5rem 0 1rem; scroll-margin-top: 5rem; }
.how > h2, .vows > h2, .closer h2 { font-size: clamp(1.75rem, 1.3rem + 1.6vw, 2.5rem); font-weight: 640; line-height: 1.1; letter-spacing: -0.035em; }
.how-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2rem 2.5rem; margin: 2rem 0 0; padding: 0; list-style: none; counter-reset: none; }
.how-step h3 { display: flex; align-items: center; gap: 0.625rem; margin-top: 1.25rem; font-size: 1.25rem; letter-spacing: -0.015em; }
.how-step p { margin: 0.5rem 0 0; color: var(--fg-2); }
.how-n { display: inline-grid; place-items: center; flex: none; width: 1.75rem; height: 1.75rem; border-radius: 6px; background: var(--fg); color: var(--bg); font-size: 0.875rem; font-weight: 700; font-variant-numeric: tabular-nums; }

/* The drawings: one hairline weight, the page's inks; violet for Stale, pink for a hold, green for its return. Each
   plays its little story, rests a moment on the point it makes, and plays again. Under reduced motion each stands
   still on that point. */
.how-art { display: block; width: 100%; max-width: 20rem; height: auto; aspect-ratio: 5 / 3; padding: 1rem; border-radius: var(--r); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); overflow: visible; }
.ha-line, .ha-tile, .ha-hinge, .ha-out, .ha-back, .ha-mark, .ha-stale-hinge, .ha-fresh-hinge, .ha-tick { fill: none; stroke: var(--fg); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.ha-fill { fill: var(--surface); }
.ha-tile { fill: var(--surface); }
.ha-hinge { stroke: var(--line-2); }
.ha-iris { fill: var(--accent-bg); stroke: var(--accent); stroke-width: 1.25; }
.ha-pupil { fill: var(--accent); }
.ha-perf { fill: none; stroke: var(--edge); stroke-width: 2; stroke-linecap: round; stroke-dasharray: 0 7; }
.ha-stale { fill: var(--stale-bg); stroke: var(--stale); stroke-width: 1.5; }
.ha-stale-hinge { stroke: color-mix(in srgb, var(--stale) 45%, transparent); }
.ha-mark { stroke: var(--stale); stroke-width: 2.5; }
.ha-fresh { fill: var(--fresh-bg); stroke: var(--fresh); stroke-width: 1.5; }
.ha-fresh-hinge { stroke: color-mix(in srgb, var(--fresh) 45%, transparent); }
.ha-tick { stroke: var(--fresh); stroke-width: 2.25; }
.ha-face-fresh { opacity: 0; }
.ha-turn, .ha-eye { transform-box: fill-box; transform-origin: 50% 50%; }
.ha-gap { fill: none; stroke: var(--edge); stroke-width: 1.5; stroke-dasharray: 4 3.5; }
.ha-out { stroke: var(--held); }
.ha-back { stroke: var(--fresh); }
.ha-post rect { fill: var(--accent-hi); }
.ha-look { translate: -4px 0; }

@media (prefers-reduced-motion: no-preference) {
  /* Watch, 6 s: the board flips row by row while the eyes read it, left then down; a blink; a rest. */
  .ha-flap { transform-box: fill-box; transform-origin: 50% 50%; animation: ha-flip 6s var(--spring) calc(var(--i) * 110ms) infinite both; }
  .ha-look { animation: ha-read 6s var(--travel) infinite both; }
  .ha-eye { animation: ha-blink 6s ease infinite both; }
  /* Notice, 5 s: Fresh, then the flap turns to Stale and rests there; it turns back before the next go. */
  .ha-turn { animation: ha-turn 5s var(--spring) infinite both; }
  .ha-face-fresh { animation: ha-fresh 5s steps(1) infinite both; }
  .ha-face-stale { animation: ha-stale 5s steps(1) infinite both; }
  /* Hold and restore, 6.4 s: the post leaves for the tray, waits, comes back home, and rests. */
  .ha-post { animation: ha-trip 6.4s var(--travel) infinite both; }
  .ha-gap { animation: ha-gap 6.4s ease infinite both; }
  .ha-out { animation: ha-show 6.4s ease infinite both; }
  .ha-back { animation: ha-back 6.4s ease infinite both; }
  @supports (animation-timeline: view()) {
    .how-step, .vow-list li, .reads-list li { animation: rise both linear; animation-timeline: view(); animation-range: entry 0% entry 60%; }
  }
}
@keyframes ha-flip { 0%, 6% { transform: none; } 10% { transform: scaleY(0.1); } 15%, 100% { transform: none; } }
/* The eyes look at the board (left), read down its three rows, come back to the middle, and rest */
@keyframes ha-read { 0%, 8% { translate: 0 0; } 18%, 30% { translate: -4px -2.5px; } 40%, 50% { translate: -4px 0; } 60%, 68% { translate: -4px 2.5px; } 80%, 100% { translate: 0 0; } }
@keyframes ha-blink { 0%, 84% { transform: none; } 87% { transform: scaleY(0.1); } 90%, 100% { transform: none; } }
@keyframes ha-turn { 0%, 18% { transform: none; } 24% { transform: scaleY(0.05); } 30%, 84% { transform: none; } 89% { transform: scaleY(0.05); } 94%, 100% { transform: none; } }
@keyframes ha-fresh { 0% { opacity: 1; } 24% { opacity: 0; } 89% { opacity: 1; } }
@keyframes ha-stale { 0% { opacity: 0; } 24% { opacity: 1; } 89% { opacity: 0; } }
/* The post leaves its slot (91, 81) for the tray and comes back home */
@keyframes ha-trip { 0%, 8% { translate: -59px 57px; } 28%, 52% { translate: 0 0; } 74%, 100% { translate: -59px 57px; } }
@keyframes ha-gap { 0%, 12% { opacity: 0; } 22%, 62% { opacity: 1; } 72%, 100% { opacity: 0; } }
@keyframes ha-show { 0%, 8% { opacity: 0; } 18%, 50% { opacity: 1; } 60%, 100% { opacity: 0; } }
@keyframes ha-back { 0%, 52% { opacity: 0; } 62%, 84% { opacity: 1; } 94%, 100% { opacity: 0; } }

/* What Lastcall can read: a board of sources, each with what turns it Stale, as split-flap tiles. */
.reads { padding: 4.5rem 0 1rem; }
.reads-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 0.75rem 2rem; }
.reads-head h2 { font-size: clamp(1.75rem, 1.3rem + 1.6vw, 2.5rem); font-weight: 640; line-height: 1.1; letter-spacing: -0.035em; }
.reads-head p { margin: 0; max-width: 30rem; color: var(--fg-2); }
.reads-list { display: grid; margin: 2rem 0 0; padding: 0; list-style: none; border-radius: var(--r); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); overflow: hidden; }
.reads-list li { display: grid; grid-template-columns: 2.75rem minmax(0, 1fr) auto; align-items: center; gap: 0.5rem 1.25rem; padding: 1rem 1.25rem; }
.reads-list li + li { border-top: 1px solid var(--line); }
/* One tile per row, the same size everywhere, each kind of source in its own colour. */
.reads-tile { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: var(--r-sm); background: var(--surface); box-shadow: inset 0 0 0 1px var(--line); }
.reads-tile .i { width: 1.375rem; height: 1.375rem; }
.reads-cant .reads-tile { color: var(--fg-3); --tint: var(--fg-3); }
.reads-name { display: flex; flex-direction: column; gap: 0.125rem; min-width: 0; }
.reads-name strong { font-weight: 600; }
.reads-name span { font-size: 0.9375rem; color: var(--fg-2); }
.reads-stale { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.375rem; }
/* What turns a post Stale, as split-flap tiles: white letters on black in both themes, a departures board's own look. */
.flap-chip { position: relative; display: inline-flex; align-items: center; min-height: 1.75rem; padding: 0 0.625rem; border-radius: 5px; font-size: 0.8125rem; font-weight: 650; letter-spacing: 0.01em; color: #fafafa; white-space: nowrap;
  background: linear-gradient(#1f1f1f 0 calc(50% - 0.5px), #000 calc(50% - 0.5px) calc(50% + 0.5px), #171717 calc(50% + 0.5px)); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.1); }
.flap-chip.is-quiet { color: var(--fg-2); background: none; box-shadow: inset 0 0 0 1px var(--line-2); }
.reads-cant .reads-name strong { color: var(--fg-2); }
@media (max-width: 44rem) {
  .reads-list li { grid-template-columns: auto minmax(0, 1fr); padding: 1rem; }
  .reads-stale { grid-column: 2; justify-content: flex-start; }
}

/* The platforms by name, in words: one column per kind of page, the names in the text colour. No marks. */
.platforms { margin-top: 2.5rem; }
.platform-groups { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1.5rem 2rem; margin: 0; padding: 1.5rem; border-radius: var(--r); box-shadow: inset 0 0 0 1px var(--line); }
.platform-groups dt { margin: 0 0 0.5rem; font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); }
.platform-groups dd { margin: 0; }
.platform-groups ul { margin: 0; padding: 0; list-style: none; }
.platform-groups li { margin: 0; padding: 0.1875rem 0; font-weight: 500; color: var(--fg); }
.platforms-note { max-width: 44rem; margin: 1rem 0 0; font-size: 0.9375rem; line-height: 1.55; color: var(--fg-3); }
.proof-line { display: flex; align-items: center; gap: 0.5rem; margin: 1rem 0 0; font-size: 0.9375rem; color: var(--fg-2); }
.proof-line .i { flex: none; color: var(--fresh); }
.proof-line b { color: var(--fg); font-variant-numeric: tabular-nums; }
.proof-line a { color: var(--fg); }
@media (max-width: 44rem) { .platform-groups { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 1.25rem; } }

/* The vows: a crisp row, each an icon, a line and a reason. Then the one number Lastcall can show. */
.vows { padding: 4.5rem 0 1rem; }
.vow-list { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; margin: 2rem 0 0; padding: 0; list-style: none; border-block: 1px solid var(--line); }
.vow-list li { padding: 1.5rem 1.75rem 1.75rem 0; }
.vow-list li + li { padding-left: 1.75rem; border-left: 1px solid var(--line); }
.vow-list .i { width: 1.75rem; height: 1.75rem; color: var(--accent); --tint: var(--accent); }
.vow-list h3 { margin-top: 0.875rem; font-size: 1.125rem; }
.vow-list p { margin: 0.375rem 0 0; color: var(--fg-2); }
.proof { display: flex; align-items: flex-start; gap: 0.625rem; margin: 1.5rem 0 0; max-width: none; color: var(--fg-2); }
.proof .i { margin-top: 0.15em; color: var(--fresh); --tint: var(--fresh); }
.proof strong { color: var(--fg); font-weight: 600; }

.closer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1.5rem 2rem; margin-top: 4.5rem; padding: 2rem 2.5rem; border-radius: var(--r); background: var(--raised); box-shadow: var(--e-raised); }
.closer p { margin: 0.5rem 0 0; color: var(--fg-2); }

/* ---- The Try page: two parts, each a heading with one line; the practice run, then the stepped form ---- */

.try-head p { margin-top: 0.5rem; color: var(--fg-2); font-size: 1.125rem; }
.try-part { margin-top: 3rem; }
.try-part-head { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 1rem; margin-bottom: 1.25rem; }
.try-part-head h2 { font-size: 1.5rem; letter-spacing: -0.025em; }
.try-part-head p { margin: 0; color: var(--fg-2); }
.safe { display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.25rem 0.75rem 0.25rem 0.5rem; border-radius: 999px; background: var(--fresh-bg); color: var(--fresh); font-size: 0.875rem; font-weight: 600; --tint: var(--fresh); }

/* The practice run: a step rail, a caption that says what to press and where, the scene, a reset. */
.practice-frame { position: relative; }
.practice-frame[data-live] .practice-still { display: none; }
.practice-still { padding: 1.25rem 1.5rem; border: 1px dashed var(--line-2); border-radius: var(--r); color: var(--fg-2); }
.practice-steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 0.5rem; margin: 0 0 1rem; padding: 0; list-style: none; counter-reset: none; }
.practice-steps li { display: flex; align-items: center; gap: 0.5rem; min-height: 2.75rem; padding: 0 0.75rem; border-radius: var(--r-sm); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); font-size: 0.875rem; font-weight: 600; color: var(--fg-3); transition: background-color 200ms ease, color 200ms ease, box-shadow 200ms ease; }
.practice-n { display: inline-grid; place-items: center; flex: none; width: 1.5rem; height: 1.5rem; border-radius: 50%; box-shadow: inset 0 0 0 1.5px currentColor; font-size: 0.75rem; font-variant-numeric: tabular-nums; transition: background-color 200ms ease, color 200ms ease; }
.practice-steps li[aria-current="step"] { background: var(--surface); color: var(--fg); box-shadow: inset 0 0 0 1.5px var(--accent); }
.practice-steps li[aria-current="step"] .practice-n { background: var(--accent); color: var(--on-accent); box-shadow: none; }
.practice-steps li[data-done] { color: var(--fg-2); }
.practice-steps li[data-done] .practice-n { background: var(--fg); color: var(--bg); box-shadow: none; }
.practice-caption { display: flex; flex-wrap: wrap; align-items: center; gap: 0.625rem; min-height: 2rem; margin: 0 0 1rem; font-size: 1.125rem; font-weight: 600; color: var(--fg); }
/* After signing out: one calm line above the hero, that settles in. */
.signed-out { margin: 0 0 1.5rem; animation: rise 420ms var(--out) 200ms both; }
.practice-foot { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 0.75rem; margin-top: 0.75rem; }
/* The Try page's map: its two parts as two cards up front, each a link down to its part. */
.try-map { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; margin: 1.25rem 0 0; padding: 0; list-style: none; }
.try-map li + li { margin-top: 0; }
.try-map a { display: flex; align-items: center; gap: 0.875rem; height: 100%; padding: 0.875rem 1rem; border-radius: var(--r); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); color: var(--fg); text-decoration: none; transition: box-shadow 150ms ease; }
.try-map a:hover { box-shadow: inset 0 0 0 1.5px var(--accent); }
.try-map a[aria-current="page"] { background: var(--surface); box-shadow: inset 0 0 0 2px var(--accent); cursor: default; }
.try-map a[aria-current="page"] .step { background: var(--accent); color: var(--on-accent); }
.try-back { margin: 0 0 0.5rem; }
.try-back a { display: inline-flex; align-items: center; gap: 0.375rem; color: var(--fg-2); font-size: 0.875rem; font-weight: 500; text-decoration: none; }
.try-back a:hover { color: var(--fg); text-decoration: underline; }
.try-back .i { width: 1rem; height: 1rem; }
.try-map a > span:not(.step) { display: grid; gap: 0.125rem; flex: 1; }
.try-map small { font-size: 0.8125rem; color: var(--fg-2); }
.try-map .i { width: 1.125rem; height: 1.125rem; color: var(--accent); }
.try-part { scroll-margin-top: 1.5rem; }
#trial-title, #practice-title { scroll-margin-top: 1.5rem; }
@media (max-width: 44rem) { .try-map { grid-template-columns: minmax(0, 1fr); } }

/* The real trial: numbered steps; choices are cards (logo, name, detail); the chosen one has a pink edge. */
.trial { display: grid; gap: 2rem; }
.trial fieldset { display: grid; gap: 0.75rem; }
.trial legend { display: flex; align-items: center; gap: 0.625rem; margin-bottom: 0.75rem; font-size: 1.125rem; font-weight: 600; }
.trial .step { background: var(--fg); color: var(--bg); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); gap: 0.75rem; }
.pick { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: start; gap: 0 0.75rem; padding: 1rem; border-radius: var(--r); background: var(--surface); box-shadow: var(--e-raised); cursor: pointer; transition: box-shadow 150ms ease, background-color 150ms ease; }
.pick { align-items: center; }
.pick input { margin: 0; }
.pick-logo { display: grid; place-items: center; width: 2.5rem; height: 2.5rem; border-radius: 10px; background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); color: var(--fg-2); }
.pick-logo .brand-mark, .pick-logo .i { width: 1.375rem; height: 1.375rem; }
.pick-logo .brand-tile { width: 1.5rem; height: 1.5rem; font-size: 0.8125rem; }
.pick-text { display: flex; flex-direction: column; min-width: 0; padding-top: 0.125rem; }
.pick-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; overflow-wrap: normal; font-size: 1rem; font-weight: 600; line-height: 1.35; color: var(--fg); }
.pick-sub { font-size: 0.875rem; line-height: 1.4; color: var(--fg-3); }
.pick:has(input:checked) { box-shadow: inset 0 0 0 2px var(--accent); background: color-mix(in srgb, var(--accent-bg) 40%, var(--surface)); }
.pick:has(input:checked) .pick-logo { color: var(--accent); --tint: var(--accent); }
.pick:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.pick:has(input:disabled) { cursor: not-allowed; opacity: 0.6; box-shadow: inset 0 0 0 1px var(--line); }
/* A demo item: name on top, its states as small chips, the shop link pinned to the foot, so every card lines up. */
.pick-item { display: flex; flex-direction: column; align-items: stretch; gap: 0.75rem; }
.pick-row { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
.pick-item input { margin: 0; flex: none; }
.pick-states { display: flex; flex-wrap: wrap; gap: 0.375rem; }
.pick-state { padding: 0.125rem 0.5rem; border-radius: 999px; background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); font-size: 0.8125rem; font-weight: 500; color: var(--fg-2); }
.pick-item .pick-shop { margin: auto 0 -0.5rem; }
.pick-shop { align-self: flex-start; display: inline-flex; align-items: center; gap: 0.25rem; min-height: 2.25rem; margin-bottom: -0.5rem; font-size: 0.875rem; font-weight: 500; }
.pick-shop .i { width: 1rem; height: 1rem; }
.auto-hold { display: flex; align-items: flex-start; gap: 0.875rem; max-width: 44rem; }
.auto-hold label { font-weight: 600; }
.auto-hold small { display: block; margin-top: 0.25rem; font-size: 0.875rem; color: var(--fg-2); }
.trial .submit { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; margin: 0.5rem 0 0; }
.try-next { display: grid; gap: 0.5rem; margin: 0; padding: 0; max-width: 46rem; list-style: none; }
.try-next li { display: flex; align-items: flex-start; gap: 0.75rem; padding: 1rem 1.25rem; border-radius: var(--r); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); }
.try-next li > span:last-child { max-width: 40rem; }
.try-window { display: flex; align-items: flex-start; gap: 0.5rem; max-width: 46rem; margin: -0.25rem 0 1.5rem; color: var(--fg-2); font-size: 0.9375rem; }
.try-window .i { margin-top: 0.15em; color: var(--fg-3); }
.samples { display: grid; gap: 0.75rem; margin: 0 0 2.5rem; padding: 1.25rem 1.5rem; }
.samples h2 { margin: 0; font-size: 1.125rem; }
.samples > p { margin: 0; max-width: 46rem; color: var(--fg-2); }
.sample-list { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
.sample-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; padding: 0.75rem 0; border-top: 1px solid var(--line); }
.sample-name { flex: 1 1 12rem; min-width: 0; font-weight: 600; }
.sample-name small { display: block; font-weight: 400; font-size: 0.875rem; color: var(--fg-3); }
.cleanup { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; margin-top: 3rem; padding-top: 1.5rem; border-top: 1px solid var(--line); }
.cleanup p { margin: 0; color: var(--fg-2); }
@media (hover: hover) { .pick:hover:not(:has(input:disabled)) { background: var(--raised); } }

@media (max-width: 60rem) {
  .how-steps, .vow-list { grid-template-columns: minmax(0, 1fr); }
  .vow-list li, .vow-list li + li { padding: 1.25rem 0; border-left: 0; }
  .vow-list li + li { border-top: 1px solid var(--line); }
  .how-art { max-width: 18rem; }
  .practice-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .closer { padding: 1.75rem 1.25rem; }
}

/* Docs (/docs): the page list sticks on the left, the article reads in a measure on the right; on a phone the list
   becomes a row of chips above the article. Tables keep to the measure and scroll sideways on their own if they must. */
.docs { display: grid; grid-template-columns: 14rem minmax(0, 1fr); gap: 3rem; align-items: start; padding: 2.5rem 0 4rem; }
.docs-nav { position: sticky; top: 5rem; }
.docs-nav-title { margin: 0 0 0.75rem; padding-left: 0.75rem; font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); }
.docs-nav ul { display: grid; gap: 0.125rem; margin: 0; padding: 0; list-style: none; }
.docs-nav li + li { margin-top: 0; }
.docs-nav a { display: flex; align-items: center; gap: 0.625rem; min-height: 2.5rem; padding: 0 0.75rem; border-radius: var(--r-sm); color: var(--fg-2); font-size: 0.9375rem; font-weight: 500; text-decoration: none; }
.docs-nav a:hover { background: var(--hover); color: var(--fg); }
.docs-nav a .i { width: 1.125rem; height: 1.125rem; flex: none; }
.docs-nav a[aria-current] { background: var(--raised); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line); --tint: var(--accent); }
.docs-nav a[aria-current] .i { color: var(--accent); }
.docs-body h1 { margin: 0; }
.docs-lede { margin: 0.75rem 0 0; font-size: 1.1875rem; line-height: 1.5; color: var(--fg-2); }
/* One measure for everything in an article: paragraphs, lists and tables share the same left and right edges. */
.docs-body { max-width: 46rem; }
.docs-body > p, .docs-body li { max-width: none; }
.docs-body ol, .docs-body ul { padding-left: 1.25rem; }
.docs-body li::marker { color: var(--fg-3); }
.docs-body table { width: 100%; font-size: 0.9375rem; }
.docs-body th { white-space: nowrap; }
.docs-service { display: flex; align-items: center; gap: 0.625rem; }
.prose pre { margin: 0.75rem 0 0; padding: 0.75rem 1rem; border-radius: var(--r-sm); background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); }
.prose pre code { padding: 0; border: 0; background: none; white-space: pre-wrap; overflow-wrap: anywhere; }
.owner-prompt { display: block; width: 100%; margin-top: 1rem; padding: 1rem; border-radius: var(--r-sm); background: var(--subtle); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line); border: 0; font: 500 0.8125rem/1.6 var(--mono); resize: vertical; }
.docs-service .chat-logo { width: 1.375rem; height: 1.375rem; }
.docs-pager { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin-top: 3.5rem; padding-top: 1.5rem; border-top: 1px solid var(--line); }
.docs-pager a { display: grid; gap: 0.25rem; padding: 1rem 1.25rem; border-radius: var(--r); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); color: var(--fg); font-weight: 600; text-decoration: none; }
.docs-pager a:hover { box-shadow: inset 0 0 0 1.5px var(--accent); }
.docs-pager a span { font-size: 0.8125rem; font-weight: 500; color: var(--fg-3); }
.docs-next { grid-column: 2; text-align: right; }
@media (max-width: 56rem) {
  .docs { grid-template-columns: minmax(0, 1fr); gap: 1.5rem; padding-top: 1.5rem; }
  .docs-nav { position: static; }
  .docs-nav-title { display: none; }
  .docs-nav ul { display: flex; gap: 0.5rem; overflow-x: auto; scrollbar-width: none; }
  .docs-nav a { flex: none; background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); border-radius: 999px; }
  .docs-nav a[aria-current] { box-shadow: inset 0 0 0 1.5px var(--accent); }
}
`;
