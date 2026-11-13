// Settings (holds, emails, freeze, account) and the one-question pages around it: confirm, delete, deleted.
export const SETTINGS = `
/* Settings: one column beside the app rail. A row of tabs that stays in reach, one card per section; each card reads top to
   bottom: what it is, the rows, its button at the foot on the right. */
.settings { max-width: 46rem; }
.set-tabs { position: sticky; top: 0; z-index: 5; display: flex; gap: 0.25rem; margin: 0 0 1.5rem; padding: 0.5rem 0; overflow-x: auto; scrollbar-width: none;
  background: color-mix(in srgb, var(--bg) 64%, transparent); backdrop-filter: saturate(1.4) blur(14px); -webkit-backdrop-filter: saturate(1.4) blur(14px); border-bottom: 1px solid var(--line); }
.set-tabs a { position: relative; flex: none; display: inline-flex; align-items: center; gap: 0.5rem; min-height: 40px; padding: 0 0.875rem; border-radius: var(--r-sm); color: var(--fg-2); font-size: 0.9375rem; font-weight: 500; text-decoration: none; transition: background-color 150ms ease, color 150ms ease; }
.set-tabs a .i { width: 1.125rem; height: 1.125rem; }
.set-tabs a::after { content: ""; position: absolute; left: 0.875rem; right: 0.875rem; bottom: -0.5625rem; height: 2px; border-radius: 2px 2px 0 0; background: var(--accent); transform: scaleX(0); transition: transform 280ms var(--out); }
.settings:has(#holds:target) [href="#holds"], .settings:has(#emails:target) [href="#emails"], .settings:has(#chat:target) [href="#chat"], .settings:has(#freeze:target) [href="#freeze"], .settings:has(#prefs:target) [href="#prefs"], .settings:has(#account:target) [href="#account"] { color: var(--fg); --tint: var(--accent); --tint-o: 0.9; }
.settings:has(#holds:target) [href="#holds"]::after, .settings:has(#emails:target) [href="#emails"]::after, .settings:has(#chat:target) [href="#chat"]::after, .settings:has(#freeze:target) [href="#freeze"]::after, .settings:has(#prefs:target) [href="#prefs"]::after, .settings:has(#account:target) [href="#account"]::after { transform: none; }
.set-body { display: grid; gap: 1.5rem; min-width: 0; }
.set-card { scroll-margin-top: 5rem; overflow: hidden; }
.set-card:target { animation: lit 1400ms var(--out); }
@keyframes lit { from { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-bg); } }
.set-head { padding: 1.5rem 1.5rem 1.125rem; }
.set-head h2 { display: flex; align-items: center; gap: 0.75rem; }
.set-head h2 .tile { width: 2rem; height: 2rem; }
.set-head h2 .tile .i { width: 1.125rem; height: 1.125rem; }
.set-head h2 + p { margin-top: 0.5rem; }
.set-head p { margin: 0.375rem 0 0; color: var(--fg-2); font-size: 0.9375rem; }
.set-head .doc-link { margin-top: 0.625rem; }
.set-head-art { display: flex; align-items: center; justify-content: space-between; gap: 1.5rem; padding-right: 1.5rem; }
.set-head-art .fig { flex: none; margin: 1.5rem 0 1.25rem; }
.set-cap { margin: 0; max-width: none; padding: 0.75rem 1.5rem 0.25rem; border-top: 1px solid var(--line); font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); }

/* A row: an icon tile, the name and one line about it, its control on the right. A rule that is on lights its tile pink. */
.set-row { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 4rem; padding: 0.875rem 1.5rem; border-top: 1px solid var(--line); transition: background-color 150ms ease; }
.set-cap + .set-row { border-top: 0; }
/* "Every reason" heads the reasons it switches. */
.set-all + .set-row { border-top-color: var(--line-2); }
.set-text { flex: 1; display: flex; flex-direction: column; gap: 0.125rem; min-width: 0; }
.set-name { margin: 0; font: 600 0.9375rem/1.4 var(--sans); color: var(--fg); }
.set-row .aside, .set-desc { font-size: 0.875rem; line-height: 1.45; color: var(--fg-2); }
.tile { flex: none; display: grid; place-items: center; width: 2.25rem; height: 2.25rem; border-radius: var(--r-sm); background: var(--subtle); color: var(--fg-2); --tint: var(--fg-2); transition: background-color 200ms ease, color 200ms ease; }
.tile .i { width: 1.25rem; height: 1.25rem; }
.set-row:has(input[type="checkbox"]:checked) .tile { background: var(--accent-bg); color: var(--accent); --tint: var(--accent); --tint-o: 0.35; }
.set-row:has(input[type="checkbox"]:checked) .tile .i { animation: pop 360ms var(--spring); }
.set-row:has(input[type="checkbox"]) label { cursor: pointer; }
.set-row:has(input:disabled) .set-name { color: var(--fg-3); cursor: not-allowed; }
.set-row:has(input:disabled) .tile { opacity: 0.6; }
.set-gate { margin: 0 1.5rem 1.125rem; background: var(--raised); --tint: var(--fg-2); }
.set-gate > .i { color: var(--fg-2); }

/* Radios sit left of their words, like a list of choices; the time zone lines up under the digest's words. */
.set-radio { justify-content: flex-start; flex-wrap: wrap; gap: 0 0.875rem; cursor: pointer; }
.set-radio .set-name { cursor: pointer; }
.set-digest .zone { flex-basis: 100%; display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem 0.75rem; margin: 0.625rem 0 0.125rem 2.125rem; font-size: 0.875rem; color: var(--fg-2); }
.set-digest .zone select { flex: 1 1 14rem; max-width: 20rem; }
.set-digest:has(input:not(:checked)) .zone select { opacity: 0.6; }
/* Email off: the email choices step back, and one line says why. */
.email-off-note { display: none; color: var(--fg-2); font-weight: 500; }
.email-when:disabled .email-off-note { display: block; }
.email-when:disabled .email-off-note ~ .set-row { opacity: 0.5; cursor: not-allowed; }
.email-when:disabled .set-name, .email-when:disabled .zone { cursor: not-allowed; }
.email-when:disabled .set-cap[aria-hidden] { display: none; }

/* Team alerts (ADR-0012): one row per service. Each has its logo, its masked name or "Not connected", a Connected
   chip, and then either Send a test and Disconnect, or a field with Connect and the steps behind "Where do I find
   this?". Then what the channel will see. */
.set-card > .notice { margin: 0 1.5rem 1.125rem; }
.alerts-row { display: grid; gap: 0.875rem; padding: 1.125rem 1.5rem 1.25rem; border-top: 1px solid var(--line); scroll-margin-top: 5rem; }
.alerts-row > .notice { margin: 0; }
.alerts-row-head { display: flex; align-items: center; gap: 0.875rem; }
.alerts-logo { background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); }
.alerts-logo .chat-logo { width: 1.375rem; height: 1.375rem; }
.chat-logo { width: 1.25rem; height: 1.25rem; flex: none; }
.alerts-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; padding-left: 3.125rem; }
.alerts-actions form { display: contents; }
.alerts-connect { display: grid; gap: 0.625rem; padding-left: 3.125rem; }
.alerts-input { position: relative; display: flex; flex-wrap: wrap; gap: 0.5rem; }
.alerts-input input { flex: 1 1 16rem; min-width: 0; padding-left: 2.5rem; font-family: var(--mono); font-size: 0.875rem; }
.alerts-input-logo { position: absolute; left: 0.75rem; top: 1.25rem; translate: 0 -50%; display: grid; place-items: center; pointer-events: none; color: var(--fg-3); }
.alerts-input-logo .i { width: 1.125rem; height: 1.125rem; }
.alerts-how summary { width: fit-content; font-size: 0.875rem; font-weight: 600; color: var(--fg-2); cursor: pointer; }
.alerts-how summary:hover { color: var(--fg); }
.alerts-how ol { margin: 0.5rem 0 0; padding-left: 1.25rem; display: grid; gap: 0.25rem; font-size: 0.875rem; line-height: 1.45; color: var(--fg-2); }
.alerts-preview { margin: 0; padding: 1.25rem 1.5rem 1.5rem; border-top: 1px solid var(--line); }
.alerts-preview figcaption { margin-bottom: 0.5rem; font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); }
/* Discord's own dark message look, in both themes, as the channel would show it. */
.alerts-msg { display: flex; gap: 0.75rem; padding: 0.875rem 1rem; border-radius: var(--r-sm); background: #313338; color: #dbdee1; font-size: 0.875rem; line-height: 1.45; }
.alerts-avatar { flex: none; width: 2.5rem; height: 2.5rem; border-radius: 50%; overflow: hidden; background: #000; }
.alerts-avatar img { display: block; width: 100%; height: 100%; }
.alerts-msg-text { display: flex; flex-direction: column; gap: 0.125rem; min-width: 0; }
.alerts-msg-text b { color: #f2f3f5; }
.alerts-who { display: flex; align-items: center; gap: 0.375rem; font-weight: 600; color: #f2f3f5; }
.alerts-bot { padding: 0 0.3rem; border-radius: 3px; background: #5865f2; color: #fff; font-size: 0.6875rem; font-weight: 700; line-height: 1.1rem; }
.alerts-ev { color: #949ba4; font-size: 0.8125rem; }
.alerts-link { color: #00a8fc; }
@media (max-width: 44rem) { .alerts-actions, .alerts-connect { padding-left: 0; } }

/* The foot: a note on the left, then the secondary action, "Saved" and the primary button on the right. */
.set-foot { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 0.75rem; margin: 0; padding: 1rem 1.5rem; border-top: 1px solid var(--line); background: var(--raised); }
.set-note { flex: 1 1 18rem; margin: 0 0.75rem 0 0; max-width: none; font-size: 0.875rem; color: var(--fg-2); }
.set-act { display: flex; align-items: center; gap: 0.875rem; margin-left: auto; }
.saved { display: inline-flex; align-items: center; gap: 0.375rem; font-size: 0.875rem; font-weight: 600; color: var(--fresh); --tint: var(--fresh); animation: rise 420ms var(--spring) both; }
p.set-foot { margin: 0; max-width: none; justify-content: flex-start; font-size: 0.875rem; color: var(--fg-2); }

/* Freeze: the run, then each organization. */
.run { display: flex; align-items: center; gap: 1rem; margin: 0 1.5rem 1.125rem; padding: 0.875rem 1rem; border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--raised); animation: drop 420ms var(--spring) both; }
.run.is-running { border-color: color-mix(in srgb, var(--accent) 35%, transparent); background: var(--accent-bg); }
.run-state { flex: 1; min-width: 0; }
.run-state p { display: flex; align-items: flex-start; gap: 0.5rem; margin: 0; max-width: none; font-weight: 500; font-variant-numeric: tabular-nums; --tint: var(--fresh); }
.run-state p > .i { margin-top: 0.15em; color: var(--fresh); }
.is-running .run-state p > .i { color: var(--accent); --tint: var(--accent); }
.run-state progress { margin-top: 0.625rem; background: var(--surface); }
.run-cancel:empty { display: none; }
.orgs { margin: 0; padding: 0; list-style: none; }
.org-count { display: flex; flex-wrap: wrap; align-items: center; gap: 0.25rem 0.5rem; margin: 0; font-size: 0.875rem; color: var(--fg-2); font-variant-numeric: tabular-nums; }
.org-count > span:not(.dot) { display: inline-flex; align-items: center; gap: 0.3rem; }
.org-count .i { width: 1rem; height: 1rem; color: var(--fg-3); }
.org-count .is-frozen { color: var(--held); --tint: var(--held); }
.org-count .is-frozen .i { color: var(--held); }
.org-count .dot { color: var(--fg-3); }
.org .set-text { min-width: 12rem; }
.org-act { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 0.5rem; min-width: 0; }
.org-act form { min-width: 0; max-width: 100%; }
.org-act button { max-width: 100%; }
.org-act .label { min-width: 0; max-width: 14rem; overflow: hidden; text-overflow: ellipsis; }
.set-empty { margin: 0; padding: 1rem 1.5rem 1.25rem; max-width: none; border-top: 1px solid var(--line); color: var(--fg-2); }

/* Account: the danger zone. Red only here, and only on the hairline, the heading icon and the button. */
.set-danger { border-color: color-mix(in srgb, var(--danger) 35%, transparent); }
.set-danger .set-head h2 .tile { background: var(--danger-bg); color: var(--danger); --tint: var(--danger); --tint-o: 0.3; }
.set-danger .set-row, .set-danger .set-foot { border-color: color-mix(in srgb, var(--danger) 20%, transparent); }
.set-danger .set-foot { background: color-mix(in srgb, var(--danger-bg) 45%, var(--surface)); }

/* One-question pages: confirm an email action, delete my data, deleted. A narrow column, a card for the facts, the action
   on the right with the way back to its left. */
.ask { max-width: 40rem; }
.ask .page-head { margin-bottom: 1.5rem; }
.ask .eyebrow .i { width: 1.125rem; height: 1.125rem; }
.ask .summary-list { margin: 0 0 1.25rem; }
.ask-then { margin: 0 0 1.5rem; color: var(--fg-2); }
.ask-act { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 0.75rem; }
.ask-card { margin: 0 0 1.25rem; overflow: hidden; }
.ask-card .set-head { padding-bottom: 0.875rem; }
.ask-list { margin: 0; padding: 0; list-style: none; }
.ask-list li { display: grid; gap: 0.125rem; padding: 0.875rem 1.5rem; border-top: 1px solid var(--line); }
.ask-list .channel { font-size: 0.8125rem; font-weight: 600; color: var(--fg-3); }
.ask-list .words { color: var(--fg); }

/* Drawings (art.tsx): the logo's squares at a larger size. One stroke weight; each moves once, never loops. */
.fig { display: block; overflow: visible; }
.ask > .fig { margin: 0 0 1.25rem -0.25rem; }
.fig-solid { fill: var(--fg); }
.fig-gap { fill: none; stroke: var(--edge); stroke-width: 1.5; stroke-dasharray: 5 4; }
.fig-lift { fill: var(--accent-hi); }
.fig-arc { fill: none; stroke: var(--accent); stroke-width: 1.5; stroke-linecap: round; stroke-dasharray: 0.03 0.04; opacity: 0.55; }
.fig-ghost { fill: none; stroke: var(--accent); stroke-width: 1.5; }
.fig-ghost-1 { opacity: 0.25; animation: ghost 900ms var(--out) 330ms both; }
.fig-ghost-2 { opacity: 0.5; animation: ghost 900ms var(--out) 430ms both; }
@keyframes ghost { 0% { opacity: 0; } 30% { opacity: 0.7; } }
/* The throw: up out of the gap, along the arc, a small overshoot, then rest. Offsets are from where it lands. */
.fig-away { transform-origin: 132px 22px; animation: away 1000ms 250ms both; }
@keyframes away {
  0% { transform: translate(-44px, 38px) rotate(-18deg); animation-timing-function: cubic-bezier(0.3, 0, 0.6, 1); }
  30% { transform: translate(-35px, 13px) rotate(-12deg); animation-timing-function: linear; }
  55% { transform: translate(-20px, 1px) rotate(-6deg); animation-timing-function: cubic-bezier(0.2, 0.7, 0.4, 1); }
  80% { transform: translate(3px, -2px) rotate(4deg); animation-timing-function: var(--out); }
  100% { transform: none; } }
.fig-empty .fig-gap { transform-box: fill-box; transform-origin: center; animation: pop 420ms var(--spring) both; }
.fig-ok { fill: var(--fresh-bg); stroke: var(--fresh); stroke-width: 1.5; transform-box: fill-box; transform-origin: center; animation: pop 420ms var(--spring) 560ms both; }
.fig-tick { fill: none; stroke: var(--fresh); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; animation: draw 420ms var(--out) 860ms both; }
.fig-panel { fill: var(--raised); stroke: var(--line-2); stroke-width: 1.5; }
.fig-cell { fill: var(--surface); stroke: var(--line-2); stroke-width: 1.5; }
.fig-line { fill: none; stroke: var(--line-2); stroke-width: 1.5; stroke-linecap: round; }
.fig-held { fill: var(--held-bg); stroke: var(--held); stroke-width: 1.5; }
.fig-frost { fill: none; stroke: var(--held); stroke-width: 1.5; stroke-linecap: round; }
.fig-flap { transform-box: fill-box; transform-origin: 50% 0; animation: flap 560ms var(--spring) both; }

/* The older choice rows, still used by the try page (try.tsx). */
.spaced { margin-top: 1.25rem; }
fieldset:has(.line) { padding: 0.5rem 1.25rem; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); }
fieldset:has(.line) legend { float: left; width: 100%; padding: 0.75rem 0 0.25rem; }
.line { display: grid; grid-template-columns: 3.5rem minmax(0, 1fr) 17rem; align-items: center; border-top: 1px solid var(--line); }
legend + .line { clear: both; border-top: 0; }
.line > * { min-width: 0; }
.slot { display: flex; align-items: center; min-height: 52px; }
.choice { display: flex; align-items: center; min-height: 52px; padding-right: 1.5rem; cursor: pointer; font-weight: 500; }
.line:has(input:disabled) .choice { color: var(--fg-3); cursor: not-allowed; }
.line .aside { padding: 0.75rem 0 0.75rem 1rem; font-size: 0.875rem; line-height: 1.45; color: var(--fg-2); }
.submit { margin: 1rem 0 0; display: flex; align-items: center; gap: 1rem; }
.then { display: flex; align-items: flex-start; gap: 0.75rem; max-width: 46rem; margin: 1.5rem 0 0; padding: 1rem 1.25rem; background: var(--held-bg); border-radius: var(--r); color: var(--fg); }

@media (hover: hover) {
  .set-tabs a:hover { background: var(--subtle); color: var(--fg); }
  .set-row:has(input[type="checkbox"]:not(:disabled)):hover { background: var(--raised); }
}
@media (max-width: 60rem) {
  .set-tabs { top: var(--head); margin-inline: calc(-1 * var(--pad)); padding-inline: calc(var(--pad) - 0.5rem); }
  .set-card { scroll-margin-top: calc(var(--head) + 4.5rem); }
}
@media (max-width: 30rem) {
  .set-tabs a { padding: 0 0.625rem; gap: 0.375rem; }
  .set-head { padding: 1.25rem 1rem 0.875rem; }
  .set-head-art { padding-right: 0; }
  .set-head-art .fig { display: none; }
  .set-row { padding-inline: 1rem; gap: 0.75rem; }
  .set-cap, .set-foot, .set-empty { padding-inline: 1rem; }
  .set-gate, .run { margin-inline: 1rem; }
  .run { flex-wrap: wrap; gap: 0.75rem; }
  .run-state { flex-basis: 100%; }
  .run-cancel { margin-left: auto; }
  .org { flex-wrap: wrap; }
  .org .set-text { flex-basis: 100%; }
  .org-act { flex: 1; }
  .set-danger .set-row { flex-wrap: wrap; }
  .set-danger .set-row .set-text { flex-basis: 100%; }
  .set-danger .set-row .button { margin-left: auto; }
  /* The time zone list is wider than the phone: its words take the row, and the list goes under them */
  .set-pref { flex-wrap: wrap; }
  .set-pref .set-text { flex-basis: 100%; }
  .set-pref select { width: 100%; }
  .set-digest .zone { margin-left: 0; }
  .set-digest .zone select { flex-basis: 100%; min-width: 0; max-width: none; }
  .ask-list li { padding-inline: 1rem; }
}
/* Hush: how far ahead, three rows with their counts; the chosen one rings in pink. */
.hush-windows { display: grid; gap: 0.375rem; margin: 1rem 0 0; padding: 0; border: 0; }
.hush-window { display: flex; align-items: center; gap: 0.75rem; min-height: 2.75rem; padding: 0 0.875rem; border-radius: var(--r-sm); background: var(--raised); box-shadow: inset 0 0 0 1px var(--line); cursor: pointer; transition: box-shadow 150ms ease; }
.hush-window b { margin-left: auto; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--fg-2); }
.hush-window:has(:checked) { box-shadow: inset 0 0 0 1.5px var(--accent); }
.hush-window:has(:disabled) { cursor: not-allowed; opacity: 0.5; }
/* No popover support: the dialog's own form button stands in for the opener. */
@supports not selector(:popover-open) {
  .pop-opener, .dialog .dialog-icon, .dialog h2, .dialog p, .pop-keep { display: none; }
  .dialog { display: block; width: auto; padding: 0; background: none; box-shadow: none; }
  .dialog .dialog-actions { margin: 0; }
}
`;
