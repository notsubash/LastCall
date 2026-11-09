# ADR-0009: Quick Swap, the one user-asked edit to a post's words

**Status:** Accepted, 2026-11-08 · **Spec:** §11.3 (amended), FR-F9 (new) · **Amends:** non-negotiable 3 (CLAUDE.md)

## Context
When a post is held (the tee sold out, the job closed), the user's next step is usually to point the post at
something that's still true: a collection page, the restock sign-up, another job. Today that means opening Buffer,
finding the draft, editing the link, removing the `held:` tag and rescheduling it. Spec §11.3 said Lastcall never
changes post text, so Lastcall couldn't help.

## Decision
A user may swap one link of a **held** post for another from the Timeline's evidence drawer. Lastcall then:

0. Checks, from its own records, that the old link is one of the post's counted links and Stale on its latest check,
   and that no other counted link on the post is Stale (a swap would otherwise restore a post that still links to a
   dead page). The form's value is matched by its match key; the stored key is what gets replaced.
1. Checks the new link with the same evidence chain and verdict engine as any check (§8). **Only Fresh proceeds.**
   Stale, Can't check and Checking refuse with nothing sent (non-negotiable 2 holds: it never acts on Can't check).
   Shorteners and links with no checker are refused.
2. Plans the restore time as a restore does (FR-F3): the original time if it's 10+ minutes away, else the next free slot.
3. Re-reads the post (FR-F7). A post the user changed in Buffer is released, never edited.
4. Builds the edit from the just-read text: **each link whose match key is the old one, found exactly as sync finds
   links, and nothing else, becomes the new URL** ("?utm_source=…" and a trailing "/" still match; a longer or
   different URL never does). The re-read also asks for the link card's URL: if the old link is in the card, or not
   in the words at all, it refuses. Lastcall still never sends `assets` or `metadata`.
5. Logs the write before sending it (WAL kind `restore`, so reconcile handles a lost answer as for any restore), and
   counts only `PostActionSuccess`.

A user may swap at most once every 30 seconds. Cost: 1 read and 1 edit, the same as a manual restore, and the edit the user would have made in Buffer anyway.

## Consequences
- Non-negotiable 3 now reads: Lastcall never changes a post's words **on its own**; the one exception is a Quick Swap
  the user asks for, which changes only that link. Assets and metadata are never sent.
- The landing page's vow says "Never changes your words on its own".
- `swapEdit` (pure, table-tested) and `swapLink` (hold engine) carry the rules; tests assert the rest of the text,
  assets, metadata and tags are unchanged, and that every refusal sends 0 Buffer requests.
- The safety-reviewer agent reviewed it on 2026-11-08. Its three blockers (an unchecked old link, a matcher that could
  hit part of another URL, a match on the normalised key instead of the text as written) and two majors (another
  Stale link left on the post, a link also in the card) are fixed and tested.
- Known limit: only Bluesky's link card is read (the one metadata field verified). On other networks a link that is
  also in a card isn't detected; Buffer may or may not rebuild the card from the new text (unverified).
