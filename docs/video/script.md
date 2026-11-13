# Demo video script, v5

**Status:** v7, 2026-11-13: the email alert joins Discord and Slack, a new line shows the next-free-slot restore on the real calendar, and Insights is a second shorter. v5, 2026-11-12: It answers the draft 3 feedback: sharper picture, a clean instrumental bed, a properly cut voiceover with deliberate gaps, a filled Insights beat, "t-shirt" not "tee", the sites Lastcall reads instead of the harness number, and more story.
**Runtime:** 1:46 (ceiling 2:00). **Narration:** 220 words. Justin (ElevenLabs library voice), one continuous take.
**Edit method:** each line is cut at the real silences in the take (ffmpeg silencedetect), with 40 ms of air before and 60 ms after, and 10/25 ms fades. Then every clip is transcribed on its own (ElevenLabs Scribe) to prove it says exactly its line, with nothing leaking from its neighbours.
**Gaps:** 0.25–0.35 s inside a thought, about 0.55 s at turns, 1.3 s after "sells out" so the stamp lands, a 2.6 s music breath for Insights, and a 2.3 s hold on the end card.
**Music:** ElevenLabs Music, prompt mode with `force_instrumental` (the old composition plan's section text was being sung). Scribe hears only "[on-hold music]": no words. Near-silent under "Meet Lastcall", drums dropping on the Sign in click.
**Picture:** app pieces are element captures of the real app (mock Buffer, so no real requests). Buffer and Slack frames are the user's real production captures, labelled as real. Frames render as PNG with a high-quality encode.

| # | Chapter | Picture | Narration |
|---|---|---|---|
| N01 | cold open | Board flips to SAT 17:58; the t-shirt post's real row rises and its time is ringed. "● Publishing" | Saturday, 5:58 p.m. Your post goes live, right on schedule. |
| N02 | | The real shop page, Sold out ringed. Three refused taps (not-allowed cursor, red ripples, thunks) | Your followers tap the link, and land on Sold out. |
| N03 | | MON → THU boards, then the real Buffer queue (the user's post) with Publish Now ringed: "still set to publish" | You scheduled it Monday. It sold out Thursday. Nobody told your queue. |
| N04 | | Joe's quote; 42% rolls up (QAJobs) | Buffer's Joe Birch hit this selling Pokémon cards. One job board found forty-two percent of clicks on closed jobs. |
| N05 | turn | The mark lifts and the glow blooms; near-silent music, riser, hit | Meet Lastcall. It watches every link in your Buffer queue. |
| N06 | 01 READ | Sign in pressed → Buffer's real consent (email blurred), with Your Posts and the trusted URL ringed, then Connect → summary → rows cascade, scan light, Fresh chips ringed green. The beat drops on the click | Sign in with Buffer. It checks each link at the source. |
| N07 | | The Etsy row comes forward; Can't check ringed; the reason unfolds; "Never a guess" | Can't read a site? It says so, never guesses. |
| N08 | 02 CATCH | Shop: Mark sold out ringed and pressed → the Sold out stamp punches in | Watch. The t-shirt sells out. |
| N09 | | A "Checking…" counter; the row turns Held on "holds", tilts out leaving the dashed gap, chip ringed | Within seconds, Lastcall holds the post. |
| N10 | | The real Buffer post: queue → Draft. Rings on Draft, Tentative and the tag; a magnifier on `held: sold out`; a green ring on the unchanged copy | In Buffer, it moves to Drafts, tagged held: sold out. Not a word changes. |
| N11 | | The held email lands, then the Discord preview and the real Slack alert from production, each on its word | You get an email. Your team hears in Discord or Slack. |
| N12 | 03 RESTORE | Add to bag pressed → the row drops back into its gap, Restored → real Buffer Draft → queue, rings on 5:58 PM and the empty tag slot | Back in stock? So is your post. Same time, tag gone. |
| NSL | | The list: 17:58 struck out, "Held: sold out, was 15 Nov, 17:58". Click Calendar → the held chip on Sunday lifts and lands on Monday 09:00, the channel's next free slot (real app, film world, clock advanced) | Missed its time while held? It takes the next free slot in your posting schedule. |
| N13 | | Quick Swap: the URL types into the real form, Check and swap pressed, the row Fresh with the new link | Gone for good? Swap in a new link. Lastcall checks it first. |
| N14 | 04 PROVE | Evidence drawer: spotlight and ring on the reading; Plain rules · No AI | Every call shows its evidence. No AI. |
| N15 | | Departures board, each site flipping in as it's named: Shopify → sold out, WooCommerce → sold out, Eventbrite → sold out · cancelled, Greenhouse and Lever → job closed, YouTube → video removed, any page → gone · moved. Footer: Ashby, SmartRecruiters, Recruitee, schema.org pages; Etsy and Amazon are Can't check | It reads Shopify, WooCommerce, Eventbrite, Greenhouse, Lever, YouTube, and more. |
| INS | | Music breath: the filled Insights cards, tilted and drifting | (no voice) |
| N16 | 05 CONTROL | The Hush dialog: Next 72 hours ringed, Hush pressed, the result card | Bad news day? Hush. The next seventy-two hours, in one click. |
| NLC | the name | T−20, T−15, T−10, T−5, each ✓ Fresh, then the board flips LAST CALL in pink | Minutes before a post goes live, it checks once more: the last call. |
| N17 | close | The board flips SAT 17:58 → the same shop In stock, chip ringed green, Add to bag pressed | 5:58 p.m. The post goes live. This time, the t-shirt is there. |
| N18 | | The mark, the promise, the URL · Built on the Buffer API | Lastcall. Everything in your queue is still true when it publishes. |

**Sources:**
- Joe's quote is verbatim (15 Jun 2026).
- The 42% is QAJobs' own figure (8 Jun 2026).
- Every site on the board has a checker in `src/checkers/gather.ts` (shopify-feed, woocommerce, greenhouse, lever, ashby, smartrecruiters, recruitee, youtube-oembed, page JSON-LD).
- The last call is the pre-flight window in `src/scheduler/checkJob.ts`: every 5 minutes in the 20 minutes before a post is due.

**Still open:**
- The seconds from sold out to Held (on screen as `[N] s`) come from a production capture.
- The Buffer frames are the user's Allbirds post, labelled "Real post in Buffer". The restore frame is the same post's queue capture.
