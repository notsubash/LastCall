import type { Act } from './kit/act';
import type { Layout, Theme } from './kit/looks';
import { Stage } from './kit/stage';
import { HELD, Scene, START, type SceneState } from './Scene';

// The signed-out page's demo (after Stageshow's hero-demo): Lastcall reads the posts on the board (a Greenhouse job, a
// YouTube video, an Eventbrite event); a customer buys the last tee in the shop (its own order feed says so: the shop
// changes on its own, never at Lastcall's hand), the post that links to it turns Stale and a team alert lands in
// Discord, and in your inbox; the cursor, the Lastcall user, holds it (it lifts out of Lastcall's queue, and in Buffer it moves to Drafts
// with a held: tag); the job closes and the user's rule holds that post with no click; the tee comes back and Lastcall
// puts its post back at its time. About 20 s a loop. The practice run (Practice.tsx) plays the same beats, `play`, with
// the visitor pressing the two buttons.

/** The words the page gives screen readers: the same story, told once. */
export const STORY =
  'A demo of Lastcall. Lastcall reads the links in four scheduled posts: a shop, a Greenhouse job, a YouTube video and an Eventbrite event. A customer buys the last Lastcall Tee in the shop, and the post that links to it turns Stale: sold out. A team alert lands in Discord, and an email too. The post is held: in your Buffer queue it moves to Drafts with a held: sold out tag. Then the Greenhouse job closes, and Lastcall holds that post automatically, by your rule. The shop restocks the tee, and Lastcall moves its post back to your queue at 14:30.';

export const WIDE = { width: 1088, height: 440 };
export const COMPACT = { below: 720, width: 358, height: 760 };
export const REST = { wide: { x: 1000, y: 424 }, compact: { x: 330, y: 352 } };

/** The two buttons a person presses in the story. */
export type Target = 'toggle' | 'hold';
/** How a press happens: the demo's cursor clicks; in the practice run the cursor shows the way and waits for you. */
export type Press = (a: Act<SceneState>, target: Target) => Promise<void>;
/** The practice run's step rail and caption: the step (1 to 4) and the line under it. */
export type Say = (step: number, line: string) => void;

/**
 * The demo's press. The shop's stock changes on its own (a customer, the shop's staff), so there's no cursor for it;
 * the cursor is the Lastcall user, and it presses Hold post: glide to the button, settle, click.
 */
export const cursorPress: Press = async (a, target) => {
  if (target === 'toggle') return a.wait(600);
  await a.move({ at: target, x: 0.8, y: 0.62 });
  await a.wait(250);
  await a.click();
};

/** The story from a board where every post is read and Fresh. */
export async function play(a: Act<SceneState>, press: Press, say: Say = () => {}) {
  // The tee sells out in the shop
  say(1, 'In the demo shop, press Mark sold out.');
  await press(a, 'toggle');
  await a.set({ soldOut: true, shopFeed: 'sold', notes: { shop: 'sold out' } });
  say(1, 'Lastcall is reading the shop…');
  await a.move('rest');
  // Lastcall reads the shop: the post is Stale, and the team hears about it in Discord
  await a.wait(700);
  await a.set({ status: 'stale', notes: { shop: 'sold out', board: 'stale' }, alert: true });
  say(2, 'The post is Stale, and your team got a message in Discord. Press Hold post.');
  await a.wait(1800);
  // Hold: the post moves to Buffer drafts
  await press(a, 'hold');
  await a.set({ status: 'held', alert: false, notes: { board: 'held', buffer: 'Moved here, tagged held: sold out' } });
  a.mark('held');
  say(3, 'Held. In Buffer, the post is now a draft with a held: tag.');
  await a.move('rest');
  await a.wait(1400);
  // The job closes on Greenhouse: Stale, then held by the user's rule, with no click
  say(3, 'Meanwhile, a job closed on Greenhouse…');
  await a.set({ jobClosed: true });
  await a.wait(1100);
  await a.set({ jobHeld: true, notes: { buffer: 'Held by your rule: job closed' } });
  say(3, 'Your rule held that post too, with no click. Now restock the tee: press Mark in stock.');
  await a.wait(1800);
  // The tee is back: Lastcall puts the post back at its time
  await press(a, 'toggle');
  await a.set({ soldOut: false, shopFeed: 'restocked', notes: { shop: 'in stock' } });
  say(3, 'Lastcall is reading the shop…');
  await a.move('rest');
  await a.wait(800);
  await a.set({ status: 'restored', notes: { board: 'restored', buffer: 'Back at 14:30' } });
  say(4, 'Back in stock. Lastcall put the post back in your Buffer queue at 14:30.');
  await a.wait(2000);
}

async function script(a: Act<SceneState>) {
  // Lastcall reads the other posts' links, one platform after another
  await a.wait(500);
  for (const scanned of [1, 2, 3]) {
    await a.set({ scanned });
    await a.wait(320);
  }
  await a.wait(500);
  await play(a, cursorPress);
  // The Restored line has said its piece; the board reads as it opened
  await a.set({ status: 'fresh', notes: {}, shopFeed: 'open' });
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
