// The showcase left at lastcall.subash-pandey.com after retirement: one static page in the app's own look, built from
// the app's own stylesheet, drawings and demo. Writes showcase/site/, which is what Vercel serves.
//   npx tsx scripts/showcase.tsx
import { copyFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { raw } from 'hono/html';
import { DEMO_CSS_URL, DEMO_JS_URL, DEMO_KIT_CSS_URL } from '../src/web/demo';
import { Demo, HoldArt, NoticeArt, READS, WatchArt } from '../src/web/home';
import { Icon, ICON_URL, type IconName } from '../src/web/icons';
import { Mark } from '../src/web/pages';
import { PROOF } from '../src/web/proof';
import { STYLE } from '../src/web/style';

/** The demo video on YouTube (the part after `v=`). Undefined leaves the video section out. */
const VIDEO_ID: string | undefined = '4-PQBvqACec';
/** Totals from /operator before the data was deleted. Undefined leaves them out. */
const USAGE: { accounts: number; requests30d: number; limit30d: number } | undefined = { accounts: 3, requests30d: 760, limit30d: 15_300 };
const TESTS = 1785;
const REPO = 'https://github.com/notsubash/LastCall';
const SITE = 'https://lastcall.subash-pandey.com';

const TITLE = 'Lastcall: a retired Buffer API project';
const DESCRIPTION = 'Lastcall checked the links in scheduled Buffer posts and held a post back when its link stopped being true. Built for Buffer Commit 2026, now retired.';

const STEPS: { title: string; body: string; art: () => unknown }[] = [
  { title: 'Watch', body: 'Lastcall read every link in the posts scheduled in Buffer.', art: WatchArt },
  { title: 'Notice', body: 'When a link stopped being true, the post turned Stale, and the user heard about it by email, Discord or Slack.', art: NoticeArt },
  { title: 'Hold and restore', body: 'A Stale post waited in Buffer drafts, then went back at its original time once the link was Fresh again.', art: HoldArt },
];

const PIPELINE: [string, string][] = [
  ['Sync', 'Read the queue through the Buffer API, batched, within one shared rate limit.'],
  ['Check', 'Fetched each link from the strongest source its site offered: a shop feed, a job board, schema.org data.'],
  ['Verdict', 'Fixed rules, in order, turned evidence into Fresh, Stale or Can’t check. No AI, no scoring.'],
  ['Hold', 'Moved a Stale post to Drafts with a tag, after re-reading it and logging the write first.'],
  ['Restore', 'Put it back at its original time, or the next free slot. If the user had changed it, it was left to them.'],
];

const RULES: [IconName, string, string][] = [
  ['paper-plane-tilt', 'Never published', 'Buffer published. Lastcall only held posts back, and never restored a post into the past.'],
  ['question', 'Never acted on a guess', 'A page it couldn’t read was Can’t check, and a Can’t check post was left alone.'],
  ['file-text', 'Never changed anyone’s words', 'An edit resent the text it had just read and changed only the draft state, the time and a tag.'],
  ['lock-simple', 'Single-use refresh tokens', 'One owner per grant rotated tokens, saved the new pair before using it, and kept them AES-GCM encrypted.'],
  ['lightning', 'One shared rate budget', 'Every request went through one gateway with a ledger, so all users and judges fit within one API limit.'],
  ['globe', 'Polite fetching', 'It named itself, waited 5 seconds between requests to a site and obeyed Retry-After. Blocked meant Can’t check.'],
];

const SCREENS: [string, string][] = [
  ['timeline', 'Timeline: the queue as a departures board, with the post that needs you on top.'],
  ['calendar', 'The same queue as a calendar.'],
  ['insights', 'Insights: the next 30 days post by post, and what Lastcall did in the last 30.'],
  ['activity', 'Activity: every check and every Buffer write, as a status page.'],
  ['settings', 'Settings: which reasons hold a post automatically, and where alerts go.'],
  ['try', 'Try it: a guided trial on a sample post in the user’s own Buffer account.'],
];

const STACK = ['TypeScript', 'Hono', 'SQLite', 'Docker', 'Caddy', 'Vitest', 'Buffer GraphQL API', 'OAuth 2 with PKCE'];

const DATES: [string, string][] = [
  ['28 October 2026', 'First commit'],
  ['13 November 2026', 'Submitted to Buffer Commit'],
  ['November–December 2026', 'Live for judging, on one Hetzner server'],
  ['24 December 2026', 'Retired. Fresh held posts went back, test posts were deleted, then every user’s data'],
];

const CSS = `
.sc-retired { display: inline-flex; align-items: center; gap: 0.375rem; padding: 0.25rem 0.625rem; border-radius: 999px; background: var(--quiet-bg); color: var(--fg-2); font-size: 0.8125rem; font-weight: 600; }
.masthead-in .brand { display: inline-flex; align-items: center; gap: 0.625rem; white-space: nowrap; }
.sc-retired { white-space: nowrap; }
.masthead-in .head-end { margin-left: auto; display: flex; gap: 0.75rem; align-items: center; }
.sc-note { margin-top: 1.25rem; max-width: 40rem; color: var(--fg-2); }
.sc-section { padding: 5rem 0 1rem; scroll-margin-top: 5rem; }
.sc-section > h2 { font-size: clamp(1.75rem, 1.3rem + 1.6vw, 2.5rem); font-weight: 640; line-height: 1.1; letter-spacing: -0.035em; }
.sc-section > p.sc-lead { margin-top: 0.75rem; max-width: 40rem; color: var(--fg-2); }
.sc-video { margin-top: 2rem; aspect-ratio: 16 / 9; border-radius: var(--r); overflow: hidden; border: 1px solid var(--line); background: var(--surface); }
.sc-video iframe { width: 100%; height: 100%; border: 0; display: block; }
.sc-pipe { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 1.5rem; margin: 2.5rem 0 0; padding: 0; list-style: none; counter-reset: stop; }
.sc-pipe li { position: relative; padding-top: 1.75rem; counter-increment: stop; }
.sc-pipe li::before { content: ""; position: absolute; top: 0.3rem; left: 0; width: 0.75rem; height: 0.75rem; border-radius: 3px; border: 2px solid var(--accent); background: var(--bg); }
.sc-pipe li:not(:last-child)::after { content: ""; position: absolute; top: 0.65rem; left: 1rem; right: -1.25rem; height: 2px; background: linear-gradient(90deg, var(--accent), var(--line-2)); }
.sc-pipe h3 { font-size: 1.0625rem; }
.sc-pipe p { margin-top: 0.375rem; color: var(--fg-2); font-size: 0.9375rem; }
.sc-shots { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2rem; margin-top: 2rem; }
.sc-shots figure { margin: 0; }
.sc-shots img { display: block; width: 100%; height: auto; border-radius: var(--r); border: 1px solid var(--line-2); box-shadow: var(--float); }
.sc-shots figcaption { margin-top: 0.75rem; color: var(--fg-2); font-size: 0.9375rem; }
.sc-rules { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 2rem 2.5rem; margin: 2rem 0 0; padding: 0; list-style: none; }
.sc-rules .i { width: 1.75rem; height: 1.75rem; color: var(--accent); --tint: var(--accent); }
.sc-rules h3 { margin-top: 0.75rem; font-size: 1.0625rem; }
.sc-rules p { margin-top: 0.375rem; color: var(--fg-2); font-size: 0.9375rem; }
.sc-facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1.5rem; margin-top: 2rem; }
.sc-card { padding: 1.5rem; border-radius: var(--r); background: var(--surface); border: 1px solid var(--line); }
.sc-card h3 { font-size: 1rem; color: var(--fg-2); font-weight: 600; }
.sc-card > p { margin-top: 1rem; color: var(--fg-2); font-size: 0.9375rem; }
.sc-tags { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 1rem 0 0; padding: 0; list-style: none; }
.sc-tags li { padding: 0.25rem 0.625rem; border-radius: var(--r-xs); background: var(--subtle); font-size: 0.875rem; }
.sc-nums { margin: 1rem 0 0; display: grid; gap: 0.875rem; }
.sc-nums div { display: flex; align-items: baseline; gap: 0.625rem; }
.sc-nums dt { order: 2; color: var(--fg-2); font-size: 0.9375rem; }
.sc-nums dd { flex: none; margin: 0; font-size: 1.75rem; font-weight: 650; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; }
.sc-dates { margin: 1rem 0 0; padding: 0; list-style: none; display: grid; gap: 0.875rem; }
.sc-dates time { display: block; font-weight: 600; font-variant-numeric: tabular-nums; }
.sc-dates span { color: var(--fg-2); font-size: 0.9375rem; }
@media (max-width: 860px) {
  .sc-pipe, .sc-rules, .sc-facts, .sc-shots { grid-template-columns: minmax(0, 1fr); }
  .sc-pipe li:not(:last-child)::after { display: none; }
  .masthead-in { gap: 0.75rem; }
  .sc-wide { display: none; }
}
`;

const n = (value: number) => value.toLocaleString('en-GB');

function Page() {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{TITLE}</title>
          <meta name="description" content={DESCRIPTION} />
          <meta property="og:type" content="website" />
          <meta property="og:title" content={TITLE} />
          <meta property="og:description" content={DESCRIPTION} />
          <meta property="og:image" content={`${SITE}/brand/lastcall-social-1280x640.png`} />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="icon" href="/brand/lastcall-favicon.svg" type="image/svg+xml" />
          <style>{raw(STYLE + CSS)}</style>
        </head>
        <body>
          <a class="skip" href="#main">
            Skip to content
          </a>
          <header class="masthead">
            <div class="masthead-in">
              <span class="brand">
                <Mark />
                Lastcall
              </span>
              <span class="sc-retired">
                <Icon name="pause-circle" />
                Retired
              </span>
              <div class="head-end">
                <a class="button solid small" href={REPO}>
                  <span class="sc-wide">Code on </span>GitHub
                  <Icon name="arrow-up-right" />
                </a>
              </div>
            </div>
          </header>
          <div class="shell">
            <main id="main">
              <section class="hero" aria-labelledby="promise">
                <h1 class="promise" id="promise">
                  Everything in your queue is <em class="true">still true</em> when it publishes.
                </h1>
                <div class="hero-row">
                  <p class="pitch">
                    Lastcall checked the links in scheduled Buffer posts. When one stopped being true (sold out, job closed, event cancelled, page gone), it told the user, or held the post until
                    the link was Fresh again.
                  </p>
                  <div class="cta">
                    <a class="button primary big" href={VIDEO_ID ? '#video' : '#how'}>
                      <Icon name="play" />
                      {VIDEO_ID ? 'Watch the demo' : 'See how it worked'}
                    </a>
                    <a class="button ghost big" href={REPO}>
                      Read the code
                    </a>
                  </div>
                </div>
                <p class="sc-note">
                  A solo entry for Buffer Commit, live from November to December 2026. The app is offline now. Before it went, held posts whose links were Fresh again went back in
                  their queue, its test posts were deleted, and then every user’s data. This page is what’s left.
                </p>
              </section>
              <Demo />
              {VIDEO_ID && (
                <section class="sc-section" id="video" aria-labelledby="video-title">
                  <h2 id="video-title">The demo video</h2>
                  <div class="sc-video">
                    <iframe
                      src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}`}
                      title="Lastcall demo video"
                      loading="lazy"
                      allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
                      allowfullscreen
                    />
                  </div>
                </section>
              )}
              <section class="how" id="how" aria-labelledby="how-title">
                <h2 id="how-title">How it worked</h2>
                <ol class="how-steps">
                  {STEPS.map(({ title, body, art: Art }, i) => (
                    <li class="how-step">
                      {Art()}
                      <h3>
                        <span class="how-n">{i + 1}</span>
                        {title}
                      </h3>
                      <p>{body}</p>
                    </li>
                  ))}
                </ol>
                <ol class="sc-pipe" aria-label="One post, end to end">
                  {PIPELINE.map(([title, body]) => (
                    <li>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </li>
                  ))}
                </ol>
              </section>
              <section class="sc-section" aria-labelledby="screens-title">
                <h2 id="screens-title">The app</h2>
                <p class="sc-lead">Rendered from the app’s own pages with sample data. No user’s posts are shown.</p>
                <div class="sc-shots">
                  {SCREENS.map(([name, caption]) => (
                    <figure>
                      <img src={`/screens/${name}.jpg`} alt={caption} width="1280" height="800" loading="lazy" />
                      <figcaption>{caption}</figcaption>
                    </figure>
                  ))}
                </div>
              </section>
              <section class="reads sc-section" aria-labelledby="reads-title">
                <div class="reads-head">
                  <h2 id="reads-title">What it could read</h2>
                  <p>Each link was read from the strongest source its site offered. Fixed rules decided the verdict, never a guess.</p>
                </div>
                <ul class="reads-list">
                  {READS.map((r, i) => (
                    <li style={`--i: ${i}`}>
                      <span class="reads-tile" aria-hidden="true" style={`color: ${r.color}; --tint: ${r.color}; --tint-o: 0.35`}>
                        <Icon name={r.icon} />
                      </span>
                      <span class="reads-name">
                        <strong>{r.name}</strong>
                        <span>{r.how}</span>
                      </span>
                      <span class="reads-stale">
                        <span class="sr">Turned Stale when: </span>
                        {r.stale.map((w) => (
                          <span class="flap-chip">{w}</span>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
              <section class="sc-section" aria-labelledby="rules-title">
                <h2 id="rules-title">The rules it kept</h2>
                <p class="sc-lead">Each one had a test, and every change to Buffer writes, tokens or fetching was reviewed against them.</p>
                <ul class="sc-rules">
                  {RULES.map(([icon, title, body]) => (
                    <li>
                      <Icon name={icon} />
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </li>
                  ))}
                </ul>
              </section>
              <section class="sc-section" aria-labelledby="built-title">
                <h2 id="built-title">How it was built</h2>
                <div class="sc-facts">
                  <div class="sc-card">
                    <h3>Stack</h3>
                    <ul class="sc-tags">
                      {STACK.map((s) => (
                        <li>{s}</li>
                      ))}
                    </ul>
                    <p>One process and one SQLite file behind Caddy, on a single server. No build step.</p>
                  </div>
                  <div class="sc-card">
                    <h3>Numbers</h3>
                    <dl class="sc-nums">
                      <div>
                        <dt>automated tests, against recorded Buffer responses</dt>
                        <dd>{n(TESTS)}</dd>
                      </div>
                      {PROOF && (
                        <div>
                          <dt>right of {PROOF.checks} live links in the last accuracy run</dt>
                          <dd>{PROOF.right}</dd>
                        </div>
                      )}
                      {USAGE && (
                        <>
                          <div>
                            <dt>Buffer accounts signed in</dt>
                            <dd>{n(USAGE.accounts)}</dd>
                          </div>
                          <div>
                            <dt>Buffer API requests in its last 30 days, of a {n(USAGE.limit30d)} limit shared by everyone</dt>
                            <dd>{n(USAGE.requests30d)}</dd>
                          </div>
                        </>
                      )}
                    </dl>
                  </div>
                  <div class="sc-card">
                    <h3>Dates</h3>
                    <ol class="sc-dates">
                      {DATES.map(([when, what]) => (
                        <li>
                          <time>{when}</time>
                          <span>{what}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              </section>
              <section class="closer" aria-labelledby="closer-title">
                <div>
                  <h2 id="closer-title">The code is public</h2>
                  <p>The spec, the decisions, the tests and every commit, from first idea to retirement.</p>
                </div>
                <a class="button primary big" href={REPO}>
                  Read the code on GitHub
                  <Icon name="arrow-up-right" />
                </a>
              </section>
            </main>
            <footer class="site-foot slim">
              <div class="foot-in">
                <p>Built on the Buffer API by Subash Pandey for Buffer Commit, 2026. Not made or endorsed by Buffer.</p>
                <a href={REPO}>GitHub</a>
              </div>
            </footer>
          </div>
        </body>
      </html>
    </>
  );
}

const out = new URL('../showcase/site/', import.meta.url);
const at = (path: string) => new URL(path, out);
for (const dir of ['fonts', 'kit', 'brand', 'screens']) mkdirSync(at(dir), { recursive: true });
const html = (await (<Page />).toString())
  // The static host ignores query strings: the versioned URLs point at plain files.
  .replaceAll(ICON_URL, '/icons.svg')
  .replaceAll(DEMO_JS_URL, '/demo.js')
  .replaceAll(DEMO_CSS_URL, '/demo.css')
  .replaceAll(DEMO_KIT_CSS_URL, '/kit/stageshow.css');
writeFileSync(at('index.html'), html);
const src = new URL('../src/web/', import.meta.url);
copyFileSync(new URL('fonts/sofia-sans.woff2', src), at('fonts/sofia-sans.woff2'));
copyFileSync(new URL('icons.svg', src), at('icons.svg'));
copyFileSync(new URL('static/demo.js', src), at('demo.js'));
copyFileSync(new URL('static/demo.css', src), at('demo.css'));
copyFileSync(new URL('static/kit/stageshow.css', src), at('kit/stageshow.css'));
const brand = new URL('../docs/brand/', import.meta.url);
copyFileSync(new URL('lastcall-favicon.svg', brand), at('brand/lastcall-favicon.svg'));
copyFileSync(new URL('png/lastcall-social-1280x640.png', brand), at('brand/lastcall-social-1280x640.png'));
// Screenshots live in showcase/screens/, taken from scripts/preview.tsx's sample-data pages.
const screens = new URL('../showcase/screens/', import.meta.url);
for (const file of readdirSync(screens)) copyFileSync(new URL(file, screens), at(`screens/${file}`));
console.log(`wrote ${new URL('index.html', out).pathname}`);
