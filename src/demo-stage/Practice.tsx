import { useEffect, useMemo, useRef, useState } from 'react';
import type { Act } from './kit/act';
import type { Theme } from './kit/looks';
import { useReducedMotion } from './kit/reduced-motion';
import { Stage } from './kit/stage';
import { FRESH, Scene, type Notes, type SceneState } from './Scene';
import { COMPACT, play, REST, WIDE, type Press, type Target } from './Story';

// The Try page's practice run: the landing demo's own story, at its pace, but you press the buttons. The demo's cursor
// is the guide: it glides to the next button and rests on it, the button wears a pink ring, and the story waits for
// your click. Then it plays on as the demo does: Lastcall reads the shop, a team alert lands in Discord, the post moves
// in Buffer, a rule holds a closed job. Nothing touches Buffer. With reduced motion there is no cursor to follow, so the
// same steps are plain buttons and lines (Manual).

const STEPS = ['Sell out the tee', 'Hold the post', 'Restock the tee', 'Done'];
/** On a phone the practice stage shows the whole stack, down to Buffer's Drafts, where a hold lands. */
const TALL = { ...COMPACT, height: 860 };

function Rail({ step, line }: { step: number; line: string }) {
  return (
    <>
      <ol className="practice-steps">
        {STEPS.map((title, i) => {
          const n = i + 1;
          return (
            <li key={n} data-done={n < step || (n === 4 && step === 4) || undefined} aria-current={n === step ? 'step' : undefined}>
              <span className="practice-n">{n}</span>
              {title}
            </li>
          );
        })}
      </ol>
      <p className="practice-caption" aria-live="polite">
        {line}
      </p>
    </>
  );
}

/** The guided run: the demo's script, with each press handed to you. */
function Guided({ theme, onDone }: { theme: Theme; onDone: () => void }) {
  const [said, setSaid] = useState<[number, string]>([1, 'In the demo shop, press Mark sold out.']);
  const pressed = useRef<Target | undefined>();
  const done = useRef(onDone);
  done.current = onDone;
  const script = useMemo(() => {
    // The cursor shows the way, then the story waits until you press that button (a click on another does nothing).
    // A press of the right button made early, while the story or the cursor was still moving, counts: the line already
    // asked for it, and a phone user taps at once. Each press is used up by the step it answers.
    const guide: Press = async (a, target) => {
      if (pressed.current !== target) {
        await a.move({ at: target, x: 0.8, y: 0.62 });
        await a.set({ next: target });
        // While it waits, the cursor taps the button every couple of seconds, so the button visibly presses in: "like this"
        for (let waited = 0; pressed.current !== target; waited += 100) {
          await a.wait(100);
          if (waited > 0 && waited % 2200 === 0 && pressed.current !== target) await a.click();
        }
        await a.set({ next: undefined });
      }
      pressed.current = undefined;
    };
    return async (a: Act<SceneState>) => {
      await a.wait(400);
      await play(a, guide, (step, line) => {
        setSaid([step, line]);
        if (step === 4) done.current();
      });
    };
  }, []);
  return (
    <>
      <Rail step={said[0]} line={said[1]} />
      <Stage
        width={WIDE.width}
        height={WIDE.height}
        compact={TALL}
        initial={FRESH}
        script={script}
        play="once"
        theme={theme}
        cursor={{ at: REST, idle: false }}
        className="lc-demo lc-practice"
      >
        {(s, _rect, layout) => (
          <>
            <Scene s={s} layout={layout} press={{ onToggle: () => (pressed.current = 'toggle'), onHold: () => (pressed.current = 'hold') }} />
            <span data-target="rest" className="lc-rest" style={{ left: REST[layout].x, top: REST[layout].y }} />
          </>
        )}
      </Stage>
    </>
  );
}

/** Reduced motion: the same steps as plain buttons, each change shown at once. */
function Manual({ theme, onDone }: { theme: Theme; onDone: () => void }) {
  const [s, setS] = useState<SceneState>({ ...FRESH, next: 'toggle' });
  const set = (patch: Partial<SceneState>, notes: Notes) => setS((now) => ({ ...now, ...patch, notes }));
  const step = s.status === 'restored' ? 4 : s.status === 'held' ? 3 : s.soldOut ? 2 : 1;
  const line = [
    'In the demo shop, press Mark sold out.',
    'The post is Stale, and your team got a message in Discord. Press Hold post.',
    'Held. In Buffer, the post is now a draft. Press Mark in stock.',
    'Back in stock. Lastcall put the post back in your Buffer queue at 14:30.',
  ][step - 1]!;
  useEffect(() => {
    if (step === 4) onDone();
  }, [step, onDone]);
  const onToggle = () => {
    if (s.next !== 'toggle') return;
    if (!s.soldOut) set({ soldOut: true, status: 'stale', alert: true, next: 'hold' }, { shop: 'sold out', board: 'stale' });
    else set({ soldOut: false, status: 'restored', next: undefined }, { board: 'restored', buffer: 'Back at 14:30' });
  };
  const onHold = () => set({ status: 'held', alert: false, next: 'toggle' }, { board: 'held', buffer: 'Moved here, tagged held: sold out' });
  return (
    <>
      <Rail step={step} line={line} />
      <Stage width={WIDE.width} height={WIDE.height} compact={TALL} initial={s} poster={s} theme={theme} className="lc-demo lc-practice">
        {(_, __, layout) => <Scene s={s} layout={layout} press={{ onToggle, onHold }} />}
      </Stage>
    </>
  );
}

export function Practice({ theme }: { theme: Theme }) {
  const reduced = useReducedMotion();
  const [run, setRun] = useState(0);
  const [finished, setFinished] = useState(false);
  const again = () => {
    setFinished(false);
    setRun((n) => n + 1);
  };
  const onDone = useMemo(() => () => setFinished(true), []);
  const Run = reduced ? Manual : Guided;
  return (
    <div className="practice-run">
      <Run key={run} theme={theme} onDone={onDone} />
      <div className="practice-foot">
        <button type="button" className="ghost" onClick={again}>
          {finished ? 'Play it again' : 'Start over'}
        </button>
        {/* Done: the next step is the real trial below, so say so, and take you there */}
        {finished && (
          <a className="button primary" href="/try/real">
            Now try it on a real post
          </a>
        )}
      </div>
    </div>
  );
}
