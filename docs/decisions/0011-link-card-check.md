# ADR-0011: The link card check

**Status:** Accepted, 2026-11-08 · **Spec:** FR-C5 (new)

## Context
Most networks show a card under a post with a link: the page's title and preview image. A card with no title or a
broken image looks as bad as a broken link, and the page itself can still be Fresh. The verdict engine only answers
"is what the link points at still true", so this needs its own check.

## Decision
1. For each link on an upcoming queued post, routed to a page-like checker (page, Shopify, WooCommerce, Greenhouse,
   Lever, Ashby), Lastcall reads the card every 6 hours: the page through the polite fetcher, then `og:title`,
   `twitter:title` or `<title>`, and `og:image` (or `twitter:image`), then the image with a peek.
2. A problem is: no title at all, or an image that answers anything but 200 with an `image/*` type. A failed fetch,
   a 429, a 5xx or an error page proves nothing, so the last finding stands. A card with no image is fine.
3. **In the app only**: the timeline shows "Link card: …" on the post. No email (user decision, 2026-11-08): a card
   is cosmetic, and emails are kept for what can stop a post being true. It never changes a verdict and never causes a
   hold. 0 Buffer requests.
4. Walled hosts, YouTube, shorteners and unrouted links are skipped.

## Consequences
- At most 3 links per scheduler tick, run last, after the media check. Each costs up to 2 polite fetches; the page
  fetch is often a cache hit from the link's own check.
- Networks build cards differently and some cache them; this checks what the page offers now, not what a network
  stored when the post was made.
