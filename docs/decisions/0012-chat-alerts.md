# ADR-0012: Team alerts (Discord and Slack webhooks)

**Status:** Accepted, 2026-11-08; **amended 2026-11-09** (Discord and Slack at once) · **Spec:** FR-G1 (notifications), extended

## Context
Email is the only way Lastcall tells a user a post changed. Small teams that schedule in Buffer often coordinate in
Discord or Slack, and an email to one person is easy to miss. Both services take an "incoming webhook": a secret
address that posts a message to one channel, with no OAuth app and no key.

## Decision
1. **One webhook per user**, set in Settings → Team alerts (named Chat alerts until 2026-11-09). Only an exact Discord (`discord.com`, `discordapp.com`,
   `ptb.`/`canary.`) `/api/webhooks/<id>/<token>` or Slack `hooks.slack.com/services/T…/B…/…` address is accepted,
   matched by pattern on the raw string: the server never posts anywhere else, and a redirect is refused.
2. **Saving sends a test message first**; the address is kept only if it arrives. One test per user every 30 s, so the
   form can't flood someone's channel.
3. **The address is a secret**: sealed with the token key (AES-256-GCM), never logged, shown only masked
   ("Discord webhook …3456"). Delete my data removes it with the user row.
4. **The same changes the emails tell**, from the same outbox rows and in the email's own words (subject, the post's
   first 80 characters, channel and time, the evidence line, a link to Lastcall), posted at once even for digest
   users. Each row has its own `posted_at` and `post_attempts` (5 tries).
5. Setting or clearing a webhook marks every queued row as posted, so a new channel never gets the past replayed.
6. **No one is pinged**: Discord gets `allowed_mentions: {parse: []}`, Slack text is escaped, so post text can't
   mention `@everyone` or `<!channel>`.

## Consequences
- 0 Buffer requests. One HTTP request per change per user to Discord or Slack, from the scheduler tick.
- Post excerpts go to a service the user chose; the privacy page says so.
- A Discord 429 counts as a failed attempt and is retried on later ticks, not within the tick.
- Safety review (2026-11-09): each row is re-checked against the user's current webhook just before it posts, so a
  webhook removed mid-batch gets nothing more; at most 5 rows per user and 20 per run, no new post after 15 s, and a
  5 s timeout, so one slow or broken webhook can't hold up other users or the scheduler.

## Amendment, 2026-11-09: Discord and Slack at once
A team may use both, so each user can connect one webhook per service. Migration 019 adds `team_webhooks` (user,
service, sealed address, when it was connected) and `alert_deliveries` (per message and service: posted, attempts),
replacing 018's single column and per-notification flags. A webhook gets only changes made after it was connected,
instead of marking the past as posted. Each service is delivered, retried and capped (5 per user and service per run)
on its own, so a failing Discord never holds back Slack. A webhook saved under 018 moves to its service at startup,
where it can be decrypted to tell which it is. Settings shows one row per service; an address pasted under the wrong
service is pointed to the right row.

## Evidence
Discord: https://discord.com/developers/docs/resources/webhook#execute-webhook (`allowed_mentions`, 2000-character
`content`). Slack: https://api.slack.com/messaging/webhooks and https://api.slack.com/reference/surfaces/formatting#escaping.
Tests: `src/notify/webhook.test.ts`, `src/notify/outbox.test.ts` (chat alerts), `src/web/app.test.tsx` (chat alerts).
