import type { Child } from 'hono/jsx';

export type Channel = { id: string; name: string; service: string; isDisconnected: boolean };
export type Organization = { id: string; name: string; channels: Channel[] };

const STYLE = `body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; color: #222; background: #fff; }
footer { margin-top: 3rem; font-size: 0.875rem; color: #666; }`;

export function Layout({ title, children }: { title: string; children?: Child }) {
  return (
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

function ChannelItem({ channel }: { channel: Channel }) {
  return (
    <li>
      {channel.name} · {channel.service}
      {channel.isDisconnected ? ' (disconnected)' : ''}
    </li>
  );
}

export function AccountPage({ email, organizations }: { email: string; organizations: Organization[] }) {
  return (
    <Layout title="Lastcall">
      <p>Signed in as {email}</p>
      {organizations.length === 0 ? (
        <p>No organizations</p>
      ) : (
        organizations.map((org) => (
          <section>
            <h2>{org.name}</h2>
            {org.channels.length === 0 ? (
              <p>No channels</p>
            ) : (
              <ul>
                {org.channels.map((channel) => (
                  <ChannelItem channel={channel} />
                ))}
              </ul>
            )}
          </section>
        ))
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
      </ul>
      <h3>Why</h3>
      <p>To show your channels and, later, to check and hold your scheduled posts.</p>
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
