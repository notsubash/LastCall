import type { Child } from 'hono/jsx';
import type { FreezeRun } from '../actions/freeze';
import type { Reason } from '../core/evidence';
import type { Rule } from '../core/policy/rules';
import { BoardArt } from './art';
import { Icon, type IconName } from './icons';
import { ChatLogo } from './brands';
import { BUSY, DocLink, Layout, Mark } from './pages';

/** Every Stale reason, in the order the settings page lists them: the reason, its label, what its switch does, its icon. */
export const REASONS: [Reason, string, string, IconName][] = [
  ['sold out', 'Sold out', 'The product has no stock left.', 'shopping-bag'],
  ['event sold out', 'Event sold out', 'No tickets left.', 'ticket'],
  ['job closed', 'Job closed', 'No longer taking applications.', 'briefcase'],
  ['event cancelled', 'Event cancelled', 'The event is off.', 'calendar-x'],
  ['page gone', 'Page gone', '“Not found” twice, 10 minutes apart.', 'file-x'],
  ['page moved', 'Page moved', 'Sends you to a listing or home page, twice, 10 minutes apart.', 'arrow-bend-up-right'],
  ['video removed', 'Video removed', 'Gone from YouTube.', 'video-camera-slash'],
];

/** The form field for a reason's "Hold automatically" switch. */
export const ruleField = (reason: Reason) => `hold:${reason}`;

/** An element ID for a reason's sentence: `aria-describedby` splits on spaces. */
const explainId = (reason: Reason) => `why-${reason.replaceAll(' ', '-')}`;

/** An organization as the Hush section lists it (FR-F6): its upcoming posts in all, and within each shorter window. */
export type FreezeOrg = { id: string; name: string; upcoming: number; frozen: number; within: Record<HushHours, number> };

/** The windows a hush can cover besides the whole 30-day sync window (ADR-0010). */
export const HUSH_HOURS = [24, 72] as const;
type HushHours = (typeof HUSH_HOURS)[number];

/** Which form was just saved, for the "Saved" beside its button. */
export type Saved = 'holds' | 'emails';

const SECTIONS: [string, string, IconName][] = [
  ['holds', 'Holds', 'pause-circle'],
  ['emails', 'Emails', 'envelope-simple'],
  ['chat', 'Team alerts', 'broadcast'],
  ['freeze', 'Hush', 'hush'],
  ['account', 'Account', 'shield-check'],
];

/** While a hush or unhush runs, the page fetches itself every 2 seconds and swaps the `live-` parts. */
const LIVE_REFRESH = '2;url=/settings';
const posts = (n: number) => (n === 1 ? '1 post' : `${n} posts`);

