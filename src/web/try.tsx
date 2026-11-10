import { MAX_SAMPLES, SAMPLE_ITEMS } from '../actions/samples';
import { demoPath, TOGGLES } from '../demo/toggles';
import { DemoAssets, DemoScript } from './home';
import { Brand } from './brands';
import { Icon, type IconName } from './icons';
import { BUSY, curly, Layout, Notice } from './pages';
import { serviceName } from './service';
import { DEMO_DOWN } from './timeline';

// "Try it" (FR-I2, D3): the practice run is the page Try it opens. The real trial is its own page.
// 1) Practice run: interactive stage on this page that never touches Buffer (src/demo-stage/Practice.tsx).
// 2) Real trial: pick a channel and a demo item, create a sample post, break the item in the demo shop.

export type TryChannel = { id: string; name: string; service: string; disconnected: boolean };
export type TryPart = 'practice' | 'real';

const ITEM_ICON: Record<string, IconName> = { 'lastcall-tee': 'shopping-bag', 'lastcall-live': 'ticket', barista: 'briefcase', 'lastcall-cap': 'file-x' };

/** "Lastcall Tee (in stock / sold out)" → the item and the states the demo shop can switch it between. */
const splitLabel = (label: string): [string, string] => {
  const at = label.indexOf(' (');
  return at < 0 ? [label, ''] : [label.slice(0, at), label.slice(at + 2, -1)];
};

