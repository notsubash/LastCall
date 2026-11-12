# The daily digest email

What a digest user receives once a day, rendered by `renderDigest` in `src/notify/emails.tsx` (this text is the email's plain-text part, generated from the code; the HTML part has the same words, with each post as a ticket, a status chip per change, the first action as a pink button, and every URL as a link).

**From:** Lastcall (the Resend sender)
**Subject:** Lastcall digest: 2 Held, 1 Restored, 1 Can’t check
**Preheader (inbox preview line):** What changed in your scheduled posts, one post at a time.

## Body

```text
Lastcall digest: 2 Held, 1 Restored, 1 Can’t check

Held: “Last few Harbour tees in medium. Grab…” · sold out

This post is in your Buffer drafts now, so it won’t publish while its link is Stale (sold out). It goes back at its time once the link is Fresh again.

Post: northwind.bsky.social on Bluesky, scheduled Thu 13 Nov, 09:30 (Europe/London)
Text: Last few Harbour tees in medium. Grab one before the weekend!
Link: https://northwind.example/products/harbour-tee
Evidence: Shopify feed: available: false · checked 06:42

Restore now: https://lastcall.subash-pandey.com/confirm?action=restore&hold=11

Held: “We’re hiring a weekend barista in Leeds” · job closed

This post is in your Buffer drafts now, so it won’t publish while its link is Stale (job closed). It goes back at its time once the link is Fresh again.

Post: Northwind Coffee on LinkedIn, scheduled Fri 14 Nov, 12:00 (Europe/London)
Text: We’re hiring a weekend barista in Leeds
Link: https://boards.greenhouse.io/northwind/jobs/4012
Evidence: Greenhouse job list: job 4012 not listed · checked 07:10

Restore now: https://lastcall.subash-pandey.com/confirm?action=restore&hold=12

Restored: “The enamel mug is back in stock”

This post is back in your Buffer queue for Thu 13 Nov, 17:00 (Europe/London).

Post: northwind.bsky.social on Bluesky, scheduled Thu 13 Nov, 17:00 (Europe/London)
Text: The enamel mug is back in stock
Link: https://northwind.example/products/enamel-mug
Why: sold out
Evidence: Shopify feed: available: true · checked 07:55

Open your Timeline: https://lastcall.subash-pandey.com/

Can’t check: “Live music tonight at the Leeds shop…” · due within 2 hours

Lastcall couldn’t check this post’s link twice in a row, and the post publishes within 2 hours. Lastcall never holds a post it can’t check, so open the link yourself before then.

Post: northwind.bsky.social on Bluesky, scheduled Thu 13 Nov, 09:15 (Europe/London)
Text: Live music tonight at the Leeds shop, free entry
Link: https://tickets.example/e/northwind-live
Evidence: Page status: HTTP 503 · checked 07:58

Open your Timeline: https://lastcall.subash-pandey.com/

Lastcall · Built on the Buffer API
Email settings: https://lastcall.subash-pandey.com/settings#emails
```

## When it is sent, and when it is skipped

- It goes to users who chose "In one email a day, at 08:00" in Settings → Emails, once in the hour after 08:00 in the time zone they picked (`digestDay`; an unknown zone counts as UTC). It is sent at most once per local day (`users.digest_sent_day`).
- No digest goes out on a day with nothing queued, or if every queued row turned out to be out of date: a Stale, Can't check or Media problem warning for a post that has left the queue, or a Stale warning whose link is no longer Stale or whose post is now held, is dropped (`outdated`). A held change for a hold that is over shows no Restore button.
- The sign-in-again (reconnect) and welcome emails are never part of it: they go out at once.
- No digest goes out while the user has email turned off and a Discord or Slack webhook is connected: those changes are marked done unsent, and the chat alerts carry them instead.
- If the mailer fails, the rows stay queued and the next tick in the same hour tries again (no attempt is used up); a row that can't be built counts a failed attempt, up to 5, and never blocks the rest.
