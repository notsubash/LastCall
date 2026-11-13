// The design system every page shares. Lastcall is a departures board for a social queue: black and white, exact,
// with one pink light for the moments Lastcall acts (a hold, a primary action, the brand). Status colours are separate
// and always come with a word and an icon: violet is Stale (it needs you), green is Fresh, grey is Can't check, and red is
// only for destroying data. Dark is the default; light is the one alternative (html[data-theme="light"], set from a cookie by app.tsx). Every control is at least 40 px tall, focus is always visible, and reduced motion is respected.
export const BASE = `@font-face { font-family: "Sofia Sans"; src: url(/fonts/sofia-sans.woff2) format("woff2"); font-weight: 1 1000; font-display: swap; }
/* Dark is the default: a departures board at night. Light is the one alternative, kept in a cookie. */
:root { color-scheme: dark;
  --bg: #000000; --surface: #0a0a0a; --raised: #111111; --subtle: #161616; --hover: #1c1c1c;
  --fg: #fafafa; --fg-2: #a3a3a3; --fg-3: #8f8f8f; --edge: #5c5c5c; --line: rgb(255 255 255 / 0.09); --line-2: rgb(255 255 255 / 0.18);
  --accent: #ff5fae; --accent-2: #ff85c1; --accent-hi: #ff2e93; --accent-bg: rgb(255 95 174 / 0.14); --on-accent: #000000;
  --stale: #b9a2ff; --stale-dot: #9d7bff; --stale-bg: rgb(157 123 255 / 0.15);
  --held: #ff5fae; --held-bg: rgb(255 95 174 / 0.14);
  --fresh: #3dd68c; --fresh-dot: #3dd68c; --fresh-bg: rgb(61 214 140 / 0.12);
  --quiet: #a3a3a3; --quiet-bg: #161616;
  --danger: #ff6369; --danger-bg: rgb(255 99 105 / 0.12);
  --shadow: 0 0 0 1px rgb(255 255 255 / 0.04); --float: 0 0 0 1px rgb(255 255 255 / 0.08), 0 24px 48px -12px rgb(0 0 0 / 0.8);
  --edges: radial-gradient(160% 130% at 50% 40%, transparent 50%, rgb(0 0 0 / 0.6) 100%);
  --leaks: radial-gradient(64rem 44rem at 90% -6%, rgb(255 46 147 / 0.1), transparent 72%), radial-gradient(56rem 42rem at 4% 104%, rgb(150 70 255 / 0.09), transparent 72%),
    radial-gradient(40rem 30rem at 64% 108%, rgb(255 95 174 / 0.04), transparent 72%);
  --sans: "Sofia Sans", system-ui, sans-serif; --mono: ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace;
  --r: 12px; --r-sm: 8px; --r-xs: 6px; --max: 72rem; --pad: 2rem; --head: 4rem;
  --out: cubic-bezier(0.22, 1, 0.36, 1); --spring: cubic-bezier(0.34, 1.4, 0.5, 1); --travel: cubic-bezier(0.65, 0, 0.35, 1); }
:root[data-theme="light"] { color-scheme: light;
  --bg: #ffffff; --surface: #ffffff; --raised: #fafafa; --subtle: #f4f4f4; --hover: #f0f0f0;
  --fg: #0a0a0a; --fg-2: #525252; --fg-3: #6b6b6b; --edge: #a3a3a3; --line: rgb(0 0 0 / 0.09); --line-2: rgb(0 0 0 / 0.16);
  --accent: #d6006b; --accent-2: #b8005c; --accent-hi: #ff2e93; --accent-bg: #ffe8f3; --on-accent: #ffffff;
  --stale: #5b2bc4; --stale-dot: #7c4dff; --stale-bg: #f1ecff;
  --held: #c80062; --held-bg: #ffe8f3;
  --fresh: #15803d; --fresh-dot: #22c55e; --fresh-bg: #e8f7ee;
  --quiet: #6b6b6b; --quiet-bg: #f4f4f4;
  --danger: #dc2626; --danger-bg: #fdecec;
  --shadow: 0 1px 2px rgb(0 0 0 / 0.05), 0 8px 24px -8px rgb(0 0 0 / 0.12);
  --float: 0 2px 4px rgb(0 0 0 / 0.04), 0 24px 48px -16px rgb(0 0 0 / 0.22);
  --edges: radial-gradient(160% 130% at 50% 40%, transparent 60%, rgb(0 0 0 / 0.03) 100%);
  --leaks: radial-gradient(64rem 44rem at 90% -6%, rgb(255 46 147 / 0.06), transparent 72%), radial-gradient(56rem 42rem at 4% 104%, rgb(150 70 255 / 0.05), transparent 72%); }
*, *::before, *::after { box-sizing: border-box; }
html { background: var(--bg); -webkit-tap-highlight-color: transparent; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; font: 400 1rem/1.55 var(--sans); color: var(--fg); background: transparent;
  overflow-wrap: anywhere; -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; font-feature-settings: "ss01"; }
/* The light behind every page: pink and purple leaking in from the corners, dark at the very edges. Fixed, so it stays
   put while you scroll; the cards sit on it, opaque. */
body::before { content: ""; position: fixed; inset: 0; z-index: -1; pointer-events: none; background: var(--edges), var(--leaks); }
::selection { background: var(--accent); color: var(--on-accent); }
a { color: var(--fg); text-decoration-line: underline; text-decoration-color: var(--line-2); text-decoration-thickness: 1px; text-underline-offset: 0.22em; transition: text-decoration-color 150ms ease, color 150ms ease; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: var(--r-xs); }
h1, h2, h3, legend { margin: 0; text-wrap: balance; hyphens: none; color: var(--fg); }
h1 { font: 650 2.5rem/1.05 var(--sans); letter-spacing: -0.035em; }
h2 { font: 600 1.25rem/1.3 var(--sans); letter-spacing: -0.015em; }
h3, legend { font: 600 1rem/1.45 var(--sans); }
p { margin: 0.5rem 0; max-width: 64ch; text-wrap: pretty; }
ul { margin: 0.5rem 0; padding-left: 1.25rem; }
code, kbd { font: 500 0.8125em var(--mono); background: var(--subtle); padding: 0.1em 0.4em; border-radius: var(--r-xs); border: 1px solid var(--line); }
strong { font-weight: 600; }
.skip { position: absolute; left: 1rem; top: -4rem; z-index: 20; padding: 0.5rem 1rem; background: var(--fg); color: var(--bg); border-radius: var(--r-sm); text-decoration: none; }
.skip:focus { top: 0.5rem; }
.sr { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.num, .time, time, table { font-variant-numeric: tabular-nums; }

/* Icons: one Phosphor duotone sprite (icons.tsx). The duotone layer is the current colour at 20 %, or --tint. */
.i { flex: none; width: 1.25em; height: 1.25em; vertical-align: -0.25em; }
.i-spin { animation: spin 900ms linear infinite; }
/* Channel logos keep their own colour (brands.tsx); a channel without one gets a letter tile. */
.brand-mark { flex: none; width: 1.125em; height: 1.125em; vertical-align: -0.2em; }
.brand-tile { display: inline-grid; place-items: center; flex: none; width: 1.25em; height: 1.25em; border-radius: 4px; background: var(--subtle); box-shadow: inset 0 0 0 1px var(--line); color: var(--fg-2); font-size: 0.75em; font-weight: 700; line-height: 1; }

/* The logo: a stack of squares, the lifted one in pink. It hops while the queue is read and when a post is held. */
.logo { flex: none; color: var(--fg); }
.logo .lift { fill: var(--accent-hi); transform-box: fill-box; transform-origin: 30% 90%; transition: transform 380ms var(--spring); }
.logo .gap { stroke: var(--edge); }
.brand:hover .lift { transform: translate(1px, -3px) rotate(10deg); }
body:has(#live-loading) .brand .lift, .message-loading .lift { animation: hop 900ms var(--spring) infinite; }
body:has(.post-out) .brand .lift { animation: hop 900ms var(--spring) 200ms 2; }
@keyframes hop { 40% { transform: translate(1px, -6px) rotate(18deg); } }
.message-lost .lift { animation: fall 900ms var(--spring) 300ms both; }
@keyframes fall { to { transform: translate(6px, 38px) rotate(64deg); } }

/* Signed out: a masthead. Signed in: a rail that never moves, like a desk drawer; the page beside it changes. */
html { scrollbar-gutter: stable; }
.masthead { view-transition-name: masthead; position: sticky; top: 0; z-index: 10; background: color-mix(in srgb, var(--bg) 82%, transparent); backdrop-filter: saturate(1.6) blur(12px); -webkit-backdrop-filter: saturate(1.6) blur(12px); border-bottom: 1px solid var(--line); }
.masthead-in, main, .foot-in { width: 100%; max-width: var(--max); margin: 0 auto; padding-inline: var(--pad); }
.masthead-in { display: flex; align-items: center; gap: 2rem; min-height: var(--head); }
.brand { display: inline-flex; align-items: center; gap: 0.625rem; min-height: 44px; font: 700 1.3125rem/1 var(--sans); letter-spacing: -0.035em; color: var(--fg); text-decoration: none; }
.brand .logo { width: 2.25rem; height: 2.25rem; margin-left: -0.25rem; }
.head-end { margin-left: auto; display: flex; align-items: center; gap: 0.5rem; }
.theme-switch { display: contents; }
.theme-switch button { width: 40px; padding: 0; color: var(--fg-2); }
.to-dark { display: none !important; }
:root[data-theme="light"] .to-dark { display: inline-flex !important; }
:root[data-theme="light"] .to-light { display: none !important; }
.shell { flex: 1; min-width: 0; display: flex; flex-direction: column; min-height: 100vh; }
body:not(.app) .shell { min-height: 0; }
body.app { display: grid; grid-template-columns: 15rem minmax(0, 1fr); align-items: start; }
.rail { position: sticky; top: 0; z-index: 10; display: flex; flex-direction: column; gap: 1.75rem; height: 100vh; padding: 1.25rem 0.75rem 1rem; border-right: 1px solid var(--line); background: color-mix(in srgb, var(--raised) 72%, transparent); view-transition-name: rail; }
.rail .brand { padding-inline: 0.625rem; }
.rail nav { display: flex; flex-direction: column; gap: 2px; }
.rail nav a { position: relative; display: flex; align-items: center; gap: 0.75rem; min-height: 40px; padding: 0 0.75rem; border-radius: var(--r-sm); font-size: 0.9375rem; font-weight: 500;
  color: var(--fg-2); text-decoration: none; transition: color 150ms ease, background-color 150ms ease; }
.rail nav a .i { width: 1.25rem; height: 1.25rem; }
.rail nav a[aria-current="page"] { color: var(--fg); background: var(--surface); box-shadow: inset 0 0 0 1px var(--line); --tint: var(--accent); --tint-o: 0.9; }
.rail nav a[aria-current="page"]::before { content: ""; position: absolute; left: -0.75rem; top: 0.5rem; bottom: 0.5rem; width: 3px; border-radius: 0 3px 3px 0; background: var(--accent); view-transition-name: nav-rule; }
.rail-foot { margin-top: auto; display: flex; flex-direction: column; gap: 0.75rem; padding: 0 0.625rem; }
.rail-foot .theme-switch { display: none; }
.who { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.8125rem; color: var(--fg-3); }
.seg-icons { align-self: flex-start; }
.seg-icons button { width: 36px; padding: 0; }

main { flex: 1; padding-block: 3rem 5rem; }
.narrow { max-width: 44rem; }
.page-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 1rem 2rem; margin-bottom: 2rem; }
.page-head p { margin: 0.75rem 0 0; color: var(--fg-2); font-size: 1.0625rem; }
.eyebrow { display: inline-flex; align-items: center; gap: 0.375rem; margin: 0 0 0.75rem; font-size: 0.875rem; font-weight: 600; color: var(--accent); --tint: var(--accent); }

/* The footer. Signed out: what Lastcall is, where things are, its promise, the theme. Signed in: one quiet line. */
.site-foot { margin-top: auto; border-top: 1px solid var(--line); background: var(--raised); font-size: 0.9375rem; }
.foot-in { display: grid; grid-template-columns: minmax(0, 1.6fr) repeat(3, minmax(0, 1fr)); gap: 2rem 3rem; padding-block: 3rem 2rem; }
.slim { background: none; font-size: 0.875rem; color: var(--fg-3); }
.slim .foot-in { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 1.5rem; padding-block: 1.25rem; }
.slim p { margin: 0; }
.slim ul { display: flex; flex-wrap: wrap; gap: 0 1.5rem; margin: 0; padding: 0; list-style: none; }
.slim a { display: inline-flex; align-items: center; min-height: 36px; color: var(--fg-2); text-decoration: none; }
.slim a:hover { color: var(--fg); }
/* A keycap (the Stageshow kit's key): raised by a darker bottom edge, so it reads as a key and not as code. */
kbd.cap { display: inline-grid; place-items: center; min-width: 1.375rem; height: 1.375rem; padding: 0 0.3125rem; border: 0; border-radius: 5px; background: var(--raised);
  box-shadow: inset 0 0 0 1px var(--line-2), inset 0 -2px 0 var(--line-2); color: var(--fg-2); font: 600 0.6875rem/1 var(--mono); }
.keys-join { color: var(--fg-3); font-size: 0.75rem; }
/* Each rail place shows its keys on hover or focus, never while folded, on touch screens or with shortcuts off */
.nav-keys { display: flex; gap: 0.1875rem; margin-left: auto; opacity: 0; transition: opacity 140ms ease; }
.rail nav a:hover .nav-keys, .rail nav a:focus-visible .nav-keys { opacity: 1; }
.rail-keys kbd.cap { margin-left: 0.25rem; }
:root[data-rail="collapsed"] .nav-keys, :root[data-rail="collapsed"] .rail-keys kbd.cap { display: none; }
.tip-head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.tip .tip-keys { display: flex; gap: 0.1875rem; color: inherit; }
.tip kbd.cap { min-width: 1.25rem; height: 1.25rem; background: color-mix(in srgb, var(--bg) 16%, var(--fg)); box-shadow: inset 0 -2px 0 color-mix(in srgb, var(--bg) 32%, var(--fg)); color: var(--bg); }
:root[data-keys-off] .nav-keys, :root[data-keys-off] .rail-keys kbd.cap { display: none; }
@media (hover: none) { .nav-keys, .rail-keys, .tip-keys { display: none; } }
/* A window as narrow as a small phone has no room for it in the top bar */
@media (max-width: 24rem) { .rail-keys { display: none; } }
.keys-list { display: grid; gap: 0.375rem; margin: 1rem 0 0; }
.keys-list div { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.keys-list dt { display: flex; align-items: center; gap: 0.25rem; }
.keys-list dd { margin: 0; color: var(--fg-2); }
.keys-on { display: flex; align-items: center; gap: 0.5rem; margin-top: 1.25rem; min-height: 36px; }
.foot-brand p { margin: 0.75rem 0 0; max-width: 26ch; color: var(--fg-2); }
.foot-col h2 { margin: 0 0 0.5rem; font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); letter-spacing: 0; }
.foot-col ul { margin: 0; padding: 0; list-style: none; }
.foot-col a, .foot-col span { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 36px; color: var(--fg-2); text-decoration: none; }
.foot-col span { color: var(--fg-3); }
.foot-base { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 1rem; grid-column: 1 / -1; padding-top: 1.5rem; border-top: 1px solid var(--line); color: var(--fg-3); font-size: 0.875rem; }
.foot-base p { margin: 0; max-width: none; }
.seg { display: inline-flex; padding: 3px; gap: 2px; border: 1px solid var(--line); border-radius: 999px; background: var(--bg); }
.seg button { min-height: 32px; padding: 0 0.75rem; border: 0; border-radius: 999px; background: none; box-shadow: none; font-size: 0.8125rem; font-weight: 500; color: var(--fg-2); }
:root:not([data-theme]) [data-theme-option="dark"], :root[data-theme="light"] [data-theme-option="light"] { background: var(--subtle); color: var(--fg); box-shadow: inset 0 0 0 1px var(--line); }
.seg .i { width: 1rem; height: 1rem; }

/* Buttons: square-shouldered like a ticket, pink only for the one action that matters. They answer when pressed. */
button, .button { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 0.5rem; min-height: 40px; padding: 0 1rem;
  border: 1px solid var(--line-2); border-radius: var(--r-sm); background: var(--surface); color: var(--fg); font: 600 0.9375rem/1.2 var(--sans); letter-spacing: -0.005em;
  text-decoration: none; cursor: pointer; white-space: nowrap; overflow-wrap: normal;
  transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, transform 160ms var(--spring), box-shadow 150ms ease; }
button .i, .button .i { width: 1.125rem; height: 1.125rem; margin-inline: -0.125rem; }
button:active:not(:disabled), .button:active { transform: scale(0.97); }
.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); --tint: var(--on-accent); box-shadow: 0 1px 0 rgb(255 255 255 / 0.2) inset, 0 6px 16px -8px var(--accent); }
.solid { background: var(--fg); border-color: var(--fg); color: var(--bg); --tint: var(--bg); }
.ghost { background: none; border-color: transparent; }
/* Ignore link: a quiet button that lights pink when you reach for it. */
.ignore-btn .i { transition: color 150ms ease; }
.danger { color: var(--danger); border-color: color-mix(in srgb, var(--danger) 40%, transparent); }
.big { min-height: 48px; padding-inline: 1.375rem; font-size: 1rem; border-radius: 10px; }
.small { min-height: 32px; padding: 0 0.625rem; font-size: 0.8125rem; border-radius: var(--r-xs); }
button[aria-busy="true"] { cursor: progress; }
button:disabled { background: var(--subtle); border-color: transparent; color: var(--fg-3); box-shadow: none; cursor: not-allowed; }
.arrow .i { transition: transform 200ms var(--out); }

/* Busy: a button that waits for Buffer says so at once. */
form[data-busy] button[type="submit"] { cursor: progress; color: transparent; }
form[data-busy] button[type="submit"]::after { content: ""; position: absolute; inset: 0; margin: auto; width: 1.125rem; height: 1.125rem; border-radius: 50%; border: 2px solid var(--fg); border-color: var(--fg) var(--fg) transparent transparent; animation: spin 700ms linear infinite; }
form[data-busy] button.primary[type="submit"]::after { border-color: var(--on-accent) var(--on-accent) transparent transparent; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Form controls. Switches are the hold rules, radios the choices. */
form { margin: 0; }
fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
legend { padding: 0; }
label { cursor: pointer; }
input[type="radio"], input[type="checkbox"] { flex: none; margin: 0; cursor: pointer; appearance: none; display: grid; place-items: center; }
input[type="radio"] { width: 1.25rem; height: 1.25rem; border: 1.5px solid var(--edge); border-radius: 50%; background: var(--surface); transition: border-color 150ms ease; }
input[type="radio"]::after { content: ""; width: 0.5rem; height: 0.5rem; border-radius: 50%; background: var(--accent); transform: scale(0); transition: transform 220ms var(--spring); }
input[type="radio"]:checked { border-color: var(--accent); }
input[type="radio"]:checked::after { transform: scale(1); }
input[type="checkbox"] { width: 2.5rem; height: 1.5rem; border-radius: 999px; background: var(--line-2); transition: background-color 200ms ease; justify-items: start; padding: 0 3px; }
input[type="checkbox"]::after { content: ""; width: 1.125rem; height: 1.125rem; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgb(0 0 0 / 0.3); transition: transform 280ms var(--spring); }
input[type="checkbox"]:checked { background: var(--accent); }
input[type="checkbox"]:checked::after { transform: translateX(1rem); }
input:disabled { opacity: 0.45; cursor: not-allowed; }
@media (forced-colors: active) { input[type="checkbox"], input[type="radio"] { appearance: auto; } }
input[type="url"] { box-sizing: border-box; min-height: 40px; padding: 0 0.75rem; font: inherit; font-size: 0.9375rem; color: var(--fg); background: var(--surface); border: 1px solid var(--line-2); border-radius: var(--r-sm); }
input[type="url"]:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
/* A field Lastcall refused: a red edge, and its message just under it, with an icon so colour isn't alone. */
[aria-invalid="true"] { border-color: var(--danger); }
.field-error { display: flex; align-items: center; gap: 0.375rem; flex-basis: 100%; max-width: none; margin: 0.5rem 0 0; font-size: 0.875rem; font-weight: 600; color: var(--danger); animation: rise 240ms var(--out) both; }
.field-error::before { content: "!"; display: inline-grid; place-items: center; flex: none; width: 1rem; height: 1rem; border-radius: 50%; background: var(--danger); color: var(--bg); font-size: 0.6875rem; font-weight: 800; }
select { min-height: 40px; max-width: 100%; padding: 0 2rem 0 0.75rem; font: inherit; font-size: 0.9375rem; color: var(--fg); background: var(--surface); border: 1px solid var(--line-2); border-radius: var(--r-sm); }

/* Surfaces. One depth cue each: a hairline in both themes, a shadow only for what floats. */
.card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); }
.notice { display: flex; align-items: flex-start; gap: 0.625rem; max-width: none; margin: 0 0 1.5rem; padding: 0.875rem 1rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); color: var(--fg); --tint: var(--fresh); }
.notice > .i { color: var(--fresh); margin-top: 0.1em; }
.notice-bad { border-color: color-mix(in srgb, var(--danger) 35%, transparent); background: var(--danger-bg); }
.notice-bad > .i { color: var(--danger); }
.notice-info { --tint: var(--fg-2); }
.notice-info > .i { color: var(--fg-2); }
.notice > span { flex: 1; min-width: 0; line-height: 1.5; }
.notice > span > b { font-weight: 650; }
.notice-close { display: grid; place-items: center; flex: none; width: 2rem; height: 2rem; margin: -0.375rem -0.5rem -0.375rem 0; border-radius: var(--r-sm); color: var(--fg-3); }
.notice-close:hover { background: var(--hover); color: var(--fg); }
.notice-close .i { width: 1rem; height: 1rem; }
main > .notice { animation: drop 420ms var(--spring) both; }
/* What an action did, pinned to the corner: the page has scrolled to the post the action was about. Above the phone's
   tab bar there. */
main > .notice-toast { position: fixed; z-index: 20; right: 1.5rem; bottom: 1.5rem; width: min(26rem, calc(100vw - 3rem)); margin: 0; background: var(--raised); box-shadow: 0 12px 32px rgb(0 0 0 / 0.35); }
main > .notice-toast.notice-bad { background: color-mix(in srgb, var(--danger) 12%, var(--raised)); }
@media (max-width: 60rem) { main > .notice-toast { left: 1rem; right: 1rem; width: auto; bottom: calc(4.75rem + env(safe-area-inset-bottom)); } }
.quiet { color: var(--fg-2); font-size: 0.9375rem; }
.empty { margin: 1rem 0 0; }
.empty .button { margin-top: 1rem; }
.words { font-style: normal; }
.summary-list { margin: 1.5rem 0; padding: 0 1.25rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); max-width: 44rem; }
.summary-list > div { display: grid; grid-template-columns: 6.5rem minmax(0, 1fr); gap: 0 1rem; padding: 0.875rem 0; border-top: 1px solid var(--line); }
.summary-list > div:first-child { border-top: 0; }
.summary-list dt { color: var(--fg-3); }
.summary-list dd { margin: 0; }
.isolate { margin-top: 2.5rem; }
.step { display: inline-grid; place-items: center; flex: none; width: 1.75rem; height: 1.75rem; border-radius: 50%; background: var(--fg); color: var(--bg); font: 700 0.875rem/1 var(--sans); font-variant-numeric: tabular-nums; }

/* Status chips: an icon, a word, a colour. Never colour alone. */
.chip { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 1.75rem; padding: 0 0.625rem 0 0.5rem; border-radius: 999px; font-size: 0.8125rem; font-weight: 600; line-height: 1.2; white-space: nowrap; overflow-wrap: normal;
  color: var(--fg-2); background: var(--quiet-bg); --tint: currentColor; --tint-o: 0.25; }
.chip .i { width: 1rem; height: 1rem; }
.is-fresh { color: var(--fresh); background: var(--fresh-bg); }
.is-stale { color: var(--stale); background: var(--stale-bg); }
.is-held { color: var(--held); background: var(--held-bg); }
.is-query, .is-pending { color: var(--quiet); background: var(--quiet-bg); }
.is-nolink { color: var(--fg-3); background: none; padding-left: 0; }

/* Tables. */
table { width: 100%; border-collapse: separate; border-spacing: 0; margin: 1rem 0; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); overflow: hidden; }
th { padding: 0.75rem 1.25rem; text-align: left; font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); background: var(--raised); border-bottom: 1px solid var(--line); }
td { padding: 0.875rem 1.25rem; vertical-align: top; border-top: 1px solid var(--line); }
tr:first-child td { border-top: 0; }
/* The page breaks long words anywhere, which squeezes a table's columns to a few letters: in a table a word breaks only
   when it can't fit, and a name in code never does. */
table { overflow-wrap: normal; }
td { overflow-wrap: break-word; }
th, td code { white-space: nowrap; }
/* Phones: each row is a block. Its first cell names it, the next says what it is, and any further cell carries its
   column's name (data-label, copied from the head by UI_SCRIPT). The proof table has its own layout. */
@media (max-width: 40rem) {
  table:not(.proof-table) thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  table:not(.proof-table), table:not(.proof-table) tbody, table:not(.proof-table) tr, table:not(.proof-table) td { display: block; }
  table:not(.proof-table) tr { padding: 0.875rem 1rem; }
  table:not(.proof-table) tr + tr { border-top: 1px solid var(--line); }
  table:not(.proof-table) td { padding: 0; border: 0; white-space: normal; text-align: left; }
  table:not(.proof-table) td:first-child { font-weight: 650; color: var(--fg); }
  table:not(.proof-table) td + td { margin-top: 0.25rem; color: var(--fg-2); }
  table:not(.proof-table) td:nth-child(n + 3)[data-label]::before { content: attr(data-label); display: block; margin-top: 0.5rem; font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); }
}
.num { text-align: right; }
progress { display: block; width: 100%; height: 0.375rem; margin: 0.75rem 0 0; appearance: none; border: 0; border-radius: 999px; overflow: hidden; background: var(--subtle); }
progress::-webkit-progress-bar { background: var(--subtle); }
progress::-webkit-progress-value { background: var(--accent); border-radius: 999px; transition: inline-size 400ms var(--out); }
progress::-moz-progress-bar { background: var(--accent); }

/* One-thing pages (404, errors, sign in again): the mark, what happened, the way on. */
.message { max-width: 34rem; padding-top: 2rem; }
.message .logo { display: block; width: 4.5rem; height: 4.5rem; margin: 0 0 1.5rem -0.5rem; }
.message .button { margin-top: 0.5rem; }

/* Prose pages: privacy, about the checker. */
.prose { max-width: 44rem; }
.policy { padding-block: 1rem 2rem; }
.policy .docs-lede { margin-top: 0.75rem; font-size: 1.1875rem; color: var(--fg-2); }
.policy-updated { margin-top: 3rem; font-size: 0.875rem; color: var(--fg-3); }
.prose h2 { margin-top: 2.5rem; }
.proof-table td.is-right, .proof-table td.is-wrong { white-space: nowrap; font-weight: 600; font-variant-numeric: tabular-nums; }
.proof-table td .i { width: 1rem; height: 1rem; margin-right: 0.375rem; vertical-align: -0.1875rem; }
.proof-table td.is-right .i { color: var(--fresh); }
.proof-table td.is-wrong .i { color: var(--stale); }
@media (max-width: 40rem) {
  .proof-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .proof-table, .proof-table tbody { display: block; }
  .proof-table tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0.125rem 1rem; padding: 0.75rem 0; border-bottom: 1px solid var(--line); }
  .proof-table td { display: block; padding: 0; border: 0; }
  .proof-table td:first-child { font-weight: 650; }
  .proof-table td:nth-child(2), .proof-table td:nth-child(3) { grid-column: 1 / -1; grid-row: auto; color: var(--fg-2); font-size: 0.875rem; }
  .proof-table td:nth-child(4) { grid-column: 2; grid-row: 1; }
}
.prose li + li { margin-top: 0.375rem; }

/* Pencil marks for rare moments, drawn in pink. */
.pencil { display: inline-block; overflow: visible; pointer-events: none; }
.pencil path { fill: none; stroke: currentcolor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 0; }
.pencil-tick { width: 1.125rem; height: 1.125rem; color: var(--fresh); }
.pencil-tick path { stroke-width: 2.5; animation: draw 480ms var(--out) 300ms both; }
.pencil-caret { display: block; width: 2.5rem; height: 1.5rem; margin: 0.5rem 0 0 1.25rem; color: var(--accent); }
.pencil-caret path { animation: draw 700ms var(--out) 400ms both; }
@keyframes draw { from { stroke-dashoffset: 1; } }

/* Elevation. Light theme: shadows. Dark theme: shadows vanish on black, so a lifted surface gets lighter and gains a
   hairline instead. Three steps only: raised (cards on hover), pop (popovers, menus), modal (dialogs). */
:root { --e-raised: 0 0 0 1px var(--line-2); --e-pop: 0 0 0 1px rgb(255 255 255 / 0.1), 0 16px 40px -8px rgb(0 0 0 / 0.9); --e-modal: 0 0 0 1px rgb(255 255 255 / 0.12), 0 32px 80px -12px rgb(0 0 0 / 0.95); --overlay-bg: #121212; --scrim: rgb(0 0 0 / 0.6); }
:root[data-theme="light"] { --e-raised: 0 1px 2px rgb(0 0 0 / 0.06), 0 6px 16px -6px rgb(0 0 0 / 0.14); --e-pop: 0 0 0 1px rgb(0 0 0 / 0.06), 0 12px 32px -8px rgb(0 0 0 / 0.22); --e-modal: 0 0 0 1px rgb(0 0 0 / 0.06), 0 28px 64px -16px rgb(0 0 0 / 0.35); --overlay-bg: #ffffff; --scrim: rgb(10 10 10 / 0.4); }

/* Overlays: the browser's own popover. A .dialog asks one question and is centred over a scrim; a .pop is a panel of
   facts. Both open with a short rise, close at once, trap nothing and close on Escape (native). Usage:
   <button popovertarget="x">…</button> <div id="x" popover class="dialog">…</div> */
[popover] { margin: auto; padding: 0; border: 0; color: var(--fg); background: var(--overlay-bg); }
.dialog { width: min(28rem, calc(100vw - 2rem)); padding: 1.5rem; border-radius: 16px; box-shadow: var(--e-modal); }
.pop { width: min(30rem, calc(100vw - 2rem)); max-height: min(36rem, calc(100vh - 4rem)); overflow: auto; padding: 1.25rem; border-radius: var(--r); box-shadow: var(--e-pop); overscroll-behavior: contain; }
.dialog::backdrop, .pop::backdrop { background: var(--scrim); backdrop-filter: blur(2px); }
.dialog:popover-open, .pop:popover-open { animation: overlay-in 220ms var(--out) both; }
@keyframes overlay-in { from { opacity: 0; transform: translateY(8px) scale(0.98); } }
.dialog h2 { margin: 0 0 0.5rem; font-size: 1.125rem; }
.dialog p { margin: 0; color: var(--fg-2); }
.dialog-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.5rem; margin-top: 1.5rem; }
.dialog-icon { display: grid; place-items: center; width: 2.5rem; height: 2.5rem; margin-bottom: 1rem; border-radius: 10px; background: var(--subtle); }
.dialog-icon .i { width: 1.375rem; height: 1.375rem; }


/* Shared motion. The signature is the flap: a status that changes turns over like a departures board. */
.flap { display: inline-flex; transform-origin: 50% 0; animation: flap 520ms var(--spring) both; }
@keyframes flap { 0% { opacity: 0; transform: perspective(240px) rotateX(-92deg); } 60% { opacity: 1; } 100% { transform: none; } }
@keyframes rise { from { opacity: 0; transform: translateY(8px); } }
@keyframes drop { from { opacity: 0; transform: translateY(-10px); } }
@keyframes pop { from { opacity: 0; transform: scale(0.7); } }
@keyframes fade { from { opacity: 0; } }

/* Page transitions: the nav rule slides, the page settles. */
@media (prefers-reduced-motion: no-preference) { @view-transition { navigation: auto; } }
::view-transition-old(root) { animation: 160ms ease both fade-out; }
::view-transition-new(root) { animation: 180ms ease both fade; }
::view-transition-group(rail), ::view-transition-old(rail), ::view-transition-new(rail) { animation: none; }
/* Signing out or in: the rail and the masthead never just vanish. The one leaving slides away, the one arriving slides
   in, while the page fades between them. Between two pages that both have the rail, it holds still, as above. */
::view-transition-old(rail):only-child { animation: 260ms var(--travel) both rail-out; }
::view-transition-new(rail):only-child { animation: 320ms var(--out) both rail-in; }
::view-transition-old(masthead):only-child { animation: 180ms ease both fade-out; }
::view-transition-new(masthead):only-child { animation: 320ms var(--out) 80ms both masthead-in; }
@keyframes rail-out { to { opacity: 0; transform: translateX(-24px); } }
@keyframes rail-in { from { opacity: 0; transform: translateX(-24px); } }
@keyframes masthead-in { from { opacity: 0; transform: translateY(-12px); } }
@keyframes fade-out { to { opacity: 0; } }
@keyframes fade-up { from { opacity: 0; transform: translateY(6px); } }
::view-transition-group(nav-rule) { animation-duration: 360ms; animation-timing-function: var(--spring); }

@media (hover: hover) {
  a:hover { text-decoration-color: currentColor; }
  .rail nav a:hover { color: var(--fg); background: var(--hover); }
  .foot-col a:hover { color: var(--fg); }
  button:hover:not(:disabled), .button:hover { background: var(--hover); border-color: var(--edge); }
  .primary:hover:not(:disabled) { background: var(--accent-2); border-color: var(--accent-2); }
  .solid:hover:not(:disabled) { background: var(--fg-2); border-color: var(--fg-2); }
  .ghost:hover:not(:disabled) { background: var(--subtle); border-color: transparent; }
  .ignore-btn:hover:not(:disabled) { background: var(--accent-bg); color: var(--accent); --tint: var(--accent); --tint-o: 0.35; }
  .danger:hover:not(:disabled) { background: var(--danger-bg); border-color: var(--danger); }
  .arrow:hover .i { transform: translateX(3px); }
}
/* The rail folds to its icons (a cookie remembers it): labels go, each place keeps its tooltip. */
body.app { transition: grid-template-columns 260ms var(--out); }
.rail-toggle, .sign-out { display: contents; }
.rail-docs { align-self: flex-start; gap: 0.5rem; color: var(--fg-2); }
:root[data-rail="collapsed"] .rail-docs { align-self: center; width: 40px; padding: 0; }
/* A link into the docs from the page it explains: small, quiet, with a book. */
.doc-link { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 0.875rem; font-weight: 600; color: var(--fg-2); text-decoration: none; --tint: var(--accent); }
.doc-link .i { width: 1rem; height: 1rem; color: var(--accent); }
.doc-link:hover { color: var(--fg); text-decoration: underline; text-underline-offset: 3px; }
.sign-out button { align-self: flex-start; gap: 0.5rem; color: var(--fg-2); }
:root[data-rail="collapsed"] .sign-out button { align-self: center; width: 40px; padding: 0; }
.rail-toggle button { align-self: flex-start; gap: 0.5rem; color: var(--fg-2); }
.rail-toggle .i { transition: transform 260ms var(--out); }
:root[data-rail="collapsed"] body.app { grid-template-columns: 4.5rem minmax(0, 1fr); }
:root[data-rail="collapsed"] .rail { padding-inline: 0.625rem; }
:root[data-rail="collapsed"] .rail .rail-label, :root[data-rail="collapsed"] .rail .who { display: none; }
:root[data-rail="collapsed"] .rail .brand { justify-content: center; padding: 0; }
:root[data-rail="collapsed"] .rail .brand .logo { margin: 0; }
:root[data-rail="collapsed"] .rail nav a { justify-content: center; padding: 0; }
:root[data-rail="collapsed"] .rail nav a[aria-current="page"]::before { left: -0.625rem; }
:root[data-rail="collapsed"] .rail-foot { align-items: center; padding: 0; }
:root[data-rail="collapsed"] .seg-icons { flex-direction: column; align-self: center; border-radius: 12px; }
:root[data-rail="collapsed"] .rail-toggle button { align-self: center; width: 40px; padding: 0; }
:root[data-rail="collapsed"] .rail-toggle .i { transform: scaleX(-1); }

/* The tooltip: inverted ink, one short line and an optional quiet second one, an arrow at the element. */
.tip { position: fixed; z-index: 100; display: flex; flex-direction: column; gap: 0.125rem; max-width: 18rem; padding: 0.4375rem 0.625rem; border-radius: var(--r-xs);
  background: var(--fg); color: var(--bg); font: 500 0.8125rem/1.35 var(--sans); box-shadow: var(--e-pop); pointer-events: none;
  opacity: 0; translate: 0 4px; transition: opacity 120ms ease, translate 160ms var(--out); }
.tip[data-below] { translate: 0 -4px; }
.tip[data-show] { opacity: 1; translate: 0 0; }
.tip b { font-weight: 650; }
.tip span { color: color-mix(in srgb, var(--bg) 70%, var(--fg)); font-variant-numeric: tabular-nums; }
.tip::after { content: ""; position: absolute; left: 50%; bottom: -4px; width: 8px; height: 8px; margin-left: -4px; background: inherit; border-radius: 1px; rotate: 45deg; }
.tip[data-below]::after { top: -4px; bottom: auto; }
.tip[data-side="right"] { translate: -4px 0; }
.tip[data-side="right"][data-show] { translate: 0 0; }
.tip[data-side="right"]::after { left: -4px; top: 50%; bottom: auto; margin: -4px 0 0; }
@media (prefers-reduced-motion: reduce) { .tip { transition: none; } }

/* Leaving for another page: a thin pink line runs across the top until it arrives. */
.going { position: fixed; top: 0; left: 0; right: 0; z-index: 101; height: 2px; background: var(--accent); transform-origin: left; transform: scaleX(0); opacity: 0; pointer-events: none; }
:root[data-going] .going { opacity: 1; animation: going 8s cubic-bezier(0.1, 0.7, 0.1, 1) 150ms both; }
@keyframes going { from { transform: scaleX(0); } 20% { transform: scaleX(0.6); } to { transform: scaleX(0.95); } }

@media (max-width: 60rem) {
  :root { --pad: 1rem; --head: 3.5rem; }
  h1 { font-size: 2rem; }
  main { padding-block: 2rem 3.5rem; }
  /* Phones: the rail becomes a top bar, and the places a tab bar at the thumb. */
  body.app { display: block; }
  .rail { flex-direction: row; align-items: center; gap: 0.5rem; height: auto; min-height: var(--head); padding: 0 var(--pad); border-right: 0; border-bottom: 1px solid var(--line); background: var(--bg); }
  .rail .brand { flex: none; padding: 0; font-size: 1.1875rem; white-space: nowrap; }
  .rail .brand .logo { width: 2rem; height: 2rem; }
  .rail-foot { flex-direction: row; align-items: center; margin: 0 0 0 auto; padding: 0; }
  .rail-foot .who, .rail-foot .seg, .rail-toggle { display: none; }
  .sign-out button, .rail-docs { width: 40px; padding: 0; }
  :root[data-rail] .rail .sign-out .rail-label, .rail .sign-out .rail-label, .rail .rail-docs .rail-label { display: none; }
  :root[data-rail="collapsed"] body.app { grid-template-columns: minmax(0, 1fr); }
  :root[data-rail="collapsed"] .rail .rail-label { display: inline; }
  .rail-foot .theme-switch { display: contents; }
  .rail nav { position: fixed; left: 0; right: 0; bottom: 0; z-index: 10; display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0; padding: 0.25rem 0.25rem calc(0.25rem + env(safe-area-inset-bottom)); background: var(--bg); border-top: 1px solid var(--line); }
  .rail nav a { flex-direction: column; justify-content: center; gap: 0.125rem; min-height: 52px; padding: 0.25rem 0; font-size: 0.6875rem; text-align: center; }
  .rail nav a[aria-current="page"] { background: none; box-shadow: none; }
  .rail nav a[aria-current="page"]::before { left: 30%; right: 30%; top: -0.25rem; bottom: auto; width: auto; height: 3px; border-radius: 0 0 3px 3px; }
  body.app .shell { padding-bottom: calc(4.25rem + env(safe-area-inset-bottom)); min-height: 0; }
  .foot-in { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 2rem 1.5rem; padding-block: 2.5rem 1.5rem; }
  .foot-brand { grid-column: 1 / -1; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
`;
