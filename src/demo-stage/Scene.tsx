import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { siGreenhouse, siMastodon, siThreads, siYoutube } from 'simple-icons';
import { Button } from './kit/controls/Button';
import type { Layout } from './kit/looks';
import { Roll } from './kit/motion/Roll';
import { Swap } from './kit/motion/Swap';
import { Bar, Window } from './kit/window';
import { ICONS, type IconName } from './icons';
import { DISCORD_MARK } from '../web/chatLogos';
import './scene.css';

// One scene, two uses: the signed-out page's demo plays it with a cursor (Story.tsx), and the Try page's practice run
// lets the visitor press its buttons (Practice.tsx). Three places, each labelled: Lastcall (its Timeline row, words from
// src/web/timeline.tsx), the demo shop (src/demo/shop.tsx) and, simplified, the user's Buffer queue, where a hold
// really moves the post to Drafts with a held: tag and a restore puts it back at its time.

/** fresh → (the tee sells out) stale → (Hold) held → (back in stock) restored → fresh. */
export type Status = 'fresh' | 'stale' | 'held' | 'restored';
/**
 * The tee's story, plus the other posts on the board: `scanned` of them have their first check (0 to 3), and the
 * Greenhouse job can close (`jobClosed`) and be held by the user's rule without a click (`jobHeld`).
 */
export type SceneState = {
  soldOut: boolean;
  status: Status;
  scanned: number;
  jobClosed: boolean;
  jobHeld: boolean;
  /** The practice run's button to press next: the guide cursor rests on it, and it wears a ring. */
  next?: 'toggle' | 'hold' | undefined;
  /** What the last step changed, place by place (see Notes). */
  notes: Notes;
  /** The team alert in Discord, shown while the tee's post is Stale (ADR-0012). */
  alert: boolean;
  /**
   * The demo's shop feed: what just happened in the shop, done by its customers and staff, never by Lastcall. The
   * practice run shows its Demo control there instead, because there you play the shop.
   */
  shopFeed: Feed;
};
/** What the shop feed says: the stock as the board opens, a customer buying the last tee, the shop restocking. */
export type Feed = 'open' | 'sold' | 'restocked';
const FEED: Record<Feed, [IconName, string]> = {
  open: ['shopping-bag', 'Open for orders · 1 tee left'],
  sold: ['shopping-bag', 'Order #1042: a customer bought the last tee'],
  restocked: ['package', 'The shop restocked 12 tees'],
};

/** Every post checked and Fresh: the practice run's start, and where the demo returns. */
export const FRESH: SceneState = { soldOut: false, status: 'fresh', scanned: 3, jobClosed: false, jobHeld: false, notes: {}, alert: false, shopFeed: 'open' };
/** The demo's first frame: the other posts not yet read. */
export const START: SceneState = { ...FRESH, scanned: 0 };
/** The payoff, which reduced motion, thumbnails and screenshots show: the tee held by hand, the job held by a rule. */
export const HELD: SceneState = { ...FRESH, soldOut: true, status: 'held', jobClosed: true, jobHeld: true, shopFeed: 'sold' };

const WORDS = 'Lastcall Tees are back, one size only.';
const URL = 'lastcall-shop.subash-pandey.com/products/lastcall-tee';
/** The Timeline's headline for this moment, as the app words it. */
function headline(s: SceneState): string {
  if (s.scanned < 3) return 'Reading 4 links';
  if (s.status === 'stale' || (s.jobClosed && !s.jobHeld)) return '1 post needs you';
  const held = Number(s.status === 'held') + Number(s.jobHeld);
  if (held > 0) return `${held} ${held === 1 ? 'post' : 'posts'} held, and nothing needs you`;
  return 'All 4 checked posts are still true';
}

/** A brand mark from Simple Icons (CC0), in its own colour; black marks take the text colour. */
function Mark({ icon, color }: { icon: { path: string }; color?: string }) {
  return (
    <svg className="lc-service-logo" viewBox="0 0 24 24" aria-hidden="true" style={color ? { color } : undefined}>
      <path fill="currentColor" d={icon.path} />
    </svg>
  );
}

