# Retiring Lastcall

**Goal:** stop paying for the server, leave no user's Buffer account worse off, delete everyone's data, and keep the project visible for a CV: a public repo and a free showcase page at the same address.

**End state**

| Thing | After retirement |
|---|---|
| `lastcall.subash-pandey.com` | A free static showcase page (video, screenshots, write-up, repo link) |
| `lastcall-shop.subash-pandey.com` | Gone (no DNS record) |
| Hetzner server, backups, snapshots, IPs | Deleted. €0 a month |
| Users' Buffer accounts | No posts held in Drafts, no Lastcall sample posts left in queues |
| User data (emails, encrypted tokens, webhooks, logs) | Destroyed with the server. No copy kept |
| Buffer app client, personal API key, Resend key | Deleted or revoked |
| GitHub repo | Public, with a "Retired" note, a licence and no secrets |

**Order matters.** The cleanup of users' Buffer accounts (Phase 4) needs their grants, the running database and the Buffer app client. So the cleanup comes before revoking anything (Phase 5), and DNS changes come before the server is deleted (Phases 6 and 7).

Commands assume Git Bash from the repo root, with the server set once per shell:

```bash
SERVER=root@<server-ip>    # the Hetzner server (Hetzner Console → Servers shows it)
```

**Who does what:** steps marked **(Claude)** are ones Claude can do in this repo. Everything else needs your accounts: Hetzner, Buffer, Resend, Vercel, ImprovMX, GitHub settings.

---

## Phase 0: Before you start (5 min)

- [ ] **Contest results are announced** and the rules no longer need the app to stay up. You've confirmed you didn't win, so this should already be true.
- [ ] **Shutdown date:** 2026-12-24, same day, with a note to users afterwards (Phase 3).
- [ ] Read this runbook once end to end.

## Phase 1: Capture what the CV needs, while the app is live (30 min)

After Phase 4 the data is gone, so collect anything worth quoting first.

- [ ] **Usage numbers:** open `/operator` signed in as the operator and note sign-ups, checks run, holds and restores. Keep **totals only**, nothing that names a user. These make good CV lines ("N accounts, N links checked").
- [ ] **Demo video:** make sure the final cut is saved outside the server. Upload it to YouTube (public or unlisted) so the showcase can embed it without hosting a large file.
- [ ] **Screenshots:** take a few of the live app showing *your own* account or sample data only, never another user's posts. If you miss any, `scripts/preview.tsx` renders every page with sample data offline, so screenshots can be taken later.
- [ ] **Brand assets** are already in `docs/brand/png/` (banner, social card, logo).

## Phase 2: Inventory (5 min, 0 Buffer requests)

A read-only look at what's live. It opens the database read-only inside the running app container:

```bash
ssh "$SERVER" 'cd /opt/lastcall && docker compose exec -T app node' <<'EOF'
const db = new (require('better-sqlite3'))('/data/lastcall.sqlite', { readonly: true });
const show = (label, sql) => { console.log('\n' + label); console.table(db.prepare(sql).all()); };
show('Users', `SELECT COUNT(*) AS users, SUM(email_off = 0) AS emailable FROM users`);
show('Grants by status', `SELECT status, COUNT(*) AS n FROM grants GROUP BY status`);
show('Holds not finished', `SELECT state, COUNT(*) AS n FROM holds WHERE state IN ('holding','held','failed','restoring') GROUP BY state`);
show('Live sample posts', `SELECT COUNT(*) AS n FROM sample_posts s JOIN posts p ON p.user_id = s.user_id AND p.id = s.post_id WHERE p.left_queue_at IS NULL`);
show('Team webhooks', `SELECT kind, COUNT(*) AS n FROM team_webhooks GROUP BY kind`);
EOF
```

- [ ] Note the numbers. **Holds not finished** and **live sample posts** are what Phase 4 must bring to zero.
- [ ] A grant with status `needs_reconnect` can't be used, so that user's leftovers can't be cleaned up automatically. Phase 4 lists them so you can email those users.

## Phase 3: Tell users (15 min, after Phase 4)

