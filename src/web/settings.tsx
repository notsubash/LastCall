import type { Child } from 'hono/jsx';
import type { FreezeRun } from '../actions/freeze';
import type { Reason } from '../core/evidence';
import type { Rule } from '../core/policy/rules';
import { BoardArt } from './art';
import { Icon, type IconName } from './icons';
import { BUSY, Layout } from './pages';

/** Every Stale reason, in the order the settings page lists them: the reason, its label, what its switch does, its icon. */
export const REASONS: [Reason, string, string, IconName][] = [
  ['sold out', 'Sold out', 'Holds a post when the product it links to has no stock left.', 'shopping-bag'],
  ['event sold out', 'Event sold out', 'Holds a post when the event it links to has no tickets left.', 'ticket'],
  ['job closed', 'Job closed', 'Holds a post when the job it links to stops taking applications.', 'briefcase'],
  ['event cancelled', 'Event cancelled', 'Holds a post when the event it links to is cancelled.', 'calendar-x'],
  ['page gone', 'Page gone', 'Holds a post when its link answers “not found” on two checks at least 10 minutes apart.', 'file-x'],
  ['page moved', 'Page moved', 'Holds a post when its link redirects to a listing or home page on two checks at least 10 minutes apart.', 'arrow-bend-up-right'],
  ['video removed', 'Video removed', 'Holds a post when the video it links to is no longer on YouTube.', 'video-camera-slash'],
];

/** The form field for a reason's "Hold automatically" switch. */
export const ruleField = (reason: Reason) => `hold:${reason}`;

/** An element ID for a reason's sentence: `aria-describedby` splits on spaces. */
const explainId = (reason: Reason) => `why-${reason.replaceAll(' ', '-')}`;

/** An organization as the freeze section lists it (FR-F6). */
export type FreezeOrg = { id: string; name: string; upcoming: number; frozen: number };

/** Which form was just saved, for the "Saved" beside its button. */
export type Saved = 'holds' | 'emails';

const SECTIONS: [string, string, IconName][] = [
  ['holds', 'Holds', 'pause-circle'],
  ['emails', 'Emails', 'envelope-simple'],
  ['freeze', 'Freeze', 'snowflake'],
  ['account', 'Account', 'shield-check'],
];

/** While a freeze or unfreeze runs, the page fetches itself every 2 seconds and swaps the `live-` parts. */
const LIVE_REFRESH = '2;url=/settings';
const posts = (n: number) => (n === 1 ? '1 post' : `${n} posts`);

function runLine(run: FreezeRun): string {
  const verb = run.kind === 'freeze' ? 'held' : 'restored';
  if (!run.finished) return `${run.kind === 'freeze' ? 'Freezing' : 'Unfreezing'}: ${run.done} of ${run.total} ${verb}.`;
  const parts = [`${run.done} of ${posts(run.total)} ${verb}.`];
  if (run.cancelled) parts.push('Cancelled.');
  if (run.skipped > 0) parts.push(`${posts(run.skipped)} left as ${run.skipped === 1 ? 'it was' : 'they were'}: see Activity.`);
  if (run.error) parts.push(run.error);
  return parts.join(' ');
}

/** A card's foot: an optional note on the left, the "Saved" line and the form's button on the right. */
function Foot({ note, saved, button }: { note?: string; saved: boolean; button: Child }) {
  return (
    <div class="set-foot">
      {note && <p class="set-note">{note}</p>}
      <div class="set-act">
        {saved && (
          <span class="saved" role="status">
            <Icon name="check" />
            Saved
          </span>
        )}
        {button}
      </div>
    </div>
  );
}

function Head({ id, title, icon, children }: { id: string; title: string; icon: IconName; children?: Child }) {
  return (
    <header class="set-head">
      <h2 id={`${id}-title`}>
        <span class="tile">
          <Icon name={icon} />
        </span>
        {title}
      </h2>
      {children}
    </header>
  );
}

