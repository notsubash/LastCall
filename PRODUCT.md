# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

**Primary:** people who schedule posts in Buffer that point at something that can stop being true. Small shop owners (Shopify, WooCommerce, Gumroad), recruiters and job boards (Greenhouse, Lever, Ashby), and event organisers. They open Lastcall to see whether their queue is still safe, and they act on an email when it isn't.

**Secondary:** the Buffer Commit judges, including Buffer's design team, who run a two-minute path on a fresh account. Confirmed 2026-11-05: when the two audiences pull apart, the design favours the real user. The judge path stays fast, and distinctiveness comes from doing the real job unusually well.

## Product Purpose

Lastcall watches the links in a user's scheduled Buffer posts. When what a post points at stops being true (sold out, job closed, event cancelled, page gone, video removed), it notifies the user or holds the post as a Buffer draft, then puts it back at its original time when the link is fresh again.

Success means the user trusts the promise: *Everything in your queue is still true when it publishes.*

## Positioning

Lastcall checks the truth of the destination, not the health of the post. Its verdicts are deterministic and evidence-backed: every Stale verdict can show exactly what it read, from which source, and when. It never guesses, and it says "Can't check" rather than claim something it can't read.

## Operating Context

- Users arrive from an email about one post, or open the app to scan the queue. Both happen on a phone as often as on a laptop.
- Buffer stays the place where posts live. A held post sits in Buffer's Drafts with a `held:` tag, and the user can change it there at any time.
- The judge path: sign in, see the first-scan summary, create a sample post, change a demo shop item, watch the post go Stale then Held, change it back, restore, delete the sample.

## Capabilities and Constraints

- Terminology follows `GLOSSARY.md`: Post, Link, Evidence, Verdict, Hold, Restore, Release, Grant. Badges are Fresh, Stale, Can't check, Checking, Held, Not checked yet, No link.
- Pages are server-rendered with Hono JSX and carry no script, except live pages: a small inline script swaps in what changed, with a meta refresh as the no-script fallback. Any other client behaviour has to justify itself against that.
- Lastcall never publishes, never edits post content, and never acts on Can't check. Copy must not imply otherwise.
- Buffer's rate limit is shared by every user, so the UI can't offer actions that spend requests carelessly.

## Brand Commitments

- Name: Lastcall. Tagline: "Everything in your queue is still true when it publishes."
- The logo mark in `docs/brand/` stays: a stack of squares with one tilted square lifting out, leaving a dashed gap. Confirmed 2026-11-05. Colours and typography around it are open.
- The product must not look like Buffer, and "Buffer" never appears in the name or logo. "Built on the Buffer API" is allowed.

## Evidence on Hand

- A real accuracy harness: 147 URLs at 100% Stale precision (`harness/reports/`).
- A working demo shop at `lastcall-shop.subash-pandey.com`, a fictional brand with no real products.
- No customers, testimonials or usage numbers exist. Don't invent any.

## Product Principles

1. **Say only what you can show.** Every verdict links to its evidence.
2. **"Can't check" is an honest answer**, never a failure to hide and never a reason to act.
3. **The user's queue stays the user's.** Lastcall changes as little as it can, and steps back when the user steps in.
4. **Calm by default, unmistakable when it matters.** Most posts are fine, so the screen should be quiet until one isn't.

## Accessibility & Inclusion

WCAG 2.2 AA on every page and email. Status is carried by text as well as colour, targets are at least 24×24 px, focus is visible, and reduced motion is respected. Verified at 360 px wide.
