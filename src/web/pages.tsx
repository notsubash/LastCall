import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { ActivityRow } from '../db/activity';
import { LIVE_SCRIPT } from './live';
import { STYLE } from './style';

/** The signed-in pages, for the masthead's current marker. */
export type NavKey = 'timeline' | 'try' | 'coverage' | 'activity' | 'freeze' | 'settings' | 'operator';

const NAV: [NavKey, string, string][] = [
  ['timeline', '/', 'Timeline'],
  ['try', '/try', 'Try it'],
  ['coverage', '/coverage', 'Coverage'],
  ['activity', '/activity', 'Activity'],
  ['freeze', '/freeze', 'Freeze'],
  ['settings', '/settings', 'Settings'],
];

/** The logo mark (docs/brand), in ink with the lifted square in the proof's red. */
function Mark() {
  return (
    <svg viewBox="0 0 96 96" aria-hidden="true">
      <rect x="20" y="22" width="24" height="24" rx="6" fill="#1f1a14" />
      <rect x="20" y="50" width="24" height="24" rx="6" fill="#1f1a14" />
      <rect x="48" y="50" width="24" height="24" rx="6" fill="#1f1a14" />
      <rect x="49.5" y="23.5" width="21" height="21" rx="5" fill="none" stroke="#8a8177" stroke-width="3" stroke-dasharray="5 4" />
      <g transform="rotate(12 68 22)">
        <rect class="lift" x="56" y="10" width="24" height="24" rx="6" fill="#e0483a" />
      </g>
    </svg>
  );
}

