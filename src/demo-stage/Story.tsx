import type { Act } from './kit/act';
import type { Layout, Theme } from './kit/looks';
import { Stage } from './kit/stage';
import { FRESH, HELD, Scene, type SceneState } from './Scene';

// The signed-out page's demo (after Stageshow's hero-demo): the tee sells out in the demo shop, the post that links to
// it turns Stale, the cursor holds it (it lifts out of Lastcall's queue, and in Buffer it moves to Drafts with a held:
// tag), the tee comes back and Lastcall puts the post back at its time. About 13 s a loop.

/** The words the page gives screen readers: the same story, told once. */
export const STORY =
  'A demo of Lastcall. The Lastcall Tee sells out in the demo shop. In Lastcall, the post that links to it turns Stale: sold out. The post is held: in your Buffer queue it moves to Drafts with a held: sold out tag. The tee comes back in stock, and Lastcall moves the post back to your queue at 14:30.';

export const WIDE = { width: 1088, height: 440 };
export const COMPACT = { below: 720, width: 358, height: 760 };
const REST = { wide: { x: 1000, y: 424 }, compact: { x: 330, y: 352 } };

async function script(a: Act<SceneState>) {
  await a.wait(900);
  // The tee sells out in the shop
  await a.move({ at: 'toggle', x: 0.8, y: 0.62 });
  await a.wait(250);
  await a.click();
  await a.set({ soldOut: true });
  await a.move('rest');
  // Lastcall reads the shop: the post turns Stale
  await a.wait(700);
  await a.set({ status: 'stale' });
  await a.wait(1800);
  // Hold: the post moves to Buffer drafts
  await a.move({ at: 'hold', x: 0.8, y: 0.62 });
  await a.wait(250);
  await a.click();
  await a.set({ status: 'held' });
  a.mark('held');
  await a.move('rest');
  await a.wait(1600);
  // The tee is back: Lastcall puts the post back at its time
  await a.move({ at: 'toggle', x: 0.8, y: 0.62 });
  await a.wait(250);
  await a.click();
  await a.set({ soldOut: false });
  await a.move('rest');
  await a.wait(800);
  await a.set({ status: 'restored' });
  await a.wait(2000);
  // The Restored line has said its piece; the board reads as it opened
  await a.set({ status: 'fresh' });
  await a.wait(700);
}

/** The live demo, or with `still` its poster. `only` renders one design whatever the width, for the server-rendered poster. */
export function Story({ theme, still, only }: { theme: Theme; still?: boolean; only?: Layout }) {
  const size = only === 'compact' ? COMPACT : WIDE;
  return (
    <Stage
      width={size.width}
      height={size.height}
      {...(!only && { compact: COMPACT })}
      initial={FRESH}
      poster={HELD}
      {...(!still && { script })}
      theme={theme}
      cursor={{ at: REST }}
      className={only === 'compact' ? 'lc-demo lc-c' : 'lc-demo'}
    >
      {(s, _rect, measured) => {
        const layout = only ?? measured;
        return (
          <>
            <Scene s={s} layout={layout} />
            <span data-target="rest" className="lc-rest" style={{ left: REST[layout].x, top: REST[layout].y }} />
          </>
        );
      }}
    </Stage>
  );
}
