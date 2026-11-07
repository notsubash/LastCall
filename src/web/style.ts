// One stylesheet for every page. A queue is a shelf rail: each post is a ticket, with its time where the price would be.
// Filled tickets were read, hollow ones couldn't be, yellow needs the user (and nothing else is yellow), teal and tilted is
// out of the queue. Rows gain detail only when something is wrong. No fixed widths on text, so nothing overflows at 360 px.
// Buttons are at least 44 px tall.
export const STYLE = `@font-face { font-family: "Sofia Sans"; src: url(/fonts/sofia-sans.woff2) format("woff2"); font-weight: 1 1000; font-display: swap; }
@font-face { font-family: "Sofia Sans Condensed"; src: url(/fonts/sofia-sans-condensed.woff2) format("woff2"); font-weight: 1 1000; font-display: swap; }
:root { color-scheme: light; --ink: #14262e; --ink-2: #44585f; --ground: #e4ecea; --stock: #fbfcfa; --pale: #d3dedb; --line: #bccac7;
  --rail: #284b63; --rail-2: #1c3748; --lift: #3c6e71; --need: #ffd23f; --gap: #667c80; --bad: #a3271d;
  --body: "Sofia Sans", system-ui, sans-serif; --cond: "Sofia Sans Condensed", "Arial Narrow", system-ui, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; --r: 6px; }
*, *::before, *::after { box-sizing: border-box; }
html { scrollbar-color: var(--gap) var(--ground); }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; font: 400 1.0625rem/1.5 var(--body); color: var(--ink);
  background: var(--ground); overflow-wrap: anywhere; }
::selection { background: var(--rail); color: #fff; }
a { color: var(--rail); text-underline-offset: 0.18em; text-decoration-thickness: 1px; }
a:hover { color: var(--rail-2); text-decoration-thickness: 2px; }
:focus-visible { outline: 3px solid var(--rail); outline-offset: 2px; border-radius: 2px; }
h2, h3, legend, th { font-family: var(--cond); text-wrap: balance; }
h2 { margin: 2rem 0 0.5rem; font-size: 2rem; line-height: 1.1; font-weight: 700; letter-spacing: -0.01em; }
h3 { margin: 1.75rem 0 0.5rem; font-size: 1.3125rem; line-height: 1.2; font-weight: 700; }
p { margin: 0.5rem 0; max-width: 68ch; }
code { font: 0.875em var(--mono); }
ul { padding-left: 1.25rem; }
.skip { position: absolute; left: 1rem; top: -4rem; z-index: 1; padding: 0.5rem 1rem; background: var(--stock); color: var(--rail); border-radius: var(--r); }
.skip:focus { top: 0.5rem; }
.rail { background: var(--rail); color: #fff; }
.rail-in { max-width: 46rem; margin: 0 auto; padding: 0.375rem 1rem; display: flex; flex-wrap: wrap; align-items: center; gap: 0 1.5rem; }
.rail h1 { margin: 0; font: 800 1.5rem/1 var(--cond); letter-spacing: -0.01em; }
.rail a { color: #fff; }
.rail :focus-visible { outline-color: #fff; }
.brand { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 44px; text-decoration: none; }
.brand svg { width: 2rem; height: 2rem; }
.rail nav { display: flex; flex-wrap: wrap; gap: 0 1.125rem; }
.rail nav a { display: inline-flex; align-items: center; min-height: 44px; text-decoration: none; font-weight: 500; border-block: 3px solid transparent; }
.rail nav a:hover { border-bottom-color: #9fb6c4; }
.rail nav a[aria-current="page"] { font-weight: 700; border-bottom-color: #fff; }
main { flex: 1; width: 100%; max-width: 46rem; margin: 0 auto; padding: 0 1rem 2rem; }
footer { width: 100%; max-width: 46rem; margin: 0 auto; padding: 1.5rem 1rem 2rem; font-size: 0.9375rem; color: var(--ink-2); }
footer a { color: var(--ink-2); }
.leave { margin-bottom: 1.5rem; }
.leave a { color: var(--bad); }
button, .button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 0.5rem 1rem; border: 2px solid var(--rail);
  border-radius: var(--r); background: transparent; color: var(--rail); font: 600 1rem/1.2 var(--body); text-decoration: none; cursor: pointer; }
button:hover, .button:hover { background: var(--stock); color: var(--rail-2); border-color: var(--rail-2); text-decoration: none; }
.primary { background: var(--rail); color: #fff; }
.primary:hover { background: var(--rail-2); color: #fff; }
.danger { border-color: var(--bad); color: var(--bad); }
.danger:hover { border-color: var(--bad); color: var(--bad); }
button:disabled { background: var(--pale); border-color: var(--pale); color: var(--ink-2); cursor: not-allowed; }
form { margin: 0.75rem 0 0; }
fieldset { margin: 1.25rem 0; padding: 0; border: 0; min-width: 0; }
legend { padding: 0; margin-bottom: 0.5rem; font-size: 1.3125rem; font-weight: 700; }
input[type="radio"], input[type="checkbox"] { width: 1.5rem; height: 1.5rem; margin: 0; accent-color: var(--rail); flex: none; }
select { min-height: 44px; max-width: 100%; padding: 0 0.5rem; font: inherit; color: var(--ink); background: var(--stock); border: 1px solid var(--gap); border-radius: var(--r); }
.choice { display: flex; gap: 0.625rem; padding: 0.75rem; margin: 0 0 0.375rem; background: var(--stock); border: 2px solid transparent; border-radius: var(--r); cursor: pointer; max-width: none; }
.choice:has(input:checked) { border-color: var(--rail); }
.choice:has(input:disabled) { color: var(--ink-2); cursor: not-allowed; }
.choice label { display: flex; flex: 1; gap: 0.625rem; }
.spread { justify-content: space-between; flex-wrap: wrap; }
.choice small { display: block; font-size: 0.9375rem; color: var(--ink-2); }
.notice { margin: 1rem 0; padding: 0.625rem 0.875rem; max-width: none; background: var(--stock); border: 1px solid var(--line); border-radius: var(--r); }
.lead { font-size: 1.25rem; line-height: 1.4; }
.quiet { color: var(--ink-2); font-size: 0.9375rem; }
.message { max-width: 30rem; padding-top: 2.5rem; }
.message svg { display: block; width: 4.5rem; height: 4.5rem; margin-left: -0.75rem; }
.isolate { margin-top: 3rem; }
.sr { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
table, .times, .log span, .evidence, .ticket { font-variant-numeric: tabular-nums; }
table { width: 100%; border-collapse: collapse; margin: 0.75rem 0; background: var(--stock); border-radius: var(--r); }
th { text-align: left; font-size: 1.0625rem; font-weight: 700; padding: 0.5rem 0.75rem; border-bottom: 2px solid var(--rail); }
td { padding: 0.5rem 0.75rem; vertical-align: top; border-bottom: 1px solid var(--pale); }
th, td:not(:first-child) { overflow-wrap: break-word; }
tr:last-child td { border-bottom: 0; }
progress { display: block; width: 100%; height: 0.75rem; margin: 0.5rem 0; accent-color: var(--lift); }
.panel { padding: 0.875rem 1rem; margin: 0.75rem 0; background: var(--stock); border-radius: var(--r); }
.panel h3 { margin-top: 0; }
.panel form { display: inline-block; margin-right: 0.5rem; }
.log { list-style: none; padding: 0; }
.log li { display: grid; grid-template-columns: 10rem minmax(0, 1fr); gap: 0 1rem; padding: 0.5rem 0; border-top: 1px solid var(--line); }
.log span { color: var(--ink-2); font-size: 0.9375rem; }

/* The board: one sentence on the queue, then one square per post in publishing order. */
.board { margin: 1.75rem 0 0.5rem; }
.headline { margin: 0; }
.queue-map { display: flex; flex-wrap: wrap; gap: 3px; margin: 0.75rem 0 0.5rem; padding: 0; list-style: none; }
.sq { display: inline-block; flex: none; width: 0.875rem; height: 0.875rem; border-radius: 2px; background: var(--pale); }
.sq-fresh { background: var(--rail); }
.sq-stale { background: var(--need); box-shadow: inset 0 0 0 1px var(--ink); }
.sq-held { background: transparent; outline: 1px dashed var(--gap); outline-offset: -1px; }
.sq-hollow { background: transparent; box-shadow: inset 0 0 0 2px var(--rail); }
.summary { display: flex; flex-wrap: wrap; gap: 0.125rem 1rem; max-width: none; margin: 0.25rem 0; }
.summary > span { display: inline-flex; align-items: center; gap: 0.375rem; }
.times { color: var(--ink-2); font-size: 0.9375rem; }

/* The stack. */
.day { margin: 2rem 0 0.5rem; }
ul.posts { list-style: none; margin: 0; padding: 0; }
.post { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); gap: 0 1.25rem; padding: 0.625rem 0.75rem; margin: 0 -0.75rem 0.25rem; border-radius: var(--r); }
.slot { position: relative; width: 4.5rem; height: 4.5rem; border-radius: var(--r); }
.ticket { display: grid; place-items: center; width: 100%; height: 100%; border-radius: var(--r); background: var(--rail); color: #fff; font: 700 1.625rem/1 var(--cond); }
.post-pale .ticket { background: var(--pale); color: var(--ink-2); }
.post-hollow .ticket { background: transparent; color: var(--rail); box-shadow: inset 0 0 0 2px var(--rail); }
.post-stale, .post-held { background: var(--stock); }
.post-stale .ticket { background: var(--need); color: var(--ink); transform: rotate(-3deg); }
.post-held .slot { outline: 2px dashed var(--gap); outline-offset: -2px; }
.post-held .ticket { background: var(--lift); transform: translate(0.5rem, -0.375rem) rotate(9deg); box-shadow: 0 4px 10px rgb(20 38 46 / 0.3); }
.post-out .ticket { animation: lift 720ms cubic-bezier(0.16, 1, 0.3, 1) both; }
.post-out .slot { animation: gap-open 720ms ease-out both; }
.post-back .ticket { animation: settle 720ms cubic-bezier(0.16, 1, 0.3, 1) both; }
@keyframes lift { from { background: var(--rail); transform: none; box-shadow: none; } }
@keyframes gap-open { from { outline-color: transparent; } }
@keyframes settle { from { background: var(--lift); transform: translate(0.5rem, -0.375rem) rotate(9deg); box-shadow: 0 4px 10px rgb(20 38 46 / 0.3); } }
.row-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 0.75rem; }
.badge { font-weight: 700; }
.channel { color: var(--ink-2); font-size: 0.9375rem; }
.tag { padding: 0 0.375rem; border: 1px solid var(--gap); border-radius: 3px; font-size: 0.8125rem; color: var(--ink-2); }
.excerpt { margin: 0.125rem 0; }
.hosts { margin: 0; color: var(--ink-2); font-size: 0.9375rem; }
details { margin-top: 0.125rem; }
summary { min-height: 24px; color: var(--ink-2); font-size: 0.9375rem; cursor: pointer; }
summary:hover { color: var(--ink); }
.post form { margin-top: 0.5rem; }
.problem { margin: 0.25rem 0; font-size: 0.9375rem; }
.skeleton { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); gap: 1rem; align-items: center; padding: 0.625rem 0; color: var(--ink-2); animation: breathe 1.6s ease-in-out infinite alternate; }
.skeleton::before { content: ""; width: 4.5rem; height: 4.5rem; border-radius: var(--r); background: var(--pale); }
@keyframes breathe { to { opacity: 0.55; } }

/* The evidence receipt. */
.link-evidence { margin: 0.5rem 0; padding: 0.625rem 0.75rem; background: var(--ground); border-radius: var(--r); font-size: 0.9375rem; }
.post-pale .link-evidence, .post-hollow .link-evidence, .post-fresh .link-evidence { background: var(--stock); }
.post-stale .link-evidence, .post-held .link-evidence { padding: 0.5rem 0 0; background: none; border-radius: 0; border-top: 1px dashed var(--gap); }
.link-evidence p { margin: 0.125rem 0; }
.evidence { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); gap: 0.125rem 0.75rem; margin: 0.625rem 0 0; padding-top: 0.5rem; border-top: 1px dashed var(--gap); }
.evidence dt { color: var(--ink-2); }
.evidence dd { margin: 0; }
.evidence dd.raw { font: 0.8125rem/1.45 var(--mono); }

/* The signed-out page. */
.promise { font: 700 clamp(2.25rem, 8vw, 3.25rem)/1.05 var(--cond); letter-spacing: -0.015em; margin: 2.5rem 0 0.75rem; max-width: 16em; }
.example { margin-top: 2.5rem; }

@media (max-width: 40rem) {
  h2 { font-size: 1.75rem; }
  .log li { grid-template-columns: minmax(0, 1fr); }
  th, td { padding-inline: 0.5rem; }
  .stack thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .stack, .stack tbody, .stack tr, .stack td { display: block; width: 100%; }
  .stack tr { padding: 0.5rem 0.75rem; border-bottom: 1px solid var(--pale); }
  .stack td { padding: 0.125rem 0; border: 0; }
  .stack td[data-label]::before { content: attr(data-label) ": "; font-weight: 600; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }`;
