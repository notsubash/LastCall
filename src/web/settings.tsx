import type { Child } from 'hono/jsx';
import type { FreezeRun } from '../actions/freeze';
import type { Reason } from '../core/evidence';
import type { Rule } from '../core/policy/rules';
import type { TeamKind } from '../db/rules';
import { BoardArt } from './art';
import { Icon, type IconName } from './icons';
import { ChatLogo } from './brands';
import { BUSY, DocLink, Layout, Notice } from './pages';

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
export type Saved = 'holds' | 'emails' | 'prefs';

const SECTIONS: [string, string, IconName][] = [
  ['holds', 'Holds', 'pause-circle'],
  ['emails', 'Emails', 'envelope-simple'],
  ['chat', 'Team alerts', 'broadcast'],
  ['freeze', 'Hush', 'hush'],
  ['prefs', 'Preferences', 'globe'],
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

/**
 * FR-F5: one "Hold automatically" switch per reason, all off by default; disabled while the accuracy gate is closed.
 * "Every reason" above them ticks or clears them all (UI_SCRIPT keeps it in step, part-ticked when only some are on).
 */
function Holds({ rules, gateOpen, csrf, saved }: { rules: Rule[]; gateOpen: boolean; csrf: string; saved: boolean }) {
  const holds = new Set(rules.filter((r) => r.action === 'hold' && r.scopeHost === '').map((r) => r.reason));
  const all = REASONS.every(([reason]) => holds.has(reason));
  return (
    <section id="holds" class="card set-card" aria-labelledby="holds-title">
      <Head id="holds" title="When a link turns Stale" icon="pause-circle">
        <p>Off: Lastcall tells you and changes nothing. On: it holds the post in your Buffer drafts and restores it when the link is Fresh again.</p>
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
          <div class="set-row set-all">
            <span class="tile">
              <Icon name="pause-circle" />
            </span>
            <div class="set-text">
              <label class="set-name" for="hold-all">
                Every reason
              </label>
              <small class="aside" id="hold-all-why">
                Hold any post whose link turns Stale, whatever the reason.
              </small>
            </div>
            <input
              id="hold-all"
              type="checkbox"
              name="holdAll"
              value="1"
              checked={all}
              disabled={!gateOpen}
              aria-describedby="hold-all-why"
              aria-controls={REASONS.map(([reason]) => `box-${explainId(reason)}`).join(' ')}
              data-all="hold-reasons"
            />
          </div>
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
                data-in="hold-reasons"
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

/** Every IANA zone this runtime knows, `zone` selected (and listed even if the runtime doesn't know it). */
function ZoneSelect({ zone, id }: { zone: string; id?: string }) {
  return (
    <select name="timezone" {...(id && { id })}>
      {[...new Set([zone, ...Intl.supportedValuesOf('timeZone')])].map((name) => (
        <option value={name} selected={name === zone}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** The zone Activity, the evidence drawer and the sync times show your times in. Posts keep their channel's zone, as in Buffer. */
function Preferences({ timeZone, csrf, saved }: { timeZone: string; csrf: string; saved: boolean }) {
  return (
    <section id="prefs" class="card set-card" aria-labelledby="prefs-title">
      <Head id="prefs" title="Preferences" icon="globe">
        <p>How Lastcall shows things to you.</p>
      </Head>
      <form method="post" action="/settings/prefs">
        <input type="hidden" name="csrf" value={csrf} />
        <div class="set-row set-pref">
          <div class="set-text">
            <label class="set-name" for="pref-zone">
              Time zone
            </label>
            <small class="aside" id="pref-zone-why">
              For Activity, evidence and sync times. Posts show at their channel’s time, as in Buffer.
            </small>
          </div>
          <ZoneSelect zone={timeZone} id="pref-zone" />
        </div>
        <Foot
          saved={saved}
          button={
            <button type="submit" class="primary">
              Save preferences
            </button>
          }
        />
      </form>
    </section>
  );
}

/**
 * FR-G3 and email off. Email can be switched off only while Discord or Slack is connected, so changes always reach the
 * user somewhere (the server refuses it too). The sign-in-again email still comes: chat can't fix a lost grant.
 * Email off, the email choices are disabled with it (UI_SCRIPT keeps them in step as the box is ticked), and the
 * server keeps the saved choice for when email comes back on.
 */
function Emails({
  digestTimeZone,
  defaultTimeZone,
  emailOff,
  chatConnected,
  csrf,
  saved,
}: {
  digestTimeZone?: string;
  defaultTimeZone: string;
  emailOff: boolean;
  chatConnected: boolean;
  csrf: string;
  saved: boolean;
}) {
  const digest = digestTimeZone !== undefined;
  const zone = digestTimeZone ?? defaultTimeZone;
  const off = emailOff && chatConnected;
  return (
    <section id="emails" class="card set-card" aria-labelledby="emails-title">
      <Head id="emails" title="Emails" icon="envelope-simple">
        <p>When Lastcall emails you that a post changed, or whether it tells you in Discord or Slack instead.</p>
      </Head>
      <form method="post" action="/settings/email">
        <input type="hidden" name="csrf" value={csrf} />
        <div class="set-row set-off">
          <span class="tile">
            <Icon name="broadcast" />
          </span>
          <div class="set-text">
            <label class="set-name" for="email-off">
              Send changes to Discord or Slack only
            </label>
            <small class="aside" id="email-off-why">
              {chatConnected ? (
                'No more emails about your posts. Lastcall still emails you if it loses access to Buffer, since a chat message can’t reconnect it.'
              ) : (
                <>
                  <a href="#chat">Connect Discord or Slack first</a>, so changes still reach you. Lastcall still emails you if it loses access to Buffer.
                </>
              )}
            </small>
          </div>
          <input
            id="email-off"
            type="checkbox"
            name="off"
            value="1"
            checked={off}
            disabled={!chatConnected}
            aria-describedby="email-off-why"
            aria-controls="email-when"
            data-disables="email-when"
          />
        </div>
        <fieldset class="email-when" id="email-when" disabled={off}>
          <legend class="sr">Email me about changes</legend>
          <p class="set-cap" aria-hidden="true">
            Email me about changes
          </p>
          <p class="set-cap email-off-note">Emails are off. Changes go to Discord or Slack instead.</p>
          <label class="set-row set-radio" for="digest-0">
            <input id="digest-0" type="radio" name="digest" value="0" checked={!digest} />
            <span class="set-name">As they happen</span>
          </label>
          <div class="set-row set-radio set-digest">
            <input id="digest-1" type="radio" name="digest" value="1" checked={digest} />
            <label class="set-name" for="digest-1">
              Once a day, at 08:00
            </label>
            <label class="zone">
              <span>Time zone</span>
              <ZoneSelect zone={zone} />
            </label>
          </div>
        </fieldset>
        <Foot
          note="The sign-in-again email always goes out at once, never in the daily email."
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

/** A connected team-alert webhook as Settings shows it: a masked name, and whether Lastcall can still read it. */
export type WebhookView = { label: string; readable: boolean };
/** What a team-alert form just did, and to which service. */
export type AlertsSaved = { said: keyof typeof ALERTS_SAID; kind: TeamKind };

/** The avatar Discord messages carry (src/notify/webhook.ts); Slack shows the app's own icon, so its steps link this to upload. */
const AVATAR = '/brand/lastcall-avatar-1024.png';

const SERVICE: Record<TeamKind, { name: string; example: string; steps: Child[] }> = {
  discord: {
    name: 'Discord',
    example: 'https://discord.com/api/webhooks/…',
    steps: ['Open the channel’s settings (the cog beside its name).', 'Choose Integrations, then Webhooks, then New Webhook.', 'Choose Copy Webhook URL, and paste it here.'],
  },
  slack: {
    name: 'Slack',
    example: 'https://hooks.slack.com/services/…',
    steps: [
      <>
        At{' '}
        <a href="https://api.slack.com/apps?new_app=1" target="_blank" rel="noopener noreferrer">
          api.slack.com/apps
        </a>
        , choose Create New App, then From scratch. Name it Lastcall, pick your workspace, and choose
        Create App.
      </>,
      <>
        Optional: under Basic Information, Display Information, set the app icon to{' '}
        <a href={AVATAR} download>
          Lastcall’s icon
        </a>
        , so alerts show who sent them.
      </>,
      'Choose Incoming Webhooks, and turn on Activate Incoming Webhooks.',
      'Choose Add New Webhook to Workspace, pick the channel, and choose Authorize. For a private channel, join it first.',
      'Copy the new URL under Webhook URLs for Your Workspace (it starts https://hooks.slack.com/services/), and paste it here.',
    ],
  },
};

const ALERTS_SAID = { connected: 'Connected. Check the channel for the test message.', tested: 'Test message sent.', removed: 'Disconnected.' };

/** One service's row: connected (its masked name, Send a test, Disconnect) or a field to connect it. */
function TeamService({ kind, webhook, error, saved, csrf }: { kind: TeamKind; webhook?: WebhookView | undefined; error?: string | undefined; saved?: AlertsSaved | undefined; csrf: string }) {
  const { name, example, steps } = SERVICE[kind];
  const field = `webhook-${kind}`;
  return (
    <div class="alerts-row" id={`alerts-${kind}`}>
      <div class="alerts-row-head">
        <span class="tile alerts-logo">
          <ChatLogo kind={kind} />
        </span>
        <div class="set-text">
          <p class="set-name">{name}</p>
          <span class="set-desc">{webhook ? webhook.label : 'Not connected'}</span>
        </div>
        {webhook?.readable && (
          <span class="chip is-fresh">
            <Icon name="check-circle" />
            Connected
          </span>
        )}
      </div>
      {error && (
        <Notice tone="problem" title="Not connected.">
          {error}
        </Notice>
      )}
      {saved?.kind === kind && <Notice tone="done" title={ALERTS_SAID[saved.said]} />}
      {webhook ? (
        <div class="alerts-actions">
          {webhook.readable && (
            <form method="post" action="/settings/webhook/test" {...BUSY}>
              <input type="hidden" name="csrf" value={csrf} />
              <input type="hidden" name="kind" value={kind} />
              <button type="submit" class="ghost small">
                <Icon name="paper-plane-tilt" />
                Send a test
              </button>
            </form>
          )}
          <form method="post" action="/settings/webhook/remove">
            <input type="hidden" name="csrf" value={csrf} />
            <input type="hidden" name="kind" value={kind} />
            <button type="submit" class="ghost small">
              <Icon name="trash" />
              Disconnect
            </button>
          </form>
        </div>
      ) : (
        <form class="alerts-connect" method="post" action="/settings/webhook" {...BUSY}>
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="kind" value={kind} />
          <label class="sr" for={field}>
            {name} webhook URL
          </label>
          <div class="alerts-input">
            <span class="alerts-input-logo" aria-hidden="true">
              <Icon name="link" />
            </span>
            <input
              id={field}
              name="url"
              type="url"
              inputmode="url"
              required
              autocomplete="off"
              spellcheck={false}
              placeholder={example}
              data-error={`Paste your ${name} webhook URL. It starts with ${example.slice(0, -1)}`}
            />
            <button type="submit" class="primary">
              Connect
            </button>
          </div>
          <details class="alerts-how">
            <summary>Where do I find this?</summary>
            <ol>
              {steps.map((step) => (
                <li>{step}</li>
              ))}
            </ol>
          </details>
        </form>
      )}
    </div>
  );
}

/**
 * ADR-0012, Team alerts: the changes Lastcall emails about, also posted to Discord, Slack, or both. Each service is
 * connected on its own; connecting sends a test message first and keeps the address only if it arrives, and once
 * connected only a masked name shows.
 */
function TeamAlerts({ webhooks, error, csrf, saved }: { webhooks: Partial<Record<TeamKind, WebhookView>>; error?: { kind: TeamKind; why: string }; csrf: string; saved?: AlertsSaved }) {
  return (
    <section id="chat" class="card set-card alerts" aria-labelledby="chat-title">
      <Head id="chat" title="Team alerts" icon="broadcast">
        <p>Tell your team in Discord, Slack or both the moment a post needs someone, not only your inbox.</p>
        <DocLink to="team-alerts">Setting up team alerts</DocLink>
      </Head>
      {(['discord', 'slack'] as const).map((kind) => (
        <TeamService kind={kind} webhook={webhooks[kind]} error={error?.kind === kind ? error.why : undefined} saved={saved} csrf={csrf} />
      ))}
      <figure class="alerts-preview">
        <figcaption>What your channel sees</figcaption>
        <div class="alerts-msg" aria-hidden="true">
          <span class="alerts-avatar"><img src={AVATAR} alt="" width="40" height="40" /></span>
          <span class="alerts-msg-text">
            <span class="alerts-who">
              Lastcall <span class="alerts-bot">APP</span>
            </span>
            <b>Stale: “Last few tees left, grab yours.” · sold out</b>
            <span>The link in this post is Stale: sold out. The post is still scheduled, and Lastcall hasn’t changed anything in Buffer.</span>
            <span>yourshop.bsky.social · Fri 14 Nov, 14:30</span>
            <span class="alerts-ev">Shopify feed: available: false · checked 13:05</span>
            <span>
              Link: <span class="alerts-link">yourshop.com/products/tee</span>
            </span>
            <span class="alerts-link">Hold this post</span>
          </span>
        </div>
      </figure>
      <p class="set-foot">Lastcall posts here when a post turns Stale, is held, is restored or can’t be restored, and when Lastcall needs you to sign in again.</p>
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
          <span class="set-name">Download my data</span>
          <small class="set-desc">A JSON file of everything Lastcall keeps about you: posts, links and what was read, holds, settings and activity. Never your tokens.</small>
        </div>
        <a class="button" href="/account/export" download>
          <Icon name="file-text" />
          Download my data
        </a>
      </div>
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
  /** The zone the user's times show in (Preferences); the digest's zone starts here too. */
  timeZone: string;
  /** The user switched alert and digest emails off (honoured only while a chat webhook is connected). */
  emailOff?: boolean;
  orgs: FreezeOrg[];
  run?: FreezeRun;
  email?: string;
  /** The connected team-alert webhooks, by service, masked ("Discord webhook …3456"). None when left out. */
  webhooks?: Partial<Record<TeamKind, WebhookView>>;
  /** What a team-alert form just did, and to which service. */
  alertsSaved?: AlertsSaved;
  /** Why a webhook wasn't connected, and for which service. */
  chatError?: { kind: TeamKind; why: string };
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
            defaultTimeZone={props.timeZone}
            emailOff={props.emailOff ?? false}
            chatConnected={Object.keys(props.webhooks ?? {}).length > 0}
            csrf={props.csrf}
            saved={props.saved === 'emails'}
          />
          <TeamAlerts
            webhooks={props.webhooks ?? {}}
            {...(props.chatError !== undefined && { error: props.chatError })}
            {...(props.alertsSaved !== undefined && { saved: props.alertsSaved })}
            csrf={props.csrf}
          />
          <Freeze orgs={props.orgs} csrf={props.csrf} {...(props.run && { run: props.run })} />
          <Preferences timeZone={props.timeZone} csrf={props.csrf} saved={props.saved === 'prefs'} />
          <Account {...(props.email !== undefined && { email: props.email })} />
        </div>
      </div>
    </Layout>
  );
}