/** The other posts on the board: other channels, other platforms, each read from its own source. */
type Other = { key: string; time: string; until: string; words: string; host: string; source: ReactNode; channel: ReactNode; name: string; reads: string };
const OTHERS: Other[] = [
  {
    key: 'job',
    time: '16:00',
    until: 'in 4 hours',
    words: 'We’re hiring a barista for the late shift.',
    host: 'boards.greenhouse.io/lastcall',
    source: <Mark icon={siGreenhouse} color="#24A47F" />,
    channel: <Mark icon={siMastodon} color="#6364FF" />,
    name: 'lastcall.social',
    reads: 'Greenhouse: job open',
  },
  {
    key: 'video',
    time: '17:30',
    until: 'in 5 hours',
    words: 'New video: how we print every tee by hand.',
    host: 'youtube.com/watch?v=lastcall',
    source: <Mark icon={siYoutube} color="#FF0000" />,
    channel: <Mark icon={siThreads} />,
    name: 'lastcallshop',
    reads: 'YouTube: video is up',
  },
  {
    key: 'event',
    time: '19:00',
    until: 'in 7 hours',
    words: 'Lastcall Live on Friday. Tickets on the door too.',
    host: 'eventbrite.com/e/lastcall-live',
    source: <Glyph name="ticket" className="lc-source-glyph" />,
    channel: <Mark icon={siThreads} />,
    name: 'lastcallshop',
    reads: 'Eventbrite: on sale',
  },
];
const CHECKING: [string, IconName, string] = ['Checking', 'hourglass-medium', 'quiet'];
const CHIP: Record<Status, [string, IconName, string]> = {
  fresh: ['Fresh', 'check-circle', 'fresh'],
  stale: ['Stale: sold out', 'warning-circle', 'stale'],
  held: ['Held: sold out, was 7 Nov, 14:30', 'pause-circle', 'held'],
  restored: ['Fresh', 'check-circle', 'fresh'],
};
const STAKES: Partial<Record<Status, string>> = {
  stale: 'It publishes in 2 hours unless you hold it.',
  held: 'It won’t publish. Lastcall puts it back when the link is fresh.',
};
const RAIL: [IconName, string][] = [
  ['calendar-dots', 'Timeline'],
  ['flask', 'Try it'],
  ['chart-bar', 'Insights'],
  ['pulse', 'Activity'],
  ['gear-six', 'Settings'],
];

/**
 * What the last press changed, place by place. The post's row and the shop flash once (their chip and stamp already
 * say what changed); Buffer, where the effect is easiest to miss, also gets a line beside the list the post moved to.
 * Each value is that change's name, so a new change plays again.
 */
export type Notes = Partial<Record<'board' | 'shop' | 'buffer', string>>;
/** What the practice run hands the scene: what its real buttons do. Which one is next is the scene's own state. */
export type Press = { onHold?: () => void; onToggle?: () => void };

/** A press changed this place: its edge flashes pink once and fades (the "yellow fade"). */
function Flash({ on }: { on: string | undefined }) {
  return on ? <span key={on} className="lc-flash" aria-hidden="true" /> : null;
}

