import { raw } from 'hono/html';
import { DEMO_CSS_URL, DEMO_JS_URL, DEMO_KIT_CSS_URL, DEMO_POSTER } from './demo';
import { Icon, type IconName } from './icons';
import { PLATFORM_LOGOS } from './platformLogos';
import { Layout, Notice } from './pages';
import { ProofLine } from './proof';

// The signed-out page: the promise, the demo of the whole story (built from src/demo-stage), how it works in three
// steps, the vows and the real proof.

/** What the demo shows, for screen readers and anyone without motion. Kept in step with src/demo-stage/Story.tsx. */
const DEMO_STORY =
  'A demo of Lastcall. Lastcall reads the links in four scheduled posts: a shop, a Greenhouse job, a YouTube video and an Eventbrite event. The Lastcall Tee sells out in the demo shop, and the post that links to it turns Stale: sold out. The post is held: in your Buffer queue it moves to Drafts with a held: sold out tag. Then the Greenhouse job closes, and Lastcall holds that post automatically, by your rule. The tee comes back in stock, and Lastcall moves its post back to your queue at 14:30.';

/** The demo's stylesheet, poster and script, for the signed-out page and the Try page's practice run. */
export function DemoAssets() {
  return (
    <>
      <link rel="stylesheet" href={DEMO_KIT_CSS_URL} />
      <link rel="stylesheet" href={DEMO_CSS_URL} />
    </>
  );
}
export function DemoScript() {
  return <script src={DEMO_JS_URL} defer />;
}

export function Demo() {
  return (
    <figure class="demo">
      <DemoAssets />
      <div class="demo-frame" role="img" aria-label={DEMO_STORY}>
        {raw(DEMO_POSTER)}
        <div id="stage" class="demo-live" />
      </div>
      <figcaption class="demo-foot">
        <span>A demo on the app’s real screens.</span>
        <button type="button" id="demo-pause" class="small ghost" aria-pressed="false" hidden>
          <Icon name="pause" />
          <span class="demo-pause-label">Pause demo</span>
        </button>
      </figcaption>
      <DemoScript />
    </figure>
  );
}

/** Watch: a pair of eyes reading a departures board of posts, row by row. The pupils are clipped to the eyes. */
function WatchArt() {
  const eye = (cx: number) => `M${cx - 13} 56 Q${cx} 38 ${cx + 13} 56 Q${cx} 74 ${cx - 13} 56 Z`;
  return (
    <svg class="how-art" viewBox="0 0 200 120" aria-hidden="true">
      <defs>
        {[150, 180].map((cx) => (
          <clipPath id={`ha-socket-${cx}`}>
            <path d={eye(cx)} />
          </clipPath>
        ))}
      </defs>
      <rect class="ha-line ha-fill" x="10" y="20" width="118" height="84" rx="10" />
      {[42, 62, 82].map((y, row) => (
        <g>
          {[22, 36, 50].map((x, i) => (
            <g class="ha-flap" style={`--i: ${row * 3 + i}`}>
              <rect class="ha-tile" x={x} y={y - 7} width="11" height="14" rx="2" />
              <path class="ha-hinge" d={`M${x} ${y}h11`} />
            </g>
          ))}
          <path class="ha-line" d={`M72 ${y}h${[44, 34, 40][row]}`} />
        </g>
      ))}
      {[150, 180].map((cx) => (
        <g class="ha-eye">
          <path class="ha-line ha-fill" d={eye(cx)} />
          <g clip-path={`url(#ha-socket-${cx})`}>
            <g class="ha-look">
              <circle class="ha-iris" cx={cx} cy="56" r="5.5" />
              <circle class="ha-pupil" cx={cx} cy="56" r="2.75" />
            </g>
          </g>
        </g>
      ))}
    </svg>
  );
}

