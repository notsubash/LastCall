import type { Database } from 'better-sqlite3';
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import { EVENTS, JOBS, PRODUCTS, RENAMED, RENAMED_EVENTS, type Product } from './catalogue';
import { createToggleLimiter, demoPath, demoState as stateOf, isDemoItem, setDemoState, STATE_LABEL, TOGGLES } from './toggles';

/** The catalogue key behind a handle: the handle itself, or the item a personal copy (`item~code`) is of. */
const itemOf = (handle: string): string | undefined => (handle.includes('~') ? (isDemoItem(handle) ? handle.split('~')[0] : undefined) : handle);

// The demo shop (FR-I1): a fictional store on SHOP_HOST with one product in every state Lastcall reads.
// It answers the same signals real sites give: the Shopify `.js` feed, schema.org JSON-LD and plain HTTP.

const BRAND = 'Lastcall Shop';
const DAY_MS = 86_400_000;
const FLAKY_DELAY_MS = 11_000;
const PRICE = '25.00';
/** Where the builder's easter egg sends people: the person who made Lastcall. */
const BUILDER_URL = 'https://github.com/notsubash';
const stockUrl = (available: boolean) => (available ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock');

// Lastcall's own merch shop: white paper, black ink, the pink lift. The tee's print is the logo's stack, the gig's date
// is split-flap tiles, a deleted product leaves a dashed gap. The demo control sits apart, at the foot, in black.
// A few things to play with, in plain HTML and CSS: colour swatches that recolour the drawing, a ticket stub that
// tears off, date tiles that flip on hover, a teapot that pours, and on the jobs pages a Staff only door that swings
// open onto a pinned note from the person who built the place (/jobs/the-builder).
const STYLE = `*, *::before, *::after { box-sizing: border-box; }
html { overflow-x: clip; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; font: 18px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #0a0a0a; background: #fafafa; overflow-wrap: anywhere; }
.banner { margin: 0; padding: 0.5rem 1rem; font: 0.875rem/1.4 system-ui, sans-serif; text-align: center; background: #0a0a0a; color: #fff; }
.masthead { border-bottom: 1px solid #e5e5e5; background: #fff; }
.masthead-in { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem 2rem; max-width: 64rem; margin: 0 auto; padding: 1rem 1.5rem; }
h1 { margin: 0; font-size: 1.125rem; line-height: 1.4; font-weight: 750; letter-spacing: -0.02em; }
h1 small { margin-left: 0.125rem; font-weight: 500; color: #737373; }
h1 a { text-decoration: none; display: inline-flex; align-items: center; gap: 0.625rem; min-height: 44px; }
.sign { width: 1.75rem; height: 1.75rem; }
nav { display: flex; gap: 1.25rem; font: 0.9375rem/1.2 system-ui, sans-serif; }
nav a { display: inline-flex; align-items: center; min-height: 44px; text-decoration: none; color: #525252; }
nav a[aria-current] { color: #0a0a0a; text-decoration: underline; }
main { flex: 1; display: flex; flex-direction: column; width: 100%; max-width: 64rem; margin: 0 auto; padding: 2.5rem 1.5rem 0; }
h2 { margin: 0 0 0.75rem; font-size: clamp(2.5rem, 7vw, 4.5rem); line-height: 1; font-weight: 750; letter-spacing: -0.04em; }
.kicker { margin: 0 0 0.75rem; font: 600 0.8125rem/1.4 system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #737373; }
.lede { margin: 0; font-size: 1.375rem; }
.pill { display: inline-flex; align-items: center; gap: 0.5rem; margin-top: 1rem; padding: 0.375rem 0.875rem; border-radius: 999px; font: 600 0.9375rem/1.2 system-ui, sans-serif; background: #e3f1e8; color: #1d6b3f; }
.pill::before { content: ""; width: 0.5rem; height: 0.5rem; border-radius: 2px; background: currentcolor; }
.pill.is-out { background: #f6e3de; color: #a33a24; }
.buy { display: flex; width: fit-content; align-items: center; justify-content: center; min-height: 48px; margin-top: 1.5rem; padding: 0 1.5rem; border-radius: 999px; font: 600 1rem/1 system-ui, sans-serif; background: #0a0a0a; color: #fafafa; border: 0; }
a.buy { text-decoration: none; }
.buy[aria-disabled] { background: #e5e5e5; color: #737373; cursor: not-allowed; }
.note { margin: 0.75rem 0 0; font: 0.875rem/1.5 system-ui, sans-serif; color: #737373; }
main > :nth-last-child(2) { margin-bottom: 3rem; }
ul { max-width: 30rem; margin: 1rem 0 0; padding: 0; list-style: none; font-size: 1.125rem; }
li { padding: 0.5rem 0; border-top: 1px solid #e5e5e5; }
li:last-child { border-bottom: 1px solid #e5e5e5; }
li a { display: inline-flex; align-items: center; min-height: 44px; }
a { color: inherit; text-underline-offset: 0.18em; text-decoration-thickness: 1px; }

/* A product: the drawing on sand paper, the words beside it. The stamp lands on the drawing. */
.product { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 2.5rem; align-items: center; }
.art { position: relative; display: grid; place-items: center; aspect-ratio: 1; border-radius: 20px; background: radial-gradient(circle at 30% 25%, #fff 0, #efefef 70%); box-shadow: inset 0 0 0 1px #e5e5e5; }
.art svg { width: 72%; height: auto; }
.sizes { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 1.25rem; padding: 0; }
.sizes li { padding: 0.375rem 0.875rem; border: 1px solid #d4d4d4; border-radius: 8px; font: 500 0.9375rem/1.3 system-ui, sans-serif; }
.sizes li.is-out { color: #737373; text-decoration: line-through; }
.sizes li:last-child { border-bottom: 1px solid #d4d4d4; }
.gap { position: relative; display: grid; place-items: center; aspect-ratio: 1; border: 3px dashed #d4d4d4; border-radius: 20px; font: 600 1rem/1.4 system-ui, sans-serif; color: #a3a3a3; text-align: center; padding: 2rem; }

/* The gig: a ticket with a stub, the date on split-flap tiles. */
/* Two pieces of card, each notched where they meet, so the stub can really tear off along the perforation. */
.ticket { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) 11rem; max-width: 48rem; color: #fafafa; }
.ticket-main, .stub { background: #0a0a0a; }
.ticket-main { padding: 2rem 2rem 2.25rem; border-radius: 18px 0 0 18px;
  -webkit-mask: radial-gradient(circle at 100% 0, #0000 14px, #000 15px) top / 100% 51% no-repeat, radial-gradient(circle at 100% 100%, #0000 14px, #000 15px) bottom / 100% 51% no-repeat;
  mask: radial-gradient(circle at 100% 0, #0000 14px, #000 15px) top / 100% 51% no-repeat, radial-gradient(circle at 100% 100%, #0000 14px, #000 15px) bottom / 100% 51% no-repeat; }
/* Once torn, both pieces keep a ragged edge, tooth for notch, and the perforation is gone. The notches go with it: a
   mask left on under the clip shows their arcs at the corners and a hairline seam where the two edges cross. */
.ticket:has(#tear:checked) :is(.ticket-main, .stub) { -webkit-mask: none; mask: none; }
.ticket:has(#tear:checked) .ticket-main { clip-path: polygon(0 0, 100% 0%, calc(100% - 7px) 6.25%, 100% 12.5%, calc(100% - 7px) 18.75%, 100% 25%, calc(100% - 7px) 31.25%, 100% 37.5%, calc(100% - 7px) 43.75%, 100% 50%, calc(100% - 7px) 56.25%, 100% 62.5%, calc(100% - 7px) 68.75%, 100% 75%, calc(100% - 7px) 81.25%, 100% 87.5%, calc(100% - 7px) 93.75%, 100% 100%, 0 100%); }
.ticket:has(#tear:checked) .stub { border-color: transparent; clip-path: polygon(7px 0, 100% 0, 100% 100%, 7px 100%, 0 93.75%, 7px 87.5%, 0 81.25%, 7px 75%, 0 68.75%, 7px 62.5%, 0 56.25%, 7px 50%, 0 43.75%, 7px 37.5%, 0 31.25%, 7px 25%, 0 18.75%, 7px 12.5%, 0 6.25%); }
.ticket .kicker { color: #a3a3a3; }
.ticket h2 { color: #fafafa; }
.ticket .lede { color: #d4d4d4; }
.flaps { display: flex; gap: 0.375rem; margin-top: 1.25rem; }
.flap { display: grid; place-items: center; min-width: 2.75rem; height: 3.5rem; padding: 0 0.375rem; border-radius: 6px; font: 700 1.75rem/1 ui-monospace, Menlo, monospace; color: #ff5fae;
  background: linear-gradient(#2a2a2a 0 calc(50% - 1px), #000 calc(50% - 1px) calc(50% + 1px), #1f1f1f calc(50% + 1px)); }
.flap.sep { min-width: 0; background: none; color: #737373; }
/* Hover a tile and it flips, like the real boards do. */
@media (hover: hover) { .flap:not(.sep):hover { animation: flip 360ms steps(6) both; } }
@keyframes flip { 50% { transform: rotateX(90deg); } }
.stub { display: flex; flex-direction: column; justify-content: center; gap: 0.5rem; padding: 1.5rem; border-left: 2px dashed #404040; border-radius: 0 18px 18px 0; font: 600 0.9375rem/1.3 system-ui, sans-serif; text-align: center;
  -webkit-mask: radial-gradient(circle at 0 0, #0000 14px, #000 15px) top / 100% 51% no-repeat, radial-gradient(circle at 0 100%, #0000 14px, #000 15px) bottom / 100% 51% no-repeat;
  mask: radial-gradient(circle at 0 0, #0000 14px, #000 15px) top / 100% 51% no-repeat, radial-gradient(circle at 0 100%, #0000 14px, #000 15px) bottom / 100% 51% no-repeat; }
.stub b { font-size: 1.75rem; font-weight: 400; }

/* The job: a careers page, plain and roomy. */
.role { max-width: 44rem; padding: 2rem; border-radius: 16px; background: #fff; box-shadow: 0 1px 0 #e5e5e5, 0 12px 32px -18px rgb(0 0 0 / 0.25); }
.facts { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 1rem 0 0; padding: 0; }
.facts li, .facts li:last-child { padding: 0.25rem 0.75rem; border: 0; border-radius: 999px; background: #f0f0f0; font: 500 0.875rem/1.4 system-ui, sans-serif; }
.duties { font-size: 1.0625rem; }
/* The Staff only door: a small door under the role. Open it and it swings in, and a note is pinned behind it. */
.staff { max-width: 44rem; margin-top: 2rem; }
.staff summary { display: inline-flex; align-items: center; gap: 0.625rem; min-height: 44px; list-style: none; cursor: pointer; font: 600 0.8125rem/1 system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #737373; }
.staff summary::-webkit-details-marker { display: none; }
.staff summary:hover { color: #0a0a0a; }
.staff summary:focus-visible { outline: 2px solid #0a0a0a; outline-offset: 4px; border-radius: 4px; }
.door { width: 1.5rem; height: 2rem; perspective: 120px; }
.door-leaf { transform-origin: 0 50%; transition: transform 520ms cubic-bezier(0.3, 1.3, 0.5, 1); }
.staff[open] .door-leaf { transform: rotateY(-62deg); }
.note { position: relative; max-width: 26rem; margin: 0.75rem 0 0 0.5rem; padding: 1.5rem 1.5rem 1.25rem; background: #fffdf6; color: #262626; font: 1rem/1.5 system-ui, sans-serif;
  box-shadow: 0 1px 0 #e5e5e5, 0 14px 28px -16px rgb(0 0 0 / 0.35); transform: rotate(-1.5deg); transform-origin: 50% 0; animation: pin 520ms cubic-bezier(0.2, 0.9, 0.3, 1.25) both; }
.note::before { content: ""; position: absolute; top: -0.5rem; left: 50%; width: 1rem; height: 1rem; margin-left: -0.5rem; border-radius: 50%; background: #0a0a0a; box-shadow: inset -3px -3px 0 rgb(255 255 255 / 0.18); }
.note p { margin: 0; }
.note .sig { margin-top: 0.75rem; font-size: 0.875rem; color: #737373; }
.note a { display: inline-flex; align-items: center; min-height: 44px; margin-top: 0.25rem; font-weight: 600; color: #0a0a0a; }
@keyframes pin { from { opacity: 0; transform: rotate(-6deg) translateY(-8px); } }
/* The notice itself: paper on the board, pinned, a little crooked. */
.notice { position: relative; max-width: 40rem; padding: 2.25rem 2rem 2rem; background: #fffdf6; box-shadow: 0 1px 0 #e5e5e5, 0 18px 40px -22px rgb(0 0 0 / 0.4); transform: rotate(-0.6deg); }
.notice::before { content: ""; position: absolute; top: -0.625rem; left: 2rem; width: 1.25rem; height: 1.25rem; border-radius: 50%; background: #0a0a0a; box-shadow: inset -3px -3px 0 rgb(255 255 255 / 0.18); }
.notice .fine { margin: 1.5rem 0 0; padding-top: 1rem; border-top: 1px dashed #d4d4d4; font: 0.9375rem/1.5 system-ui, sans-serif; color: #525252; }

/* The stamp: lands on the drawing, the ticket or the role. */
.stamped { position: relative; }
.stamped::after { content: attr(data-stamp); position: absolute; right: 1.25rem; top: 1.25rem; z-index: 2; padding: 0.375rem 0.875rem; font: 700 1.125rem/1 system-ui, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; color: #b4432b; border: 3px double #b4432b; border-radius: 4px; background: rgb(251 248 242 / 0.85); transform: rotate(-8deg); animation: stamp 420ms cubic-bezier(0.2, 0.9, 0.3, 1.3) 250ms both; pointer-events: none; }
@keyframes stamp { from { opacity: 0; transform: rotate(-8deg) scale(1.8); } 70% { opacity: 1; } }

/* The toys. Each is a real input, hidden, its label the thing you press. */
.egg { position: absolute; opacity: 0; width: 1px; height: 1px; pointer-events: none; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.swatch:has(.egg:focus-visible) { outline: 2px solid #0a0a0a; outline-offset: 2px; }
.swatches { display: flex; align-items: center; gap: 0.5rem; margin: 1.25rem 0 0; padding: 0; border: 0; }
.swatches legend { float: left; margin-right: 0.5rem; padding: 0; font: 600 0.875rem/2 system-ui, sans-serif; color: #737373; }
.swatch { width: 2rem; height: 2rem; border-radius: 50%; background: var(--c); box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.15); cursor: pointer; transition: transform 150ms cubic-bezier(0.3, 1.4, 0.5, 1); }
.swatch:hover { transform: scale(1.12); }
.swatch:has(:checked) { box-shadow: 0 0 0 2px #fafafa, 0 0 0 4px #0a0a0a; }
.art .dye { transition: fill 300ms ease; }
.product:has([value="ink"]:checked) .dye { fill: #0a0a0a; }
.product:has([value="pink"]:checked) .dye { fill: #ff5fae; }
.product:has([value="violet"]:checked) .dye { fill: #9d7bff; }
.product:has([value="bone"]:checked) .dye { fill: #e9e4da; }
.stub { position: relative; align-items: center; transform-origin: 0 100%; }
.tear { margin-top: 0.5rem; padding: 0.25rem 0.625rem; border: 1px dashed #737373; border-radius: 6px; font-size: 0.8125rem; color: #d4d4d4; cursor: pointer; }
.tear:hover { color: #fafafa; border-color: #fafafa; }
/* The rip, as paper tears: the perforation gives from the top, so the stub swings away from the ticket on the corner
   still holding (never through it), springs back a little, then the last fibre lets go and it falls, gathering speed. */
.ticket:has(#tear:checked) .stub { animation: rip 1400ms forwards; }
@keyframes rip {
  0% { transform: none; animation-timing-function: cubic-bezier(0.2, 0.8, 0.4, 1); }
  24% { transform: rotate(8deg); animation-timing-function: ease-in-out; }
  34% { transform: rotate(6deg); animation-timing-function: cubic-bezier(0.55, 0, 0.9, 0.45); }
  88% { opacity: 1; }
  100% { transform: translate(28px, 380px) rotate(26deg); opacity: 0; }
}
/* On a phone the stub hangs below the ticket: it tears from the left, hangs on its right corner, then falls. */
@keyframes rip-down {
  0% { transform: none; animation-timing-function: cubic-bezier(0.2, 0.8, 0.4, 1); }
  24% { transform: rotate(-7deg); animation-timing-function: ease-in-out; }
  34% { transform: rotate(-5deg); animation-timing-function: cubic-bezier(0.55, 0, 0.9, 0.45); }
  88% { opacity: 1; }
  100% { transform: translate(-20px, 320px) rotate(-18deg); opacity: 0; }
}
/* The stamp is inked on the ticket, not the stub, so it stays put when the stub goes. */
.ticket.stamped::after { right: 12.5rem; }
.kept { margin: 0.75rem 0 0; font: 600 1rem/1.4 system-ui, sans-serif; color: #e0267d; opacity: 0; transition: opacity 300ms ease 400ms; }
.ticket:has(#tear:checked) ~ .kept { opacity: 1; }
.pour { display: grid; place-items: center; width: 72%; cursor: pointer; }
.pour svg { width: 100%; overflow: visible; }
.pot-body { transform-box: view-box; transform-origin: 110px 130px; transition: transform 600ms cubic-bezier(0.3, 0.7, 0.3, 1); }
.stream { stroke-dasharray: 44; stroke-dashoffset: 44; transition: stroke-dashoffset 300ms ease; }
.tea { transform-box: view-box; transform-origin: 20px 181px; transform: scaleY(0); transition: transform 1400ms ease; }
.pot:has(#pour:checked) .pot-body { transform: rotate(-24deg); }
.pot:has(#pour:checked) .stream { stroke-dashoffset: 0; transition: stroke-dashoffset 400ms ease 550ms; }
.pot:has(#pour:checked) .tea { transform: scaleY(1); transition-delay: 800ms; }

/* Lastcall's demo control: Lastcall's own black, its mark, its pink. */
.toggle { margin: auto calc(50% - 50vw) 0; padding: 1.25rem max(1.5rem, calc(50vw - 30.5rem)) 1.5rem; font: 1rem/1.5 system-ui, sans-serif; background: #000; color: #fafafa; border-top: 3px solid #ff2e93; }
.toggle .toggle-head { display: flex; align-items: center; gap: 0.5rem; margin: 0 0 0.25rem; font-size: 1rem; font-weight: 700; letter-spacing: -0.02em; color: #fafafa; }
.toggle-head svg { width: 1.375rem; height: 1.375rem; }
.toggle p { margin: 0 0 0.875rem; font-size: 0.9375rem; color: #a3a3a3; }
.toggle strong { font-weight: 600; color: #fafafa; }
.toggle form { display: inline-block; margin: 0 0.5rem 0.25rem 0; }
button { min-height: 44px; padding: 0.5rem 1.125rem; font: 650 1rem/1.2 system-ui, sans-serif; color: #0a0a0a; background: #ff5fae; border: 0; border-radius: 8px; cursor: pointer; transition: background-color 120ms ease, transform 120ms ease; }
button:active { transform: scale(0.97); }
:focus-visible { outline: 2px solid currentcolor; outline-offset: 2px; }
@media (hover: hover) { button:hover { background: #ff85c1; } }
@media (max-width: 44rem) {
  .product { grid-template-columns: minmax(0, 1fr); gap: 1.5rem; }
  .ticket { grid-template-columns: minmax(0, 1fr); }
  .ticket-main { border-radius: 18px 18px 0 0; -webkit-mask: none; mask: none; }
  .stub { border-left: 0; border-top: 2px dashed #404040; border-radius: 0 0 18px 18px; flex-direction: row; flex-wrap: wrap; justify-content: space-between; -webkit-mask: none; mask: none; }
  .ticket:has(#tear:checked) .ticket-main { clip-path: polygon(0 0, 100% 0, 100% 100%, 93.75% calc(100% - 7px), 87.5% 100%, 81.25% calc(100% - 7px), 75% 100%, 68.75% calc(100% - 7px), 62.5% 100%, 56.25% calc(100% - 7px), 50% 100%, 43.75% calc(100% - 7px), 37.5% 100%, 31.25% calc(100% - 7px), 25% 100%, 18.75% calc(100% - 7px), 12.5% 100%, 6.25% calc(100% - 7px), 0 100%); }
  .ticket:has(#tear:checked) .stub { animation-name: rip-down; transform-origin: 100% 0; clip-path: polygon(0 7px, 6.25% 0, 12.5% 7px, 18.75% 0, 25% 7px, 31.25% 0, 37.5% 7px, 43.75% 0, 50% 7px, 56.25% 0, 62.5% 7px, 68.75% 0, 75% 7px, 81.25% 0, 87.5% 7px, 93.75% 0, 100% 7px, 100% 100%, 0 100%); }
  .ticket.stamped::after { right: 1.25rem; }
  .flap { min-width: 2.25rem; height: 3rem; font-size: 1.375rem; }
  .role { padding: 1.5rem; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } .ticket:has(#tear:checked) .stub { visibility: hidden; } }`;

/** The shop's tab icon: its sign, inline, so the shop asks for no /favicon.ico. */
const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="12 2 76 76"><rect x="20" y="22" width="24" height="24" rx="6"/><rect x="20" y="50" width="24" height="24" rx="6"/><rect x="48" y="50" width="24" height="24" rx="6"/><rect x="56" y="10" width="24" height="24" rx="6" fill="#ff2e93" transform="rotate(12 68 22)"/></svg>',
)}`;

/** The shop's sign: Lastcall's mark in ink, the lifted square in pink. */
const Sign = () => (
  <svg class="sign" viewBox="12 2 76 76" aria-hidden="true">
    <rect x="20" y="22" width="24" height="24" rx="6" fill="currentColor" />
    <rect x="20" y="50" width="24" height="24" rx="6" fill="currentColor" />
    <rect x="48" y="50" width="24" height="24" rx="6" fill="currentColor" />
    <rect x="49.5" y="23.5" width="21" height="21" rx="5" fill="none" stroke="#a3a3a3" stroke-width="3" stroke-dasharray="5 4" />
    <rect x="56" y="10" width="24" height="24" rx="6" fill="#ff2e93" transform="rotate(12 68 22)" />
  </svg>
);

/** The teapot: pink, with a stream and a cup that fills while it pours. */
const Teapot = () => (
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <defs>
      <clipPath id="cup-inside">
        <path d="M6 163h28l-4 18H10Z" />
      </clipPath>
    </defs>
    {/* Tilted 24° about (110, 130), the spout's tip (36, 86) lands at about (25, 120): the stream starts there. */}
    <g class="pot-body">
      <path d="M62 92h96l-8 58a14 14 0 0 1-14 12H84a14 14 0 0 1-14-12Z" fill="#ff5fae" />
      <path d="M158 104c18 0 22 26 4 30" fill="none" stroke="#e0267d" stroke-width="8" stroke-linecap="round" />
      <path d="M64 108 38 88" stroke="#ff5fae" stroke-width="12" stroke-linecap="round" />
      <path d="M78 92c0-14 14-22 32-22s32 8 32 22Z" fill="#e0267d" />
      <circle cx="110" cy="66" r="6" fill="#0a0a0a" />
    </g>
    <path class="stream" d="M26 121c-2 12-4 26-6 42" fill="none" stroke="#9d7bff" stroke-width="5" stroke-linecap="round" />
    <rect class="tea" x="0" y="160" width="40" height="24" fill="#9d7bff" clip-path="url(#cup-inside)" />
    <path d="M2 160h36l-5 24H7Z" fill="none" stroke="#0a0a0a" stroke-width="3" stroke-linejoin="round" />
  </svg>
);

/** A door, drawn: a frame and a leaf that swings in when the Staff only door is open. */
const Door = () => (
  <svg class="door" viewBox="0 0 24 32" aria-hidden="true">
    <rect x="1" y="1" width="22" height="30" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
    <g class="door-leaf">
      <rect x="3" y="3" width="18" height="28" rx="1" fill="#0a0a0a" />
      <circle cx="17" cy="18" r="1.5" fill="#fafafa" />
    </g>
  </svg>
);

/** The easter egg under every jobs page: a Staff only door, and behind it a note pinned by the person who built the place. */
const StaffDoor = () => (
  <details class="staff">
    <summary>
      <Door />
      Staff only
    </summary>
    <div class="note">
      <p>This shop, and the app that watches it, were built after hours by Subash Pandey.</p>
      <p class="sig">Subash is looking for the next shift: AI engineering.</p>
      <a href="/jobs/the-builder">Read the notice</a>
    </div>
  </details>
);

/** Each product's one-liner under Add to bag. */
const NOTES: Record<string, string> = {
  'lastcall-tee': 'Soft, black, always in stock. Until it isn’t, and then your post knows first.',
  'lastcall-cap': 'Keeps the sun off while Lastcall keeps an eye on your links.',
  'two-tone-hoodie': 'Two tones, one hood. Size S sold out first, as size S does.',
  'night-shift-tee': 'For people who schedule posts at 2am and sleep fine.',
  'sold-out-tee': 'So popular it never came back. Lastcall would have told you.',
};

/** The colours a tee, hoodie or cap can be tried in: they only recolour the drawing. Pink is a mood for the cap alone;
 * the tee and hoodie wear it as a detail. */
const SWATCHES: [string, string][] = [
  ['ink', '#0a0a0a'],
  ['pink', '#ff5fae'],
  ['violet', '#9d7bff'],
  ['bone', '#e9e4da'],
];

/** A full HTML page with the demo banner and, when given, one JSON-LD block. `section` lights the shop's nav. */
function render(title: string, jsonLd: object | null, body: Child, section?: 'shop' | 'events' | 'jobs' | 'tea'): string {
  const ld = jsonLd && JSON.stringify({ '@context': 'https://schema.org', ...jsonLd }).replace(/</g, '\\u003c');
  const nav: [typeof section, string, string][] = [
    ['shop', '/collections/summer', 'Shop'],
    ['events', '/events/lastcall-live', 'Events'],
    ['jobs', '/jobs/barista', 'Jobs'],
    ['tea', '/teapot', 'Tea'],
  ];
  const page = (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{`${title} · ${BRAND}`}</title>
        <link rel="icon" href={FAVICON} />
        <style>{raw(STYLE)}</style>
        {ld && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />}
      </head>
      <body>
        <header>
          <p class="banner">This is a demo shop for Lastcall. It isn’t a real store, and nothing here is for sale.</p>
          <div class="masthead">
            <div class="masthead-in">
              <h1>
                <a href="/collections/summer">
                  <Sign />
                  Lastcall<small>shop · open late</small>
                </a>
              </h1>
              <nav aria-label="Shop">
                {nav.map(([key, href, label]) => (
                  <a href={href} {...(key === section && { 'aria-current': 'page' })}>
                    {label}
                  </a>
                ))}
              </nav>
            </div>
          </div>
        </header>
        <main>{body}</main>
      </body>
    </html>
  );
  return `<!doctype html>${page}`;
}

/** Lastcall's mark, for the demo control (Lastcall's, not the shop's). */
const LastcallMark = () => (
  <svg viewBox="12 2 76 76" aria-hidden="true">
    <rect x="20" y="22" width="24" height="24" rx="6" fill="#fafafa" />
    <rect x="20" y="50" width="24" height="24" rx="6" fill="#fafafa" />
    <rect x="48" y="50" width="24" height="24" rx="6" fill="#fafafa" />
    <rect x="49.5" y="23.5" width="21" height="21" rx="5" fill="none" stroke="#5c5c5c" stroke-width="3" stroke-dasharray="5 4" />
    <rect x="56" y="10" width="24" height="24" rx="6" fill="#ff2e93" transform="rotate(12 68 22)" />
  </svg>
);

/** The public toggle for a demo item (FR-I1): one button per state it isn't in. */
function Toggle({ id, state }: { id: string; state: string }) {
  const others = TOGGLES[itemOf(id)!]!.states.filter((s) => s !== state);
  const copy = id.includes('~');
  return (
    <section class="toggle" aria-label="Lastcall demo control">
      <p class="toggle-head">
        <LastcallMark />
        Lastcall demo control
      </p>
      <p>
        Now: <strong>{STATE_LABEL[state]}</strong>. Lastcall checks the posts that link here as soon as you change it.{' '}
        {copy
          ? 'This is your copy of the item: only posts that link this copy change, and it goes back to normal after a day without changes.'
          : 'Anyone can change this, and it resets every hour.'}
      </p>
      {others.map((next) => (
        <form method="post" action={`/demo/toggle/${id}`}>
          <input type="hidden" name="state" value={next} />
          <button type="submit">Mark {STATE_LABEL[next]!.toLowerCase()}</button>
        </form>
      ))}
    </section>
  );
}

/** The tee, drawn: its print is the logo's stack of squares, one lifted out in the logo's pink. */
const TeeArt = () => (
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <path class="dye" d="M70 30 L40 42 L18 78 L44 90 L54 76 L54 176 L146 176 L146 76 L156 90 L182 78 L160 42 L130 30 Q100 52 70 30 Z" fill="#0a0a0a" />
    <path d="M70 30 Q100 52 130 30" fill="none" stroke="#262626" stroke-width="4" />
    <rect x="80" y="92" width="16" height="16" rx="4" fill="#fafafa" />
    <rect x="80" y="111" width="16" height="16" rx="4" fill="#fafafa" />
    <rect x="99" y="111" width="16" height="16" rx="4" fill="#fafafa" />
    <rect x="100" y="93" width="14" height="14" rx="3" fill="none" stroke="#737373" stroke-width="2" stroke-dasharray="3.5 3" />
    <rect x="105" y="84" width="16" height="16" rx="4" fill="#ff2e93" transform="rotate(12 113 92)" />
  </svg>
);

/** The two-tone hoodie, drawn: hood up behind the neck, drawstrings, a front pocket, and the second tone, the logo's
 * pink, on the hood, cuffs and hem. */
const HoodieArt = () => (
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <path d="M70 54Q100 14 130 54Q118 78 100 80Q82 78 70 54Z" fill="#ff2e93" />
    <path class="dye" d="M64 50 38 62 22 150 22 168 46 168 54 104 58 94V180H142V94L146 104 154 168 178 168 178 150 162 62 136 50Q118 70 100 72Q82 70 64 50Z" fill="#0a0a0a" />
    <path d="M80 58Q100 34 120 58Q110 70 100 70Q90 70 80 58Z" fill="#262626" />
    <path d="M93 70 91 104M107 70 109 104" stroke="#fafafa" stroke-width="3" stroke-linecap="round" />
    <circle cx="91" cy="106" r="3" fill="#fafafa" />
    <circle cx="109" cy="106" r="3" fill="#fafafa" />
    <path d="M70 136H130L138 166H62Z" fill="none" stroke="rgb(255 255 255 / 0.22)" stroke-width="2.5" stroke-linejoin="round" />
    <rect x="58" y="176" width="84" height="10" rx="3" fill="#ff2e93" />
    <rect x="22" y="164" width="24" height="10" rx="3" fill="#ff2e93" />
    <rect x="154" y="164" width="24" height="10" rx="3" fill="#ff2e93" />
  </svg>
);

/** The cap, drawn, with Lastcall's stack on its front. */
const CapArt = () => (
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <path class="dye" d="M40 120 Q40 60 100 56 Q160 60 160 120 Z" fill="#ff5fae" />
    <path d="M40 120 L160 120 Q190 124 188 136 L60 136 Q40 134 40 120 Z" fill="#e0267d" />
    <path d="M100 56 L100 120" stroke="#e0267d" stroke-width="3" />
    <circle cx="100" cy="56" r="5" fill="#e0267d" />
    <g transform="translate(110 78)" fill="#0a0a0a">
      <rect x="0" y="8" width="11" height="11" rx="3" />
      <rect x="0" y="21" width="11" height="11" rx="3" />
      <rect x="13" y="21" width="11" height="11" rx="3" />
      <rect x="15" y="4" width="11" height="11" rx="3" fill="#fafafa" transform="rotate(12 20 9)" />
    </g>
  </svg>
);

function productLd(product: Product, pageUrl: string): object {
  const offer = (available: boolean, url?: string) => ({
    '@type': 'Offer',
    ...(url && { url }),
    price: PRICE,
    priceCurrency: 'USD',
    availability: stockUrl(available),
  });
  const brand = { '@type': 'Brand', name: BRAND };
  if (product.variants.length === 1) {
    return { '@type': 'Product', name: product.title, brand, offers: offer(product.variants[0]!.available) };
  }
  return {
    '@type': 'ProductGroup',
    name: product.title,
    brand,
    hasVariant: product.variants.map((v) => ({
      '@type': 'Product',
      name: `${product.title} (${v.name})`,
      sku: v.sku,
      offers: offer(v.available, `${pageUrl}?variant=${v.id}`),
    })),
  };
}

export function createShopApp(deps: {
  db: Database;
  now: () => Date;
  random?: () => number;
  /** Called after a public toggle changes an item's state (FR-I4). */
  onDemoChange?: (id: string) => void;
}): Hono {
  const shop = new Hono();
  const random = deps.random ?? Math.random;
  const allowToggle = createToggleLimiter(deps.now);
  const origin = (url: string) => `https://${new URL(url).host}`;
  const fromNow = (days: number) => new Date(deps.now().getTime() + days * DAY_MS).toISOString();

  /** The toggled state of a demo item, or undefined for an item with no demo_items row (its state is in the catalogue). */
  const demoState = (id: string): string | undefined => stateOf(deps.db, id);

  /** The catalogue product, with a toggled product's stock from demo_items. A deleted one is not found. */
  const find = (handle: string): Product | undefined => {
    const key = itemOf(handle);
    const product = key === undefined ? undefined : PRODUCTS[key];
    const state = product && demoState(handle);
    if (!product || state === undefined) return product;
    if (state === 'deleted') return undefined;
    return { ...product, variants: product.variants.map((v) => ({ ...v, available: state !== 'sold_out' })) };
  };

  /** The catalogue event, with a toggled event's status and offer from demo_items. */
  const findEvent = (slug: string) => {
    const key = itemOf(slug);
    const event = key === undefined ? undefined : EVENTS[key];
    const state = event && demoState(slug);
    if (!event || state === undefined) return event;
    if (state === 'cancelled') return { name: event.name, status: 'EventCancelled' as const };
    return { name: event.name, status: 'EventScheduled' as const, offer: state === 'sold_out' ? ('SoldOut' as const) : ('InStock' as const) };
  };

  /** The catalogue job; a toggled job that is closed reads as closed yesterday. */
  const findJob = (slug: string) => {
    const key = itemOf(slug);
    const job = key === undefined ? undefined : JOBS[key];
    return job && demoState(slug) === 'closed' ? { ...job, openDays: -1 } : job;
  };

  shop.get('/products/:handle', (c) => {
    const param = c.req.param('handle');
    const feed = param.endsWith('.js');
    const handle = feed ? param.slice(0, -'.js'.length) : param;
    const renamed = RENAMED[handle];
    if (renamed) return c.redirect(`/products/${renamed}${feed ? '.js' : ''}`, 301);
    const product = find(handle);
    const state = demoState(handle);
    if (!product && state === 'deleted' && !feed) {
      return c.html(
        render(
          'Not found',
          null,
          <>
            <div class="product">
              <div class="gap stamped" data-stamp="Deleted">
                This product was here.
              </div>
              <div>
                <p class="kicker">Deleted</p>
                <h2>This product was deleted</h2>
                <p class="lede">Gone, and Lastcall noticed. Posts linking here wait in drafts.</p>
              </div>
            </div>
            <Toggle id={handle} state={state} />
          </>,
          'shop',
        ),
        404,
      );
    }
    if (!product) return c.notFound();
    const { id, title, variants } = product;
    const available = variants.some((v) => v.available);
    if (feed) return c.json({ id, handle, title, available, variants: variants.map((v) => ({ id: v.id, available: v.available })) });

    const stock = (ok: boolean) => (ok ? 'In stock' : 'Sold out');
    return c.html(
      render(
        title,
        productLd(product, `${origin(c.req.url)}/products/${handle}`),
        <>
          <div class="product">
            <div class={available ? 'art' : 'art stamped'} {...(!available && { 'data-stamp': 'Sold out' })}>
              {handle === 'lastcall-cap' ? <CapArt /> : handle === 'two-tone-hoodie' ? <HoodieArt /> : <TeeArt />}
            </div>
            <div>
              <p class="kicker">Summer collection</p>
              <h2>{title}</h2>
              <p class="lede">${PRICE}</p>
              {variants.length === 1 ? (
                <p class={available ? 'pill' : 'pill is-out'}>{stock(available)}</p>
              ) : (
                <ul class="sizes">
                  {variants.map((v) => (
                    <li class={v.available ? undefined : 'is-out'}>
                      {v.name}: ${PRICE} · {stock(v.available)}
                    </li>
                  ))}
                </ul>
              )}
              <fieldset class="swatches">
                <legend>Pick a mood</legend>
                {SWATCHES.filter(([name]) => name !== 'pink' || handle === 'lastcall-cap').map(([name, color]) => (
                  <label class="swatch" style={`--c: ${color}`}>
                    <input type="radio" name="dye" value={name} class="egg" checked={name === (handle === 'lastcall-cap' ? 'pink' : 'ink')} />
                    <span class="sr">{name}</span>
                  </label>
                ))}
              </fieldset>
              <span class="buy" {...(!available && { 'aria-disabled': 'true' })}>
                Add to bag
              </span>
              <p class="note">{NOTES[handle] ?? 'Printed after hours. Checked around the clock.'} A demo item: nothing here is for sale.</p>
            </div>
          </div>
          {state !== undefined && <Toggle id={handle} state={state} />}
        </>,
        'shop',
      ),
    );
  });

  shop.get('/events/:slug', (c) => {
    const slug = c.req.param('slug');
    const renamed = RENAMED_EVENTS[slug];
    if (renamed) return c.redirect(`/events/${renamed}`, 301);
    const event = findEvent(slug);
    if (!event) return c.notFound();
    const state = demoState(slug);
    const startDate = fromNow(30);
    const ld = {
      '@type': 'Event',
      name: event.name,
      startDate,
      eventStatus: `https://schema.org/${event.status}`,
      ...(event.offer && { offers: { '@type': 'Offer', availability: `https://schema.org/${event.offer}` } }),
    };
    const status = event.status === 'EventCancelled' ? 'Cancelled' : event.offer === 'SoldOut' ? 'Sold out' : 'Tickets on sale';
    const day = new Date(startDate);
    const tiles = [...String(day.getUTCDate()).padStart(2, '0'), ' ', ...day.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' }).toUpperCase()];
    const stamped = status !== 'Tickets on sale';
    return c.html(
      render(
        event.name,
        ld,
        <>
          <div class={stamped ? 'ticket stamped' : 'ticket'} {...(stamped && { 'data-stamp': status })}>
            <div class="ticket-main">
              <p class="kicker">Live in the back room</p>
              <h2>{event.name}</h2>
              <p class="lede">Doors 21:00. Last orders 23:45. No encore for dead links.</p>
              <p class="flaps">
                <span class="sr">{startDate.slice(0, 10)}</span>
                {tiles.map((ch) => (
                  <span class={ch === ' ' ? 'flap sep' : 'flap'} aria-hidden="true">
                    {ch === ' ' ? '·' : ch}
                  </span>
                ))}
              </p>
            </div>
            <input type="checkbox" id="tear" class="egg" />
            <div class="stub">
              <span>Admit one</span>
              <b>{status}</b>
              <label for="tear" class="tear">Tear here</label>
            </div>
          </div>
          <p class="kept" aria-live="polite">
            {status === 'Tickets on sale' ? 'Torn clean. See you at the door: the link’s still good.' : status === 'Sold out' ? 'Torn clean. Shame the show’s sold out.' : 'Torn clean. Shame the show’s off.'}
          </p>
          <p class="note">
            {startDate.slice(0, 10)} · {status}
          </p>
          {state !== undefined && <Toggle id={slug} state={state} />}
        </>,
        'events',
      ),
    );
  });

  shop.get('/jobs.json', (c) => {
    const open = Object.keys(JOBS)
      .map((slug) => [slug, findJob(slug)!] as const)
      .filter(([, job]) => job.openDays > 0);
    return c.json({
      jobs: open.map(([slug, { id, title }]) => ({ id, title, absolute_url: `${origin(c.req.url)}/jobs/${slug}` })),
    });
  });

  // The Staff only notice (StaffDoor): a real JobPosting a year out, so a post linking here reads Fresh, and goes Stale
  // the day it closes. Not in /jobs.json.
  shop.get('/jobs/the-builder', (c) => {
    const validThrough = fromNow(365);
    return c.html(
      render(
        'Builder, available',
        { '@type': 'JobPosting', title: 'AI engineer (the builder, available)', validThrough, hiringOrganization: { '@type': 'Organization', name: BRAND } },
        <article class="notice">
          <p class="kicker">Staff noticeboard</p>
          <h2>Engineer, open to new adventures</h2>
          <ul class="facts">
            <li>Subash Pandey</li>
            <li>AI/ML · Backend · Applied AI</li>
            <li>Available for new opportunities</li>
          </ul>
          <ul class="duties">
            <li>Built Lastcall for Buffer Commit: a tool that checks queued social posts before publication, catching broken links and preventing bad posts from going live.</li>
            <li>Builds production AI systems, from intelligent agents and evaluation pipelines to backend infrastructure.</li>
            <li>Believes in deterministic systems, measurable quality, and software that solves actual problems.</li>
            <li>Looking for the next role.</li>
          </ul>
          <a class="buy" href={BUILDER_URL} rel="noopener">
            Let's talk
          </a>
          <p class="fine">
            This page is a real job posting, and Lastcall checks it like any other. The day Subash signs somewhere, it goes Stale, and any post
            linking here gets held. Fair warning.
          </p>
        </article>,
        'jobs',
      ),
    );
  });

  shop.get('/jobs/:slug', (c) => {
    const slug = c.req.param('slug');
    const job = findJob(slug);
    if (!job) return c.notFound();
    const state = demoState(slug);
    const validThrough = fromNow(job.openDays);
    return c.html(
      render(
        job.title,
        { '@type': 'JobPosting', title: job.title, validThrough, hiringOrganization: { '@type': 'Organization', name: BRAND } },
        <>
          <article class={job.openDays > 0 ? 'role' : 'role stamped'} {...(job.openDays <= 0 && { 'data-stamp': 'Closed' })}>
            <p class="kicker">Careers at {BRAND}</p>
            <h2>{job.title}</h2>
            <ul class="facts">
              <li>Late shift</li>
              <li>Full time</li>
              <li>{job.openDays > 0 ? `Open until ${validThrough.slice(0, 10)}` : 'Closed'}</li>
            </ul>
            <ul class="duties">
              <li>Pull a good espresso at 23:00 without asking why.</li>
              <li>Close up at last orders. Gently.</li>
            </ul>
            <span class="buy" {...(job.openDays <= 0 && { 'aria-disabled': 'true' })}>
              {job.openDays > 0 ? 'Apply' : 'No longer taking applications'}
            </span>
          </article>
          <StaffDoor />
          {state !== undefined && <Toggle id={slug} state={state} />}
        </>,
        'jobs',
      ),
    );
  });

  shop.get('/collections/summer', (c) =>
    c.html(
      render(
        'Summer collection',
        { '@type': 'CollectionPage', name: 'Summer collection' },
        <>
          <p class="kicker">Shop</p>
          <h2>Summer collection</h2>
          <ul>
            {['night-shift-tee', 'two-tone-hoodie'].map((handle) => (
              <li>
                <a href={`/products/${handle}`}>{PRODUCTS[handle]!.title}</a>
              </li>
            ))}
          </ul>
        </>,
        'shop',
      ),
    ),
  );

  shop.post('/demo/toggle/:id', async (c) => {
    const id = c.req.param('id');
    const form = await c.req.parseBody();
    const state = typeof form.state === 'string' ? form.state : '';
    const key = itemOf(id);
    const item = key === undefined || !isDemoItem(id) ? undefined : TOGGLES[key];
    if (!item?.states.includes(state)) return c.text('Unknown demo item or state', 400);
    // Caddy appends the client's address last; without a proxy (local runs) every toggle shares one bucket.
    const ip = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim() || 'direct';
    if (!allowToggle(ip)) return c.text('Too many toggles. Try again in a minute.', 429);
    if (setDemoState(deps.db, id, state, deps.now())) deps.onDemoChange?.(id);
    return c.redirect(demoPath(id), 303);
  });

  // The nav's "Tea": HTTP 418, and a teapot that pours when pressed. Not a demo item; it changes no state.
  shop.get('/teapot', (c) =>
    c.html(
      render(
        "I'm a teapot",
        null,
        <div class="product">
          <div class="art pot">
            <input type="checkbox" id="pour" class="egg" />
            <label for="pour" class="pour" title="Pour">
              <Teapot />
              <span class="sr">Pour the tea</span>
            </label>
          </div>
          <div>
            <p class="kicker">HTTP 418</p>
            <h2>I’m a teapot</h2>
            <p class="lede">Lastcall checks stock, tickets, jobs and videos. Tea is your call. Press the pot.</p>
          </div>
        </div>,
        'tea',
      ),
      418,
    ),
  );
  shop.notFound((c) =>
    c.html(
      render(
        'Not found',
        null,
        <div class="product">
          <div class="gap">Nothing on this shelf.</div>
          <div>
            <p class="kicker">404</p>
            <h2>This page left before last orders</h2>
            <p class="lede">Lastcall would say Page gone, look again in ten minutes to be sure, then hold your post. Politely.</p>
            <a class="buy" href="/collections/summer">Back to the shop</a>
          </div>
        </div>,
      ),
      404,
    ),
  );

  shop.get('/flaky', async (c) => {
    if (random() < 0.5) return c.html(render('Unavailable', null, <p>Service unavailable. Try again later.</p>), 503);
    await new Promise((resolve) => setTimeout(resolve, FLAKY_DELAY_MS));
    return c.html(render('Flaky page', null, <p>This page answers slowly or not at all.</p>));
  });

  return shop;
}
