# Feature ideas after Quick Swap (2026-11-08)

A quick pass, not a plan. Ranked by value to a judge over effort, inside the contest's rules (no AI verdicts, shared rate budget, never publish). Nothing here is in scope until the user picks it; anything that changes a non-negotiable needs an ADR first.

**What other tools do.** Schedulers offer a manual "pause all" for a crisis (Zoho Social, Social News Desk), and guides tell teams to pause by hand ([Planoly, 2026](https://www.planoly.com/blog/pause-and-resume-scheduled-social-posts-in-a-crisis.md)). None found checks each post's link and holds only the ones that stopped being true. That gap is Lastcall's pitch, so the ideas below deepen it rather than widen it.

| # | Idea | Why it helps | Cost | Buffer requests |
|---|---|---|---|---|
| 1 | **Fallback rules** for Quick Swap: "when a product on shop.com sells out, swap to /collections/all" as a hold rule, run automatically | Turns a hold into a fix. Builds on ADR-0009 and the rules table | M; needs an ADR (an automatic text edit) | 1 read + 1 edit per post, as a restore |
| 2 | **Last call check**: one extra check of every link 10 to 15 minutes before its post is due, whatever the cadence | It's the product's name, and the riskiest window | S | 0 |
| 3 | **Event over**: an Event whose end date is before the post's time is Stale ("event over") | The research's top finding: ended events still say Scheduled | S; a verdict rule, table-tested | 0 |
| 4 | **Price changed**: the Shopify and Woo feeds carry the price. Notify (never hold) when it differs from the price at first check | "20% off" posts go stale without selling out | S | 0 |
| 5 | **Promise kept** on Insights: posts that went out in the last 30 days, and how many were checked Fresh before their time | One number that proves the promise | S; needs `left_queue_at` set at sync | 0 |
| 6 | **Save as idea**: when a post can't be fixed, offer to keep it as a Buffer Idea | Buffer's write-up mentions Ideas operations ([The Guild](https://the-guild.dev/graphql/hive/case-studies/buffer)); unverified for app clients | M; check the schema first | 1 per post |
| 7 | **Slack or Discord alert** for Stale and Held, beside email | Teams live there | S | 0 |
| 8 | **Link-card check**: the post's preview image and title still load | A broken card looks as bad as a broken link | S; reuse the media check | 0 |
| 9 | **Calendar feed (ICS)** of held posts and their restore times | Lets people see holds where they plan | S | 0 |

**Open check.** The same write-up says Buffer added Insights operations. Our reference says app clients get no metrics (docs/reference/buffer-api.md). If a schema check (1 introspection request) shows post metrics for app clients, Insights could add "how held posts performed after restore". Ask before spending the request.