/** FR-F5: one "Hold automatically" switch per reason, all off by default; disabled while the accuracy gate is closed. */
function Holds({ rules, gateOpen, csrf, saved }: { rules: Rule[]; gateOpen: boolean; csrf: string; saved: boolean }) {
  const holds = new Set(rules.filter((r) => r.action === 'hold' && r.scopeHost === '').map((r) => r.reason));
  return (
    <section id="holds" class="card set-card" aria-labelledby="holds-title">
      <Head id="holds" title="When a link goes stale" icon="pause-circle">
        <p>
          By default Lastcall only emails you. Turn a reason on to hold those posts as Buffer drafts tagged <code>held:</code>, and put them back at their time
          when the link is fresh.
        </p>
      </Head>
      {!gateOpen && (
        <p class="notice set-gate" role="status">
          <Icon name="lock-simple" />
          Automatic holds are off until Lastcall’s accuracy check shows no false Stale verdicts.
        </p>
      )}
      <form method="post" action="/settings">
        <input type="hidden" name="csrf" value={csrf} />
        <fieldset>
          <legend class="sr">Hold automatically when</legend>
          <p class="set-cap" aria-hidden="true">
            Hold automatically when
          </p>
          {REASONS.map(([reason, label, explains, icon]) => (
            <div class="set-row">
              <span class="tile">
                <Icon name={icon} />
              </span>
              <div class="set-text">
                <label class="set-name" for={`box-${explainId(reason)}`}>
                  {label}
                </label>
                <small class="aside" id={explainId(reason)}>
                  {explains}
                </small>
              </div>
              <input
                id={`box-${explainId(reason)}`}
                type="checkbox"
                name={ruleField(reason)}
                value="1"
                checked={holds.has(reason)}
                disabled={!gateOpen}
                aria-describedby={explainId(reason)}
              />
            </div>
          ))}
        </fieldset>
        <Foot
          saved={saved}
          button={
            <button type="submit" class="primary" disabled={!gateOpen}>
              Save hold rules
            </button>
          }
        />
      </form>
    </section>
  );
}

function Emails({ digestTimeZone, defaultTimeZone, csrf, saved }: { digestTimeZone?: string; defaultTimeZone: string; csrf: string; saved: boolean }) {
  const digest = digestTimeZone !== undefined;
  const zone = digestTimeZone ?? defaultTimeZone;
  return (
    <section id="emails" class="card set-card" aria-labelledby="emails-title">
      <Head id="emails" title="Emails" icon="envelope-simple">
        <p>How Lastcall tells you a post changed.</p>
      </Head>
      <form method="post" action="/settings/email">
        <input type="hidden" name="csrf" value={csrf} />
        <fieldset>
          <legend class="sr">Tell me about changes</legend>
          <label class="set-row set-radio" for="digest-0">
            <input id="digest-0" type="radio" name="digest" value="0" checked={!digest} />
            <span class="set-name">As they happen</span>
          </label>
          <div class="set-row set-radio set-digest">
            <input id="digest-1" type="radio" name="digest" value="1" checked={digest} />
            <label class="set-name" for="digest-1">
              In one email a day, at 08:00
            </label>
            <label class="zone">
              <span>Time zone</span>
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
        <Foot
          note="The reconnect email always goes out at once."
          saved={saved}
          button={
            <button type="submit" class="primary">
              Save email settings
            </button>
          }
        />
      </form>
    </section>
  );
}

