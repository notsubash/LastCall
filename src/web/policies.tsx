import type { Child } from 'hono/jsx';
import { Icon, type IconName } from './icons';
import { CONTACT_EMAIL, Layout, type Shell, UPDATED } from './pages';

// The policies that apply to Lastcall (Terms, Cookies, AI transparency; Privacy lives in pages.tsx) and the About page.
// Plain language, and only what is true of the running app: the cookies are the ones app.tsx sets, the processors the
// ones it calls. Policies for obligations Lastcall doesn't have (DSA, CCPA, EU-US DPF, modern slavery) are left out.

function Policy({ title, icon, children, shell }: { title: string; icon: IconName; children: Child; shell?: Shell | undefined }) {
  return (
    <Layout title={`${title} · Lastcall`} {...shell}>
      <div class="prose policy">
        <p class="eyebrow">
          <Icon name={icon} />
          {title}
        </p>
        {children}
        <p class="policy-updated">Last updated {UPDATED}.</p>
      </div>
    </Layout>
  );
}

export function TermsPage({ shell }: { shell?: Shell }) {
  return (
    <Policy shell={shell} title="Terms" icon="file-text">
      <h1>Terms of use</h1>
      <p>These terms cover your use of Lastcall at lastcall.subash-pandey.com. By signing in, you agree to them.</p>
      <h2>What Lastcall does</h2>
      <p>
        Lastcall checks the links in the posts you have scheduled in Buffer. When a link stops being true, it tells you by email, or in Discord or Slack if you connect them, and
        if you ask it to, it moves the post to your Buffer drafts and puts it back at its time once the link is true again, or at the next free slot if that time has passed. If it can’t, it tells you. It does this through your Buffer account, with the access you grant when you sign in.
      </p>
      <h2>Your part</h2>
      <ul>
        <li>Connect only Buffer accounts you are allowed to manage.</li>
        <li>You stay responsible for what your posts say and when they publish. Lastcall is a safety net, not a guarantee.</li>
        <li>Don’t use Lastcall to send requests to sites in ways their owners have forbidden, or to get around any limit it sets.</li>
      </ul>
      <h2>No guarantees</h2>
      <p>
        Lastcall is free and provided as it is. Its checks follow fixed rules and can still be wrong or late: a site may block checks, change how it shows stock, or answer slowly.
        Lastcall may be unavailable at times, and Buffer’s limits may delay a hold or a restore. As far as the law allows, Lastcall and its builder aren’t liable for a post that
        published, didn’t publish, or published late.
      </p>
      <h2>Ending</h2>
      <p>
        You can stop at any time: <b>Delete my data</b>, in Settings, offers to restore your held posts, then removes everything Lastcall keeps about you. Lastcall may change or
        end the service.
      </p>
      <h2>Not Buffer</h2>
      <p>Lastcall is built on the Buffer API. It isn’t made, endorsed or supported by Buffer.</p>
      <h2>Changes</h2>
      <p>If these terms change, the date below changes with them. Using Lastcall after a change means you accept it.</p>
      <h2>Contact</h2>
      <p>
        <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </p>
    </Policy>
  );
}

const COOKIES: [string, string, string][] = [
  ['lc_session', 'Keeps you signed in. Signed, so it can’t be forged, and unreadable to scripts.', '30 days'],
  ['lc_oauth', 'Ties your sign-in with Buffer to this browser. Encrypted.', '10 minutes'],
  ['lc_theme', 'Remembers that you picked the light theme.', '1 year'],
  ['lc_rail', 'Remembers that you folded the sidebar.', '1 year'],
  ['lc_view', 'Remembers that you picked the calendar view.', '1 year'],
];

export function CookiesPage({ shell }: { shell?: Shell }) {
  return (
    <Policy shell={shell} title="Cookies" icon="lock-simple">
      <h1>Cookies</h1>
      <p>
        Lastcall sets only the cookies below: one keeps you signed in, one secures the sign-in, and three remember a choice you made. None tracks you, none is shared, and there are
        no analytics or advertising cookies. That’s why there are no cookie settings: there’s nothing to opt out of.
      </p>
      <table>
        <thead>
          <tr>
            <th>Cookie</th>
            <th>What it’s for</th>
            <th>Kept for</th>
          </tr>
        </thead>
        <tbody>
          {COOKIES.map(([name, why, kept]) => (
            <tr>
              <td>
                <code>{name}</code>
              </td>
              <td>{why}</td>
              {/* "10 minutes" stays on one line */}
              <td>{kept.replace(' ', '\u00a0')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        The app also keeps one short note in your browser’s session storage, <code>lc-place</code>, so that switching between List and Calendar keeps your place on the page. It
        is gone when you close the tab.
      </p>
      <p>The demo shop, at its own address, sets no cookies.</p>
    </Policy>
  );
}

export function AiPage({ shell }: { shell?: Shell }) {
  return (
    <Policy shell={shell} title="AI transparency" icon="robot">
      <h1>AI transparency</h1>
      <p class="docs-lede">No AI decides anything in Lastcall.</p>
      <h2>Verdicts and actions</h2>
      <p>
        Whether a link is Fresh, Stale or Can’t check is decided by fixed rules, applied in a fixed order, to what the site itself says. There is no machine learning, no language
        model and no score. The same evidence always gives the same verdict, and every verdict shows the evidence behind it. <a href="/docs/verdicts">How Lastcall decides</a> lists
        the rules.
      </p>
      <h2>Your posts</h2>
      <p>
        Lastcall never writes or rewrites your posts. It never sends your posts, links or data to an AI service, and none of it is used to train a model, by Lastcall or anyone it
        works with.
      </p>
      <h2>How Lastcall was built</h2>
      <p>
        Lastcall’s code was written with the help of AI coding tools. Every change is reviewed by its builder and covered by automated tests, including the rules above and the
        promises in <a href="/docs/safety">Safety and limits</a>.
      </p>
    </Policy>
  );
}

export function AboutPage({ shell }: { shell?: Shell }) {
  return (
    <Policy shell={shell} title="About" icon="info">
      <h1>About Lastcall</h1>
      <p class="docs-lede">Everything in your queue is still true when it publishes.</p>
      <h2>Why it exists</h2>
      <p>
        A post scheduled on Monday for Friday can be wrong by the time it goes out: the product sold out, the job filled, the event was cancelled, the page moved. Nobody rereads
        their whole queue every morning, so the post publishes anyway, and the first people to notice are the ones who click.
      </p>
      <p>
        Lastcall rereads it for you. It checks every link in your scheduled Buffer posts, tells you the moment one stops being true, and if you want, holds the post in your
        drafts until the link is true again, then puts it back at its time, or at the next free slot if that time has passed.
      </p>
      <h2>What it holds itself to</h2>
      <ul>
        <li>It never publishes. Buffer publishes; Lastcall only holds back.</li>
        <li>It never acts on a guess. A page it can’t read is left alone.</li>
        <li>It never changes your words on its own.</li>
        <li>It reads other sites politely, and names itself when it does.</li>
      </ul>
      <h2>Who makes it</h2>
      <p>
        Lastcall is built by Subash Pandey, for Buffer’s Commit contest, on the Buffer API. It isn’t made or endorsed by Buffer. It runs on one small server, keeps as little about
        you as it can (see <a href="/privacy">Privacy</a>), and costs nothing to use.
      </p>
      <p>
        New here? Start with <a href="/docs/getting-started">Getting started</a>, or <a href="/auth/login">sign in with Buffer</a>.
      </p>
    </Policy>
  );
}
