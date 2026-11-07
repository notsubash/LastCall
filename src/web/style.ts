// One stylesheet for every page. The queue is a proof on the desk, and Lastcall only ever writes in the margin. Serif is
// always the user's own words; sans is always Lastcall. Three columns on every page: the time, the copy, and the margin.
// A Fresh post carries no mark at all. Red means "this needs you" and nothing else, so a calm queue has no red on it.
// No fixed widths on text, so nothing overflows at 360 px. Buttons and rows are at least 44 px tall.
export const STYLE = `@font-face { font-family: "Sofia Sans"; src: url(/fonts/sofia-sans.woff2) format("woff2"); font-weight: 1 1000; font-display: swap; }
:root { color-scheme: light; --paper: #f2f3f1; --raised: #fbfbfa; --ink: #15181a; --ink-2: #464b50; --ink-3: #5c6267; --rule: rgb(21 24 26 / 0.16); --edge: #6d7378;
  --red: #b3261b; --sans: "Sofia Sans", system-ui, sans-serif; --serif: Georgia, "Noto Serif", "Droid Serif", serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; --time: 7rem; --note: 20rem; --edge-pad: 2rem; --out: cubic-bezier(0.22, 1, 0.36, 1); }
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; font: 400 1.0625rem/1.5 var(--sans); color: var(--ink); background: var(--paper);
  overflow-wrap: anywhere; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
::selection { background: var(--ink); color: var(--paper); }
a { color: inherit; text-decoration-thickness: 1px; text-underline-offset: 0.18em; }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
h1, h2, h3, legend { margin: 0; font-weight: 500; text-wrap: balance; hyphens: none; }
h1 { font-size: 2.5rem; line-height: 1.1; letter-spacing: -0.01em; }
h2 { font-size: 1.5rem; line-height: 1.25; }
h3, legend { font-size: 1.0625rem; line-height: 1.5; font-weight: 600; }
p { margin: 0.5rem 0; max-width: 68ch; text-wrap: pretty; }
ul { margin: 0.5rem 0; padding-left: 1.25rem; }
code { font: 0.875em var(--mono); }
.skip { position: absolute; left: 1rem; top: -4rem; z-index: 1; padding: 0.5rem 1rem; background: var(--ink); color: var(--paper); }
.skip:focus { top: 0.5rem; }
.sr { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }

/* The page: a masthead, then the three columns. */
.masthead { border-bottom: 1px solid var(--rule); }
.masthead-in, main, footer { width: 100%; max-width: 76rem; margin: 0 auto; padding-inline: var(--edge-pad); }
.masthead-in { display: grid; grid-template-columns: var(--time) minmax(0, 1fr); align-items: center; min-height: 3.5rem; }
.brand { display: inline-flex; align-items: center; gap: 0.25rem; min-height: 44px; font-weight: 600; text-decoration: none; }
.brand svg { flex: none; width: 1.75rem; height: 1.75rem; margin-left: -0.25rem; }
.masthead nav { display: flex; gap: 1.5rem; }
.masthead nav a { display: inline-flex; flex: none; align-items: center; min-height: 44px; color: var(--ink-2); text-decoration: none; overflow-wrap: normal; white-space: nowrap; transition: color 120ms ease; }
.masthead nav a[aria-current="page"] { color: var(--ink); box-shadow: inset 0 -2px 0 var(--ink); }
main { flex: 1; display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); align-content: start; padding-block: 2.5rem 3rem; }
main > * { grid-column: 2; min-width: 0; }
main > .wide { grid-column: 1 / -1; }
footer { display: grid; grid-template-columns: var(--time) minmax(0, 1fr); max-width: none; padding-block: 1rem 2rem; padding-inline: max(var(--edge-pad), calc((100% - 72rem) / 2)); border-top: 1px solid var(--rule); font-size: 0.875rem; color: var(--ink-3); }
footer > * { grid-column: 2; }
footer p { max-width: none; margin: 0; }
footer a, .plain { display: inline-block; padding-block: 0.75rem; }
.links { display: flex; flex-wrap: wrap; gap: 0 1.5rem; }
.ruled { background: linear-gradient(var(--rule), var(--rule)) no-repeat calc(100% - var(--note) + 1px) 0 / 1px 100%; }

/* Controls. Square-cornered: a proof has no rounded edges. */
button, .button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0.5rem 1rem; border: 1px solid var(--ink); border-radius: 2px;
  background: transparent; color: var(--ink); font: 500 1.0625rem/1.2 var(--sans); text-decoration: none; cursor: pointer; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, transform 120ms ease; }
button:active:not(:disabled), .button:active { transform: scale(0.98); }
.primary { background: var(--ink); color: var(--paper); }
.danger { border-color: var(--red); color: var(--red); }
button:disabled { border-color: transparent; background: var(--rule); color: var(--ink-2); cursor: not-allowed; }
form { margin: 0; }
main > form, main > div > form { margin-top: 1rem; }
strong { font-weight: 500; }
fieldset { margin: 0 0 2rem; padding: 0; border: 0; min-width: 0; }
legend { padding: 0 0 0.5rem var(--time); }
input[type="radio"], input[type="checkbox"] { width: 1.5rem; height: 1.5rem; margin: 0; accent-color: var(--ink); flex: none; cursor: pointer; }
input:disabled { cursor: not-allowed; }
select { min-height: 44px; max-width: 100%; padding: 0 0.5rem; font: inherit; color: var(--ink); background: var(--raised); border: 1px solid var(--edge); border-radius: 2px; }
.line { display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); align-items: stretch; border-top: 1px solid var(--rule); }
.line:last-of-type { border-bottom: 1px solid var(--rule); }
.line > * { min-width: 0; }
.slot { display: flex; align-items: center; min-height: 44px; }
.choice { display: flex; align-items: center; min-height: 44px; padding-right: 2rem; cursor: pointer; }
.line:has(input:disabled) .choice { color: var(--ink-2); cursor: not-allowed; }
.aside { padding: 0.75rem 0 0.75rem 1.25rem; font-size: 0.875rem; line-height: 1.45; color: var(--ink-2); }
.aside a { display: inline-flex; align-items: center; min-height: 44px; }
.aside:has(a) { padding-block: 0; }
.submit { margin: 1rem 0 0 var(--time); }
.notice { max-width: none; margin: 0 0 1.5rem; padding: 0.125rem 0 0.125rem 1rem; border-left: 2px solid var(--ink); }
.notice-bad { border-left-color: var(--red); }
.quiet { color: var(--ink-2); font-size: 0.875rem; }
.isolate { margin-top: 3rem; }
.step { display: inline-block; width: var(--time); font-weight: 500; color: var(--ink-3); font-variant-numeric: tabular-nums; }
legend .step { margin-left: calc(-1 * var(--time)); }
.submit:has(.step) { margin-left: 0; display: flex; align-items: center; }
.then { display: flex; max-width: none; margin: 1.5rem 0 0; padding-right: calc(var(--note) + 2rem); color: var(--ink-2); }
.then .step { flex: none; }
.spaced { margin-top: 1.5rem; }
.spaced + h2 { margin-top: 3rem; }
.zone { gap: 1rem; flex-wrap: wrap; padding-block: 0.25rem; }
.orgs { margin-top: 2rem; }
.org { padding: 0.75rem 2rem 0.75rem 0; }
.org p { margin: 0.125rem 0 0; color: var(--ink-2); }
.orgs .aside form + form { margin-top: 0.5rem; }
.run { margin-top: 1.5rem; }
.run p { margin: 0; }
.empty { margin: 1rem 0 0; }
.empty .button { margin-top: 1rem; }
section > h2, main > h2 { margin-top: 2.5rem; }
main > h1 + p, main > h1 + .notice { margin-top: 1rem; }
.message { max-width: 34rem; }
.message svg { display: block; width: 3rem; height: 3rem; margin: 0 0 1rem -0.5rem; }
.message .button { margin-top: 0.5rem; }
.summary-list { margin: 1.5rem 0; border-bottom: 1px solid var(--rule); }
.summary-list > div { display: grid; grid-template-columns: 7rem minmax(0, 1fr); gap: 0 1rem; padding: 0.75rem 0; border-top: 1px solid var(--rule); }
.summary-list dt { color: var(--ink-2); }
.summary-list dd { margin: 0; }
.words { font-family: var(--serif); }

/* Tables: hairlines only, numbers on the right. */
table, .time, .tally, .times, .evidence { font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
th { padding: 0.5rem 1.5rem 0.5rem 0; text-align: left; font-size: 0.875rem; font-weight: 500; color: var(--ink-2); border-bottom: 1px solid var(--ink); }
td { padding: 0.75rem 1.5rem 0.75rem 0; vertical-align: top; border-bottom: 1px solid var(--rule); }
th:last-child, td:last-child { padding-right: 0; }
.num { text-align: right; }
.stack td:first-child { overflow-wrap: normal; white-space: nowrap; }
progress { display: block; width: 100%; height: 0.25rem; margin: 0.5rem 0 0; appearance: none; border: 0; background: var(--rule); accent-color: var(--ink); }
progress::-webkit-progress-bar { background: var(--rule); }
progress::-webkit-progress-value { background: var(--ink); }
progress::-moz-progress-bar { background: var(--ink); }

/* The board: the queue in one sentence, the way to whatever needs you, and the tally in the margin. */
.board { display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); padding-bottom: 1.5rem; }
.board-copy { grid-column: 2; padding-right: 2rem; }
.board-note { grid-column: 3; padding: 0.375rem 0 0 1.25rem; font-size: 0.875rem; line-height: 1.45; color: var(--ink-2); }
.needs { margin: 1rem 0 0; padding: 0; list-style: none; }
.needs a { display: flex; align-items: center; min-height: 32px; color: var(--red); }
.scan { margin-top: 1rem; color: var(--ink-2); }
.tally { margin: 0; padding: 0; list-style: none; }
.times { margin: 0.75rem 0 0; }
.times span { display: block; }

/* The proof: one row per post. */
.day h2 { padding: 1.5rem 0 0.5rem; font-size: 1.0625rem; font-weight: 600; line-height: 1.5; border-bottom: 1px solid var(--ink); margin: 0; }
ul.posts { list-style: none; margin: 0; padding: 0; }
.post { display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); border-bottom: 1px solid var(--rule); scroll-margin-top: 4.5rem; }
.post:target { background: var(--raised); }
.time { position: relative; margin: 0; padding: 0.75rem 0; line-height: 1.625rem; font-weight: 500; color: var(--ink-2); }
.copy { min-width: 0; padding: 0.75rem 2rem 0.75rem 0; overflow-x: clip; }
.excerpt { margin: 0; max-width: none; font: 400 1.0625rem/1.625rem var(--serif); }
.byline { display: flex; flex-wrap: wrap; gap: 0 0.75rem; margin: 0.125rem 0 0; max-width: none; font-size: 0.875rem; color: var(--ink-3); }
.tag { font: 0.8125rem var(--mono); color: var(--ink-2); }
.note { position: relative; min-width: 0; padding: 0.75rem 0 0.75rem 1.25rem; border-left: 1px solid transparent; }
.verdict { margin: 0; padding-right: 5rem; line-height: 1.625rem; color: var(--ink-2); text-wrap: balance; }
.post-nolink .verdict { color: var(--ink-3); }
.post-query .verdict::before { content: "?" / ""; margin-right: 0.375rem; font-weight: 600; }
.post-stale .time, .post-stale .verdict { color: var(--red); }
.post-stale .verdict, .post-held .verdict { font-weight: 500; }
.post-stale .note { border-left-color: var(--red); }
.post-held .verdict { color: var(--ink); }
.post-held .excerpt, .post-held .time { color: var(--ink-2); }
.post-held .copy { position: relative; align-self: start; overflow-x: visible; }
.post-held .copy::before { content: ""; position: absolute; top: 0.875rem; bottom: 0.875rem; left: -0.875rem; width: 0.375rem; border: solid var(--ink); border-width: 1px 0 1px 1px; transform-origin: top; }
.mark { padding-bottom: 1px; background: linear-gradient(var(--ink-3), var(--ink-3)) 0 100% / 100% 1px no-repeat; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.post-stale .mark { background-image: linear-gradient(var(--red), var(--red)); }
.leader { display: none; }
.post-stale .leader { position: relative; display: inline-block; width: 0; height: 0; }
.post-stale .leader::after { content: ""; position: absolute; left: 0; top: 0.25rem; width: 100vw; height: 1px; background: var(--red); transform-origin: left; }
.after { position: relative; background: var(--paper); -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.post:target .after { background: var(--raised); }
.post-out .copy::before { animation: mark-held 360ms var(--out) both; }
.post-out .excerpt { animation: set-aside 360ms ease both; }
.post-back .time { animation: set-back 300ms ease both; }
@keyframes mark-held { from { transform: scaleY(0); } }
@keyframes set-aside { from { color: var(--ink); } }
@keyframes set-back { from { color: var(--ink); background: var(--raised); } }
summary { position: absolute; top: 0.1875rem; right: 0; display: flex; align-items: center; gap: 0.375rem; min-height: 44px; width: fit-content; font-size: 0.875rem; color: var(--ink-3); cursor: pointer; list-style: none; transition: color 120ms ease; }
summary::-webkit-details-marker { display: none; }
summary::after { content: "" / ""; width: 0.375rem; height: 0.375rem; border: solid currentcolor; border-width: 0 1px 1px 0; transform: translateY(-1px) rotate(-45deg); transition: transform 120ms ease; }
details[open] summary::after { transform: translateY(-2px) rotate(45deg); }
.note form { margin-top: 0.5rem; }
.problem { margin: 0.25rem 0; font-size: 0.875rem; color: var(--ink-2); }
.problem-bad { color: var(--red); }
.problem a { display: inline-flex; align-items: center; min-height: 40px; }
.skeleton { display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); align-items: start; min-height: 4.75rem; padding-block: 1.125rem; border-bottom: 1px solid var(--rule); }
.skeleton::before { content: ""; width: 2.75rem; height: 0.75rem; background: var(--rule); }
.skeleton::before, .skeleton::after { animation: reading 1.4s ease-in-out infinite alternate; }
@keyframes reading { to { opacity: 0.45; } }
.skeleton::after { content: ""; height: 2.25rem; margin-right: 2rem; background: linear-gradient(var(--rule), var(--rule)) 0 0 / 80% 0.75rem no-repeat, linear-gradient(var(--rule), var(--rule)) 0 100% / 45% 0.625rem no-repeat; }

/* The evidence: a note in the margin, not a panel. */
.link-evidence { margin: 0.5rem 0 0.75rem; font-size: 0.875rem; line-height: 1.45; color: var(--ink-2); }
.link-evidence p { margin: 0.125rem 0; }
.link-evidence form { margin: 0.5rem 0; }
.link-evidence button { font-size: 0.875rem; }
.evidence { display: grid; grid-template-columns: 3.5rem minmax(0, 1fr); gap: 0.125rem 0.75rem; margin: 0.5rem 0 0; }
.evidence dt { color: var(--ink-3); }
.evidence dd { margin: 0; color: var(--ink); }
.evidence dd.raw { font: 0.8125rem/1.45 var(--mono); }

/* The signed-out page: the promise, then a proof to read. */
.promise { grid-column: 2 / -1; max-width: 14em; font-size: clamp(2.5rem, 6.4vw, 5rem); line-height: 1.03; letter-spacing: -0.022em; }
.pitch { margin-top: 1.5rem; }
.example { margin-top: 3.5rem; }
.example h2 { font-size: 1.0625rem; font-weight: 600; line-height: 1.5; padding-bottom: 0.5rem; margin: 0; border-bottom: 1px solid var(--ink); }

/* The log. */
.log { list-style: none; margin: 0; padding: 0; }
.log li { display: grid; grid-template-columns: var(--time) minmax(0, 1fr); border-bottom: 1px solid var(--rule); }
.log .time { padding: 0.5rem 0; }
.log .entry { padding: 0.5rem 0; line-height: 1.625rem; }
.log .repeats { margin-left: 0.5rem; color: var(--ink-3); font-size: 0.875rem; }

/* Motion. Frequent things (navigation, hover, opening evidence) answer at once. Rare things get a moment: a link going
   Stale, a hold, a restore, the first scan. Each plays once, on the render right after the change, and never under
   reduced motion. Two curves: --travel for things moving between places, --arrive for things arriving. */
:root { --travel: cubic-bezier(0.45, 0, 0.1, 1); --arrive: cubic-bezier(0.25, 0.8, 0.25, 1); }
@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }
::view-transition-old(root), ::view-transition-new(root) { animation: none; }
::view-transition-group(nav-mark) { animation-duration: 260ms; animation-timing-function: var(--travel); }
.masthead nav a { position: relative; }
.masthead nav a[aria-current="page"] { box-shadow: none; }
.masthead nav a[aria-current="page"]::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: var(--ink); view-transition-name: nav-mark; }

/* The mark's lifted square: it lifts when you point at it, and once more when a post is held. */
.brand .lift { transform-box: fill-box; transform-origin: 30% 80%; transition: transform 320ms cubic-bezier(0.3, 1.5, 0.5, 1); }
.brand:hover .lift { transform: translate(1px, -2px) rotate(8deg); }
body:has(.post-out) .brand .lift { animation: lift 900ms cubic-bezier(0.3, 1.4, 0.5, 1) 200ms both; }
@keyframes lift { 40% { transform: translate(2px, -5px) rotate(14deg); } }

/* Press feedback on a button that waits for Buffer: a pencil line runs under its words until the next page. */
button { position: relative; }
form[data-busy] button { cursor: progress; }
form[data-busy] button::after { content: ""; position: absolute; left: 0.75rem; right: 0.75rem; bottom: 0.5rem; height: 1px; background: currentcolor; transform-origin: left; animation: busy 900ms var(--travel) 6 both; }
@keyframes busy { 0% { transform: scaleX(0); } 60% { transform: scaleX(1); opacity: 1; } 100% { transform: scaleX(1); opacity: 0; } }

/* Boxes and dots, drawn rather than swapped. */
input[type="checkbox"], input[type="radio"] { appearance: none; display: grid; place-items: center; border: 1px solid var(--edge); background: var(--raised); transition: border-color 120ms ease, background-color 120ms ease; }
input[type="checkbox"] { border-radius: 2px; }
input[type="radio"] { border-radius: 50%; }
input[type="checkbox"]::after { content: ""; width: 0.75rem; height: 0.4rem; border: solid var(--paper); border-width: 0 0 2px 2px; transform: translateY(-1px) rotate(-45deg) scale(0); transition: transform 160ms var(--arrive); }
input[type="radio"]::after { content: ""; width: 0.625rem; height: 0.625rem; border-radius: 50%; background: var(--ink); transform: scale(0); transition: transform 160ms var(--arrive); }
input[type="checkbox"]:checked { background: var(--ink); border-color: var(--ink); }
input[type="checkbox"]:checked::after { transform: translateY(-1px) rotate(-45deg) scale(1); }
input[type="radio"]:checked { border-color: var(--ink); }
input[type="radio"]:checked::after { transform: scale(1); }
input:disabled { background: var(--rule); border-color: var(--rule); }
@media (forced-colors: active) { input[type="checkbox"], input[type="radio"] { appearance: auto; } }

/* Pencil: the proofreader's own marks, for rare moments only. */
.pencil { display: inline-block; overflow: visible; pointer-events: none; }
.pencil path { fill: none; stroke: currentcolor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 0; }
.restored { margin: 0.125rem 0 0; font-size: 0.875rem; font-weight: 500; color: var(--ink); }
.restored, .restored .pencil { animation: rise 360ms var(--arrive) 200ms both; }
.pencil-tick { width: 1.125rem; height: 1.125rem; margin-left: 0.375rem; vertical-align: -0.125rem; color: var(--ink); }
.pencil-tick path { animation: draw 420ms var(--arrive) 250ms both; }
.pencil-caret { display: block; width: 2.5rem; height: 1.5rem; margin: 0.5rem 0 0 1rem; color: var(--ink-3); }
.pencil-caret path { animation: draw 700ms var(--arrive) 300ms both; }
@keyframes draw { from { stroke-dashoffset: 1; } }

/* The board: what needs you first, then the next 30 days as a ruler. */
.needs { display: grid; gap: 0.25rem; margin: 1.25rem 0 0; }
.needs a { display: grid; grid-template-columns: 7.5rem 8.5rem minmax(0, 1fr); align-items: baseline; gap: 0 1rem; min-height: 40px; padding: 0.375rem 0; color: var(--ink); text-decoration: none; border-top: 1px solid var(--rule); }
.needs li:last-child a { border-bottom: 1px solid var(--rule); }
.needs-when { color: var(--red); font-weight: 500; font-variant-numeric: tabular-nums; }
.needs-what { color: var(--red); }
.needs-post { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: var(--serif); color: var(--ink-2); }
.needs a:hover .needs-post, .needs a:focus-visible .needs-post { color: var(--ink); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 0.18em; }
.ruler { position: relative; height: 2.75rem; margin: 1.5rem 0 0.25rem; background: repeating-linear-gradient(to right, var(--rule) 0 1px, transparent 1px calc(100% / 30)) 0 0 / 100% 0.375rem no-repeat, linear-gradient(var(--ink-3), var(--ink-3)) 0 0 / 100% 1px no-repeat; }
.ruler i { position: absolute; top: 0; width: 1px; height: 0.875rem; margin-left: -0.5px; background: var(--ink-3); }
.ruler .on-stale { width: 2px; height: 1.375rem; background: var(--red); }
.ruler .on-held { height: 1.125rem; background: var(--ink); }
.ruler .on-query { background: none; border-left: 1px dashed var(--ink-3); }
.ruler .on-nolink { height: 0.5rem; background: var(--rule); }
.ruler span { position: absolute; bottom: 0; font-size: 0.875rem; line-height: 1; color: var(--ink-3); }
.ruler span:last-of-type { right: 0; }
.stakes { margin: 0.125rem 0 0; font-size: 0.875rem; line-height: 1.45; color: var(--ink-2); }
.post-stale .stakes { color: var(--ink); }

/* Day headings stay in view while their posts scroll past. */
.day h2 { position: sticky; top: 0; z-index: 2; background: var(--paper); }

/* The leader: from the end of the marked link to the margin rule, ending in a junction dot. */
@supports (anchor-scope: --mark) {
  .post { position: relative; anchor-scope: --mark; }
  .post-stale .leader { anchor-name: --mark; }
  .post-stale .leader::after { display: none; }
  .post-stale::after { content: ""; position: absolute; position-anchor: --mark; left: anchor(right); right: var(--note); top: calc(anchor(top) + 0.25rem); height: 1px; background: var(--red); transform-origin: left; pointer-events: none; }
  .post-stale::before { content: ""; position: absolute; position-anchor: --mark; right: calc(var(--note) - 3.5px); top: calc(anchor(top) + 0.25rem - 3px); width: 7px; height: 7px; border-radius: 50%; background: var(--red); box-shadow: 0 0 0 2px var(--paper); z-index: 1; pointer-events: none; }
  .post-stale:target::before { box-shadow: 0 0 0 2px var(--raised); }
}

/* A link that has just gone Stale: underline, then leader, then the dot and the note. Replays when you jump to it. */
.post-new .mark, .post-stale:target .mark { animation: underline 420ms var(--travel) both; }
.post-new::after, .post-stale:target::after, .post-new .leader::after, .post-stale:target .leader::after { animation: lead 380ms var(--travel) 320ms both; }
.post-new::before, .post-stale:target::before { animation: dot 220ms var(--arrive) 640ms both; }
.post-new .verdict, .post-out .verdict { animation: write 420ms var(--arrive) 380ms both; }
.post-new .stakes, .post-out .stakes { animation: rise 360ms var(--arrive) 620ms both; }
@keyframes underline { from { background-size: 0 1px; } }
@keyframes lead { from { transform: scaleX(0); } }
@keyframes dot { from { transform: scale(0.2); opacity: 0; } }
@keyframes write { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
@keyframes rise { from { opacity: 0; transform: translateY(4px); } }

/* The first scan: rows arrive top to bottom where their skeletons were. */
.skeleton::before, .skeleton::after { transform-origin: left; animation: reading 1600ms var(--travel) calc(var(--i, 0) * 180ms) infinite; }
@keyframes reading { 0% { transform: scaleX(0.15); opacity: 0.5; } 45%, 100% { transform: scaleX(1); opacity: 1; } }
main.arrive .post { animation: rise 420ms var(--arrive) both; }
main.arrive .post:nth-child(2) { animation-delay: 50ms; }
main.arrive .post:nth-child(3) { animation-delay: 100ms; }
main.arrive .post:nth-child(4) { animation-delay: 150ms; }
main.arrive .post:nth-child(n + 5) { animation-delay: 200ms; }

/* Evidence opens with a short settle; it is used often enough to stay quick. */
details[open] > .link-evidence { animation: rise 200ms var(--arrive) both; }

/* Notices arrive from just above. */
main > .notice { animation: drop 360ms var(--arrive) both; }
@keyframes drop { from { opacity: 0; transform: translateY(-6px); } }

/* The signed-out page: a promise ringed in pencil, three vows in the margin, and a proof that marks itself up once. */
.hero-ring { position: relative; white-space: nowrap; }
.hero-ring .pencil { position: absolute; left: -7%; top: 2%; width: 116%; height: 106%; color: var(--ink-3); }
.hero-ring .pencil path { stroke-width: 2; animation: draw 900ms var(--arrive) 300ms both; }
.pitch { grid-column: 2; padding-right: 2rem; }
.vows { grid-column: 3; margin: 1.5rem 0 0; padding: 0 0 0 1.25rem; list-style: none; border-left: 1px solid var(--rule); font-size: 0.875rem; line-height: 1.45; color: var(--ink-2); }
.vows li + li { margin-top: 0.75rem; }
.vows strong { display: block; color: var(--ink); }
.story .post { position: relative; }
.v-stack { display: grid; }
.v-stack > * { grid-area: 1 / 1; }
.story .v-was { color: var(--ink-2); font-weight: 400; animation: roll-out 300ms var(--travel) var(--at) both; }
.story .v-now { animation: roll-in 300ms var(--travel) var(--at) both; }
@keyframes roll-out { to { opacity: 0; transform: translateY(-0.5em); } }
@keyframes roll-in { from { opacity: 0; transform: translateY(0.5em); } }
.story .s-stale { --at: 1100ms; }
.story .s-held { --at: 3000ms; }
.story .s-stale .mark { animation: underline 450ms var(--travel) 600ms both; }
.story .s-stale::after, .story .s-stale .leader::after { animation: lead 400ms var(--travel) 1000ms both; }
.story .s-stale::before { animation: dot 220ms var(--arrive) 1380ms both; }
.story .s-stale .time { animation: to-red 200ms ease 1100ms both; }
.story .s-stale .note { animation: rule-red 200ms ease 1100ms both; }
.story .s-held .mark { animation: underline 400ms var(--travel) 2600ms both; }
.story .s-held .copy::before { animation: mark-held 400ms var(--arrive) 3000ms both; }
.story .s-held .excerpt { animation: set-aside 400ms ease 3000ms both; }
.story .s-stale .stakes { animation: rise 360ms var(--arrive) 1600ms both; }
.story .s-held .stakes { animation: rise 360ms var(--arrive) 3400ms both; }
@keyframes to-red { from { color: var(--ink-2); } }
@keyframes rule-red { from { border-left-color: transparent; } }
.mail { position: absolute; z-index: 3; right: calc(var(--note) + 2rem); top: calc(100% - 0.75rem); width: 18rem; margin: 0; padding: 0.875rem 1rem 1rem; background: var(--raised); border-radius: 4px; box-shadow: 0 0 0 1px var(--rule), 0 12px 32px -8px rgb(21 24 26 / 0.22); font-size: 0.875rem; line-height: 1.45; animation: mail-in 700ms var(--arrive) 1700ms both; }
@keyframes mail-in { from { opacity: 0; transform: translateY(-10px) scale(0.98); } }
.mail-from { display: flex; justify-content: space-between; color: var(--ink-3); }
.mail-subject { margin: 0.25rem 0 0; font-weight: 600; color: var(--ink); }
.mail p { margin: 0.25rem 0 0; color: var(--ink-2); }
.mail-button { display: inline-block; margin-top: 0.75rem; padding: 0.375rem 0.75rem; background: var(--ink); color: var(--paper); border-radius: 2px; font-weight: 500; }
.example { position: relative; margin-bottom: 8rem; }

@media (hover: hover) {
  a:hover { text-decoration-thickness: 2px; }
  .masthead nav a:hover, summary:hover { color: var(--ink); }
  button:hover:not(:disabled), .button:hover { background: var(--ink); color: var(--paper); }
  .primary:hover:not(:disabled) { background: var(--ink-2); border-color: var(--ink-2); }
  .danger:hover:not(:disabled) { background: var(--red); border-color: var(--red); color: var(--raised); }
}
@media (max-width: 72rem) { :root { --note: 16rem; } }
@media (max-width: 60rem) {
  :root { --time: 3.75rem; --edge-pad: 1rem; }
  h1 { font-size: 2rem; }
  .masthead-in { display: block; padding-block: 0.25rem 0; }
  .masthead nav { justify-content: space-between; gap: 0.5rem; overflow-x: auto; scrollbar-width: none; }
  .masthead nav a { font-size: 0.9375rem; }
  .needs a { min-height: 44px; }
  main { display: block; padding-block: 1.5rem 2rem; }
  footer { display: block; }
  .ruled { background: none; }
  .board { display: block; }
  .board-copy { padding-right: 0; }
  .board-note { padding: 1rem 0 0; }
  .times span { display: inline; }
  .times span + span::before { content: ", " / ""; }
  .post { grid-template-columns: var(--time) minmax(0, 1fr); }
  .copy { padding: 0.75rem 0 0; }
  .note { grid-column: 2; padding: 0.25rem 0 0.75rem; border-left: 0; }
  summary { top: -0.5rem; }
  .post-stale .note, .post-held .note { margin: 0.5rem 0 0.75rem; padding: 0 0 0 0.75rem; border-left: 2px solid var(--ink); }
  .post-stale summary, .post-held summary { top: -0.5625rem; }
  .post-stale .note { border-left-color: var(--red); }
  .post-stale .leader { display: none; }
  .post-held .copy::before { display: none; }
  .orgs .line { display: block; }
  .orgs .line > span { display: none; }
  .orgs .aside { padding: 0 0 0.75rem; }
  .org { padding: 0.75rem 0; }
  .tally { display: flex; flex-wrap: wrap; gap: 0 1rem; }
  .skeleton { grid-template-columns: var(--time) minmax(0, 1fr); }
  .line { --time: 2.25rem; grid-template-columns: var(--time) minmax(0, 1fr); }
  .line .aside { grid-column: 2; padding: 0 0 0.75rem; }
  legend { padding-left: 0; }
  .submit { margin-left: 0; }
  legend .step { margin-left: 0; width: 2.25rem; }
  .submit .step, .then .step { width: 2.25rem; }
  .then { padding-right: 0; }
  .choice { padding-right: 0; }
  .stack thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .stack, .stack tbody, .stack tr, .stack td { display: block; width: 100%; }
  .stack tr { padding: 0.75rem 0; border-bottom: 1px solid var(--rule); }
  .stack td { padding: 0.125rem 0; border: 0; text-align: left; }
  .stack td:first-child { white-space: normal; overflow-wrap: anywhere; font-weight: 500; }
  .stack td[data-label]::before { content: attr(data-label) ": "; color: var(--ink-2); }
  .needs a { grid-template-columns: 6.5rem minmax(0, 1fr); }
  .needs-post { grid-column: 1 / -1; }
  .pitch { padding-right: 0; }
  .vows { margin-top: 2rem; }
  .mail { position: relative; right: auto; top: auto; width: auto; margin: 1rem 0 0 var(--time); }
  .example { margin-bottom: 0; }
  .post-stale::after, .post-stale::before { display: none; }
}
@media (max-width: 24rem) { .masthead nav a { font-size: 0.875rem; } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }`;