/** FR-F6: hold everything in an organization at once, for the moments a whole queue should stop. */
function Freeze({ orgs, run, csrf }: { orgs: FreezeOrg[]; run?: FreezeRun; csrf: string }) {
  const running = run?.finished === false;
  const form = (action: string, org: FreezeOrg, verb: string, kind: string, icon: IconName) => (
    <form method="post" action={action} {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="org" value={org.id} />
      <button type="submit" class={kind} disabled={running}>
        <Icon name={icon} />
        <span class="label">
          {verb} {org.name}
        </span>
      </button>
    </form>
  );
  /** Freeze asks first (a native popover, no script); a browser without popovers shows the dialog's form button in place. */
  const freeze = (org: FreezeOrg) => {
    const id = `confirm-freeze-${org.id}`;
    return (
      <>
        <button type="button" class="solid pop-opener" popovertarget={id} disabled={running}>
          <Icon name="snowflake" />
          <span class="label">Freeze {org.name}</span>
        </button>
        <div id={id} popover="auto" class="dialog" role="dialog" aria-labelledby={`${id}-title`}>
          <div class="dialog-icon">
            <Icon name="snowflake" />
          </div>
          <h2 id={`${id}-title`}>Freeze {org.name}?</h2>
          <p>
            Its {posts(org.upcoming)} in the next 30 days move to your Buffer drafts with a <code>held: frozen</code> tag and won’t publish until you unfreeze.
          </p>
          <div class="dialog-actions">
            <button type="button" class="ghost pop-keep" popovertarget={id} popovertargetaction="hide" autofocus>
              Keep publishing
            </button>
            <form method="post" action="/freeze" {...BUSY}>
              <input type="hidden" name="csrf" value={csrf} />
              <input type="hidden" name="org" value={org.id} />
              <button type="submit" class="primary" disabled={running}>
                <Icon name="snowflake" />
                Freeze {posts(org.upcoming)}
              </button>
            </form>
          </div>
        </div>
      </>
    );
  };
  return (
    <section id="freeze" class="card set-card" aria-labelledby="freeze-title">
      <div class="set-head-art">
        <Head id="freeze" title="Freeze" icon="snowflake">
          <p>
            Hold everything an organization has scheduled in the next 30 days, as drafts tagged <code>held: frozen</code>. Unfreeze puts each post back at its
            time.
          </p>
        </Head>
        <BoardArt />
      </div>
      {run && (
        <div class={running ? 'run is-running' : 'run'}>
          <div id="live-run" class="run-state">
            <p role="status" data-say>
              <Icon name={running ? 'circle-notch' : 'check-circle'} spin={running} />
              {runLine(run)}
            </p>
            {running && <progress value={run.done} max={run.total} aria-label="Posts done so far" />}
          </div>
          <div id="live-cancel" class="run-cancel">
            {running && (
              <form method="post" action="/freeze/cancel">
                <input type="hidden" name="csrf" value={csrf} />
                <button type="submit" class="small" disabled={run.cancelled}>
                  {run.cancelled ? 'Cancelling after this batch' : `Cancel ${run.kind}`}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
      {orgs.length === 0 ? (
        <p class="set-empty">
          No organizations yet. <a href="/">Reload the timeline</a> to sync.
        </p>
      ) : (
        <ul class="orgs">
          {orgs.map((org) => (
            <li id={`live-org-${org.id}`} class="set-row org">
              <div class="set-text">
                <h3 class="set-name">{org.name}</h3>
                <p class="org-count">
                  <span>
                    <Icon name="calendar-dots" />
                    {posts(org.upcoming)} upcoming
                  </span>{' '}
                  <span class="dot" aria-hidden="true">
                    ·
                  </span>{' '}
                  <span class={org.frozen > 0 ? 'is-frozen' : ''}>
                    <Icon name="snowflake" />
                    {posts(org.frozen)} frozen
                  </span>
                </p>
              </div>
              <div class="org-act">
                {org.upcoming > 0 && freeze(org)}
                {org.frozen > 0 && form('/unfreeze', org, 'Unfreeze', 'primary', 'arrow-counter-clockwise')}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p class="set-foot set-note">Posts you change in Buffer while frozen stay as you left them. Posts held for another reason stay held.</p>
    </section>
  );
}

function Account({ email }: { email?: string }) {
  return (
    <section id="account" class="card set-card set-danger" aria-labelledby="account-title">
      <Head id="account" title="Account" icon="shield-check">
        {email ? (
          <p>
            Signed in with Buffer as <strong>{email}</strong>.
          </p>
        ) : (
          <p>Signed in with Buffer.</p>
        )}
      </Head>
      <div class="set-row">
        <div class="set-text">
          <span class="set-name">Disconnect and delete my data</span>
          <small class="set-desc">
            Removes your tokens, posts, checks, holds, settings and activity log from Lastcall.
          </small>
        </div>
        <a class="button danger" href="/account/delete">
          <Icon name="trash" />
          Delete my data
        </a>
      </div>
    </section>
  );
}

export function SettingsPage(props: {
  rules: Rule[];
  gateOpen: boolean;
  csrf: string;
  saved?: Saved;
  digestTimeZone?: string;
  defaultTimeZone: string;
  orgs: FreezeOrg[];
  run?: FreezeRun;
  email?: string;
}) {
  const running = props.run?.finished === false;
  return (
    <Layout title="Settings · Lastcall" nav="settings" {...(props.email !== undefined && { email: props.email })} {...(running && { refresh: LIVE_REFRESH })}>
      <div class="page-head">
        <div>
          <h1>Settings</h1>
          <p>What Lastcall does when a link stops being true.</p>
        </div>
      </div>
      <div class="settings">
        <nav class="set-tabs" aria-label="Settings sections">
          {SECTIONS.map(([id, label, icon]) => (
            <a href={`#${id}`}>
              <Icon name={icon} />
              {label}
            </a>
          ))}
        </nav>
        <div class="set-body">
          <Holds rules={props.rules} gateOpen={props.gateOpen} csrf={props.csrf} saved={props.saved === 'holds'} />
          <Emails
            {...(props.digestTimeZone !== undefined && { digestTimeZone: props.digestTimeZone })}
            defaultTimeZone={props.defaultTimeZone}
            csrf={props.csrf}
            saved={props.saved === 'emails'}
          />
          <Freeze orgs={props.orgs} csrf={props.csrf} {...(props.run && { run: props.run })} />
          <Account {...(props.email !== undefined && { email: props.email })} />
        </div>
      </div>
    </Layout>
  );
}
