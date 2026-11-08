import type { Act } from './kit/act';
import type { Layout, Theme } from './kit/looks';
import { Stage } from './kit/stage';
import { HELD, Scene, START, type SceneState } from './Scene';

// The signed-out page's demo (after Stageshow's hero-demo): Lastcall reads the posts on the board (a Greenhouse job, a
// YouTube video, an Eventbrite event); the tee sells out in the demo shop, the post that links to it turns Stale, the
// cursor holds it (it lifts out of Lastcall's queue, and in Buffer it moves to Drafts with a held: tag); the job closes
// and the user's rule holds that post with no click; the tee comes back and Lastcall puts its post back at its time.
// About 19 s a loop.

/** The words the page gives screen readers: the same story, told once. */
export const STORY =
  'A demo of Lastcall. Lastcall reads the links in four scheduled posts: a shop, a Greenhouse job, a YouTube video and an Eventbrite event. The Lastcall Tee sells out in the demo shop, and the post that links to it turns Stale: sold out. The post is held: in your Buffer queue it moves to Drafts with a held: sold out tag. Then the Greenhouse job closes, and Lastcall holds that post automatically, by your rule. The tee comes back in stock, and Lastcall moves its post back to your queue at 14:30.';

export const WIDE = { width: 1088, height: 440 };
export const COMPACT = { below: 720, width: 358, height: 760 };
const REST = { wide: { x: 1000, y: 424 }, compact: { x: 330, y: 352 } };

async function script(a: Act<SceneState>) {
  // Lastcall reads the other posts' links, one platform after another
  await a.wait(500);
  for (const scanned of [1, 2, 3]) {
    await a.set({ scanned });
    await a.wait(320);
  }
  await a.wait(500);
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
  await a.wait(1400);
  // The job closes on Greenhouse: Stale, then held by the user's rule, with no click
  await a.set({ jobClosed: true });
  await a.wait(1100);
  await a.set({ jobHeld: true });
  await a.wait(1800);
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
  await a.wait(900);
}

/** The live demo, or with `still` its poster. `only` renders one design whatever the width, for the server-rendered poster. */
export function Story({ theme, still, only }: { theme: Theme; still?: boolean; only?: Layout }) {
  const size = only === 'compact' ? COMPACT : WIDE;
  return (
    <Stage
      width={size.width}
      height={size.height}
      {...(!only && { compact: COMPACT })}
      initial={START}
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
