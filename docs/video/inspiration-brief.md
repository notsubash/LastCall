# Demo video: inspiration brief

Written 2026-11-12, for the Buffer Commit demo video (≤ 2:00, target ~90 s).

## What I watched, and how

Sixteen demos in two batches, downloaded at 480p. Cuts were counted with ffmpeg scene detection (threshold 0.3, so pans and zooms inside one shot don't count). Each video has a 16-frame contact sheet: 5 frames from the first 5 seconds and 11 spread over the rest. The opening and closing lines come from YouTube's captions. Sheets and counts: `lastcall-video/research/`.

| Video | Length | Cuts / 10 s | Hook (first 5 s) | Real UI framing | Narration vs captions | Ending |
|---|---|---|---|---|---|---|
| Notion, *Meet Notion Calendar* | 1:20 | 2.6 | Head of product on a sofa, name lower-third at 1.5 s; the app arrives as a dock icon at 6 s | Whole window inside a laptop on a soft gradient; cursor visible; few crops | Narration carries it; no captions | Logo on white |
| Superhuman, *Auto Drafts 2.0* | 0:58 | 0 (one continuous canvas) | Kinetic type, "Imagine an inbox where every email writes itself", built word by word by 2.5 s | Real UI cropped huge, chrome removed; the camera pushes into "Send" | Type does everything; music only, no voice | One benefit stat: "Save 4 hours every single week" |
| Raycast, *Focus* | 0:51 | 5.5 | A mood: dark room, one person, no text for 6 s | Notifications (the enemy) as tilted close-ups; the product appears once, at 36 s | No voice; image only | Icon |
| Arc, *1.0* | 0:35 | 5.5 | Archive footage of a plane falling off its launch rail: failure first | One product frame | One serif word per card | URL on blue |
| Warp, *2.0* | 2:27 | 0.8 | Clapperboard, founder's name in huge type | UI as floating panels on gradient cards beside the founder | Founder speaks; no captions | Logo |
| Loom, *What is Loom?* | 2:06 | 4.5 | The problem as a line of dialogue in 1 s: "Why don't you replace some of those meetings?" | UI on laptop screens in staged scenes | Voice plus scenes | Logo and URL |
| Linear, *Intro to Linear* | 4:01 | 0.7 | Friendly face, "Hi and welcome to Linear", logo at 2.5 s | Full-screen real UI, cursor tour, no zoom | Voice only | Fades out |
| Knock, *Email API benchmarks* | 3:19 | 0.3 | First sentence names the thing and who it's for: "Today we're launching…" | Real browser, real data, real cursor, webcam inset | Founder voice-over; no captions | URL said aloud, sign-off |

### Batch 2: whole-product demos and real-UI craft

| Video | Length | Cuts / 10 s | What to take |
|---|---|---|---|
| Screen Studio, *Introducing 4.0* | 1:23 | 6.1 | Extreme, tilted close-ups of real UI that follow the cursor; a record-button motif repeats as a visual rhyme |
| Cursor, *demos, not diffs* | 1:42 | 5.3 | Opens on a question ("what are we launching today?"); the UI floats on black with wide margins |
| Cursor, *Introducing Cursor 3* | 1:30 | 2.7 | The first sentence frames a change in the world, then the product as the answer |
| Linear, *Insights* | 0:37 | 0 (one camera move) | Dark real UI, tilted in 3D, one slow pan, glowing data. Then one line and the URL. Right for our Insights beat |
| Vercel, *v0 for Engineers* | 2:48 | 0 | A visible **⏩ fast-forward badge** while the product works. That's the honest way to speed up our real take |
| Vercel, *Introducing v0* | 0:47 | 0 | One continuous screen recording; the type does the explaining |
| Attio, *Ask Attio* | 0:46 | 0.6 | A single feature, one question in, one answer out |
| Granola, *Recipes* | 0:43 | 1.4 | Calm pacing, light UI, short |

## Attention playbook (what to do, shot by shot)

1. **Hook in under 3 s.** The failure on screen with a sound cue (the Sold out chip) before any logo.
2. **One thread.** The 14:30 tee post is the open loop. The viewer follows it, and it pays off in the last 10 seconds.
3. **Chapters the viewer can track.** Five split-flap chips (`01 READ` … `05 CONTROL`) in the app's own departures-board look. Judges always know where they are and how much is left.
4. **Change something every 4–6 s:** a cut, a push-in or a label. Never more than 6 s of unmoving UI (Screen Studio, Cursor).
5. **The camera follows the cursor.** Push in on the one thing that changed. Full-window shots only for orientation, and only for 1–2 s.
6. **Show the waits, don't cut them.** Speed them up with a ⏩ badge and a real seconds counter (v0). Seen to be honest, the wait itself becomes evidence.
7. **Numbers on screen:** seconds to Held, Buffer requests, 150 links with zero false alarms. Specific numbers hold attention and build trust.
8. **Captions as design.** Two lines at most, set large, key nouns in pink. They're the narration word for word.
9. **Sound as punctuation:** a split-flap clatter on each chapter and status change, a soft whoosh on push-ins, the voice on top. No music bed, or a very low pad.
10. **End on the mirror:** the same shop page, now In stock, then the promise and the URL, held 3 s.
11. **Every judging criterion gets a visible beat** (usefulness, execution on the Buffer API, creativity), mapped in the script.

## Borrow

1. **Show what goes wrong before the product** (Arc, Raycast, Loom). The first 5 seconds are the failure, with no logo.
2. **Type that carries the meaning on mute** (Superhuman). Burned-in captions are the narration, word for word, set large on black. A muted viewer gets the whole story.
3. **Crop the real UI, don't tour it** (Superhuman, Warp). One push-in per beat, onto the single element that changed: the chip, the tag, the time.
4. **One unbroken take for the proof** (Superhuman's one canvas, Knock's real browser). The hold → Buffer Drafts → restore loop runs as one take, with the address bar showing, so it reads as real.
5. **Pacing that changes by act**: about 5 cuts per 10 s in the hook (Arc, Raycast), about 2.5 in the story (Notion), and 1 or fewer during the proof take, where push-ins replace cuts.
6. **End on the URL** (Knock, Loom), under the promise.

## Avoid

- Talking heads, live action, stock people (Warp, Loom, Notion, Knock): no budget, and they'd slow us down.
- Feature tours (Linear): one story, one post.
- Gradient haze and glows (Superhuman, Warp): that's the generic AI-launch look. Pure black, one pink.
- Music beds that compete with the voice. Logo on a white card.
- Anything drawn to look like Lastcall. Every product frame is a real capture. Stageshow only frames it: device, crop, callout, title.

## What only Lastcall can do

- **The drama is something that doesn't happen.** A post that *didn't* go out wrong. Mirror structure: the same shop page opens and closes the video. First a follower lands on Sold out, then on In stock.
- **Time is the hero.** The app is styled as a departures board at night: each post is a ticket with its time where the price would be. The signature move is the logo's own gesture: a held ticket tilts out of the stack, leaving a dashed gap, and drops back at the same minute.
- **Proof in Buffer's own UI.** The post sits in Buffer's Drafts with `held: sold out`, address bar visible. No other entrant can show their app's effect inside Buffer this plainly.
- **A number other demos can't show.** The Buffer requests the run took, from the ledger, next to Buffer's own count.
- **An honest refusal.** "Can't check" on Etsy: the product says no rather than guess. That builds trust in a safety net.
