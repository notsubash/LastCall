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

/* The drawings: one hairline weight, the page's inks; yellow for Stale, pink for a hold, green for its return. Each
   plays once as it scrolls into view (or on load), and stands still, showing its point, under reduced motion. */
.how-art { display: block; width: 100%; max-width: 20rem; height: auto; aspect-ratio: 5 / 3; padding: 1rem; border-radius: var(--r); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); overflow: visible; }
.ha-line, .ha-tile, .ha-hinge, .ha-out, .ha-back, .ha-mark, .ha-stale-hinge { fill: none; stroke: var(--fg); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.ha-fill { fill: var(--surface); }
.ha-tile { fill: var(--surface); }
.ha-hinge { stroke: var(--line-2); }
.ha-pupil { fill: var(--fg); }
.ha-perf { fill: none; stroke: var(--edge); stroke-width: 2; stroke-linecap: round; stroke-dasharray: 0 7; }
.ha-stale { fill: var(--stale-bg); stroke: var(--stale); stroke-width: 1.5; }
.ha-stale-hinge { stroke: color-mix(in srgb, var(--stale) 45%, transparent); }
.ha-mark { stroke: var(--stale); stroke-width: 2.5; }
.ha-turn { transform-box: fill-box; transform-origin: 50% 50%; }
.ha-gap { fill: none; stroke: var(--edge); stroke-width: 1.5; stroke-dasharray: 4 3.5; }
.ha-out { stroke: var(--held); }
.ha-back { stroke: var(--fresh); }
.ha-post rect { fill: var(--accent-hi); }

@media (prefers-reduced-motion: no-preference) {
  .ha-flap { transform-box: fill-box; transform-origin: 50% 50%; animation: ha-flip 700ms var(--spring) calc(400ms + var(--i) * 90ms) both; }
  .ha-pupil { animation: ha-read 2.4s var(--travel) 300ms both; }
  .ha-eye { transform-box: fill-box; transform-origin: 50% 50%; animation: ha-blink 240ms ease 2.8s both; }
  .ha-turn { animation: ha-turn 900ms var(--spring) 600ms both; }
  .ha-post { animation: ha-trip 3.2s var(--travel) 300ms both; }
  .ha-gap { animation: ha-gap 3.2s ease 300ms both; }
  .ha-out { animation: ha-show 3.2s ease 300ms both; }
  .ha-back { animation: ha-back 3.2s ease 300ms both; }
  @supports (animation-timeline: view()) {
    .how-step, .vow-list li { animation: rise both linear; animation-timeline: view(); animation-range: entry 0% entry 60%; }
  }
}
@keyframes ha-flip { 0%, 40% { transform: none; } 55% { transform: scaleY(0.1); } 100% { transform: none; } }
@keyframes ha-read { 0% { translate: 0 -5px; } 30% { translate: -2px -5px; } 60% { translate: -2px 1px; } 100% { translate: -2px 5px; } }
@keyframes ha-blink { 50% { transform: scaleY(0.1); } }
@keyframes ha-turn { 0%, 30% { transform: none; } 50% { transform: scaleY(0.05); } 100% { transform: none; } }
/* Hold: the post leaves its slot (91, 81) for the tray; restore: it comes back. It ends home, with both arrows left
   to say where it went. */
@keyframes ha-trip { 0%, 15% { translate: -59px 57px; } 40%, 62% { translate: 0 0; } 88%, 100% { translate: -59px 57px; } }
@keyframes ha-gap { 0%, 22% { opacity: 0; } 34%, 70% { opacity: 1; } 84%, 100% { opacity: 0; } }
@keyframes ha-show { 0%, 12% { opacity: 0; } 30%, 100% { opacity: 1; } }
@keyframes ha-back { 0%, 62% { opacity: 0; } 80%, 100% { opacity: 1; } }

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

/* The practice run: a step rail, a caption that says what to press, the scene (its hint points at the button), a reset. */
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
.practice-caption { min-height: 1.5em; margin: 0 0 1rem; font-size: 1.125rem; font-weight: 600; color: var(--fg); }
.practice-foot { display: flex; justify-content: flex-end; margin-top: 0.75rem; }

/* The real trial: numbered steps; choices are cards (logo, name, detail); the chosen one has a pink edge. */
.trial { display: grid; gap: 2rem; }
.trial fieldset { display: grid; gap: 0.75rem; }
.trial legend { display: flex; align-items: center; gap: 0.625rem; margin-bottom: 0.75rem; font-size: 1.125rem; font-weight: 600; }
.trial .step { background: var(--fg); color: var(--bg); }
.cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr)); gap: 0.75rem; }
.pick { display: grid; grid-template-columns: auto auto minmax(0, 1fr); align-items: start; gap: 0 0.75rem; padding: 1rem; border-radius: var(--r); background: var(--surface); box-shadow: var(--e-raised); cursor: pointer; transition: box-shadow 150ms ease, background-color 150ms ease; }
.pick input { margin-top: 0.625rem; }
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
.pick-shop { align-self: flex-start; display: inline-flex; align-items: center; gap: 0.25rem; min-height: 2.25rem; margin-bottom: -0.5rem; font-size: 0.875rem; font-weight: 500; }
.pick-shop .i { width: 1rem; height: 1rem; }
.auto-hold { display: flex; align-items: flex-start; gap: 0.875rem; max-width: 44rem; }
.auto-hold label { font-weight: 600; }
.auto-hold small { display: block; margin-top: 0.25rem; font-size: 0.875rem; color: var(--fg-2); }
.trial .submit { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; margin: 0.5rem 0 0; }
.then { display: flex; align-items: center; gap: 0.75rem; margin: 0; max-width: 46rem; padding: 1rem 1.25rem; border-radius: var(--r); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); }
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
`;