/** Notice: a post like a boarding pass, stopped at the gate: its flap turns to Stale. */
function NoticeArt() {
  return (
    <svg class="how-art" viewBox="0 0 200 120" aria-hidden="true">
      <path class="ha-line ha-fill" d="M22 22H124A6 6 0 0 0 136 22H178A8 8 0 0 1 186 30V90A8 8 0 0 1 178 98H136A6 6 0 0 0 124 98H22A8 8 0 0 1 14 90V30A8 8 0 0 1 22 22Z" />
      <path class="ha-perf" d="M130 33V89" />
      <path class="ha-line" d="M30 44h68M30 58h50M30 80h36" />
      <g class="ha-turn">
        <g class="ha-face-fresh">
          <rect class="ha-fresh" x="144" y="38" width="30" height="44" rx="4" />
          <path class="ha-fresh-hinge" d="M144 60h30" />
          <path class="ha-tick" d="M152.5 49.5l4.5 4.5l8.5-9" />
        </g>
        <g class="ha-face-stale">
          <rect class="ha-stale" x="144" y="38" width="30" height="44" rx="4" />
          <path class="ha-stale-hinge" d="M144 60h30" />
          <path class="ha-mark" d="M159 45v8M159 66v1" />
        </g>
      </g>
    </svg>
  );
}

/** Hold and restore: the post leaves its slot in the queue for the drafts tray, a dashed gap holding its place, and
 * comes back. */
function HoldArt() {
  return (
    <svg class="how-art" viewBox="0 0 200 120" aria-hidden="true">
      {[26, 58, 122].map((x) => (
        <rect class="ha-line ha-fill" x={x} y="80" width="24" height="24" rx="6" />
      ))}
      <rect class="ha-gap" x="91" y="81" width="22" height="22" rx="5" />
      <path class="ha-line" d="M140 22V46A6 6 0 0 0 146 52H178A6 6 0 0 0 184 46V22" />
      <path class="ha-out" d="M102 74C102 46 114 37 132 37" />
      <path class="ha-out" d="M127 32L133 37L127 42" />
      <path class="ha-back" d="M162 60C162 82 150 92 120 92" />
      <path class="ha-back" d="M125 87L119 92L125 97" />
      <g class="ha-post">
        <rect x="150" y="24" width="24" height="24" rx="6" />
      </g>
    </svg>
  );
}

const STEPS: { title: string; body: string; art: () => unknown }[] = [
  { title: 'Watch', body: 'Lastcall reads every link in your scheduled posts.', art: WatchArt },
  { title: 'Notice', body: 'When a link stops being true, the post turns Stale, and you hear about it by email, Discord or Slack.', art: NoticeArt },
  { title: 'Hold and restore', body: 'By hand or automatically, the post waits in Buffer drafts, then returns at its time.', art: HoldArt },
];

/** What Lastcall reads, and what turns a post Stale. Only what the checkers really do (docs/research/link-coverage). */
/** One tile per row, every row the same: a kind-of-thing icon in its own colour; the names say which platforms. */
const READS: { icon: IconName; color: string; name: string; how: string; stale: string[] }[] = [
  { icon: 'shopping-bag', color: '#7ab55c', name: 'Shopify and WooCommerce shops', how: 'The store’s own product feed', stale: ['Sold out', 'Gone'] },
  { icon: 'briefcase', color: '#4f6bff', name: 'Greenhouse, Lever, Ashby, SmartRecruiters and Recruitee jobs', how: 'The job board’s own feed', stale: ['Job closed'] },
  { icon: 'video-camera', color: '#ff3b3b', name: 'YouTube videos', how: 'YouTube’s public embed check', stale: ['Video removed'] },
  { icon: 'ticket', color: '#f05537', name: 'Eventbrite, Luma, Meetup and other event pages', how: 'Event data on the page (schema.org)', stale: ['Cancelled', 'Sold out'] },
  { icon: 'file-text', color: '#9b6bff', name: 'Any page with product or job data', how: 'Structured data on the page', stale: ['Sold out', 'Closed'] },
  { icon: 'monitor', color: '#14b8d4', name: 'Every other web page', how: 'Whether the page still answers', stale: ['Page gone', 'Moved'] },
];

/** Each mark at the same visual area, so a wordmark (Zoom) and a square mark (Shopify) weigh the same; capped in height. */
function logoHeight(box: string): number {
  const [, , w, h] = box.split(' ').map(Number) as [number, number, number, number];
  return Math.min(28, Math.round(Math.sqrt(26 * 26 * (h / w))));
}

/**
 * The platforms by name, as a quiet logo cloud: each mark in the text colour, its own colour on hover, at one visual
 * weight. Platforms with no mark are named in one line under it, never drawn.
 */
