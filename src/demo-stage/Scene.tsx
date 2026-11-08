import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './kit/controls/Button';
import type { Layout } from './kit/looks';
import { Roll } from './kit/motion/Roll';
import { Swap } from './kit/motion/Swap';
import { Bar, Window } from './kit/window';
import { ICONS, type IconName } from './icons';
import './scene.css';

// One scene, two uses: the signed-out page's demo plays it with a cursor (Story.tsx), and the Try page's practice run
// lets the visitor press its buttons (Practice.tsx). Three places, each labelled: Lastcall (its Timeline row, words from
// src/web/timeline.tsx), the demo shop (src/demo/shop.tsx) and, simplified, the user's Buffer queue, where a hold
// really moves the post to Drafts with a held: tag and a restore puts it back at its time.

/** fresh → (the tee sells out) stale → (Hold) held → (back in stock) restored → fresh. */
export type Status = 'fresh' | 'stale' | 'held' | 'restored';
export type SceneState = { soldOut: boolean; status: Status };

export const FRESH: SceneState = { soldOut: false, status: 'fresh' };
/** The payoff, which reduced motion, thumbnails and screenshots show: sold out, held, the post in Drafts. */
export const HELD: SceneState = { soldOut: true, status: 'held' };

const WORDS = 'Lastcall Tees are back, one size only.';
const URL = 'lastcall-shop.subash-pandey.com/products/lastcall-tee';
const HEADLINE: Record<Status, string> = {
  fresh: 'All 4 checked posts are still true',
  stale: '1 post needs you',
  held: '1 post held, and nothing needs you',
  restored: 'All 4 checked posts are still true',
};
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

/** What the practice run hands the scene: the buttons' actions, the one to press next and its hint. */
export type Press = { onHold?: () => void; onToggle?: () => void; next?: 'toggle' | 'hold'; hint?: string };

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
function Chip({ status }: { status: Status }) {
  const [label, icon, tone] = CHIP[status];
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
 * real button carries the focus and the click. While it is the next thing to press, it rings and a dotted arrow
 * points at it from a short hint.
 */
function Action({ target, onPress, next, hint, children, ...look }: { target: string; onPress?: (() => void) | undefined; next?: boolean; hint?: string | undefined; children: ReactNode } & Parameters<typeof Button>[0]) {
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
      <span className="lc-hint" data-show={(next && hint) || undefined} aria-hidden="true">
        <svg className="lc-hint-arrow" viewBox="0 0 40 20">
          <path className="lc-hint-path" d="M38 10H8" />
          <path className="lc-hint-head" d="M12 4L5 10L12 16" />
        </svg>
        <span className="lc-hint-label">{hint}</span>
      </span>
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
              tidewatertees.bsky.social on Bluesky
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
                  next={press.next === 'hold'}
                  hint={press.next === 'hold' ? press.hint : undefined}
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
      {layout === 'wide' && (
        <div className="lc-post">
          <span className="lc-time">
            <span className="lc-hhmm">17:00</span>
            <span className="lc-until">in 5 hours</span>
          </span>
          <span className="lc-copy lc-filler">
            <Bar w={190} h={8} tone={3} />
            <Bar w={130} h={8} tone={3} />
          </span>
          <span className="lc-note">
            <Chip status="fresh" />
          </span>
        </div>
      )}
    </div>
  );
}

/** Lastcall: the app's shell (the rail on a wide screen) and its Timeline page. */
function Board({ s, layout, press }: { s: SceneState; layout: Layout; press: Press }) {
  const page = (
    <div className="lc-main">
      <div className="lc-headline">
        <Roll>{HEADLINE[s.status]}</Roll>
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
        <span className="lc-sign">Tidewater Tees</span>
        <span className="lc-title">Lastcall Tee</span>
        <span className="lc-price">
          $25.00 · <Roll>{s.soldOut ? 'Sold out' : 'In stock'}</Roll>
        </span>
        <span className="lc-stamp" data-show={s.soldOut || undefined}>
          Sold out
        </span>
      </span>
      <span className="lc-control">
        <span className="lc-control-line">
          <span>Demo control.</span>
        </span>
        <Action
          target="toggle"
          className="lc-toggle"
          onPress={press.onToggle}
          next={press.next === 'toggle'}
          hint={press.next === 'toggle' ? press.hint : undefined}
        >
          {s.soldOut ? 'Mark in stock' : 'Mark sold out'}
        </Action>
      </span>
    </div>
  );
  if (layout === 'compact') {
    return (
      <div className="lc-panel lc-shop">
        <span className="lc-panel-head lc-shop-head">Demo shop</span>
        {store}
      </div>
    );
  }
  return (
    <Window title="Demo shop" className="lc-shop">
      {store}
    </Window>
  );
}

/** The user's Buffer queue, simplified: a hold carries the post to Drafts with a held: tag, leaving a dashed gap in
 * the queue; a restore carries it back into its slot at 14:30. */
function Buffer({ s }: { s: SceneState }) {
  const held = s.status === 'held';
  // The card travels only when it changes list, never on the first frame, and for one trip's length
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
  const card = (
    <span className="lc-card lc-card-post" data-moved={moved || undefined}>
      <span className="lc-card-time">{held ? 'Draft' : '14:30'}</span>
      <span className="lc-card-words">{WORDS}</span>
      {held && <span className="lc-tag">held: sold out</span>}
    </span>
  );
  return (
    <div className="lc-panel lc-buffer" data-held={held || undefined}>
      <span className="lc-panel-head">
        Your Buffer queue <span className="lc-panel-note">(simplified)</span>
      </span>
      <div className="lc-lists">
        <div className="lc-list">
          <span className="lc-list-name">Queue</span>
          <span className="lc-card-slot">{held ? <span className="lc-card-gap" /> : card}</span>
        </div>
        <div className="lc-list">
          <span className="lc-list-name">Drafts</span>
          <span className="lc-card-slot">{held && card}</span>
        </div>
      </div>
    </div>
  );
}

export function Scene({ s, layout, press = {} }: { s: SceneState; layout: Layout; press?: Press }) {
  const places = (
    <>
      <Board s={s} layout={layout} press={press} />
      <Shop s={s} layout={layout} press={press} />
      <Buffer s={s} />
    </>
  );
  // On a phone the three places stack as one surface, each with its own labelled band
  return layout === 'compact' ? <div className="lc-stack">{places}</div> : places;
}