export function Glyph({ name, className }: { name: IconName; className?: string }) {
  return <span className={`lc-i${className ? ` ${className}` : ''}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}

/** The logo mark (docs/brand): a stack of squares, one lifted out in pink, leaving a dashed gap. */
export function Logo() {
  return (
    <svg className="lc-logo" viewBox="0 0 96 96" aria-hidden="true">
      <rect x="20" y="22" width="24" height="24" rx="6" fill="currentColor" />
      <rect x="20" y="50" width="24" height="24" rx="6" fill="currentColor" />
      <rect x="48" y="50" width="24" height="24" rx="6" fill="currentColor" />
      <rect className="lc-logo-gap" x="49.5" y="23.5" width="21" height="21" rx="5" fill="none" strokeWidth="3" strokeDasharray="5 4" />
      <g transform="rotate(12 68 22)">
        <rect className="lc-logo-lift" x="56" y="10" width="24" height="24" rx="6" />
      </g>
    </svg>
  );
}

/** The timeline's status chip. A change turns over like a flap on a departures board. */
function Chip({ status, face }: { status?: Status; face?: [string, IconName, string] }) {
  const [label, icon, tone] = face ?? CHIP[status ?? 'fresh'];
  return (
    <span className="lc-chip" data-tone={tone}>
      <Swap id={label} duration={560} className="lc-flap">
        <span className="lc-chip-in">
          <Glyph name={icon} />
          {label}
        </span>
      </Swap>
    </span>
  );
}

/**
 * A kit Button the cursor can press, or, in the practice run, a real <button> around it. The kit's look stays; the
 * real button carries the focus and the click. The next thing to press wears a still pink ring; the caption above
 * the stage says what and where.
 */
function Action({ target, onPress, next, children, ...look }: { target: string; onPress?: (() => void) | undefined; next?: boolean; children: ReactNode } & Parameters<typeof Button>[0]) {
  const face = (
    <Button {...look} data-target={target} {...(onPress && { role: 'presentation' })}>
      {children}
    </Button>
  );
  if (!onPress) return face;
  return (
    <span className="lc-target" data-next={next || undefined}>
      <button type="button" className="lc-press" onClick={onPress}>
        {face}
      </button>
    </span>
  );
}

function Rows({ s, layout, press }: { s: SceneState; layout: Layout; press: Press }) {
  const held = s.status === 'held';
  const stale = s.status === 'stale';
  const stakes = STAKES[s.status];
  return (
    <div className="lc-posts">
      <div className="lc-slot" data-held={held || undefined}>
        <Flash on={s.notes.board} />
        <div className="lc-post lc-story" data-status={s.status}>
          <span className="lc-time">
            <span className="lc-hhmm">14:30</span>
            <span className="lc-until">in 2 hours</span>
          </span>
          <span className="lc-copy">
            <span className="lc-excerpt">
              {WORDS} <span className="lc-url">{URL}</span>
            </span>
            <span className="lc-byline">
              <svg className="lc-service-logo" viewBox="0 0 24 24" aria-hidden="true">
                {/* The Bluesky mark (Simple Icons, CC0), as the app draws it (src/web/brands.tsx). */}
                <path fill="#1185FE" d="M5.202 2.857C7.954 4.922 10.913 9.11 12 11.358c1.087-2.247 4.046-6.436 6.798-8.501C20.783 1.366 24 .213 24 3.883c0 .732-.42 6.156-.667 7.037-.856 3.061-3.978 3.842-6.755 3.37 4.854.826 6.089 3.562 3.422 6.299-5.065 5.196-7.28-1.304-7.847-2.97-.104-.305-.152-.448-.153-.327 0-.121-.05.022-.153.327-.568 1.666-2.782 8.166-7.847 2.97-2.667-2.737-1.432-5.473 3.422-6.3-2.777.473-5.899-.308-6.755-3.369C.42 10.04 0 4.615 0 3.883c0-3.67 3.217-2.517 5.202-1.026" />
              </svg>
              lastcallshop.bsky.social on Bluesky
            </span>
          </span>
          <span className="lc-note">
            <Chip status={s.status} />
            <span className="lc-restored" data-show={s.status === 'restored' || undefined}>
              <span>
                <Glyph name="check-circle" />
                Restored
              </span>
            </span>
            <span className="lc-stakes" data-show={stakes ? true : undefined}>
              <span>
                <Swap id={s.status} duration={360}>
                  {stakes ?? STAKES.held!}
                </Swap>
              </span>
            </span>
            <span className="lc-acts">
              <span className="lc-act" data-show={stale || undefined}>
                <Action
                  target="hold"
                  variant="primary"
                  size="large"
                  icon={<Glyph name="pause-circle" />}
                  onPress={stale ? press.onHold : undefined}
                  next={s.next === 'hold'}
                >
                  Hold post
                </Action>
              </span>
              <span className="lc-act" data-show={held || undefined}>
                <Button variant="primary" size="large" icon={<Glyph name="arrow-counter-clockwise" />}>
                  Restore post
                </Button>
              </span>
            </span>
          </span>
        </div>
      </div>
      {layout === 'wide' ? OTHERS.map((o, i) => <OtherRow key={o.key} o={o} s={s} i={i} />) : <Also s={s} />}
    </div>
  );
}

/** What a post on the board reads as now: Checking until its first check, then Fresh; the job can close and be held. */
function otherFace(o: Other, s: SceneState, i: number): { face: [string, IconName, string]; reads: string; held: boolean } {
  if (s.scanned <= i) return { face: CHECKING, reads: 'Reading…', held: false };
  if (o.key === 'job' && s.jobHeld) return { face: ['Held automatically: job closed', 'robot', 'held'], reads: 'Greenhouse: job closed', held: true };
  if (o.key === 'job' && s.jobClosed) return { face: ['Stale: job closed', 'warning-circle', 'stale'], reads: 'Greenhouse: job closed', held: false };
  return { face: CHIP.fresh, reads: o.reads, held: false };
}

/** Another post on the board: its time, words and link (with the platform's mark), its chip and what was read. */
function OtherRow({ o, s, i }: { o: Other; s: SceneState; i: number }) {
  const { face, reads, held } = otherFace(o, s, i);
  return (
    <div className="lc-slot" data-held={held || undefined}>
      <div className="lc-post lc-other" data-tone={face[2]}>
        <span className="lc-time">
          <span className="lc-hhmm">{o.time}</span>
          <span className="lc-until">{o.until}</span>
        </span>
        <span className="lc-copy">
          <span className="lc-excerpt lc-line">{o.words}</span>
          <span className="lc-byline">
            {o.source}
            <span className="lc-host">{o.host}</span>
            <span className="lc-on" role="img" aria-label={`on ${o.name}`}>
              {o.channel}
            </span>
          </span>
        </span>
        <span className="lc-note">
          <Chip face={face} />
          <span className="lc-reads">
            <Swap id={reads} duration={360}>
              {reads}
            </Swap>
          </span>
        </span>
      </div>
    </div>
  );
}

/** On a phone there's no room for the rows: one line of the other posts' platforms and how each reads. */
function Also({ s }: { s: SceneState }) {
  return (
    <div className="lc-also">
      <span className="lc-also-name">Also on the board</span>
      {OTHERS.map((o, i) => {
        const { face } = otherFace(o, s, i);
        return (
          <span key={o.key} className="lc-mini" data-tone={face[2]}>
            {o.source}
            <Glyph name={face[1]} />
          </span>
        );
      })}
    </div>
  );
}

/** Lastcall: the app's shell (the rail on a wide screen) and its Timeline page. */
function Board({ s, layout, press }: { s: SceneState; layout: Layout; press: Press }) {
  const page = (
    <div className="lc-main">
      <div className="lc-headline">
        <Roll>{headline(s)}</Roll>
      </div>
      <div className="lc-day">
        <span>
          <b>Today</b> Saturday 7 November
        </span>
      </div>
      <Rows s={s} layout={layout} press={press} />
    </div>
  );
  if (layout === 'compact') {
    return (
      <div className="lc-panel lc-board">
        <span className="lc-panel-head">
          <Logo />
          Lastcall
        </span>
        {page}
      </div>
    );
  }
  return (
    <Window title="Lastcall" className="lc-board">
      <div className="lc-app">
        <nav className="lc-rail">
          <span className="lc-brand">
            <Logo />
            Lastcall
          </span>
          {RAIL.map(([icon, label], i) => (
            <span key={label} className="lc-nav" data-current={i === 0 || undefined}>
              <Glyph name={icon} />
              {label}
            </span>
          ))}
        </nav>
        {page}
      </div>
    </Window>
  );
}

/** The demo shop's product page (src/demo/shop.tsx): its own signage, the stamp, and the demo control at its foot. */
function Shop({ s, layout, press }: { s: SceneState; layout: Layout; press: Press }) {
  const store = (
    <div className="lc-store">
      <span className="lc-product">
        <span className="lc-sign">Lastcall Shop</span>
        <span className="lc-title">Lastcall Tee</span>
        <span className="lc-price">
          $25.00 · <Roll>{s.soldOut ? 'Sold out' : 'In stock'}</Roll>
        </span>
        <span className="lc-stamp" data-show={s.soldOut || undefined}>
          Sold out
        </span>
      </span>
      {press.onToggle ? (
        <span className="lc-control">
          <span className="lc-control-line">
            <span>Demo control.</span>
          </span>
          <Action target="toggle" className="lc-toggle" onPress={press.onToggle} next={s.next === 'toggle'}>
            {s.soldOut ? 'Mark in stock' : 'Mark sold out'}
          </Action>
        </span>
      ) : (
        // The demo: the stock changes because the shop's own customers and staff changed it
        <span className="lc-control lc-feed">
          <Swap id={s.shopFeed} duration={420}>
            <span className="lc-feed-line">
              <Glyph name={FEED[s.shopFeed][0]} />
              {FEED[s.shopFeed][1]}
            </span>
          </Swap>
        </span>
      )}
    </div>
  );
  if (layout === 'compact') {
    return (
      <div className="lc-panel lc-shop">
        <span className="lc-panel-head lc-shop-head">Demo shop</span>
        <Flash on={s.notes.shop} />
        {store}
      </div>
    );
  }
  return (
    <Window title="Demo shop" className="lc-shop">
      {store}
      <Flash on={s.notes.shop} />
    </Window>
  );
}

/** True for one trip's length after `held` changes, never on the first frame: the card travels between the lists. */
function useMoved(held: boolean): boolean {
  const [moved, setMoved] = useState(false);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setMoved(true);
    const t = setTimeout(() => setMoved(false), 800);
    return () => clearTimeout(t);
  }, [held]);
  return moved;
}

/** One post's card in the Buffer panel. */
function Card({ time, words, held, tag, moved }: { time: string; words: string; held: boolean; tag: string; moved: boolean }) {
  return (
    <span className="lc-card lc-card-post" data-moved={moved || undefined} data-held={held || undefined}>
      <span className="lc-card-time">{held ? 'Draft' : time}</span>
      <span className="lc-card-words">{words}</span>
      {held && <span className="lc-tag">{tag}</span>}
    </span>
  );
}

/** What the last press did in Buffer, beside the list the post moved to, and that list flashes once. */
function Moved({ note }: { note: string | undefined }) {
  if (!note) return null;
  return (
    <>
      <Flash on={note} />
      <span key={note} className="lc-change">
        {note}
      </span>
    </>
  );
}

/** The user's Buffer queue, simplified: a hold carries a post to Drafts with a held: tag, leaving a dashed gap in the
 * queue; a restore carries it back into its slot. The tee is held by hand, the job by the user's rule. */
function Buffer({ s, note }: { s: SceneState; note?: string | undefined }) {
  const teeMoved = useMoved(s.status === 'held');
  const jobMoved = useMoved(s.jobHeld);
  const posts = [
    { key: 'tee', time: '14:30', words: WORDS, held: s.status === 'held', tag: 'held: sold out', moved: teeMoved },
    { key: 'job', time: '16:00', words: OTHERS[0]!.words, held: s.jobHeld, tag: 'held: job closed', moved: jobMoved },
  ];
  return (
    <div className="lc-panel lc-buffer" data-held={posts.some((p) => p.held) || undefined}>
      <span className="lc-panel-head">
        Your Buffer queue <span className="lc-panel-note">(simplified)</span>
      </span>
      <div className="lc-lists">
        <div className="lc-list">
          <span className="lc-list-name">
            Queue
            {!posts[0]!.held && <Moved note={note} />}
          </span>
          {posts.map((p) => (
            <span key={p.key} className="lc-card-slot">
              {p.held ? <span className="lc-card-gap" /> : <Card {...p} />}
            </span>
          ))}
        </div>
        <div className="lc-list">
          <span className="lc-list-name">
            Drafts
            {posts[0]!.held && <Moved note={note} />}
          </span>
          {posts.map((p) => (p.held ? <span key={p.key} className="lc-card-slot">{<Card {...p} />}</span> : null))}
        </div>
      </div>
    </div>
  );
}

/**
 * A team alert (ADR-0012), as Discord shows a webhook message: the channel, Lastcall as the sender with its APP tag,
 * the email's subject in bold, the post and when it publishes. It slides in when the post turns Stale.
 */
function TeamAlert({ show }: { show: boolean }) {
  return (
    <div className="lc-alert" data-show={show || undefined} aria-hidden="true">
      <span className="lc-alert-where">
        <svg className="lc-alert-app" viewBox="0 0 24 24" aria-hidden="true">
          <path fill={DISCORD_MARK.color} d={DISCORD_MARK.path} />
        </svg>
        Discord <span className="lc-alert-channel"># shop-team</span>
      </span>
      <span className="lc-alert-body">
        <span className="lc-alert-avatar">
          <Logo />
        </span>
        <span className="lc-alert-text">
          <span className="lc-alert-who">
            Lastcall <span className="lc-alert-bot">APP</span>
          </span>
          <b>Stale: sold out · lastcallshop.bsky.social</b>
          <span>“Lastcall Tees are back, one size only.” Publishes today at 14:30.</span>
        </span>
      </span>
      <span className="lc-alert-mail">
        <Glyph name="envelope-simple" />
        Also in your inbox
      </span>
    </div>
  );
}

export function Scene({ s, layout, press = {} }: { s: SceneState; layout: Layout; press?: Press }) {
  const places = (
    <>
      <Board s={s} layout={layout} press={press} />
      <Shop s={s} layout={layout} press={press} />
      <Buffer s={s} note={s.notes.buffer} />
      <TeamAlert show={s.alert} />
    </>
  );
  // On a phone the three places stack as one surface, each with its own labelled band
  return layout === 'compact' ? <div className="lc-stack">{places}</div> : places;
}