function Platforms() {
  return (
    <div class="platforms">
      <ul class="logo-cloud" aria-label="Platforms Lastcall reads by name">
        {PLATFORM_LOGOS.map((l) => (
          <li style={`--brand: ${l.color === 'currentColor' ? 'var(--fg)' : l.color}`} data-tip={l.name}>
            <svg viewBox={l.box} style={`height: ${logoHeight(l.box)}px`} role="img" aria-label={l.name} focusable="false">
              <path fill="currentColor" d={l.path} />
            </svg>
          </li>
        ))}
      </ul>
      <p class="platforms-note">Also the Lever, Ashby, SmartRecruiters and Recruitee job boards, Luma, Dice and Tito events, and any page that describes its own product, event or job.</p>
      <ProofLine />
    </div>
  );
}

function Reads() {
  return (
    <section class="reads" aria-labelledby="reads-title">
      <div class="reads-head">
        <h2 id="reads-title">What Lastcall can read</h2>
        <p>Each link is read from the strongest source its site offers. The verdict follows fixed rules, never a guess.</p>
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
              <span class="sr">Turns Stale when: </span>
              {r.stale.map((w) => (
                <span class="flap-chip">{w}</span>
              ))}
            </span>
          </li>
        ))}
        <li class="reads-cant" style={`--i: ${READS.length}`}>
          <span class="reads-tile" aria-hidden="true">
            <Icon name="question" />
          </span>
          <span class="reads-name">
            <strong>Instagram, Etsy and sites that block checks</strong>
            <span>Can’t check, so Lastcall leaves those posts alone and says so</span>
          </span>
          <span class="reads-stale">
            <span class="flap-chip is-quiet">Never acts</span>
          </span>
        </li>
      </ul>
      <Platforms />
    </section>
  );
}

const VOWS: [IconName, string, string][] = [
  ['paper-plane-tilt', 'Never publishes', 'Buffer publishes. Lastcall only holds posts back.'],
  ['file-text', 'Never changes your words on its own', 'A hold changes a post’s state, time and tag. A link changes only when you swap it.'],
  ['question', 'Never acts on a guess', 'If Lastcall can’t read a page, it leaves the post alone.'],
];

/** The landing. `signedOut`: you just signed out, so it says so, and that nothing was lost. */
export function SignedOutPage({ signedOut }: { signedOut?: boolean } = {}) {
  return (
    <Layout title="Lastcall">
      {signedOut && (
        <Notice tone="done" extra="signed-out" title="You’re signed out." dismiss="/">
          Your settings and held posts are kept. Sign in again any time.
        </Notice>
      )}
      <section class="hero" aria-labelledby="promise">
        <h1 class="promise" id="promise">
          Everything in your queue is <em class="true">still true</em> when it publishes.
        </h1>
        <div class="hero-row">
          <p class="pitch">Lastcall checks the links in your scheduled Buffer posts. When one stops being true, it tells you or holds the post until it is.</p>
          <div class="cta">
            <a class="button primary big" href="/auth/login">
              <Icon name="sign-in" />
              Sign in with Buffer
            </a>
            <a class="button ghost big" href="#how">
              See how it works
            </a>
          </div>
        </div>
      </section>
      <Demo />
      <section class="how" id="how" aria-labelledby="how-title">
        <h2 id="how-title">How it works</h2>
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
      </section>
      <Reads />
      <section class="vows" aria-labelledby="vows-title">
        <h2 id="vows-title">What Lastcall never does</h2>
        <ul class="vow-list">
          {VOWS.map(([icon, title, body]) => (
            <li>
              <Icon name={icon} />
              <h3>{title}</h3>
              <p>{body}</p>
            </li>
          ))}
        </ul>
        <p class="proof">
          <Icon name="seal-check" />
          <span>
            Last accuracy run: <strong>147 real links, no false Stale verdicts.</strong> <a href="/about-checker">Read how the checker decides</a>
          </span>
        </p>
      </section>
      <section class="closer" aria-labelledby="closer-title">
        <div>
          <h2 id="closer-title">Try it on a sample post</h2>
          <p>After you sign in, break a demo item and watch Lastcall hold the post.</p>
        </div>
        <a class="button primary big" href="/auth/login">
          <Icon name="sign-in" />
          Sign in with Buffer
        </a>
      </section>
    </Layout>
  );
}
