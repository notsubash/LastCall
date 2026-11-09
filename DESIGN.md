---
name: Lastcall
description: Everything in your queue is still true when it publishes.
themes: [dark (default), light]
colors:
  dark:
    bg: "#000000"
    surface: "#0a0a0a"
    raised: "#111111"
    fg: "#fafafa"
    fg-2: "#a3a3a3"
    accent: "#ff5fae"
    stale: "#b9a2ff"
    held: "#ff5fae"
    fresh: "#3dd68c"
    danger: "#ff6369"
  light:
    bg: "#ffffff"
    fg: "#0a0a0a"
    fg-2: "#525252"
    accent: "#d6006b"
    stale: "#5b2bc4 on #f1ecff"
    held: "#c80062"
    fresh: "#15803d"
    danger: "#dc2626"
  brand-pink: "#ff2e93"
typography:
  family: "Sofia Sans (self-hosted, OFL), system-ui fallback; ui-monospace for raw evidence only"
  h1: "650 2.5rem/1.05, -0.035em"
  h2: "600 1.25rem/1.3"
  body: "400 1rem/1.55"
  post-text: "19px, max 60ch"
  numbers: "tabular-nums everywhere"
radius: { card: 12px, control: 8px, small: 6px, dialog: 16px }
elevation: { raised: "--e-raised", popover: "--e-pop", dialog: "--e-modal" }
---

# Design system: Lastcall

The tokens and shared components live in [src/web/css/base.ts](src/web/css/base.ts). Each page adds its own rules in `src/web/css/<page>.ts`. If this file and the code disagree, the code wins: fix this file.

## The idea

A departures board for your social queue. Each post is a departure, showing a big time, the words, the channel and its status. A status that changes flips like a split-flap board (`.flap`). A held post lifts out of the queue and leaves a dashed gap, which is the logo's own gesture.

## Colour

- **Black and white carry the page.** Dark is the default. Light is the one alternative, set by `html[data-theme="light"]` from a cookie, with no script.
- **One pink.** Pink is what Lastcall does: the logo's lifted square, primary actions, a held post, the current place in the rail. It's never decoration.
- **Status colours are separate and never stand alone.** Each one comes with an icon and a word.
  - Violet is Stale, meaning it needs you: the pink's neighbour on the wheel, so the board stays one family (black, white, pink, violet).
  - Pink is Held.
  - Green is Fresh.
  - Grey is Can't check and Not checked yet.
  - Red is only for destroying data.
- Text keeps 4.5:1 contrast in both themes.

## Type

- **Sofia Sans only,** at weights 400 to 650. Hierarchy comes from size and colour, not from heavy weights.
- **Case and tracking:** sentence case everywhere, with no uppercase tracked labels. Negative tracking only at display sizes.
- **Numbers and code:** every number uses tabular figures. Monospace is only for raw evidence and tag names.

## Space, shape and depth

- **Spacing:** a 4 px grid. Gaps inside a group are smaller than gaps between groups.
- **Radii:** 12 px for cards, 8 px for controls, 16 px for dialogs. An inner radius equals the outer radius minus the padding.
- **Depth:** one cue per surface. Light theme uses soft shadows. Dark theme uses a lighter surface plus a hairline, because shadows vanish on black. There are three steps:
  - `--e-raised`: hovered cards;
  - `--e-pop`: popovers;
  - `--e-modal`: dialogs.

## Components

- **Buttons:**
  - `.primary` (pink) is the one action that matters on a surface, and sits on the right.
  - `.solid`, `.ghost` and `.danger` are the alternatives; `.small` and `.big` set the size.
  - Labels are a verb plus a noun ("Hold post", "Save hold rules").
  - Every button has hover, press (scale 0.97), focus (a pink ring), busy (a spinner, `form[data-busy]`) and disabled states.
- **Chips:** `.chip.is-fresh | is-stale | is-held | is-query | is-pending | is-nolink`, always with an icon.
- **Icons:** `<Icon name>` uses Phosphor duotone from one sprite. Its tint layer takes `--tint`.
- **Channel logos:** `<Brand service>` uses each channel's own colour, or a letter tile when there's no logo.
- **Overlays:** the browser's Popover API. `.dialog` asks one question over a scrim, and `.pop` holds facts. Both close on Escape and need no script.
- **Shell:** signed-in pages have a fixed 15rem rail, which becomes a bottom tab bar on phones. The rail folds to its icons (4.5rem) and back; a cookie (`lc_rail`) remembers it, and folded, each place has a tooltip to its right. Signed-out pages have a masthead.
- **Tooltips:** `data-tip` (one short line) and `data-tip-sub` (an optional quiet second line, often the number or the exact time). Inverted ink, 6 px radius, an arrow at the element, kept inside the viewport. They show on hover after a short delay and on keyboard focus, and never carry anything that isn't also in the words or screen-reader text. No native `title` tooltips.
- **Loading:** every page that waits on the first sync shows skeletons in its own shape (`.sk`: rows, the calendar grid, Insights cards), never a bare spinner. Leaving for another page shows a thin pink line across the top.

## Motion

Motion explains something, or it isn't there:
- the flap on a status change;
- rows rising in on first arrival;
- the logo's square hopping while the queue is read;
- illustrations that draw once.

- the How it works drawings, which play their little story, rest on the point it makes, and play again.

Nothing else loops except loading, and `prefers-reduced-motion` turns all of it off: each drawing then stands still on its point.

## Illustrations

They are inline SVG with one stroke weight, in the page palette. They're built from the logo's vocabulary (stacked squares, the tilted square, the dashed gap) and the departures-board world (split-flap tiles, a boarding-pass post, a clock). Small drawings in the app play once; the landing page's How it works drawings loop with a rest. Prefix drawing classes per file (`fig-`, `ha-`, `ill-`) so they don't clash.

## Charts (Insights)

- **Squares, not bars, where each mark is a post:** the next 30 days are a column per day with a rounded square per post in its status colour, stacked from the floor, today's date lit pink.
- **Dots for slots:** the Buffer posting schedule is a channel per row, a day per column, a dot per slot (solid taken, ring open, hatched paused).
- **A route line for a funnel:** Checks → Stale caught → Held → Restored, as stops on one line, each a number.
- Every mark has a tooltip and screen-reader text; colour never stands alone.

## Emails

The app's look in what mail clients keep: tables and inline styles, a black band with the logo (a PNG, `/brand/lastcall-mark-dark-64.png`), the status as the app's chip, the post as a ticket with its time big, one pink button. Leads are one line each. Light only.

## Copy

- Say only what can be shown.
- One short line per idea. No filler and no exclamation marks.
- The product's own nouns, from the glossary: Post, Link, Evidence, Stale, Held, Can't check.
- "Built on the Buffer API" is fine. "Buffer" never appears in the name or the logo.