function TrialForm({ channels, shopHost, copy, csrf }: { channels: TryChannel[]; shopHost: string; copy: string; csrf: string }) {
  const first = channels.findIndex((x) => !x.disconnected);
  return (
    <form class="trial" method="post" action="/samples" {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      <fieldset>
        <legend>
          <span class="step">1</span>Pick a channel
        </legend>
        <div class="cards">
          {channels.map((c, i) => (
            <label class="pick" for={`channel-${c.id}`}>
              <input id={`channel-${c.id}`} type="radio" name="channelId" value={c.id} disabled={c.disconnected} checked={i === first} />
              <span class="pick-logo">
                <Brand service={c.service} />
              </span>
              <span class="pick-text">
                <span class="pick-title" data-tip={c.name}>
                  {c.name}
                </span>
                <span class="pick-sub">{c.disconnected ? 'Disconnected. Reconnect it in Buffer' : serviceName(c.service)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>
          <span class="step">2</span>Pick a demo item
        </legend>
        <div class="cards">
          {Object.entries(SAMPLE_ITEMS).map(([id, item], i) => {
            const [name, states] = splitLabel(item.label);
            return (
              <label class="pick pick-item" for={`item-${id}`}>
                <span class="pick-row">
                  <input id={`item-${id}`} type="radio" name="item" value={id} checked={i === 0} />
                  <span class="pick-logo">
                    <Icon name={ITEM_ICON[id] ?? 'storefront'} />
                  </span>
                  <span class="pick-title">{name}</span>
                </span>
                <span class="pick-states">
                  <span class="sr">Can be: </span>
                  {states.split(' / ').map((s) => (
                    <span class="pick-state">{s}</span>
                  ))}
                </span>
                <a class="pick-shop" href={`https://${shopHost}${demoPath(`${id}~${copy}`)}`} target="_blank" rel="noopener">
                  Open demo shop
                  <Icon name="arrow-square-out" />
                </a>
              </label>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend>
          <span class="step">3</span>Create the sample post
        </legend>
        <div class="auto-hold">
          <input id="auto-hold" type="checkbox" name="autoHold" value="1" checked aria-describedby="auto-hold-why" />
          <div>
            <label for="auto-hold">Hold sample posts automatically when they go stale</label>
            <small id="auto-hold-why">Untick to only be told. Demo shop only: your other rules stay as they are.</small>
          </div>
        </div>
        <p class="submit">
          <button type="submit" class="primary big">
            <Icon name="paper-plane-tilt" />
            Create sample post
          </button>
        </p>
      </fieldset>
      <p class="then">
        <span class="step">4</span>
        <span>
          Break the item in the demo shop. Watch the post go <b>Stale</b>, then <b>Held</b>.
        </span>
      </p>
    </form>
  );
}

export function TryPage(props: {
  channels: TryChannel[];
  samples: number;
  shopHost: string;
  copy: string;
  csrf: string;
  demoDown: boolean;
  error?: string;
  part?: TryPart;
}) {
  const { channels, samples, shopHost, csrf, part } = props;
  const full = samples >= MAX_SAMPLES;
  const connected = channels.some((c) => !c.disconnected);
  // /try has no part: that is the practice run, the page the Try it link opens.
  const view = part ?? 'practice';
  const title = view === 'practice' ? 'Practice run · Try it · Lastcall' : 'Real trial · Try it · Lastcall';

  return (
    <Layout title={title} nav="try">
      <header class="try-head">
        {part && (
          <p class="try-back">
            <a href="/try">
              <Icon name="arrow-left" />
              All trials
            </a>
          </p>
        )}
        <h1>{view === 'practice' ? 'Practice run' : 'Real trial'}</h1>
        <p>
          {view === 'practice'
            ? 'About a minute, on this page. Nothing touches Buffer.'
            : 'A sample post in your Buffer queue, 6 months ahead.'}
        </p>
        <ol class="try-map" aria-label="Trial choices">
          <li>
            <a href="/try/practice" {...(view === 'practice' && { 'aria-current': 'page' })}>
              <span class="step">1</span>
              <span>
                <b>Practice run</b>
                <small>About a minute, on this page. Nothing touches Buffer.</small>
              </span>
              {view !== 'practice' && <Icon name="arrow-right" />}
            </a>
          </li>
          <li>
            <a href="/try/real" {...(view === 'real' && { 'aria-current': 'page' })}>
              <span class="step">2</span>
              <span>
                <b>Real trial</b>
                <small>A sample post in your Buffer queue, 6 months ahead.</small>
              </span>
              {view !== 'real' && <Icon name="arrow-right" />}
            </a>
          </li>
        </ol>
      </header>
      {props.demoDown && view !== 'practice' && (
        <Notice tone="info" icon="storefront" title={DEMO_DOWN}>
          The real trial needs it. Try again in a minute; the practice run works without it.
        </Notice>
      )}
      {props.error && (
        <Notice tone="problem" title="No sample post was made.">
          {curly(props.error)}
        </Notice>
      )}
      {view === 'practice' && (
        <section class="try-part" aria-labelledby="practice-title">
          <div class="try-part-head">
            <h2 id="practice-title">Practice run</h2>
            <p class="safe">
              <Icon name="shield-check" />
              Nothing touches your Buffer queue.
            </p>
          </div>
          <DemoAssets />
          <div class="practice-frame">
            <p class="practice-still">The practice run needs JavaScript. The real trial works without it.</p>
            <div id="practice" />
          </div>
          <DemoScript />
        </section>
      )}
      {view === 'real' && (
        <section class="try-part" aria-labelledby="trial-title">
          <div class="try-part-head">
            <h2 id="trial-title">Real trial</h2>
            <p class="safe">
              <Icon name="calendar-dots" />
              Scheduled 6 months ahead. Safe to delete.
            </p>
          </div>
          {full ? (
            <p class="empty">You have {MAX_SAMPLES} sample posts. Delete them to make another.</p>
          ) : !connected ? (
            <p class="empty">You have no connected channel. Connect one in Buffer, then reload.</p>
          ) : (
            <TrialForm channels={channels} shopHost={shopHost} copy={props.copy} csrf={csrf} />
          )}
        </section>
      )}
      {samples > 0 && view !== 'practice' && (
        <section class="cleanup" aria-label="Clean up">
          <p>Done? Remove the sample posts from Buffer.</p>
          <form method="post" action="/samples/delete" {...BUSY}>
            <input type="hidden" name="csrf" value={csrf} />
            <button type="submit" class="danger">
              <Icon name="trash" />
              Delete sample posts ({samples})
            </button>
          </form>
        </section>
      )}
    </Layout>
  );
}
