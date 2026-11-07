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
      <rect x="20" y="22" width="24" height="24" rx="6" fill="#15181a" />
      <rect x="20" y="50" width="24" height="24" rx="6" fill="#15181a" />
      <rect x="48" y="50" width="24" height="24" rx="6" fill="#15181a" />
      <rect x="49.5" y="23.5" width="21" height="21" rx="5" fill="none" stroke="#6d7378" stroke-width="3" stroke-dasharray="5 4" />
      <rect x="56" y="10" width="24" height="24" rx="6" fill="#b3261b" transform="rotate(12 68 22)" />
    </svg>
  );
}

const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect x="20" y="22" width="24" height="24" rx="6" fill="#15181a"/><rect x="20" y="50" width="24" height="24" rx="6" fill="#15181a"/><rect x="48" y="50" width="24" height="24" rx="6" fill="#15181a"/><rect x="56" y="10" width="24" height="24" rx="6" fill="#b3261b" transform="rotate(12 68 22)"/></svg>',
)}`;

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

/** The proof as it looks in use. Every line is an example, and the page says so. */
const SHOP = 'lastcall-shop.subash-pandey.com';
const EXAMPLE: { time: string; state: string; verdict: string; text: string; link: string; channel: string }[] = [
  { time: '09:00', state: 'post-fresh', verdict: 'Fresh', text: 'New this week: the Harbour Tee, in every size. ', link: `${SHOP}/products/harbour-tee`, channel: 'tidewatertees.bsky.social on Bluesky' },
  { time: '12:30', state: 'post-stale', verdict: 'Stale: sold out', text: 'Last few Tidewater Caps. Get yours before the weekend. ', link: `${SHOP}/products/tidewater-cap`, channel: 'tidewatertees.bsky.social on Bluesky' },
  { time: '17:45', state: 'post-held', verdict: 'Held: job closed', text: "We're hiring a barista. Come and work by the water. ", link: `${SHOP}/jobs/barista`, channel: 'tidewater@mastodon.social on Mastodon' },
];

export function SignedOutPage() {
  return (
    <Layout title="Lastcall">
      <h1 class="promise">Everything in your queue is still true when it publishes.</h1>
      <div class="pitch">
        <p>
          Lastcall watches the links in your scheduled Buffer posts. When what a post points at stops being true, it tells you or holds the post, then puts it back
          at its original time when the link is fresh again.
        </p>
        <p>
          <a class="button primary" href="/auth/login">
            Sign in with Buffer
          </a>
        </p>
      </div>
      <section class="example wide ruled" aria-label="Example">
        <h2>An example queue</h2>
        <ul class="posts">
          {EXAMPLE.map((e) => (
            <li class={`post ${e.state}`}>
              <p class="time">{e.time}</p>
              <div class="copy">
                <p class="excerpt">
                  {e.text}
                  <span class={e.state === 'post-fresh' ? '' : 'mark'}>{e.link}</span>
                  {e.state === 'post-stale' && <span class="leader" aria-hidden="true" />}
                </p>
                <p class="byline">{e.channel}</p>
              </div>
              <div class="note">
                <p class="verdict">{e.verdict}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </Layout>
  );
}

/** A page with one thing to say: the mark, what happened, and the way on. */
function Message({ heading, children }: { heading: string; children?: Child }) {
  return (
    <Layout title={`${heading} · Lastcall`}>
      <div class="message">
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
    <Message heading="Nothing here">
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
