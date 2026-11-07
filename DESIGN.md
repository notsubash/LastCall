---
name: Lastcall
description: Everything in your queue is still true when it publishes.
colors:
  ink: "#14262e"
  ink-2: "#44585f"
  ground: "#e4ecea"
  stock: "#fbfcfa"
  pale: "#d3dedb"
  line: "#bccac7"
  rail: "#284b63"
  rail-2: "#1c3748"
  rail-soft: "#9fb6c4"
  lift: "#3c6e71"
  need: "#ffd23f"
  gap: "#667c80"
  bad: "#a3271d"
typography:
  headline:
    fontFamily: "Sofia Sans Condensed, Arial Narrow, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.01em"
  headline-phone:
    fontFamily: "Sofia Sans Condensed, Arial Narrow, system-ui, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.1
  subhead:
    fontFamily: "Sofia Sans Condensed, Arial Narrow, system-ui, sans-serif"
    fontSize: "1.3125rem"
    fontWeight: 700
    lineHeight: 1.2
  lead:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 400
    lineHeight: 1.4
  email-title:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.25
  email-subhead:
    fontFamily: "system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.25
  email-small:
    fontFamily: "system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  ticket:
    fontFamily: "Sofia Sans Condensed, Arial Narrow, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 700
    lineHeight: 1
  body:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: "Sofia Sans, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  raw:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.45
rounded:
  mark: "2px"
  tag: "3px"
  ticket: "6px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.rail}"
    textColor: "#ffffff"
    rounded: "{rounded.ticket}"
    padding: "8px 16px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.rail-2}"
  ticket-fresh:
    backgroundColor: "{colors.rail}"
    textColor: "#ffffff"
    typography: "{typography.ticket}"
    rounded: "{rounded.ticket}"
    size: "72px"
  ticket-stale:
    backgroundColor: "{colors.need}"
    textColor: "{colors.ink}"
    typography: "{typography.ticket}"
    rounded: "{rounded.ticket}"
    size: "72px"
  ticket-held:
    backgroundColor: "{colors.lift}"
    textColor: "#ffffff"
    typography: "{typography.ticket}"
    rounded: "{rounded.ticket}"
    size: "72px"
---

# Design System: Lastcall

## Overview

A queue is a shelf rail. Each post is a ticket on it, with its publishing time where the price would be. The stack of tickets is the logo at page scale: when a post is held, its ticket tilts out of the stack and leaves a dashed gap, the same gesture the mark draws.

Signed-in screens are working screens. The world lends them type, colour, density and that one move; layout and controls stay standard. The signed-out page is the one place that persuades.

## Colors

Slate, teal and a pale sea-grey carry the page. Yellow is the only loud colour.

### Primary

**Rail** (`#284b63`) is the header band, Fresh tickets, primary buttons and links. It comes from the logo. **Rail Soft** (`#9fb6c4`) is the nav hover underline and the dashed gap in the reversed logo.

### Secondary

**Lift** (`#3c6e71`) is a ticket out of the queue. It's the logo's tilted square.

### Tertiary

**Need** (`#ffd23f`) is a post that needs the user.

### Neutral

**Ground** (`#e4ecea`) is the page, **Stock** (`#fbfcfa`) is anything raised off it, **Pale** (`#d3dedb`) is a ticket with nothing to read and disabled controls. **Ink** and **Ink 2** are text. **Gap** (`#667c80`) is the dashed gap. **Bad** (`#a3271d`) is only for destroying data.

### Named Rules

**The One Job Rule.** Yellow means "this needs you" and nothing else. It's never decoration, never a highlight, never a button.

**The Filled Ticket Rule.** Filled means Lastcall read it. Hollow means it couldn't, or hasn't yet. Pale means there's nothing to read. Every state is also written in words.

## Typography

**Sofia Sans Condensed** sets headings, labels and ticket times, the voice of a shelf label. **Sofia Sans** sets everything else. Both are self-hosted under the OFL. Monospace is only for raw evidence excerpts and tag names, which are literally data.

### Hierarchy

Page headings 2rem, sub-headings 1.3125rem, body 1.0625rem, secondary text 0.9375rem. The signed-out promise scales from 2.25rem to 3.25rem.

### Named Rules

**The Data Numerals Rule.** Tabular numerals are for tickets, tables, timestamps and evidence. Prose keeps proportional figures, because "10" looks gappy in a sentence otherwise.

Emails use the system stack, because mail clients won't load the fonts.

## Layout

One 46rem column on every width. Rows are a 4.5rem ticket and a flexible body. Rows gain detail only when something is wrong: a Fresh row sits bare on the ground, while Stale and Held rows rise onto Stock and carry an action.

On a phone the nav wraps and tables with long text stack, keeping their table roles. Nothing has a fixed text width, so nothing overflows at 360 px.

## Elevation & Depth

The page is flat. Exactly one thing has a shadow: a held ticket, because it has physically left the stack.

## Shapes

Six-pixel corners on tickets, buttons and panels, the logo's proportion. Two-pixel corners on map squares, and three on the small Sample tag and the emails' status marks. No pills, and no full rounding anywhere: the corners are part of not looking like Buffer.

## Components

### Buttons

Primary is filled Rail. Secondary is a 2px Rail outline. Danger is a Bad outline, with empty space around it. All are at least 44px tall.

### Cards / Containers

Panels are Stock on Ground with no border and no shadow. Never put a panel inside a panel: an evidence drawer inside a Stale or Held row loses its fill and keeps a dashed rule.

### Inputs / Fields

Choices are full-width Stock rows. A selected row gets a 2px Rail border. Boxes are 24px.

### Navigation

The Rail band holds the brand and six text links. The current page has a white underline and `aria-current`. The way to leave sits in the footer, apart from everything else.

### Ticket stack (signature)

Fresh tickets are solid Rail. A Stale ticket is yellow and tilted 3° the other way, starting to loosen. A Held ticket is Lift, tilted 9° up and out of a dashed slot, with the only shadow in the app. Lift and settle play once, for 720ms, on the render right after the change, and never under reduced motion.

### Demo shop

The demo shop is a separate fictional site, so it has its own look on purpose and sits outside this system.

### Queue map

One square per post in publishing order, above a legend that doubles as the counts. Hidden from screen readers: the sentence above it and the legend say the same thing in words.

### Evidence receipt

Labelled lines below a dashed rule, like a till receipt. The raw excerpt is monospace.

## Do's and Don'ts

### Do:

- Say the queue's state in one sentence, and only claim "still true" of posts read from a feed or structured data. A page that merely loads isn't proof.
- Put the action on the row that needs it.
- Keep Lastcall's one moving part the ticket. Everything else holds still.

### Don't:

- Don't use a big green "all good" banner. Calm is the absence of alarm, not a badge for it.
- Don't use mint green, pill buttons or a stack-of-layers icon. That's Buffer.
- Don't use yellow for anything but a post that needs the user.
- Don't reload a live page. It drops focus and shuts open drawers.
