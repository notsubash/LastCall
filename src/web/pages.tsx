import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { ActivityRow } from '../db/activity';

// No fixed widths: rows wrap and long text breaks, so nothing overflows at 360 px. Buttons are at least 44 px tall.
const STYLE = `body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem;
  color: #222; background: #fff; overflow-wrap: anywhere; }
footer { margin-top: 3rem; font-size: 0.875rem; color: #555; }
nav, .summary, .row-head { display: flex; flex-wrap: wrap; gap: 0.25rem 1rem; }
ul.posts { list-style: none; padding: 0; }
ul.posts > li { border-top: 1px solid #ddd; padding: 0.75rem 0; }
.excerpt, .hosts { margin: 0.25rem 0; }
.hosts { color: #555; font-size: 0.875rem; }
.badge { font-weight: 600; }
.badge-stale { color: #9a3412; }
.badge-held { color: #1e40af; }
.notice { padding: 0.5rem 0.75rem; background: #eff6ff; border-left: 4px solid #1e40af; }
form { margin: 0.5rem 0 0; }
button { min-height: 44px; padding: 0.5rem 1rem; font: inherit; }
a:focus-visible, button:focus-visible { outline: 3px solid #1e40af; outline-offset: 2px; }`;

/** Every page: a doctype, `lang`, one `<h1>`, and no script. */
export function Layout({ title, children }: { title: string; children?: Child }) {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>{title}</title>
          <style>{STYLE}</style>
        </head>
        <body>
          <h1>Lastcall</h1>
          {children}
          <footer>
            <a href="/privacy">Privacy</a> · <a href="/about-checker">About the checker</a> · Built on the Buffer API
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
  action: string;
  fields: Record<string, string>;
  csrf: string;
  button: string;
}) {
  return (
    <Layout title="Confirm · Lastcall">
      <h2>{props.question}</h2>
      <p>
        {props.channelName}: {props.excerpt}
      </p>
      <form method="post" action={props.action}>
        <input type="hidden" name="csrf" value={props.csrf} />
        {Object.entries(props.fields).map(([name, value]) => (
          <input type="hidden" name={name} value={value} />
        ))}
        <button type="submit">{props.button}</button>
      </form>
      <p>
        <a href="/">Back to the timeline</a>
      </p>
    </Layout>
  );
}

export function SignedOutPage() {
  return (
    <Layout title="Lastcall">
      <p>Everything in your queue is still true when it publishes.</p>
      <p>
        <a href="/auth/login">Sign in with Buffer</a>
      </p>
    </Layout>
  );
}

export function SignInAgainPage() {
  return (
    <Layout title="Lastcall">
      <p>
        Your Buffer session expired. <a href="/auth/login">Sign in again</a>
      </p>
    </Layout>
  );
}

export function BufferUnavailablePage() {
  return (
    <Layout title="Lastcall">
      <p>Couldn't reach Buffer, try again in a minute.</p>
    </Layout>
  );
}

/** `2026-10-30 12:00 UTC`. */
export function utcTime(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export function ActivityPage({ rows }: { rows: ActivityRow[] }) {
  return (
    <Layout title="Activity · Lastcall">
      <nav>
        <a href="/">Timeline</a>
      </nav>
      <h2>Activity</h2>
      {rows.length === 0 ? (
        <p>Nothing yet.</p>
      ) : (
        <ul>
          {rows.map((row) => (
            <li>
              {utcTime(new Date(row.at))}: {row.message}
            </li>
          ))}
        </ul>
      )}
    </Layout>
  );
}

export function PrivacyPage() {
  return (
    <Layout title="Lastcall privacy">
      <h2>Privacy</h2>
      <h3>What Lastcall stores</h3>
      <ul>
        <li>Your Buffer account ID and email.</li>
        <li>Your Buffer access and refresh tokens, encrypted.</li>
        <li>A log of the requests Lastcall makes to Buffer for you: time, purpose and status.</li>
        <li>
          For each upcoming post: its first 80 characters, a text fingerprint (a hash, not the text) and its links. The
          full text is never stored.
        </li>
        <li>The results of checking those links.</li>
        <li>An activity log of what Lastcall did for you, kept for 30 days.</li>
      </ul>
      <h3>Why</h3>
      <p>To show your queue, check the links in your scheduled posts, and hold or restore posts when you ask.</p>
      <h3>What Lastcall doesn't do</h3>
      <p>Nothing is sold. No trackers, no analytics.</p>
      <h3>Deleting your data</h3>
      <p>
        For now, deletion is on request: contact the operator through the address on the Lastcall listing. An in-app
        "Disconnect and delete my data" button comes later.
      </p>
    </Layout>
  );
}

export function AboutCheckerPage() {
  return (
    <Layout title="About the Lastcall checker">
      <h2>About the checker</h2>
      <p>
        Lastcall checks the public pages linked from your scheduled posts, so it can tell you when what a post points at
        stops being true. Its requests identify themselves as "Lastcall" with a link to this page.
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
