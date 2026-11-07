import { MAX_SAMPLES, SAMPLE_ITEMS } from '../actions/samples';
import { TOGGLES } from '../demo/toggles';
import { BUSY, curly, Layout } from './pages';
import { serviceName } from './service';
import { DEMO_DOWN } from './timeline';

// "Try it with a sample post" (FR-I2, D3): pick a channel and a demo item; the box below scopes automatic holds to
// the demo shop only.

export type TryChannel = { id: string; name: string; service: string; disconnected: boolean };

export function TryPage(props: { channels: TryChannel[]; samples: number; shopHost: string; csrf: string; demoDown: boolean; error?: string }) {
  const { channels, samples, shopHost, csrf } = props;
  const full = samples >= MAX_SAMPLES;
  const connected = channels.some((c) => !c.disconnected);
  return (
    <Layout title="Try it · Lastcall" nav="try">
      <h1>Try it with a sample post</h1>
      <p>
        Lastcall schedules a test post in your Buffer queue, 6 months ahead, linking to an item in its demo shop. Then you break the item and watch Lastcall
        notice.
      </p>
      {props.demoDown && <p class="notice notice-bad">{curly(DEMO_DOWN)}</p>}
      {props.error && (
        <p class="notice notice-bad" role="alert">
          {curly(props.error)}
        </p>
      )}
      {full ? (
        <p class="empty">You have {MAX_SAMPLES} sample posts. Delete them to make another.</p>
      ) : !connected ? (
        <p class="empty">You have no connected channel. Connect one in Buffer, then reload.</p>
      ) : (
        <form class="wide spaced" method="post" action="/samples" {...BUSY}>
          <input type="hidden" name="csrf" value={csrf} />
          <fieldset>
            <legend>
              <span class="step">1</span>Pick a channel
            </legend>
            {channels.map((c, i) => (
              <div class="line">
                <span class="slot">
                  <input id={`channel-${c.id}`} type="radio" name="channelId" value={c.id} disabled={c.disconnected} checked={i === channels.findIndex((x) => !x.disconnected)} />
                </span>
                <label class="choice" for={`channel-${c.id}`}>
                  {c.name} on {serviceName(c.service)}
                </label>
                {c.disconnected && <span class="aside">(disconnected. Reconnect it in Buffer)</span>}
              </div>
            ))}
          </fieldset>
          <fieldset>
            <legend>
              <span class="step">2</span>Pick a demo item
            </legend>
            {Object.entries(SAMPLE_ITEMS).map(([id, item], i) => (
              <div class="line">
                <span class="slot">
                  <input id={`item-${id}`} type="radio" name="item" value={id} checked={i === 0} />
                </span>
                <label class="choice" for={`item-${id}`}>
                  {item.label}
                </label>
                <span class="aside">
                  <a href={`https://${shopHost}${TOGGLES[id]!.path}`}>Open in the demo shop</a>
                </span>
              </div>
            ))}
          </fieldset>
          <fieldset>
            <div class="line">
              <span class="slot">
                <input id="auto-hold" type="checkbox" name="autoHold" value="1" checked aria-describedby="auto-hold-why" />
              </span>
              <label class="choice" for="auto-hold">
                Hold automatically if this sample goes stale
              </label>
              <small class="aside" id="auto-hold-why">
                This turns on automatic holds for the demo shop only. Your other rules stay as they are.
              </small>
            </div>
          </fieldset>
          <div class="submit">
            <span class="step">3</span>
            <button type="submit" class="primary">
              Create the sample post
            </button>
          </div>
          <p class="then">
            <span class="step">4</span>
            In the demo shop, mark the item sold out, cancelled, closed or deleted. On your timeline the post goes Stale, then Held. Change it back and use
            Restore now.
          </p>
        </form>
      )}
      {samples > 0 && (
        <form class="isolate" method="post" action="/samples/delete" {...BUSY}>
          <input type="hidden" name="csrf" value={csrf} />
          <button type="submit" class="danger">
            Delete sample posts ({samples})
          </button>
        </form>
      )}
    </Layout>
  );
}