Decided 2026-12-24: the shutdown is same-day, so there's no advance notice. Your Terms already say "Lastcall may change or end the service". Instead, **after Phase 4**, send one short note. Get the addresses **before** Phase 4 deletes them:

- [ ] Get the email addresses (same pattern as Phase 2) and keep them locally until the note is sent:

  ```bash
  ssh "$SERVER" 'cd /opt/lastcall && docker compose exec -T app node' <<'EOF'
  const db = new (require('better-sqlite3'))('/data/lastcall.sqlite', { readonly: true });
  console.log(db.prepare(`SELECT email FROM users ORDER BY id`).all().map((r) => r.email).join(', '));
  EOF
  ```

- [ ] After Phase 4, send one email from your own address with everyone in **BCC**:

  > **Subject:** Lastcall has shut down
  >
  > Thanks for trying Lastcall. It was built for Buffer's Commit contest, and it shut down today.
  >
  > Before it went offline, Lastcall put back the held posts whose links were working again, deleted any "Lastcall test post" it created, and then deleted everything it kept about you. It no longer has access to your Buffer account.
  >
  > If a post was still held because its link was sold out, closed or gone, or because you'd paused it, it's still in your Buffer drafts. Schedule it again if you still want it. I'll email you separately if that applies to you.
  >
  > Subash

- [ ] Email the users listed under "Email these users" in `retire-report.txt` their own lines (Phase 4), then delete the address list and the report.

## Phase 4: Clean up users' Buffer accounts (30 min, a few Buffer requests per user)

**The script:** `scripts/retire.ts`. For each user, it runs `deleteAccount` (`src/actions/deleteAccount.ts`), the same function behind **Delete my data → Restore held posts, then delete**:

0. Settle any write whose answer was lost (reconcile, as at app start), so a post it left in Drafts can be restored too.
1. Restore each held post **the app itself would put back** (every link Fresh on its last two checks, not paused by Hush): back at its time, or the next free slot, re-read first. If the user changed it in Buffer, it's released, as usual. **A post still Stale or paused stays in Drafts** and is listed for the email (decided 2026-12-24: a same-day shutdown must not publish a post the user held back).
2. Delete the user's live sample posts (one batched request).
3. Delete the user's data. **Exception:** if the user's grant still works but something is left in Buffer (for example a 429), the user is **kept**, so running the script again can finish. `--force` deletes them anyway.
4. Print each user's lines as soon as that user is done: restored, released, left in Drafts, samples left, unconfirmed sample creations. At the end, print the Buffer request count from the ledger and the emails of users to contact.
5. Stop after any 429: the limit is per app client, so every later user would be refused too. Run it again in a few minutes.

`--dry-run` prints the plan and an estimated request count, and sends 0 requests. Tests: `scripts/retire.test.ts`.

**Running it.** The app is stopped first, so the scheduler can't hold a new post during the sweep and only one process owns each grant:

- [ ] Ship the commit containing the script: `bash scripts/deploy.sh "$SERVER"`
- [ ] Stop the app (Caddy keeps running; the site shows an error until Phase 6):

  ```bash
  ssh "$SERVER" 'cd /opt/lastcall && docker compose stop app'
  ```

- [ ] Check it's stopped: `ssh "$SERVER" 'cd /opt/lastcall && docker compose ps -a app'` shows the app **Exited**. If it's still running, the scheduler could hold a post behind the script.
- [ ] Dry run (0 requests):

  ```bash
  ssh "$SERVER" 'cd /opt/lastcall && docker compose run --rm -T -v /opt/lastcall/scripts:/app/scripts:ro app node --import tsx scripts/retire.ts --dry-run'
  ```

- [ ] Check the planned request count, then do the real run: the same command without `--dry-run`, ending in `| tee retire-report.txt`. The report is the only record of who to email once their data is gone, so keep that file until the emails are sent, then delete it.
- [ ] If any user is reported **KEPT**, wait a minute and run it again. If they're still kept (usually a post with no free slot in 14 days), run it with `--force` and email them the list it printed.
- [ ] **Verify:** run the Phase 2 inventory again. Expect **0 users, 0 holds not finished, 0 live sample posts, 0 grants.**
- [ ] **Leftovers:** for each user under "Email these users", send their lines: "these posts are in your Buffer drafts (held because their link was Stale, or paused by you); schedule them again if you still want them", and "delete any post starting 'Lastcall test post'".