const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect x="20" y="22" width="24" height="24" rx="6" fill="#1f1a14"/><rect x="20" y="50" width="24" height="24" rx="6" fill="#1f1a14"/><rect x="48" y="50" width="24" height="24" rx="6" fill="#1f1a14"/><rect x="56" y="10" width="24" height="24" rx="6" fill="#e0483a" transform="rotate(12 68 22)"/></svg>',
)}`;

/** The marks a proofreader makes, drawn by hand. Rare moments only: everyday rows stay ruled and exact. */
const PENCIL = {
  tick: { box: '0 0 24 24', d: 'M4 13.5c2 1.4 3.9 3.8 5.4 6.3C12 13 16 7.6 21 3.6' },
  caret: { box: '0 0 40 24', d: 'M3 21.5C8 17 15 9 20.4 3c4.4 6 10.6 13.5 16.6 18.4' },
} as const;

export function Pencil({ mark }: { mark: keyof typeof PENCIL }) {
  const { box, d } = PENCIL[mark];
  return (
    <svg class={`pencil pencil-${mark}`} viewBox={box} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} pathLength="1" />
    </svg>
  );
}

/**
 * On a form that waits for Buffer: shows the press at once, and that it is still going. The one script outside live
 * pages, because a second press would spend the shared budget. Without it the form still works.
 */
export const BUSY = { onsubmit: 'this.dataset.busy = 1' };

/** Lastcall's own words with their apostrophes set. Never for a post's text: that is the user's, and stays as written. */
export const curly = (text: string): string => text.replaceAll("'", '’');

/**
 * Every page: a doctype, `lang`, and the page's own `<h1>` in its children. `refresh` (`<seconds>;url=<path>`) makes the page live, the only case
 * with a script (see live.ts). `nav` marks a signed-in page, which shows the links and the way to leave; `email` names
 * the account.
 */
export function Layout({ title, children, refresh, nav, email }: { title: string; children?: Child; refresh?: string; nav?: NavKey; email?: string }) {
  const [seconds, url] = refresh?.split(';url=') ?? [];
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title}</title>
          {refresh && (
            <noscript>
              <meta http-equiv="refresh" content={refresh} />
            </noscript>
          )}
          <link rel="icon" href={FAVICON} />
          <style>{raw(STYLE)}</style>
        </head>
        <body>
          <a class="skip" href="#main">
            Skip to content
          </a>
          <header class="masthead">
            <div class="masthead-in">
              <a class="brand" href="/">
                <Mark />
                Lastcall
              </a>
              {nav && (
                <nav aria-label="Main">
                  {NAV.map(([key, href, label]) => (
                    <a href={href} {...(key === nav && { 'aria-current': 'page' })}>
                      {label}
                    </a>
                  ))}
                </nav>
              )}
            </div>
          </header>
          <main id="main">{children}</main>
          {refresh && (
            <>
              <p id="said" class="sr" role="status" />
              <script id="live" data-url={url} data-seconds={seconds}>
                {raw(LIVE_SCRIPT)}
              </script>
            </>
          )}
          <footer>
            {nav && (
              <p>
                {email && <>Signed in as {email}. </>}
                <a href="/account/delete">Disconnect and delete my data</a>
              </p>
            )}
            <p>
              <span class="links">
                <a href="/privacy">Privacy</a>
                <a href="/about-checker">About the checker</a>
                <span class="plain">Built on the Buffer API</span>
              </span>
            </p>
          </footer>
        </body>
      </html>
    </>
  );
}

/**
 * The page an email action link opens (FR-F4, W3.6): it changes nothing itself. The user confirms with a POST that
 * carries the session's CSRF token.
 */
export function ConfirmPage(props: {
  question: string;
  excerpt: string;
  channelName: string;
  /** What pressing the button does, in one plain statement. */
  consequence: string;
  action: string;
  fields: Record<string, string>;
  csrf: string;
  button: string;
}) {
  return (
    <Layout title="Confirm · Lastcall">
      <h1>{props.question}</h1>
      <dl class="summary-list">
        <div>
          <dt>Channel</dt>
          <dd>{props.channelName}</dd>
        </div>
        <div>
          <dt>Post</dt>
          <dd class="words">{props.excerpt}</dd>
        </div>
      </dl>
      <p>{props.consequence}</p>
      <form method="post" action={props.action}>
        <input type="hidden" name="csrf" value={props.csrf} />
        {Object.entries(props.fields).map(([name, value]) => (
          <input type="hidden" name={name} value={value} />
        ))}
        <button type="submit" class="primary">
          {props.button}
        </button>
      </form>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Layout>
  );
}

/** A held post as the delete pages list it. */
export type HeldLine = { excerpt: string; channelName: string };

/** FR-A5: offers to restore held posts first, then deletes. */
export function DeleteAccountPage({ held, csrf }: { held: HeldLine[]; csrf: string }) {
  const form = (restoreFirst: '0' | '1', label: string, kind: string) => (
    <form method="post" action="/account/delete">
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="restoreFirst" value={restoreFirst} />
      <button type="submit" class={kind}>
        {label}
      </button>
    </form>
  );
  return (
    <Layout title="Delete my data · Lastcall" nav="settings">
      <h1>Disconnect and delete my data</h1>
      <p>This deletes your tokens, cached posts, checks, holds, settings and activity log from Lastcall.</p>
      {held.length > 0 && (
        <>
          <p>These posts are held in your Buffer drafts:</p>
          <ul>
            {held.map((h) => (
              <li>
                {h.channelName}: <span class="words">{h.excerpt}</span>
              </li>
            ))}
          </ul>
          {form('1', 'Restore held posts, then delete', 'primary')}
        </>
      )}
      <div class={held.length > 0 ? 'isolate' : ''}>{form('0', held.length > 0 ? 'Delete without restoring' : 'Delete my data', 'danger')}</div>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Layout>
  );
}

export function DeletedPage({ leftInDrafts, samplesLeft = 0 }: { leftInDrafts: HeldLine[]; samplesLeft?: number }) {
  return (
    <Layout title="Deleted · Lastcall">
      <h1>Your data is deleted</h1>
      <p>Your Lastcall data is deleted. To remove Lastcall’s access in Buffer, open Buffer, then Settings, then Apps.</p>
      {samplesLeft > 0 && (
        <p>
          {samplesLeft === 1 ? '1 Lastcall sample post is' : `${samplesLeft} Lastcall sample posts are`} still scheduled in Buffer, about 6
          months ahead. Delete {samplesLeft === 1 ? 'it' : 'them'} in Buffer: the text starts “Lastcall test post”.
        </p>
      )}
      {leftInDrafts.length > 0 && (
        <>
          <p>These posts are still in your Buffer drafts. Schedule them again in Buffer if you want them:</p>
          <ul>
            {leftInDrafts.map((h) => (
              <li>
                {h.channelName}: <span class="words">{h.excerpt}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Layout>
  );
}

/** The signed-out page: the promise, a pinned note of promises, and a short demo of the whole story. */
const DEMO_STORY =
  'An example: a cap sells out in the demo shop. Lastcall marks the post that links to it Stale and emails you. You hold the post. When the cap is back in stock, the post is restored to its time.';

export function SignedOutPage() {
  return (
    <Layout title="Lastcall">
      <div class="hero">
        <div>
          <h1 class="promise">
            Everything in your queue is <span class="hero-ring">still true</span> when it publishes.
          </h1>
          <div class="pitch">
            <p>
              Lastcall reads the links in your scheduled Buffer posts. When a product sells out, a job closes or an event is cancelled, it tells you or holds the
              post, then puts it back at its original time when the link is fresh again.
            </p>
            <a class="button primary" href="/auth/login">
              Sign in with Buffer
            </a>
          </div>
        </div>
        <ul class="vows">
          <li>
            <strong>Never publishes.</strong> Buffer does that, on your schedule.
          </li>
          <li>
            <strong>Never changes your words.</strong> A hold moves a post to your drafts with a tag, and back.
          </li>
          <li>
            <strong>Never acts on a guess.</strong> If Lastcall can’t read a page, it says Can’t check and leaves the post alone.
          </li>
          <li>Last accuracy run: 147 real links, no false Stale verdicts.</li>
        </ul>
      </div>
      <section class="example wide" aria-label="Example">
        <h2>An example queue</h2>
        <div class="demo">
          <input type="checkbox" id="demo-pause" class="sr" />
          <label for="demo-pause" class="demo-pause">
            Pause
          </label>
          <div class="stage" role="img" aria-label={DEMO_STORY}>
            <div class="win">
              <div class="win-bar">
                <Mark />
                Timeline
              </div>
              <div class="win-head">
                <span class="h-calm">All 3 posts are still true</span>
                <span class="h-needs">1 post needs you</span>
                <span class="h-held">1 post held, nothing needs you</span>
              </div>
              <div class="drow">
                <span class="t">09:00</span>
                <span class="x">New this week: the Harbour Tee, in every size.</span>
                <span class="chip">
                  <span class="c-fresh">Fresh</span>
                </span>
              </div>
              <div class="drow drow-2">
                <span class="t">12:30</span>
                <span class="x">
                  Last few Tidewater Caps. <b>shop/tidewater-cap</b>
                </span>
                <span class="chip">
                  <span class="c-fresh">Fresh</span>
                  <span class="c-stale">Stale: sold out</span>
                  <span class="c-held">Held: sold out</span>
                  <span class="c-back">Restored</span>
                </span>
                <span class="hold-btn">Hold</span>
              </div>
              <div class="drow">
                <span class="t">17:45</span>
                <span class="x">We’re hiring a barista. Come and work by the water.</span>
                <span class="chip">
                  <span class="c-fresh">Fresh</span>
                </span>
              </div>
              <div class="drow">
                <span class="t">09:00</span>
                <span class="x">Harbour Gig tickets are on sale for Friday.</span>
                <span class="chip">
                  <span class="c-fresh">Fresh</span>
                </span>
              </div>
              <div class="drow">
                <span class="t">12:30</span>
                <span class="x">The Two-Tone Hoodie is back in every size.</span>
                <span class="chip">
                  <span class="c-fresh">Fresh</span>
                </span>
              </div>
            </div>
            <figure class="mail">
              <p class="mail-from">
                <Mark />
                <span>Lastcall</span>
                <span>now</span>
              </p>
              <p class="mail-subject">Stale: sold out</p>
              <p>Your 12:30 post links to a cap that sold out. Nothing changed in Buffer.</p>
              <span class="mail-button">Hold this post</span>
            </figure>
            <div class="shop">
              <p class="shop-name">Tidewater Tees</p>
              <p class="shop-title">Tidewater Cap</p>
              <p class="shop-state">
                <span class="s-in">$25.00 · In stock</span>
                <span class="s-out">$25.00 · Sold out</span>
              </p>
              <div class="shop-btn">
                <span class="b-sell">Mark sold out</span>
                <span class="b-restock">Mark in stock</span>
              </div>
              <span class="stamp">Sold out</span>
            </div>
            <div class="cursor">
              <svg viewBox="0 0 24 24">
                <path d="M4 2.5v17.2l4.6-4.3 2.9 6.6 2.9-1.3-2.8-6.4h6.3z" fill="#1f1a14" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" />
              </svg>
            </div>
          </div>
        </div>
      </section>
    </Layout>
  );
}

/** A page with one thing to say: the mark, what happened, and the way on. */
function Message({ heading, children, mood }: { heading: string; children?: Child; mood?: 'lost' }) {
  return (
    <Layout title={`${heading} · Lastcall`}>
      <div class={`message${mood ? ` message-${mood}` : ''}`}>
        <Mark />
        <h1>{heading}</h1>
        {children}
      </div>
    </Layout>
  );
}

export function SignInAgainPage() {
  return (
    <Message heading="Sign in again">
      <p>Your Buffer session expired. Your settings and held posts are kept.</p>
      <p>
        <a class="button primary" href="/auth/login">
          Sign in again
        </a>
      </p>
    </Message>
  );
}

export function BufferUnavailablePage() {
  return (
    <Message heading="Buffer isn’t answering">
      <p>Couldn’t reach Buffer. Try again in a minute.</p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

export function NotFoundPage() {
  return (
    <Message heading="Nothing here" mood="lost">
      <p>This page doesn’t exist, or it isn’t yours to see.</p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

export function ServerErrorPage() {
  return (
    <Message heading="Something went wrong">
      <p>Lastcall hit an error it didn’t expect. Lastcall never publishes, but check the timeline to see what happened before you try again.</p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

/** Whole minutes, at least 1, for a Retry-After wait in seconds. */
export const waitMinutes = (seconds: number): number => Math.max(1, Math.ceil(seconds / 60));

/** Buffer answered 429 to an action: the wait, and the way back (P4-05). */
export function RateLimitedPage({ retryAfterSec }: { retryAfterSec: number }) {
  const minutes = waitMinutes(retryAfterSec);
  return (
    <Message heading="Buffer is busy">
      <p>
        Buffer is busy. Try again in about {minutes} {minutes === 1 ? 'minute' : 'minutes'}. The timeline shows what Lastcall has done so far.
      </p>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Message>
  );
}

/** `2026-10-30 12:00 UTC`. */
export function utcTime(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

type LogEntry = { time: string; message: string; repeats: number };

/** Activity by UTC day, newest first. Runs of the same message read as one line with a count: nothing is dropped. */
export function activityDays(rows: ActivityRow[]): { day: string; entries: LogEntry[] }[] {
  const days = new Map<string, LogEntry[]>();
  for (const row of rows) {
    const stamp = utcTime(new Date(row.at));
    const day = stamp.slice(0, 10);
    const entries = days.get(day) ?? [];
    const last = entries.at(-1);
    if (last?.message === row.message) last.repeats += 1;
    else entries.push({ time: stamp.slice(11, 16), message: row.message, repeats: 1 });
    days.set(day, entries);
  }
  return [...days].map(([day, entries]) => ({ day, entries }));
}

export function ActivityPage({ rows }: { rows: ActivityRow[] }) {
  return (
    <Layout title="Activity · Lastcall" nav="activity">
      <h1>Activity</h1>
      {rows.length === 0 ? (
        <p>Nothing yet. What Lastcall does for you shows here, and stays for 30 days.</p>
      ) : (
        <>
          <p class="quiet">Times are UTC.</p>
          {activityDays(rows).map(({ day, entries }) => (
            <section class="day wide">
              <h2>{day}</h2>
              <ul class="log">
                {entries.map((entry) => (
                  <li>
                    <span class="time">{entry.time}</span>
                    <span class="entry">
                      {curly(entry.message)}
                      {entry.repeats > 1 && <span class="repeats">×{entry.repeats}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </Layout>
  );
}

export function PrivacyPage() {
  return (
    <Layout title="Lastcall privacy">
      <h1>Privacy</h1>
      <h2>What Lastcall stores</h2>
      <ul>
        <li>Your Buffer account ID and email.</li>
        <li>Your Buffer access and refresh tokens, encrypted.</li>
        <li>A log of the requests Lastcall makes to Buffer for you: time, purpose and status.</li>
        <li>
          For each upcoming post: its first 80 characters, a text fingerprint (a hash, not the text) and its links. The
          full text is never stored.
        </li>
        <li>The addresses of the images and videos on those posts.</li>
        <li>The results of checking those links and addresses.</li>
        <li>An activity log of what Lastcall did for you, kept for 30 days.</li>
      </ul>
      <h2>Why</h2>
      <p>To show your queue, check the links in your scheduled posts, and hold or restore posts when you ask.</p>
      <h2>What Lastcall doesn’t do</h2>
      <p>Nothing is sold. No trackers, no analytics.</p>
      <h2>Deleting your data</h2>
      <p>
        “Disconnect and delete my data” on the timeline deletes everything above. It offers to restore your held posts
        first. Lastcall keeps only a count of the requests it made to Buffer, without your account, because Buffer’s rate
        limit is shared by every Lastcall user.
      </p>
    </Layout>
  );
}

export function AboutCheckerPage() {
  return (
    <Layout title="About the Lastcall checker">
      <h1>About the checker</h1>
      <p>
        Lastcall checks the public pages linked from your scheduled posts, so it can tell you when what a post points at
        stops being true. Its requests identify themselves as “Lastcall” with a link to this page.
      </p>
      <ul>
        <li>At most one request per site every 5 seconds.</li>
        <li>It never logs in or gets past access controls.</li>
        <li>It respects Retry-After.</li>
      </ul>
      <p>To reach the operator, use the address on the Lastcall listing for this app.</p>
    </Layout>
  );
}
