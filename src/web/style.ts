// One stylesheet for every page. Lastcall is a careful colleague who reads every link in your queue before it goes out
// and leaves you a note when something stopped being true. Warm white page, white cards, a serif voice for headlines,
// and four colours that always mean the same thing: tomato needs you, sun is a highlight or a hold, leaf is fine, sky is
// an action. Motion is friendly but earned: rare events get a moment, everyday things answer at once. Nothing overflows
// at 360 px, and every control is at least 44 px tall.
export const STYLE = `@font-face { font-family: "Sofia Sans"; src: url(/fonts/sofia-sans.woff2) format("woff2"); font-weight: 1 1000; font-display: swap; }
:root { color-scheme: light;
  --page: #f8f6f1; --card: #ffffff; --well: #f2efe8; --ink: #1f1a14; --ink-2: #554d44; --ink-3: #6b6258; --line: rgb(31 26 20 / 0.1); --edge: #8a8177;
  --tomato: #b52f20; --tomato-bg: #fde8e3; --sun: #ffd84a; --sun-bg: #fff3c4; --leaf: #2b7a48; --leaf-bg: #e2f2e6; --sky: #2563d6; --sky-2: #1a4fb4;
  --sans: "Sofia Sans", system-ui, sans-serif; --serif: Georgia, "Noto Serif", "Droid Serif", serif; --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --r: 14px; --r-sm: 10px; --lift: 0 1px 2px rgb(31 26 20 / 0.06), 0 6px 20px -6px rgb(31 26 20 / 0.12); --float: 0 2px 4px rgb(31 26 20 / 0.06), 0 18px 40px -12px rgb(31 26 20 / 0.28);
  --time: 6rem; --note: 18rem; --pad: 2rem;
  --spring: cubic-bezier(0.3, 1.35, 0.5, 1); --out: cubic-bezier(0.22, 1, 0.36, 1); --travel: cubic-bezier(0.45, 0, 0.1, 1); --arrive: cubic-bezier(0.25, 0.8, 0.25, 1); }
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; font: 400 1.0625rem/1.55 var(--sans); color: var(--ink); background: var(--page);
  overflow-wrap: anywhere; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
::selection { background: var(--sun); color: var(--ink); }
a { color: var(--sky); text-decoration-thickness: 1px; text-underline-offset: 0.2em; }
:focus-visible { outline: 2.5px solid var(--sky); outline-offset: 2px; border-radius: 4px; }
h1, h2, h3, legend { margin: 0; text-wrap: balance; hyphens: none; }
h1 { font: 400 2.75rem/1.08 var(--serif); letter-spacing: -0.015em; }
h2 { font: 600 1.375rem/1.25 var(--sans); }
h3, legend { font: 600 1.0625rem/1.5 var(--sans); }
p { margin: 0.5rem 0; max-width: 66ch; text-wrap: pretty; }
ul { margin: 0.5rem 0; padding-left: 1.25rem; }
code { font: 0.875em var(--mono); background: var(--well); padding: 0.05em 0.35em; border-radius: 5px; }
strong { font-weight: 600; }
.skip { position: absolute; left: 1rem; top: -4rem; z-index: 9; padding: 0.5rem 1rem; background: var(--ink); color: var(--card); border-radius: var(--r-sm); }
.skip:focus { top: 0.5rem; }
.sr { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }

/* The page. */
.masthead { position: sticky; top: 0; z-index: 5; background: rgb(248 246 241 / 0.86); backdrop-filter: saturate(1.4) blur(10px); border-bottom: 1px solid var(--line); }
.masthead-in, main, footer { width: 100%; max-width: 76rem; margin: 0 auto; padding-inline: var(--pad); }
.masthead-in { display: flex; align-items: center; gap: 2rem; min-height: 4rem; }
.brand { display: inline-flex; align-items: center; gap: 0.5rem; min-height: 44px; font: 700 1.1875rem/1 var(--sans); letter-spacing: -0.01em; color: var(--ink); text-decoration: none; }
.brand svg { flex: none; width: 2rem; height: 2rem; }
.masthead nav { position: relative; display: flex; gap: 0.25rem; padding: 0.25rem; background: var(--well); border-radius: 999px; }
.masthead nav a { position: relative; z-index: 1; display: inline-flex; flex: none; align-items: center; min-height: 36px; padding: 0 0.875rem; border-radius: 999px; font-weight: 500; font-size: 0.9375rem;
  color: var(--ink-2); text-decoration: none; white-space: nowrap; overflow-wrap: normal; transition: color 150ms ease, background-color 150ms ease; }
.masthead nav a[aria-current="page"] { color: var(--ink); }
.masthead nav a[aria-current="page"]::before { content: ""; position: absolute; inset: 0; z-index: -1; background: var(--card); border-radius: 999px; box-shadow: 0 1px 2px rgb(31 26 20 / 0.12), 0 2px 8px -2px rgb(31 26 20 / 0.12); view-transition-name: nav-pill; }
main { flex: 1; display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); align-content: start; padding-block: 2.5rem 4rem; }
main > * { grid-column: 2; min-width: 0; }
main > .wide { grid-column: 1 / -1; }
footer { padding-block: 1.5rem 2.5rem; font-size: 0.875rem; color: var(--ink-3); }
footer p { max-width: none; margin: 0; }
footer a { display: inline-flex; align-items: center; min-height: 40px; color: var(--ink-2); }
.plain { display: inline-flex; align-items: center; min-height: 40px; }
.links { display: flex; flex-wrap: wrap; gap: 0 1.5rem; }

/* Controls: soft, round, and they answer when pressed. */
button, .button { display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 44px; padding: 0.5rem 1.125rem; border: 1px solid var(--line); border-radius: var(--r-sm);
  background: var(--card); color: var(--ink); font: 600 1rem/1.2 var(--sans); text-decoration: none; cursor: pointer; box-shadow: 0 1px 2px rgb(31 26 20 / 0.08);
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 160ms var(--spring), box-shadow 150ms ease; position: relative; }
button:active:not(:disabled), .button:active { transform: scale(0.96); }
.primary { background: var(--sky); border-color: var(--sky); color: #fff; box-shadow: 0 1px 2px rgb(37 99 214 / 0.3), inset 0 1px 0 rgb(255 255 255 / 0.18); }
.danger { color: var(--tomato); border-color: rgb(200 55 42 / 0.35); }
button:disabled { background: var(--well); border-color: transparent; color: var(--ink-3); box-shadow: none; cursor: not-allowed; }
form { margin: 0; }
main > form, main > div > form { margin-top: 1rem; }
fieldset { margin: 0 0 1.5rem; padding: 0; border: 0; min-width: 0; }
legend { padding: 0 0 0.5rem; }
input[type="radio"], input[type="checkbox"] { flex: none; margin: 0; cursor: pointer; appearance: none; display: grid; place-items: center; }
input[type="radio"] { width: 1.5rem; height: 1.5rem; border: 1.5px solid var(--edge); border-radius: 50%; background: var(--card); transition: border-color 150ms ease; }
input[type="radio"]::after { content: ""; width: 0.625rem; height: 0.625rem; border-radius: 50%; background: var(--sky); transform: scale(0); transition: transform 220ms var(--spring); }
input[type="radio"]:checked { border-color: var(--sky); }
input[type="radio"]:checked::after { transform: scale(1); }
input[type="checkbox"] { width: 2.75rem; height: 1.625rem; border-radius: 999px; background: #d9d4cb; transition: background-color 200ms ease; justify-items: start; padding: 0 3px; }
input[type="checkbox"]::after { content: ""; width: 1.25rem; height: 1.25rem; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgb(31 26 20 / 0.3); transition: transform 260ms var(--spring); }
input[type="checkbox"]:checked { background: var(--leaf); }
input[type="checkbox"]:checked::after { transform: translateX(1.125rem); }
input:disabled { opacity: 0.5; cursor: not-allowed; }
@media (forced-colors: active) { input[type="checkbox"], input[type="radio"] { appearance: auto; } }
select { min-height: 44px; max-width: 100%; padding: 0 0.75rem; font: inherit; color: var(--ink); background: var(--card); border: 1px solid var(--edge); border-radius: var(--r-sm); }

/* Cards and lines: forms, settings and lists sit on white cards. */
.spaced { margin-top: 1.25rem; }
.spaced + h2 { margin-top: 3rem; }
fieldset:has(.line) { padding: 0.5rem 1.25rem; background: var(--card); border-radius: var(--r); box-shadow: var(--lift); }
fieldset:has(.line) legend { float: left; width: 100%; padding: 0.75rem 0 0.25rem; }
.line { display: grid; grid-template-columns: 3.5rem minmax(0, 1fr) var(--note); align-items: center; border-top: 1px solid var(--line); }
legend + .line { clear: both; border-top: 0; }
.line > * { min-width: 0; }
.slot { display: flex; align-items: center; min-height: 52px; }
.choice { display: flex; align-items: center; min-height: 52px; padding-right: 1.5rem; cursor: pointer; font-weight: 500; }
.line:has(input:disabled) .choice { color: var(--ink-3); cursor: not-allowed; }
.aside { padding: 0.75rem 0 0.75rem 1rem; font-size: 0.875rem; line-height: 1.45; color: var(--ink-2); }
.aside a { display: inline-flex; align-items: center; min-height: 40px; }
.aside:has(a) { padding-block: 0; }
.submit { margin: 1rem 0 0; display: flex; align-items: center; gap: 1rem; }
.zone { gap: 1rem; flex-wrap: wrap; padding-block: 0.375rem; }
.step { display: inline-grid; place-items: center; flex: none; width: 2rem; height: 2rem; margin-right: 0.75rem; border-radius: 50%; background: var(--ink); color: var(--card); font: 700 0.9375rem/1 var(--sans); font-variant-numeric: tabular-nums; }
.then { display: flex; align-items: flex-start; max-width: 46rem; margin: 1.5rem 0 0; padding: 1rem 1.25rem; background: var(--sun-bg); border-radius: var(--r); color: var(--ink); }
.notice { max-width: none; margin: 0 0 1.5rem; padding: 0.875rem 1.125rem; background: var(--card); border-radius: var(--r); box-shadow: var(--lift); border-left: 4px solid var(--leaf); }
.notice-bad { border-left-color: var(--tomato); }
main > .notice { animation: drop 420ms var(--spring) both; }
.quiet { color: var(--ink-2); font-size: 0.9375rem; }
.isolate { margin-top: 2.5rem; }
.empty { margin: 1rem 0 0; }
.empty .button { margin-top: 1rem; }
section > h2, main > h2 { margin-top: 2.5rem; }
main > h1 + p, main > h1 + .notice { margin-top: 1rem; }
.summary-list { margin: 1.5rem 0; padding: 0.25rem 1.25rem; background: var(--card); border-radius: var(--r); box-shadow: var(--lift); }
.summary-list > div { display: grid; grid-template-columns: 6.5rem minmax(0, 1fr); gap: 0 1rem; padding: 0.875rem 0; border-top: 1px solid var(--line); }
.summary-list > div:first-child { border-top: 0; }
.summary-list dt { color: var(--ink-3); }
.summary-list dd { margin: 0; }
.words { font-family: var(--serif); }
.orgs { margin-top: 2rem; display: grid; gap: 0.75rem; }
.orgs .line { grid-template-columns: 0 minmax(0, 1fr) var(--note); padding: 0.5rem 1.25rem; background: var(--card); border: 0; border-radius: var(--r); box-shadow: var(--lift); }
.org { padding: 0.5rem 1.5rem 0.5rem 0; }
.org p { margin: 0.125rem 0 0; color: var(--ink-2); }
.orgs .aside form + form { margin-top: 0.5rem; }
.run { margin-top: 1.5rem; }
.run p { margin: 0; }
.message { max-width: 34rem; padding-top: 1rem; }
.message svg { display: block; width: 4.5rem; height: 4.5rem; margin: 0 0 1.25rem -0.5rem; }
.message .button { margin-top: 0.5rem; }

/* Tables. */
table, .time, .tally, .times, .evidence { font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 1rem 0; background: var(--card); border-radius: var(--r); box-shadow: var(--lift); overflow: hidden; }
th { padding: 0.75rem 1.25rem; text-align: left; font-size: 0.8125rem; font-weight: 600; color: var(--ink-3); background: var(--well); }
td { padding: 0.875rem 1.25rem; vertical-align: top; border-top: 1px solid var(--line); }
.num { text-align: right; }
.stack td:first-child { overflow-wrap: normal; white-space: nowrap; }
progress { display: block; width: 100%; height: 0.5rem; margin: 0.75rem 0 0; appearance: none; border: 0; border-radius: 999px; overflow: hidden; background: var(--well); }
progress::-webkit-progress-bar { background: var(--well); }
progress::-webkit-progress-value { background: var(--sky); border-radius: 999px; }
progress::-moz-progress-bar { background: var(--sky); }

/* The board: a sentence, the notes that need you, the next 30 days. */
.board { display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); padding-bottom: 2rem; }
.board-copy { grid-column: 2; padding-right: 2.5rem; }
.board-note { grid-column: 3; align-self: start; padding: 1.125rem 1.25rem; background: var(--card); border-radius: var(--r); box-shadow: var(--lift); font-size: 0.875rem; line-height: 1.5; color: var(--ink-2); }
.headline { font-size: 3rem; }
.needs { display: grid; grid-template-columns: repeat(auto-fill, minmax(13.5rem, 1fr)); gap: 1rem; margin: 1.5rem 0 0; padding: 0; list-style: none; }
.needs li:nth-child(odd) a { rotate: -1.2deg; }
.needs li:nth-child(even) a { rotate: 0.9deg; }
.needs a { display: flex; flex-direction: column; gap: 0.25rem; min-height: 100%; padding: 1rem 1.125rem 1.125rem; background: var(--sun-bg); border-radius: 4px 4px var(--r) 4px; color: var(--ink); text-decoration: none;
  box-shadow: 0 1px 1px rgb(31 26 20 / 0.08), 0 10px 18px -10px rgb(120 90 0 / 0.35); transition: rotate 260ms var(--spring), translate 260ms var(--spring), box-shadow 200ms ease; animation: note-in 520ms var(--spring) both; }
.needs li:nth-child(2) a { animation-delay: 70ms; }
.needs li:nth-child(n + 3) a { animation-delay: 140ms; }
.needs-when { font-weight: 700; color: var(--tomato); font-variant-numeric: tabular-nums; }
.needs-what { font-weight: 600; }
.needs-what::first-letter { text-transform: uppercase; }
.needs-post { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font: 400 0.9375rem/1.4 var(--serif); color: var(--ink-2); }
.scan { margin-top: 1.25rem; color: var(--ink-2); }
.tally { display: flex; flex-wrap: wrap; gap: 0.375rem; margin: 0; padding: 0; list-style: none; }
.tally li { padding: 0.125rem 0.5rem; background: var(--well); border-radius: 999px; color: var(--ink); font-weight: 500; }
.times { margin: 0.875rem 0 0; }
.times span { display: block; }
.ruler { position: relative; height: 3rem; margin: 1.75rem 0 0.25rem; border-radius: var(--r-sm); background: linear-gradient(var(--line), var(--line)) 0 1rem / 100% 2px no-repeat, repeating-linear-gradient(to right, var(--line) 0 1px, transparent 1px calc(100% / 30)) 0 0.625rem / 100% 0.75rem no-repeat; }
.ruler i { position: absolute; top: 0.5625rem; width: 0.5rem; height: 0.5rem; margin-left: -0.25rem; border-radius: 50%; background: var(--leaf); box-shadow: 0 0 0 2px var(--page); }
.ruler .on-stale { top: 0.375rem; z-index: 1; width: 0.875rem; height: 0.875rem; margin-left: -0.4375rem; background: var(--tomato); }
.ruler .on-held { background: var(--sun); box-shadow: 0 0 0 2px var(--page), inset 0 0 0 1.5px #c79a00; }
.ruler .on-query { background: var(--card); box-shadow: 0 0 0 2px var(--page), inset 0 0 0 1.5px var(--edge); }
.ruler .on-nolink { background: #cfc8bd; }
.ruler span { position: absolute; bottom: 0; font-size: 0.8125rem; line-height: 1; color: var(--ink-3); }
.ruler span:last-of-type { right: 0; }

/* The queue: a card per day, a row per post. */
.day { margin-top: 1.5rem; background: var(--card); border-radius: var(--r); box-shadow: var(--lift); }
.day h2 { position: sticky; top: 4rem; z-index: 2; margin: 0; padding: 0.875rem 1.5rem; font-size: 0.9375rem; font-weight: 700; background: var(--card); border-bottom: 1px solid var(--line); border-radius: var(--r) var(--r) 0 0; }
ul.posts { list-style: none; margin: 0; padding: 0; }
.post { position: relative; display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); border-top: 1px solid var(--line); scroll-margin-top: 8rem; transition: background-color 200ms ease; }
.post:first-child { border-top: 0; }
.post:hover { background: #fcfbf8; }
.post:target { background: var(--sun-bg); }
.time { position: relative; margin: 0; padding: 1rem 0 1rem 1.5rem; line-height: 1.625rem; font-weight: 700; color: var(--ink-2); }
.copy { min-width: 0; padding: 1rem 2rem 1rem 0; }
.excerpt { margin: 0; max-width: none; font: 400 1.0625rem/1.625rem var(--serif); }
.byline { display: flex; flex-wrap: wrap; gap: 0 0.75rem; margin: 0.25rem 0 0; max-width: none; font-size: 0.875rem; color: var(--ink-3); }
.tag { padding: 0 0.5rem; background: var(--sun-bg); border-radius: 999px; font-size: 0.8125rem; font-weight: 600; color: var(--ink); }
.note { position: relative; min-width: 0; padding: 1rem 1.5rem 1rem 0; }
.verdict { display: inline-flex; align-items: baseline; gap: 0.375rem; margin: 0; padding: 0.1875rem 0.75rem 0.1875rem 0.625rem; border-radius: 9px; font-size: 0.875rem; font-weight: 600; line-height: 1.625rem; color: var(--leaf); background: var(--leaf-bg); text-wrap: balance; max-width: calc(100% - 5.5rem); }
.verdict::before { content: "" / ""; width: 0.5rem; height: 0.5rem; border-radius: 50%; background: currentcolor; flex: none; translate: 0 -0.05rem; }
.post-stale .verdict { color: var(--tomato); background: var(--tomato-bg); }
.post-held .verdict { color: #6b5200; background: var(--sun-bg); }
.post-query .verdict { color: var(--ink-2); background: var(--well); }
.post-query .verdict::before { background: none; box-shadow: inset 0 0 0 1.5px currentcolor; }
.post-nolink .verdict { color: var(--ink-3); background: transparent; padding-left: 0; }
.post-nolink .verdict::before { display: none; }
.post-stale .time { color: var(--tomato); }
.post-stale::before, .post-held::before { content: ""; position: absolute; left: 0; top: 0.75rem; bottom: 0.75rem; width: 4px; border-radius: 0 4px 4px 0; background: var(--tomato); }
.post-held::before { background: var(--sun); }
.post-held .excerpt { color: var(--ink-2); }
.mark { padding: 0 0.1em; margin: 0 -0.1em; border-radius: 3px; background: linear-gradient(transparent 58%, var(--sun) 58%) 0 0 / 100% 100% no-repeat; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.post-stale .mark { background-image: linear-gradient(transparent 52%, #ffc8bd 52%); }
.leader { display: none; }
.after { position: static; }
.stakes { margin: 0.5rem 0 0; font-size: 0.875rem; line-height: 1.45; color: var(--ink-2); }
.post-stale .stakes { color: var(--ink); font-weight: 500; }
.restored { display: flex; align-items: center; gap: 0.25rem; margin: 0.375rem 0 0; font-size: 0.875rem; font-weight: 700; color: var(--leaf); animation: rise 360ms var(--spring) 200ms both; }
summary { position: absolute; top: 1rem; right: 1.5rem; display: flex; align-items: center; gap: 0.375rem; min-height: 28px; padding: 0 0.625rem; border-radius: 999px; font-size: 0.8125rem; font-weight: 500; color: var(--ink-3); cursor: pointer; list-style: none; transition: background-color 150ms ease, color 150ms ease; }
summary::-webkit-details-marker { display: none; }
summary::after { content: "" / ""; width: 0.375rem; height: 0.375rem; border: solid currentcolor; border-width: 0 1.5px 1.5px 0; transform: translateY(-1px) rotate(45deg); transition: transform 200ms var(--spring); }
details[open] summary { color: var(--ink); background: var(--well); }
details[open] summary::after { transform: translateY(1px) rotate(-135deg); }
.note form { margin-top: 0.75rem; }
.problem { margin: 0.375rem 0; font-size: 0.875rem; color: var(--ink-2); }
.problem a { display: inline-flex; align-items: center; min-height: 40px; font-weight: 600; }
.problem-bad { color: var(--tomato); }
.link-evidence { margin: 0.75rem 0; padding: 0.875rem 1rem; background: var(--well); border-radius: var(--r-sm); font-size: 0.875rem; line-height: 1.5; color: var(--ink-2); animation: rise 260ms var(--out) both; }
.link-evidence p { margin: 0.125rem 0; }
.link-evidence form { margin: 0.5rem 0; }
.link-evidence button { min-height: 36px; font-size: 0.875rem; padding: 0.25rem 0.75rem; }
.evidence { display: grid; grid-template-columns: 4rem minmax(0, 1fr); gap: 0.25rem 0.75rem; margin: 0.75rem 0 0; padding-top: 0.625rem; border-top: 1px dashed rgb(31 26 20 / 0.15); }
.evidence dt { color: var(--ink-3); }
.evidence dd { margin: 0; color: var(--ink); }
.evidence dd.raw { font: 0.8125rem/1.45 var(--mono); }
.skeleton { display: grid; grid-template-columns: var(--time) minmax(0, 1fr) var(--note); gap: 0; align-items: start; min-height: 5rem; padding: 1.25rem 1.5rem; border-top: 1px solid var(--line); }
.skeleton:first-child { border-top: 0; }
.skeleton::before { content: ""; width: 2.75rem; height: 0.875rem; border-radius: 999px; background: var(--well); }
.skeleton::after { content: ""; height: 2.5rem; border-radius: 6px; background: linear-gradient(var(--well), var(--well)) 0 0 / 82% 0.875rem no-repeat, linear-gradient(var(--well), var(--well)) 0 100% / 46% 0.75rem no-repeat; }
.skeleton::before, .skeleton::after { animation: shimmer 1600ms ease-in-out calc(var(--i, 0) * 160ms) infinite; }
@keyframes shimmer { 50% { opacity: 0.45; } }

/* The logo does a job: its lifted square hops while the queue is read, and lifts when a post is held. */
.brand .lift, .message .lift { transform-box: fill-box; transform-origin: 30% 90%; transition: transform 360ms var(--spring); }
.brand:hover .lift { transform: translate(1px, -3px) rotate(10deg); }
body:has(#live-loading) .brand .lift, .message-loading .lift { animation: hop 900ms var(--spring) infinite; }
body:has(.post-out) .brand .lift { animation: hop 900ms var(--spring) 200ms 2; }
@keyframes hop { 40% { transform: translate(1px, -6px) rotate(18deg); } }
.message-lost .lift { animation: fall 900ms var(--spring) 300ms both; }
@keyframes fall { to { transform: translate(6px, 38px) rotate(64deg); } }

/* Pencil marks for rare moments. */
.pencil { display: inline-block; overflow: visible; pointer-events: none; }
.pencil path { fill: none; stroke: currentcolor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 0; }
.pencil-tick { width: 1.125rem; height: 1.125rem; color: var(--leaf); }
.pencil-tick path { stroke-width: 2.5; animation: draw 480ms var(--arrive) 300ms both; }
.pencil-caret { display: block; width: 2.5rem; height: 1.5rem; margin: 0.5rem 0 0 1.25rem; color: var(--ink-3); }
.pencil-caret path { animation: draw 700ms var(--arrive) 400ms both; }
@keyframes draw { from { stroke-dashoffset: 1; } }

/* Moments: a link that has just gone Stale, a hold, a restore, the first scan arriving. */
.post-new .mark, .post-stale:target .mark { animation: swipe 520ms var(--travel) both; }
.post-new .verdict, .post-out .verdict { animation: pop 460ms var(--spring) 320ms both; }
.post-new .stakes, .post-out .stakes { animation: rise 360ms var(--arrive) 520ms both; }
.post-out::before, .post-new::before { animation: grow 420ms var(--spring) both; transform-origin: top; }
.post-back .time { animation: fade-to 600ms ease both; }
@keyframes swipe { from { background-size: 0 100%; } }
@keyframes pop { from { opacity: 0; transform: scale(0.7); } }
@keyframes rise { from { opacity: 0; transform: translateY(6px); } }
@keyframes grow { from { transform: scaleY(0); } }
@keyframes fade-to { from { color: var(--leaf); } }
@keyframes drop { from { opacity: 0; transform: translateY(-10px); } }
@keyframes note-in { from { opacity: 0; transform: translateY(12px) scale(0.96); } }
main.arrive .post { animation: rise 420ms var(--arrive) both; }
main.arrive .post:nth-child(2) { animation-delay: 50ms; }
main.arrive .post:nth-child(3) { animation-delay: 100ms; }
main.arrive .post:nth-child(n + 4) { animation-delay: 150ms; }

/* Busy: a button that waits for Buffer says so at once. */
form[data-busy] button { cursor: progress; color: transparent; }
form[data-busy] button::after { content: ""; position: absolute; inset: 0; margin: auto; width: 1.125rem; height: 1.125rem; border-radius: 50%; border: 2px solid currentcolor; border-color: #fff #fff transparent transparent; animation: spin 700ms linear infinite; }
form[data-busy] button:not(.primary)::after { border-color: var(--ink) var(--ink) transparent transparent; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Page transitions: the nav pill slides, the rest swaps at once. */
@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }
::view-transition-old(root), ::view-transition-new(root) { animation: none; }
::view-transition-group(nav-pill) { animation-duration: 320ms; animation-timing-function: var(--spring); }

/* The signed-out page: a promise, a pinned note of promises, and a demo that plays the whole story. */
.hero { grid-column: 2 / -1; display: grid; grid-template-columns: minmax(0, 1fr) 19rem; gap: 2.5rem 3rem; align-items: center; padding: 1.5rem 0 1rem; }
.promise { font: 400 clamp(2.75rem, 6.2vw, 5.25rem)/1.02 var(--serif); letter-spacing: -0.025em; }
.hero-ring { position: relative; white-space: nowrap; background: linear-gradient(transparent 62%, var(--sun) 62%, var(--sun) 92%, transparent 92%) 0 0 / 100% 100% no-repeat; animation: swipe 800ms var(--travel) 400ms both; }
.hero-ring .pencil { display: none; }
.pitch { margin-top: 1.75rem; }
.pitch p { margin-top: 0; font-size: 1.1875rem; color: var(--ink-2); }
.pitch .button { min-height: 52px; padding-inline: 1.5rem; font-size: 1.0625rem; margin-top: 0.5rem; }
.vows { position: relative; margin: 0; padding: 1.75rem 1.5rem 1.5rem; list-style: none; background: var(--sun-bg); border-radius: 4px 4px var(--r) 4px; rotate: 1.5deg; box-shadow: 0 1px 1px rgb(31 26 20 / 0.08), 0 18px 30px -16px rgb(120 90 0 / 0.45); font-size: 0.9375rem; line-height: 1.45; color: var(--ink-2); animation: note-in 700ms var(--spring) 500ms both; }
.vows::before { content: ""; position: absolute; top: -0.75rem; left: 50%; width: 5rem; height: 1.5rem; translate: -50% 0; rotate: -3deg; background: rgb(255 255 255 / 0.55); box-shadow: 0 1px 2px rgb(31 26 20 / 0.08); }
.vows li + li { margin-top: 0.875rem; }
.vows strong { display: block; color: var(--ink); font-size: 1rem; }
.example { margin-top: 3.5rem; }
.example > h2 { margin: 0 0 1rem; font: 400 1.75rem/1.2 var(--serif); }

/* The demo: one stage, one 12.5 s story told by a cursor (after Stageshow's hero demo). Its resting frame, which reduced
   motion shows, is the payoff: the post held, the note delivered. */
.demo { position: relative; }
.demo-pause { position: absolute; right: 0; top: -3rem; display: inline-flex; align-items: center; gap: 0.5rem; min-height: 40px; padding: 0 0.875rem; border-radius: 999px; background: var(--card); box-shadow: var(--lift); font-size: 0.875rem; font-weight: 600; color: var(--ink-2); cursor: pointer; }
.demo-pause::before { content: "" / ""; width: 0.625rem; height: 0.75rem; border-left: 3px solid currentcolor; border-right: 3px solid currentcolor; }
.demo:has(#demo-pause:checked) .demo-pause::before { border: 0; width: 0; height: 0; border-left: 0.6rem solid currentcolor; border-top: 0.375rem solid transparent; border-bottom: 0.375rem solid transparent; }
#demo-pause:focus-visible + .demo-pause { outline: 2.5px solid var(--sky); outline-offset: 2px; }
.demo:has(#demo-pause:checked) .stage * { animation-play-state: paused !important; }
.stage { position: relative; height: 26rem; border-radius: 22px; background: linear-gradient(160deg, #e9f0ff 0%, #f6efe3 55%, #fde9e2 100%); overflow: hidden; box-shadow: inset 0 0 0 1px var(--line); }
.stage .win { position: absolute; left: 4rem; top: 2.5rem; width: 44rem; background: var(--card); border-radius: var(--r); box-shadow: var(--float); }
.win-bar { display: flex; align-items: center; gap: 0.5rem; padding: 0.875rem 1.25rem; border-bottom: 1px solid var(--line); font-weight: 700; font-size: 0.9375rem; }
.win-bar svg { width: 1.25rem; height: 1.25rem; }
.win-head { position: relative; height: 2.75rem; margin: 1rem 1.25rem 0.25rem; font: 400 1.625rem/1 var(--serif); }
.win-head span, .chip span, .shop-state span, .shop-btn span { position: absolute; left: 0; top: 0; white-space: nowrap; }
.win-head span { inset: 0 auto auto 0; }
.drow { position: relative; display: grid; grid-template-columns: 3.75rem minmax(0, 1fr) 9rem; align-items: center; gap: 0 0.75rem; padding: 0.875rem 1.25rem; border-top: 1px solid var(--line); font-size: 0.9375rem; }
.drow .t { font-weight: 700; color: var(--ink-2); }
.drow .x { font-family: var(--serif); line-height: 1.4; }
.drow .x b { font-weight: 400; padding: 0 0.1em; border-radius: 3px; background: linear-gradient(transparent 52%, #ffc8bd 52%) 0 0 / 100% 100% no-repeat; }
.chip { position: relative; height: 1.75rem; }
.chip span { display: inline-flex; align-items: center; gap: 0.375rem; height: 1.75rem; padding: 0 0.75rem 0 0.625rem; border-radius: 999px; font-size: 0.8125rem; font-weight: 600; }
.chip span::before { content: ""; width: 0.5rem; height: 0.5rem; border-radius: 50%; background: currentcolor; }
.c-fresh { color: var(--leaf); background: var(--leaf-bg); }
.c-stale { color: var(--tomato); background: var(--tomato-bg); }
.c-held { color: #6b5200; background: var(--sun-bg); }
.c-back { color: var(--leaf); background: var(--leaf-bg); }
.drow-2::before { content: ""; position: absolute; left: 0; top: 0.625rem; bottom: 0.625rem; width: 4px; border-radius: 0 4px 4px 0; background: var(--sun); }
.hold-btn { position: absolute; right: 1.25rem; bottom: -1.375rem; z-index: 2; height: 2rem; padding: 0 0.875rem; border-radius: 8px; background: var(--sky); color: #fff; font-size: 0.8125rem; font-weight: 600; display: grid; place-items: center; opacity: 0; box-shadow: var(--lift); }
.shop { position: absolute; left: 46rem; top: 2.5rem; width: 18rem; padding: 1.125rem 1.25rem 1.25rem; background: var(--card); border-radius: var(--r); box-shadow: var(--float); }
.shop-name { margin: 0; font: 400 0.8125rem/1 var(--serif); letter-spacing: 0.14em; text-transform: uppercase; color: #12303f; }
.shop-title { margin: 0.5rem 0 0; font: 400 1.5rem/1.1 var(--serif); color: #12303f; }
.shop-state { position: relative; height: 1.5rem; margin: 0.375rem 0 0.875rem; font-size: 0.9375rem; color: var(--ink-2); }
.shop-btn { position: relative; width: 9.5rem; height: 2.25rem; border-radius: 8px; background: #15181a; color: #fff; font-size: 0.875rem; font-weight: 600; }
.shop-btn span { inset: 0; display: grid; place-items: center; }
.stamp { position: absolute; right: 1rem; top: 1rem; padding: 0.25rem 0.5rem; border: 2.5px double #b4432b; border-radius: 4px; color: #b4432b; font: 700 0.8125rem/1 var(--sans); letter-spacing: 0.12em; text-transform: uppercase; rotate: -8deg; }
.mail { position: absolute; left: 51.5rem; top: 14.5rem; width: 17.5rem; margin: 0; padding: 1rem 1.125rem; background: var(--card); border-radius: var(--r); box-shadow: var(--float); font-size: 0.875rem; line-height: 1.45; }
.mail-from { display: flex; align-items: center; gap: 0.5rem; margin: 0; color: var(--ink-3); }
.mail-from svg { width: 1.125rem; height: 1.125rem; }
.mail-from span:last-child { margin-left: auto; }
.mail-subject { margin: 0.375rem 0 0; font-weight: 700; color: var(--ink); }
.mail p { margin: 0.25rem 0 0; color: var(--ink-2); }
.mail-button { display: inline-flex; margin-top: 0.75rem; padding: 0.375rem 0.75rem; background: var(--sky); color: #fff; border-radius: 8px; font-weight: 600; }
.cursor { position: absolute; left: 0; top: 0; z-index: 4; width: 1.5rem; height: 1.5rem; translate: 45.9rem 17.7rem; filter: drop-shadow(0 2px 3px rgb(31 26 20 / 0.35)); }
.cursor svg { width: 100%; height: 100%; }
@media (prefers-reduced-motion: no-preference) {
  .stage * { animation-duration: 12.5s; animation-iteration-count: infinite; animation-fill-mode: both; animation-timing-function: linear; }
  .cursor { animation-name: cur-move; animation-timing-function: var(--travel) !important; }
  .cursor svg { animation-name: cur-press; }
  .h-calm { animation-name: v-calm; } .h-needs { animation-name: v-needs; } .h-held { animation-name: v-held; }
  .drow-2 .c-fresh { animation-name: v-fresh; } .drow-2 .c-stale { animation-name: v-needs; } .drow-2 .c-held { animation-name: v-held; } .drow-2 .c-back { animation-name: v-back; }
  .s-in { animation-name: v-stock; } .s-out { animation-name: v-out; } .b-sell { animation-name: v-stock; } .b-restock { animation-name: v-out; }
  .stamp { animation-name: stamp-cycle; }
  .drow .x b { animation-name: swipe-cycle; }
  .drow-2::before { animation: bar-cycle 12.5s linear infinite both; transform-origin: top; }
  .hold-btn { animation-name: hold-cycle; }
  .mail { animation-name: mail-cycle; }
  .shop-btn { animation-name: btn-press; }
}
@media (prefers-reduced-motion: reduce) { .cursor { display: none; } .h-calm, .h-needs, .drow-2 .c-fresh, .c-stale, .c-back, .s-in, .b-sell { visibility: hidden; } }
.h-calm, .h-needs, .drow-2 .c-fresh, .c-stale, .c-back, .s-in, .b-sell { opacity: 0; }
/* 1 s = 8%. Sold out at 2.4 s, Stale at 3.4 s, the note at 4.2 s, Hold at 6.8 s, restock at 9.9 s, restored at 10.6 s. */
@keyframes cur-move { 0%, 9.6% { translate: 36rem 8rem; } 17.6%, 44.8% { translate: 55.9rem 10.8rem; } 52.8%, 70% { translate: 44.9rem 17.7rem; } 78.4%, 90% { translate: 55.9rem 10.8rem; } 100% { translate: 36rem 8rem; } }
@keyframes cur-press { 0%, 17.6%, 19.2%, 52.8%, 54.4%, 78.4%, 80%, 100% { scale: 1; } 18.4%, 53.6%, 79.2% { scale: 0.82; } }
@keyframes btn-press { 0%, 17.6%, 19.6%, 78.4%, 80.4%, 100% { scale: 1; } 18.4%, 79.2% { scale: 0.95; } }
@keyframes v-stock { 0%, 18.8% { opacity: 1; transform: none; } 20% { opacity: 0; transform: translateY(-0.5em); } 79.6% { opacity: 0; transform: translateY(0.5em); } 81%, 100% { opacity: 1; transform: none; } }
@keyframes v-out { 0%, 18.8% { opacity: 0; transform: translateY(0.5em); } 20%, 79.6% { opacity: 1; transform: none; } 81%, 100% { opacity: 0; transform: translateY(-0.5em); } }
@keyframes stamp-cycle { 0%, 19.6% { opacity: 0; scale: 1.8; } 22.4%, 79.6% { opacity: 1; scale: 1; } 81%, 100% { opacity: 0; scale: 1; } }
@keyframes v-calm { 0%, 26.8% { opacity: 1; transform: none; } 28% { opacity: 0; transform: translateY(-0.4em); } 85.6% { opacity: 0; transform: translateY(0.4em); } 87%, 100% { opacity: 1; transform: none; } }
@keyframes v-needs { 0%, 26.8% { opacity: 0; transform: translateY(0.4em); } 28%, 54% { opacity: 1; transform: none; } 55.2%, 100% { opacity: 0; transform: translateY(-0.4em); } }
@keyframes v-held { 0%, 54% { opacity: 0; transform: translateY(0.4em); } 55.2%, 84.4% { opacity: 1; transform: none; } 85.6%, 100% { opacity: 0; transform: translateY(-0.4em); } }
@keyframes v-fresh { 0%, 26.8% { opacity: 1; transform: none; } 28% { opacity: 0; transform: translateY(-0.4em); } 96% { opacity: 0; transform: translateY(0.4em); } 97.6%, 100% { opacity: 1; transform: none; } }
@keyframes v-back { 0%, 84.4% { opacity: 0; transform: translateY(0.4em); } 85.6%, 96% { opacity: 1; transform: none; } 97.6%, 100% { opacity: 0; transform: translateY(-0.4em); } }
@keyframes swipe-cycle { 0%, 25.6% { background-size: 0 100%; } 29.6%, 84.8% { background-size: 100% 100%; } 87%, 100% { background-size: 100% 100%; opacity: 1; background-image: linear-gradient(transparent 52%, transparent 52%); } }
@keyframes bar-cycle { 0%, 54.4% { transform: scaleY(0); } 57.6%, 84.8% { transform: scaleY(1); } 86.4%, 100% { transform: scaleY(0); } }
@keyframes hold-cycle { 0%, 30.4% { opacity: 0; transform: translateY(4px); } 32.8%, 52.8% { opacity: 1; transform: none; } 53.6% { opacity: 1; transform: scale(0.92); } 54.4% { opacity: 1; transform: none; } 56%, 100% { opacity: 0; transform: translateY(4px); } }
@keyframes mail-cycle { 0%, 33.6% { opacity: 0; transform: translateY(-14px) scale(0.97); } 38.4%, 70.4% { opacity: 1; transform: none; } 73.6%, 100% { opacity: 0; transform: translateY(-14px) scale(0.97); } }

@media (hover: hover) {
  a:hover { text-decoration-thickness: 2px; }
  .masthead nav a:hover { color: var(--ink); background: rgb(255 255 255 / 0.6); }
  button:hover:not(:disabled), .button:hover { border-color: rgb(31 26 20 / 0.2); box-shadow: 0 2px 6px rgb(31 26 20 / 0.12); }
  .primary:hover:not(:disabled) { background: var(--sky-2); border-color: var(--sky-2); }
  .danger:hover:not(:disabled) { background: var(--tomato-bg); }
  .needs a:hover { rotate: 0deg; translate: 0 -3px; box-shadow: 0 2px 2px rgb(31 26 20 / 0.08), 0 16px 24px -12px rgb(120 90 0 / 0.45); }
  summary:hover { color: var(--ink); background: var(--well); }
}
@media (max-width: 72rem) { :root { --note: 15rem; } .hero { grid-template-columns: minmax(0, 1fr) 16rem; } }
@media (max-width: 60rem) {
  :root { --time: 4.75rem; --pad: 1rem; }
  h1, .headline { font-size: 2.125rem; }
  .masthead { position: static; }
  .masthead-in { flex-direction: column; align-items: stretch; gap: 0.5rem; padding-block: 0.5rem 0.75rem; }
  .masthead nav { justify-content: space-between; overflow-x: auto; scrollbar-width: none; }
  .masthead nav a { padding: 0 0.5rem; font-size: 0.875rem; }
  main { display: block; padding-block: 1.5rem 3rem; }
  .board { display: block; }
  .board-copy { padding-right: 0; }
  .board-note { margin-top: 1.25rem; }
  .times span { display: inline; }
  .times span + span::before { content: ", " / ""; }
  .needs { grid-template-columns: minmax(0, 1fr); }
  .day h2 { top: 0; }
  .post { grid-template-columns: var(--time) minmax(0, 1fr); }
  .time { padding-left: 1rem; }
  .copy { padding: 1rem 1rem 0 0; }
  .note { grid-column: 2; padding: 0.625rem 1rem 1rem 0; }
  summary { top: 0.625rem; right: 1rem; }
  .verdict { max-width: calc(100% - 6rem); }
  .skeleton { grid-template-columns: var(--time) minmax(0, 1fr); padding-inline: 1rem; }
  .line { grid-template-columns: 3.5rem minmax(0, 1fr); }
  .line .aside { grid-column: 2; padding: 0 0 0.75rem; }
  .orgs .line { display: block; padding: 0.75rem 1rem; }
  .orgs .line > span { display: none; }
  .orgs .aside { padding: 0.25rem 0 0.5rem; }
  .hero { display: block; padding-top: 0.5rem; }
  .vows { margin-top: 2.5rem; rotate: 0.6deg; }
  .then { padding: 0.875rem 1rem; }
  .stage { height: auto; padding: 1rem 1rem 1.25rem; border-radius: 18px; }
  .stage .win, .shop, .mail { position: relative; left: auto; top: auto; width: auto; }
  .mail { margin-bottom: 1rem; }
  .shop { margin: 1rem 0 0 auto; width: 15rem; }
  .cursor { display: none; }
  .drow { grid-template-columns: 3rem minmax(0, 1fr); }
  .drow .chip { grid-column: 2; margin-top: 0.5rem; }
  .hold-btn { right: 1rem; bottom: 0.875rem; }
  .demo-pause { position: static; margin-bottom: 0.75rem; }
  .stack thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .stack, .stack tbody, .stack tr, .stack td { display: block; width: 100%; }
  .stack tr { padding: 0.875rem 1.25rem; border-top: 1px solid var(--line); }
  .stack td { padding: 0.125rem 0; border: 0; text-align: left; }
  .stack td:first-child { white-space: normal; overflow-wrap: anywhere; font-weight: 600; }
  .stack td[data-label]::before { content: attr(data-label) ": "; color: var(--ink-3); }
}
@media (max-width: 30rem) { .masthead nav { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-radius: var(--r); } .masthead nav a { justify-content: center; border-radius: 10px; } .masthead nav a[aria-current="page"]::before { border-radius: 10px; } }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }`;