function runLine(run: FreezeRun): string {
  const verb = run.kind === 'freeze' ? 'held' : 'restored';
  if (!run.finished) return `${run.kind === 'freeze' ? 'Hushing' : 'Unhushing'}: ${run.done} of ${run.total} ${verb}.`;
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
        <p>Off: Lastcall emails you. On: it holds the post as a draft and puts it back when the link is fresh.</p>
        <DocLink to="holds">How holds and restores work</DocLink>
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

/** A team-alert webhook as Settings shows it: its service, if known, and a masked name. */
export type WebhookView = { kind: 'discord' | 'slack' | undefined; label: string };

const SERVICE: Record<'discord' | 'slack', { name: string; steps: string[] }> = {
  discord: {
    name: 'Discord',
    steps: ['Open the channel’s settings (the cog beside its name).', 'Integrations, then Webhooks, then New Webhook.', 'Copy Webhook URL, and paste it here.'],
  },
  slack: {
    name: 'Slack',
    steps: ['At api.slack.com/apps, create an app for your workspace.', 'Turn on Incoming Webhooks, then Add New Webhook and pick a channel.', 'Copy the webhook URL, and paste it here.'],
  },
};

const ALERTS_SAID = { connected: 'Connected. Check the channel for the test message.', tested: 'Test message sent.', removed: 'Disconnected.' };

/**
 * ADR-0012, Team alerts: the changes Lastcall emails about, also posted to a Discord or Slack channel. Connecting
 * sends a test message first and keeps the address only if it arrives; once connected only a masked name shows. With
 * script, the field shows the logo of the service it recognises as you paste.
 */
function TeamAlerts({ webhook, error, csrf, saved }: { webhook?: WebhookView; error?: string; csrf: string; saved?: keyof typeof ALERTS_SAID }) {
  return (
    <section id="chat" class="card set-card alerts" aria-labelledby="chat-title">
      <Head id="chat" title="Team alerts" icon="broadcast">
        <p>Tell your team in Discord or Slack the moment a post needs someone, not just your inbox.</p>
        <DocLink to="team-alerts">Setting up team alerts</DocLink>
      </Head>
      {error && (
        <p class="notice notice-bad" role="alert">
          <Icon name="warning-circle" />
          <span>{error}</span>
        </p>
      )}
      {saved && (
        <p class="notice" role="status">
          <Icon name="check-circle" />
          <span>{ALERTS_SAID[saved]}</span>
        </p>
      )}
      {webhook ? (
        <>
          <div class="set-row alerts-on">
            <span class="tile alerts-logo">{webhook.kind ? <ChatLogo kind={webhook.kind} /> : <Icon name="warning-circle" />}</span>
            <div class="set-text">
              <p class="set-name">{webhook.kind ? SERVICE[webhook.kind].name : 'Webhook'}</p>
              <span class="set-desc">{webhook.label}</span>
            </div>
            {webhook.kind && (
              <span class="chip is-fresh">
                <Icon name="check-circle" />
                Connected
              </span>
            )}
          </div>
          <div class="set-foot">
            <p class="set-note">Posts when a post turns Stale, is held, is restored or can’t be restored, and when Lastcall needs you to sign in again.</p>
            <div class="set-act">
              {webhook.kind && (
                <form method="post" action="/settings/webhook/test" {...BUSY}>
                  <input type="hidden" name="csrf" value={csrf} />
                  <button type="submit" class="ghost">
                    <Icon name="paper-plane-tilt" />
                    Send a test
                  </button>
                </form>
              )}
              <form method="post" action="/settings/webhook/remove">
                <input type="hidden" name="csrf" value={csrf} />
                <button type="submit" class="ghost">
                  <Icon name="trash" />
                  Disconnect
                </button>
              </form>
            </div>
          </div>
        </>
      ) : (
        <form method="post" action="/settings/webhook" {...BUSY}>
          <input type="hidden" name="csrf" value={csrf} />
          <div class="alerts-how">
            {(['discord', 'slack'] as const).map((kind) => (
              <div class="alerts-service">
                <p class="alerts-service-name">
                  <ChatLogo kind={kind} />
                  {SERVICE[kind].name}
                </p>
                <ol>
                  {SERVICE[kind].steps.map((step) => (
                    <li>{step}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
          <div class="set-field">
            <label class="set-name" for="webhook-url">
              Webhook URL
            </label>
            <div class="alerts-input" data-kind="">
              <span class="alerts-input-logo" aria-hidden="true">
                <span data-for="discord">
                  <ChatLogo kind="discord" />
                </span>
                <span data-for="slack">
                  <ChatLogo kind="slack" />
                </span>
                <span data-for="">
                  <Icon name="link" />
                </span>
              </span>
              <input id="webhook-url" name="url" type="url" inputmode="url" required autocomplete="off" spellcheck={false} placeholder="https://discord.com/api/webhooks/…" aria-describedby="webhook-kept" />
            </div>
            <p class="set-desc" id="webhook-kept">
              Lastcall sends one test message before it keeps the URL, then keeps it encrypted.
            </p>
          </div>
          <figure class="alerts-preview">
            <figcaption>What your channel sees</figcaption>
            <div class="alerts-msg" aria-hidden="true">
              <span class="alerts-avatar">
                <Mark />
              </span>
              <span class="alerts-msg-text">
                <span class="alerts-who">
                  Lastcall <span class="alerts-bot">APP</span>
                </span>
                <b>Stale: sold out · yourshop.bsky.social</b>
                <span>“Last few tees left, grab yours.” Publishes Fri 14 Nov, 14:30.</span>
                <span class="alerts-ev">Shopify feed: available: false · checked 13:05</span>
              </span>
            </div>
          </figure>
          <div class="set-foot">
            <div class="set-act">
              <button type="submit" class="primary">
                <Icon name="broadcast" />
                Connect
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}

/** FR-F6, shown as Hush: hold an organization's next 24 hours, 72 hours or everything at once, for the moments a queue should stop. */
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
  /** Hush asks first, and for how long (a native popover, no script); a browser without popovers shows the dialog in place. */
  const freeze = (org: FreezeOrg) => {
    const id = `confirm-freeze-${org.id}`;
    const windows: [string, string, number][] = [
      ...HUSH_HOURS.map((h): [string, string, number] => [String(h), `Next ${h} hours`, org.within[h]]),
      ['all', 'Everything, 30 days', org.upcoming],
    ];
    /** The shortest window with something in it is the default, never an empty one. */
    const first = windows.findIndex(([, , n]) => n > 0);
    return (
      <>
        <button type="button" class="solid pop-opener" popovertarget={id} disabled={running}>
          <Icon name="hush" />
          <span class="label">Hush {org.name}</span>
        </button>
        <div id={id} popover="auto" class="dialog" role="dialog" aria-labelledby={`${id}-title`}>
          <div class="dialog-icon">
            <Icon name="hush" />
          </div>
          <h2 id={`${id}-title`}>Hush {org.name}?</h2>
          <p>Posts move to Buffer drafts and wait for Unhush.</p>
          <form method="post" action="/freeze" {...BUSY}>
            <input type="hidden" name="csrf" value={csrf} />
            <input type="hidden" name="org" value={org.id} />
            <fieldset class="hush-windows">
              <legend class="sr">How far ahead</legend>
              {windows.map(([value, label, n], i) => (
                <label class="hush-window">
                  <input type="radio" name="window" value={value} checked={i === first} disabled={n === 0} />
                  <span>{label}</span>
                  <b>{posts(n)}</b>
                </label>
              ))}
            </fieldset>
            <div class="dialog-actions">
              <button type="button" class="ghost pop-keep" popovertarget={id} popovertargetaction="hide" autofocus>
                Keep publishing
              </button>
              <button type="submit" class="primary" disabled={running}>
                <Icon name="hush" />
                Hush
              </button>
            </div>
          </form>
        </div>
      </>
    );
  };
  return (
    <section id="freeze" class="card set-card" aria-labelledby="freeze-title">
      <div class="set-head-art">
        <Head id="freeze" title="Hush" icon="hush">
          <p>
            Bad news, an outage, the wrong mood? Stop the queue in one press. Unhush puts every post back at its time.
          </p>
          <DocLink to="holds#hush">How Hush works</DocLink>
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
                  {run.cancelled ? 'Cancelling after this batch' : run.kind === 'freeze' ? 'Cancel hush' : 'Cancel unhush'}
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
                    <Icon name="hush" />
                    {org.frozen} hushed
                  </span>
                </p>
              </div>
              <div class="org-act">
                {org.upcoming > 0 && freeze(org)}
                {org.frozen > 0 && form('/unfreeze', org, 'Unhush', 'primary', 'arrow-counter-clockwise')}
              </div>
            </li>
          ))}
        </ul>
      )}
      <p class="set-foot set-note">
        Drafts are tagged <code>held: frozen</code>. A post you edit in Buffer meanwhile stays as you left it.
      </p>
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
  /** The team-alert webhook, masked ("Discord webhook …3456"), if one is set. */
  webhook?: WebhookView;
  /** What the team-alert form just did. */
  alertsSaved?: keyof typeof ALERTS_SAID;
  chatError?: string;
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
          <TeamAlerts
            {...(props.webhook !== undefined && { webhook: props.webhook })}
            {...(props.chatError !== undefined && { error: props.chatError })}
            {...(props.alertsSaved !== undefined && { saved: props.alertsSaved })}
            csrf={props.csrf}
          />
          <Freeze orgs={props.orgs} csrf={props.csrf} {...(props.run && { run: props.run })} />
          <Account {...(props.email !== undefined && { email: props.email })} />
        </div>
      </div>
    </Layout>
  );
}