## Phase 5: Revoke credentials (15 min)

Only after Phase 4 is verified, because these steps end Lastcall's access to every Buffer account.

- [ ] **Buffer app client:** Buffer → Settings → API → App Clients → delete the Lastcall client. This invalidates every grant and token at once.
- [ ] **Buffer personal API key:** delete the key used by `plans/lastcall-hold-test.mjs`.
- [ ] **Buffer test channels (optional):** delete leftover test posts in the throwaway Bluesky and Mastodon channels, and disconnect the channels if you won't use them.
- [ ] **Resend:**
  1. Open the domain page and **note the DNS records Resend asked for** (you'll delete them in Phase 6).
  2. Delete the API key.
  3. Delete the domain.
- [ ] **Discord and Slack webhooks** belong to users, are stored encrypted and are destroyed with the server. Nothing to do.

## Phase 6: Showcase page, then DNS (1–2 hours)

**Build the page (Claude).** `npx tsx scripts/showcase.tsx` writes a single static page to `showcase/site/` (not committed), built from the app's own stylesheet, drawings and demo animation. Screenshots come from `showcase/screens/`, taken from `scripts/preview.tsx`'s sample-data pages. Set `VIDEO_ID` and `USAGE` at the top of the script and rebuild. The page has:

- what Lastcall did, in one line, then the problem
- the embedded demo video and screenshots
- how it worked: sync → check → verdict → hold → restore
- the safety rules (never publishes, never acts on a guess, never changes your words, single-use refresh tokens, rate budget)
- the stack, the contest, the dates, "Retired" and a repo link

Deploy it to a `*.vercel.app` address first so you can review it.

```bash
npx tsx scripts/showcase.tsx
cd showcase/site && npx vercel deploy --prod    # first time: answer the project prompts
```

**Then move the DNS** (Vercel → Domains → `subash-pandey.com`):

- [ ] Delete the **A record `lastcall`** (points at the Hetzner server).
- [ ] Add `lastcall.subash-pandey.com` to the showcase project (Project → Settings → Domains) and let Vercel set the record.
- [ ] Delete the **A record `lastcall-shop`**.
- [ ] Delete the **Resend records** you noted in Phase 5 (usually `send.lastcall` MX and TXT, and `resend._domainkey.lastcall` TXT).
- [ ] **Contact email `contact@lastcall.subash-pandey.com`** (ImprovMX: two MX records and an SPF TXT on `lastcall`). Pick one:
  - Keep it, if you want the showcase to have a contact address. Leave the records.
  - Or drop it: delete the alias in ImprovMX, then the MX and TXT records on `lastcall`.

  Note: while `lastcall` has MX records, it can't also be a CNAME. If Vercel asks you to add the record by hand, use the A record value it shows, not a CNAME.
- [ ] **Check** in a private window: `https://lastcall.subash-pandey.com` shows the showcase over HTTPS, and `https://lastcall-shop.subash-pandey.com` doesn't resolve. DNS can take a few minutes.

**Why DNS before deleting the server:** once the server is deleted, Hetzner gives its IP to someone else. A record still pointing at that IP would let them serve content on your subdomain.

## Phase 7: Delete everything at Hetzner (15 min)

Don't download the database. The privacy page promises deletion, and Phase 4 already deleted all user data.

- [ ] Hetzner Console → the project → **Servers** → the Lastcall server → **Delete**. When asked, **also delete its Primary IPs** (a kept IP is billed).
- [ ] **Snapshots** and **Backups:** delete every one for this server. They're billed separately and would still contain user data.
- [ ] **Primary IPs, Volumes, Firewalls, Load Balancers:** check each list is empty for this project.
- [ ] **Security → SSH keys:** delete the key you added for this server.
- [ ] If the project has nothing else, delete the project.
- [ ] **Billing:** next month, check the Lastcall line has stopped. You may see a final partial-month charge.

## Phase 8: Local cleanup (5 min)

These are dead after Phase 5, but don't leave them lying around:

- [ ] Delete `.env` (holds the client secret, session secret, encryption key and API keys).
- [ ] Delete `certs/` (localhost certificate) and `data/` (local SQLite with your own encrypted grant).
- [ ] Delete `.playwright-mcp/` (untracked browser-tool output).
- [ ] Remove the server's entry from `~/.ssh/known_hosts`: `ssh-keygen -R <server-ip>`.

## Phase 9: Make the repo public (1 hour)

The history check found nothing secret: no `.env`, database or key file was ever committed, and the only token-like strings are fake test values. What's left is tidying and two decisions.

**Decide:**

- [ ] **Your email on commits.** All commits carry your Gmail address. Pick one:
  - **Accept it:** your name is on the project anyway. This is the simplest option.
  - **Hide it:**
    1. Create a **new** public repo whose history is rewritten to your GitHub noreply address (`git filter-repo --mailmap`).
    2. Archive or delete the private one.

    Rewriting this repo in place isn't enough, because GitHub keeps the old commits reachable through the PRs.
- [ ] **Licence:**
  - **MIT:** others may reuse the code. This is usual for portfolio code.
  - **No licence:** viewable, but all rights reserved.

**Tidy (Claude can do all of these on a branch):**

- [ ] Commit or discard the uncommitted brand and doc changes on `main`.
- [ ] Add a short **Retired** note at the top of `README.md`:
  - what it was and that it ran in Oct–Dec 2026
  - a link to the showcase
  - that running it yourself needs your own Buffer app client (see README → Deploy)
- [ ] Mark the live URLs in the README as retired, and change the current-phase line in `CLAUDE.md` to "Retired 2026-12".
- [ ] Add `LICENSE`, if you chose one.
- [ ] Optional: replace the old server IP in docs with `<server-ip>` (`git grep -l <server-ip>`). It's harmless once the server is deleted, but it would then point at a stranger's server.
- [ ] Delete the old remote branches; `main` has everything. Local `backup/*` branches were never pushed.
- [ ] **Second secret scan**, a more thorough check than the pattern search already done:

  ```bash
  docker run --rm -v "$PWD:/repo" zricethezav/gitleaks:latest git /repo
  ```

**Publish (only after Phase 5, so the client ID in the code no longer works):**

- [ ] `gh repo edit --visibility public --accept-visibility-change-consequences`
- [ ] Set the repo's description and website (the showcase URL), and add topics such as `typescript`, `hono`, `sqlite`, `oauth` and `buffer-api`.
- [ ] Pin it on your GitHub profile.

## Phase 10: On your CV

Link both the showcase and the repo. An example entry (adjust the numbers from Phase 1 and the test count from `npm test`):

> **Lastcall**: solo project, Oct–Nov 2026 · lastcall.subash-pandey.com · github.com/notsubash/LastCall
> Built on the Buffer API: checks the links in scheduled social posts and holds a post as a draft when what it links to sells out, closes or disappears, then restores it at its original time. Ran in production for <N> accounts.
> - TypeScript, Hono, SQLite, Docker and Caddy on a single server. Deterministic verdict engine with table-driven tests; <N> tests.
> - OAuth with single-use rotating refresh tokens. Tokens AES-GCM encrypted at rest. Every API write logged before it's sent and reconciled after.
> - A request governor kept every user within one shared API rate limit. Fetching followed per-domain rate limits and never tried to get around a site's blocks.
> - Entry for Buffer's Commit contest. Retired after the contest to cut hosting costs.

---

## Final check

| Check | How |
|---|---|
| No held posts or sample posts left | Phase 4 verify output shows all zeros; leftover users emailed |
| No access remains | Buffer app client and personal key deleted; Resend key and domain deleted |
| No user data remains | Server, backups and snapshots deleted; no local copy |
| No dangling DNS | `lastcall` → showcase; `lastcall-shop`, Resend (and optionally ImprovMX) records gone |
| No cost | Hetzner shows no server, IP, snapshot or backup; next invoice confirms |
| Visible for the CV | Showcase loads over HTTPS; repo is public, pinned, with the Retired note |
