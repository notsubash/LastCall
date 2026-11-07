import { MAX_SAMPLES, SAMPLE_ITEMS } from '../actions/samples';
import { TOGGLES } from '../demo/toggles';
import { Layout } from './pages';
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
      <h2>Try it with a sample post</h2>
      <p>
        Lastcall schedules a test post in your Buffer queue, 6 months ahead, linking to an item in its demo shop. Mark the item sold out
        (or cancelled, closed, deleted) in the shop and watch the post go Stale, then Held. Change it back and use Restore now.
      </p>
      {props.demoDown && <p class="notice">{DEMO_DOWN}</p>}
      {props.error && (
        <p class="notice" role="alert">
          {props.error}
        </p>
      )}
      {full ? (
        <p class="panel">You have {MAX_SAMPLES} sample posts. Delete them to make another.</p>
      ) : !connected ? (
        <p class="panel">You have no connected channel. Connect one in Buffer, then reload.</p>
      ) : (
        <form method="post" action="/samples">
          <input type="hidden" name="csrf" value={csrf} />
          <fieldset>
            <legend>Channel</legend>
            {channels.map((c, i) => (
              <label class="choice">
                <input type="radio" name="channelId" value={c.id} disabled={c.disconnected} checked={i === channels.findIndex((x) => !x.disconnected)} />
                <span>
                  {c.name} · {c.service}
                  {c.disconnected && ' (disconnected. Reconnect it in Buffer)'}
                </span>
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>Demo item</legend>
            {Object.entries(SAMPLE_ITEMS).map(([id, item], i) => (
              <div class="choice spread">
                <label>
                  <input type="radio" name="item" value={id} checked={i === 0} /> {item.label}
                </label>
                <a href={`https://${shopHost}${TOGGLES[id]!.path}`}>Open in the demo shop</a>
              </div>
            ))}
          </fieldset>
          <label class="choice">
            <input type="checkbox" name="autoHold" value="1" checked />
            <span>
              Hold automatically if this sample goes stale
              <small>This turns on automatic holds for the demo shop only. Your other rules stay as they are.</small>
            </span>
          </label>
          <button type="submit" class="primary">
            Create the sample post
          </button>
        </form>
      )}
      {samples > 0 && (
        <form class="isolate" method="post" action="/samples/delete">
          <input type="hidden" name="csrf" value={csrf} />
          <button type="submit" class="danger">
            Delete sample posts ({samples})
          </button>
        </form>
      )}
    </Layout>
  );
}
