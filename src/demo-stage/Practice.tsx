import { useEffect, useRef, useState } from 'react';
import type { Theme } from './kit/looks';
import { Stage } from './kit/stage';
import { FRESH, Scene, type SceneState } from './Scene';
import { COMPACT, WIDE } from './Story';

// The Try page's practice run: the same scene as the demo, but the visitor presses the buttons. Everything happens in
// this page; nothing touches Buffer. Lastcall's real check takes a moment, so the post turns a beat after the shop.

const CHECK_MS = 700;

type Step = { n: number; title: string; caption: string; hint?: string };
const STEPS: Step[] = [
  { n: 1, title: 'Sell out the tee', caption: 'The last tee just sold. Mark it sold out in the shop.', hint: 'Press this' },
  { n: 2, title: 'Hold the post', caption: 'The post is Stale: it links to a sold-out tee.', hint: 'Press this' },
  { n: 3, title: 'Restock the tee', caption: 'Held. In Buffer, the post moved to Drafts.', hint: 'Press this' },
  { n: 4, title: 'Done', caption: 'Back in stock, back in your queue at 14:30.' },
];

function stepOf(s: SceneState): Step {
  if (s.status === 'restored') return STEPS[3]!;
  if (s.status === 'held') return STEPS[2]!;
  if (s.soldOut) return STEPS[1]!;
  return STEPS[0]!;
}

export function Practice({ theme }: { theme: Theme }) {
  const [s, setS] = useState<SceneState>(FRESH);
  const [checking, setChecking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const later = (patch: Partial<SceneState>) => {
    setChecking(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setS((now) => ({ ...now, ...patch }));
      setChecking(false);
    }, CHECK_MS);
  };
  const onToggle = () => {
    if (!s.soldOut) {
      setS({ ...s, soldOut: true });
      later({ status: 'stale' });
    } else {
      setS({ ...s, soldOut: false });
      // Back in stock: a held post is restored; a Stale one is simply Fresh again
      later({ status: s.status === 'held' ? 'restored' : 'fresh' });
    }
  };
  const onHold = () => setS({ ...s, status: 'held' });
  const reset = () => {
    clearTimeout(timer.current);
    setChecking(false);
    setS(FRESH);
  };
  const step = stepOf(s);
  const next = checking ? undefined : step.n === 1 || step.n === 3 ? 'toggle' : step.n === 2 ? 'hold' : undefined;
  return (
    <div className="practice-run">
      <ol className="practice-steps">
        {STEPS.map((x) => (
          <li key={x.n} data-done={x.n < step.n || (x.n === 4 && step.n === 4) || undefined} aria-current={x.n === step.n ? 'step' : undefined}>
            <span className="practice-n">{x.n}</span>
            {x.title}
          </li>
        ))}
      </ol>
      <p className="practice-caption" aria-live="polite">
        {next && <span className="practice-turn">Your turn</span>}
        {checking ? 'Lastcall is reading the shop…' : step.caption}
      </p>
      <Stage width={WIDE.width} height={WIDE.height} compact={COMPACT} initial={FRESH} poster={FRESH} theme={theme} className="lc-demo lc-practice">
        {(_, __, layout) => <Scene s={s} layout={layout} press={{ onToggle, onHold, ...(next && { next, ...(step.hint && { hint: step.hint }) }) }} />}
      </Stage>
      <div className="practice-foot">
        <button type="button" className="ghost" onClick={reset} disabled={s === FRESH}>
          Reset practice run
        </button>
      </div>
    </div>
  );
}
