import type { Reason } from '../core/evidence';
import type { Rule } from '../core/policy/rules';
import { Layout } from './pages';

/** Every Stale reason, in the order the settings page lists them: the reason, its label, and what its box does. */
export const REASONS: [Reason, string, string][] = [
  ['sold out', 'Sold out', 'Holds a post when the product it links to has no stock left.'],
  ['event sold out', 'Event sold out', 'Holds a post when the event it links to has no tickets left.'],
  ['job closed', 'Job closed', 'Holds a post when the job it links to stops taking applications.'],
  ['event cancelled', 'Event cancelled', 'Holds a post when the event it links to is cancelled.'],
  ['page gone', 'Page gone', 'Holds a post when its link answers “not found” on two checks at least 10 minutes apart.'],
  ['page moved', 'Page moved', 'Holds a post when its link redirects to a listing or home page on two checks at least 10 minutes apart.'],
  ['video removed', 'Video removed', 'Holds a post when the video it links to is no longer on YouTube.'],
];

/** The form field for a reason's "Hold automatically" box. */
export const ruleField = (reason: Reason) => `hold:${reason}`;

/** An element ID for a reason's sentence: `aria-describedby` splits on spaces. */
const explainId = (reason: Reason) => `why-${reason.replaceAll(' ', '-')}`;

/** FR-F5: one "Hold automatically" box per reason, all off by default; disabled while the accuracy gate is closed. */
export function SettingsPage(props: { rules: Rule[]; gateOpen: boolean; csrf: string; saved: boolean; digestTimeZone?: string; defaultTimeZone: string }) {
  const digest = props.digestTimeZone !== undefined;
  const zone = props.digestTimeZone ?? props.defaultTimeZone;
  const holds = new Set(props.rules.filter((r) => r.action === 'hold' && r.scopeHost === '').map((r) => r.reason));
  return (
    <Layout title="Settings · Lastcall" nav="settings">
      <h1>Settings</h1>
      {props.saved && (
        <p class="notice" role="status">
          Saved.
        </p>
      )}
      <h2>When a link goes stale</h2>
      <p>
        By default Lastcall notifies you: it emails you and changes nothing in Buffer. Tick a reason to hold those posts
        automatically instead. Lastcall moves the post to your Buffer drafts with a <code>held:</code> tag, and puts it back at
        its time when the link is fresh again.
      </p>
      {!props.gateOpen && (
        <p class="notice" role="status">
          Automatic holds are off until Lastcall’s accuracy check shows no false Stale verdicts.
        </p>
      )}
      <form class="wide spaced" method="post" action="/settings">
        <input type="hidden" name="csrf" value={props.csrf} />
        <fieldset>
          <legend>Hold automatically when</legend>
          {REASONS.map(([reason, label, explains]) => (
            <div class="line">
              <span class="slot">
                <input id={`box-${explainId(reason)}`} type="checkbox" name={ruleField(reason)} value="1" checked={holds.has(reason)} disabled={!props.gateOpen} aria-describedby={explainId(reason)} />
              </span>
              <label class="choice" for={`box-${explainId(reason)}`}>
                {label}
              </label>
              <small class="aside" id={explainId(reason)}>
                {explains}
              </small>
            </div>
          ))}
        </fieldset>
        <div class="submit">
          <button type="submit" class="primary" disabled={!props.gateOpen}>
            Save
          </button>
        </div>
      </form>
      <h2>Emails</h2>
      <p>The reconnect email is always sent straight away, because Lastcall stops working for you until you sign in again.</p>
      <form class="wide spaced" method="post" action="/settings/email">
        <input type="hidden" name="csrf" value={props.csrf} />
        <fieldset>
          <legend>Tell me about changes</legend>
          <div class="line">
            <span class="slot">
              <input id="digest-0" type="radio" name="digest" value="0" checked={!digest} />
            </span>
            <label class="choice" for="digest-0">
              As they happen
            </label>
          </div>
          <div class="line">
            <span class="slot">
              <input id="digest-1" type="radio" name="digest" value="1" checked={digest} />
            </span>
            <label class="choice" for="digest-1">
              In one email a day, at 08:00
            </label>
          </div>
          <div class="line">
            <span />
            <label class="choice zone">
              Time zone{' '}
              <select name="timezone">
                {[...new Set([zone, ...Intl.supportedValuesOf('timeZone')])].map((name) => (
                  <option value={name} selected={name === zone}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </fieldset>
        <div class="submit">
          <button type="submit" class="primary">
            Save email settings
          </button>
        </div>
      </form>
    </Layout>
  );
}
