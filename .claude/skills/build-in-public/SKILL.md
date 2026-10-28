---
name: build-in-public
description: Use when the user wants to draft a build-in-public post, update or thread about Lastcall for the Buffer Commit Build-in-Public award, or asks "what should I post today".
---

# Build-in-public posts for Lastcall

Award rule: public posts that name **Buffer Commit**. The roadmap has a calendar of 7 topics (spec §17).

## Steps
1. Check `docs/roadmap.md` for the next 📣 topic, and the git log or phase gate reports for real progress since the last post. **Only claim what's verifiably done.** Never post numbers you haven't measured.
2. Draft **3 variants** for the platform the user names (default X/Bluesky ≤ 280 characters, plus one LinkedIn-length version):
   - A hook (the problem or a surprising measured number).
   - One concrete detail (a probe result, a request count, a design decision).
   - What's next.
   - `#BufferCommit`, and "built on the Buffer API".
3. Name the app "Lastcall" (or the final name). Never put "Buffer" in the app's name. Don't imply Buffer endorses it.
4. Suggest a visual: a screenshot, a GIF of a demo toggle, or a diagram (the token race, the rate budget).
5. Never include the client secret, tokens, private user data, or real users' shop names without their permission.
6. After the user posts, add the link to `docs/phases/phase-6-freeze-and-ship.md` under P6-07.

## Topics (spec §17)
1. The problem: Joe Birch's quote and QAJobs' 42%.
2. "We fetched real stores": probe results.
3. The first real held post.
4. The token-race design.
5. The rate-budget design.
6. The demo-shop toggle GIF.
7. The launch.
