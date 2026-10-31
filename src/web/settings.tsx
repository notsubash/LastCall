import type { Reason } from '../core/evidence';
import type { Rule } from '../core/policy/rules';
import { Layout } from './pages';

/** Every Stale reason, in the order the settings page lists them. */
export const REASONS: [Reason, string][] = [
  ['sold out', 'Sold out'],
  ['event sold out', 'Event sold out'],
  ['job closed', 'Job closed'],
  ['event cancelled', 'Event cancelled'],
  ['page gone', 'Page gone'],
  ['page moved', 'Page moved'],
  ['video removed', 'Video removed'],
];

/** The form field for a reason's "Hold automatically" box. */
export const ruleField = (reason: Reason) => `hold:${reason}`;

/** FR-F5: one "Hold automatically" box per reason, all off by default; disabled while the accuracy gate is closed. */
export function SettingsPage(props: { rules: Rule[]; gateOpen: boolean; csrf: string; saved: boolean }) {
  const holds = new Set(props.rules.filter((r) => r.action === 'hold' && r.scopeHost === '').map((r) => r.reason));
  return (
    <Layout title="Settings · Lastcall">
      <nav>
        <a href="/">Timeline</a>
        <a href="/activity">Activity</a>
      </nav>
      <h2>When a link goes stale</h2>
      {props.saved && (
        <p class="notice" role="status">
          Saved.
        </p>
      )}
      <p>
        By default Lastcall notifies you: it emails you and changes nothing in Buffer. Tick a reason to hold those posts
        automatically instead. Lastcall moves the post to your Buffer drafts with a <code>held:</code> tag, and puts it back at
        its time when the link is fresh again.
      </p>
      {!props.gateOpen && (
        <p role="status">Automatic holds are off until Lastcall's accuracy check shows no false Stale verdicts.</p>
      )}
      <form method="post" action="/settings">
        <input type="hidden" name="csrf" value={props.csrf} />
        <fieldset>
          <legend>Hold automatically when</legend>
          {REASONS.map(([reason, label]) => (
            <p>
              <label>
                <input type="checkbox" name={ruleField(reason)} value="1" checked={holds.has(reason)} disabled={!props.gateOpen} />{' '}
                {label}
              </label>
            </p>
          ))}
        </fieldset>
        <button type="submit" disabled={!props.gateOpen}>
          Save
        </button>
      </form>
    </Layout>
  );
}
