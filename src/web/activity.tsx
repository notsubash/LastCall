import { reasonWords } from '../core/evidence';
import type { ActivityRow, IgnoredLink, LinkCheck, WatchedLink } from '../db/activity';
import type { VerdictValue } from '../core/verdict/decide';
import { Icon, type IconName } from './icons';
import { curly, Layout, zoned, zonedTime } from './pages';

// The Activity page reads like a status page for the queue: one line for its state now, a row of daily bars for each
// watched link, then the history of what Lastcall did, by day.

const HISTORY_DAYS = 30;
const DAY_MS = 24 * 60 * 60_000;

export type DayBar = { day: string; verdict?: VerdictValue; reason?: string };

/** Worst first. Checking is a Stale verdict waiting on its confirming check, so it ranks just below Stale. */
const RANK: Record<VerdictValue, number> = { stale: 3, checking: 2, cant_check: 1, fresh: 0 };

/** The first instant of the oldest day in a `days`-long window that ends today (UTC). Read a day earlier for a zone ahead of UTC. */
export function windowStart(now: Date, days = HISTORY_DAYS): Date {
  return new Date(Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`) - (days - 1) * DAY_MS);
}

/**
 * One bar per day in the user's zone, oldest first, ending today there: the worst verdict of the day and its latest
 * reason, if any check.
 */
export function dayBars(checks: LinkCheck[], now: Date, days = HISTORY_DAYS, zone = 'UTC'): DayBar[] {
  const today = Date.parse(`${zoned(now, zone).day}T00:00:00Z`);
  const bars: DayBar[] = Array.from({ length: days }, (_, i) => ({ day: new Date(today - (days - 1 - i) * DAY_MS).toISOString().slice(0, 10) }));
  const index = new Map(bars.map((bar, i) => [bar.day, i]));
  for (const check of checks) {
    const bar = bars[index.get(zoned(check.decidedAt, zone).day) ?? -1];
    if (!bar || (bar.verdict && RANK[check.verdict] < RANK[bar.verdict])) continue;
    bar.verdict = check.verdict;
    if (check.verdict === 'fresh' || !check.reason) delete bar.reason;
    else bar.reason = check.reason;
  }
  return bars;
}

/** The whole-number percent of checked days that were all Fresh, rounded down; undefined if no day was checked. */
export function freshShare(bars: DayBar[]): number | undefined {
  const checked = bars.filter((bar) => bar.verdict);
  if (checked.length === 0) return undefined;
  return Math.floor((100 * checked.filter((bar) => bar.verdict === 'fresh').length) / checked.length);
}

type Tone = 'fresh' | 'stale' | 'quiet';

/** The queue's state now, in one line. */
export function queueState(links: WatchedLink[]): { tone: Tone; words: string } {
  const count = (test: (v?: VerdictValue) => boolean) => links.filter((link) => test(link.current?.verdict)).length;
  const stale = count((v) => v === 'stale');
  const cantCheck = count((v) => v === 'cant_check');
  const pending = count((v) => v === undefined || v === 'checking');
  const links_ = (n: number) => (n === 1 ? '1 link' : `${n} links`);
  if (links.length === 0) return { tone: 'quiet', words: 'No links in your upcoming posts to watch yet' };
  if (stale > 0) return { tone: 'stale', words: `${links_(stale)} ${stale === 1 ? 'is' : 'are'} Stale` };
  if (cantCheck > 0) return { tone: 'quiet', words: `Lastcall can't check ${links_(cantCheck)}; the rest are Fresh` };
  if (pending > 0) return { tone: 'quiet', words: `Checking ${links_(pending)}; the rest are Fresh` };
  return { tone: 'fresh', words: 'All watched links are Fresh' };
}

const TONE_ICON: Record<Tone, IconName> = { fresh: 'check-circle', stale: 'warning-circle', quiet: 'question' };

const STATUS: Record<VerdictValue | 'none', { words: string; chip: string; icon: IconName }> = {
  stale: { words: 'Stale', chip: 'is-stale', icon: 'warning-circle' },
  checking: { words: 'Checking', chip: 'is-pending', icon: 'circle-notch' },
  cant_check: { words: "Can't check", chip: 'is-query', icon: 'question' },
  none: { words: 'Not checked yet', chip: 'is-pending', icon: 'hourglass-medium' },
  fresh: { words: 'Fresh', chip: 'is-fresh', icon: 'check-circle' },
};
const ORDER: (VerdictValue | 'none')[] = ['stale', 'checking', 'cant_check', 'none', 'fresh'];
const BAR_WORDS: Record<VerdictValue, string> = { fresh: 'Fresh', stale: 'Stale', cant_check: 'Can’t check', checking: 'Checking' };

const KIND_ICON: Record<string, IconName> = {
  hold: 'pause-circle', hold_tagless: 'pause-circle', freeze: 'hush', unfreeze: 'arrow-counter-clockwise',
  restore: 'arrow-counter-clockwise', release: 'hand-palm', hold_released: 'hand-palm',
  check: 'magnifying-glass', verdict_changed: 'pulse', link_ignored: 'eye-slash', link_watched: 'link',
  sync_started: 'arrows-clockwise', sync_finished: 'arrows-clockwise', reconciled: 'check',
  post_new: 'file-text', post_edited: 'file-text', post_links_changed: 'link', post_due_moved: 'clock', post_left_queue: 'file-text',
  channel_disconnected: 'link-break', email_sent: 'envelope-simple', chat_posted: 'paper-plane-tilt', token_refreshed: 'lock-simple', grant_status: 'lock-simple',
  sample_created: 'flask', tag_created: 'tag',
};

/** The icon for an activity kind. Anything that failed, or might not have happened, gets the warning. */
export function kindIcon(kind: string): IconName {
  if (/_(failed|uncertain)$/.test(kind) || kind === 'cant_restore') return 'warning-circle';
  return KIND_ICON[kind] ?? 'info';
}

type LogEntry = { time: string; kind: string; message: string; repeats: number };

/** Activity by day in the user's zone, newest first. Runs of the same message read as one line with a count: nothing is dropped. */
export function activityDays(rows: ActivityRow[], zone = 'UTC'): { day: string; entries: LogEntry[] }[] {
  const days = new Map<string, LogEntry[]>();
  for (const row of rows) {
    const { day, time } = zoned(new Date(row.at), zone);
    const entries = days.get(day) ?? [];
    const last = entries.at(-1);
    if (last?.message === row.message && last.kind === row.kind) last.repeats += 1;
    else entries.push({ time, kind: row.kind, message: row.message, repeats: 1 });
    days.set(day, entries);
  }
  return [...days].map(([day, entries]) => ({ day, entries }));
}

type EntryTone = 'held' | 'fresh' | 'stale' | 'quiet' | 'accent';
export type Importance = { important: boolean; tone?: EntryTone; chip?: string };

/** What Lastcall did for you, what went wrong, and what it told you: highlighted with a chip. */
const KEY_KINDS: Record<string, { tone: EntryTone; chip: string }> = {
  hold: { tone: 'held', chip: 'Held' },
  hold_tagless: { tone: 'held', chip: 'Held' },
  freeze: { tone: 'held', chip: 'Hushed' },
  unfreeze: { tone: 'fresh', chip: 'Unhushed' },
  restore: { tone: 'fresh', chip: 'Restored' },
  release: { tone: 'quiet', chip: 'Released' },
  hold_released: { tone: 'quiet', chip: 'Released' },
  hold_skipped: { tone: 'quiet', chip: 'Not held' },
  hold_uncertain: { tone: 'quiet', chip: 'Unconfirmed' },
  restore_uncertain: { tone: 'quiet', chip: 'Unconfirmed' },
  hold_failed: { tone: 'stale', chip: 'Needs you' },
  restore_failed: { tone: 'stale', chip: 'Needs you' },
  cant_restore: { tone: 'stale', chip: 'Needs you' },
  sync_failed: { tone: 'stale', chip: 'Needs you' },
  grant_status: { tone: 'stale', chip: 'Needs you' },
  channel_disconnected: { tone: 'stale', chip: 'Needs you' },
  email_sent: { tone: 'accent', chip: 'Emailed' },
  chat_posted: { tone: 'accent', chip: 'Posted' },
};
/** Worth seeing but not a status: your own choices and Lastcall's follow-ups. */
const PLAIN_KINDS = new Set(['link_ignored', 'link_watched', 'sample_created', 'reconciled', 'tag_created']);
const VERDICT_TONE: Record<string, { tone: EntryTone; chip: string }> = {
  Stale: { tone: 'stale', chip: 'Stale' },
  Fresh: { tone: 'fresh', chip: 'Fresh' },
  "Can't check": { tone: 'quiet', chip: 'Can’t check' },
  Checking: { tone: 'quiet', chip: 'Checking' },
};

/**
 * Whether an entry stands out, by its kind. A verdict change is always important; its chip is the new verdict, which
 * checkJob writes as "changed from X to Y (reason)". Anything else, checks, syncs and post changes among them, is routine.
 */
export function importance({ kind, message }: { kind: string; message: string }): Importance {
  if (kind === 'verdict_changed') {
    const to = VERDICT_TONE[/ to (.+?) \(/.exec(message)?.[1] ?? ''];
    return to ? { important: true, ...to } : { important: true };
  }
  const key = KEY_KINDS[kind];
  if (key) return { important: true, ...key };
  return { important: PLAIN_KINDS.has(kind) };
}

/** A run this long of routine entries folds into one line you can open. */
const RUN_FOLD = 3;
export type HistoryItem = { entry: LogEntry } | { run: LogEntry[] };

/**
 * The history by day. Important only (the default) leaves routine entries out and counts the rows it hid; everything
 * keeps them, folding each run of RUN_FOLD or more into one item.
 */
export function historyDays(rows: ActivityRow[], showAll: boolean, zone = 'UTC'): { day: string; items: HistoryItem[]; hidden: number }[] {
  return activityDays(rows, zone).map(({ day, entries }) => {
    if (!showAll) {
      const routine = entries.filter((entry) => !importance(entry).important);
      return {
        day,
        items: entries.filter((entry) => importance(entry).important).map((entry) => ({ entry })),
        hidden: routine.reduce((n, entry) => n + entry.repeats, 0),
      };
    }
    const items: HistoryItem[] = [];
    let run: LogEntry[] = [];
    const flush = () => {
      if (run.length >= RUN_FOLD) items.push({ run });
      else items.push(...run.map((entry) => ({ entry })));
      run = [];
    };
    for (const entry of entries) {
      if (importance(entry).important) {
        flush();
        items.push({ entry });
      } else run.push(entry);
    }
    flush();
    return { day, items, hidden: 0 };
  });
}

const dayLabel = (day: string, weekday = false) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(weekday && { weekday: 'short' }) });

function LinkToggle({ matchKey, csrf, watch }: { matchKey: string; csrf?: string; watch: boolean }) {
  if (!csrf) return null;
  return (
    <form method="post" action={watch ? '/links/watch' : '/links/ignore'}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="matchKey" value={matchKey} />
      <button type="submit" class={watch ? 'small ghost' : 'small ghost ignore-btn'} data-tip={watch ? 'Count this link toward its posts again' : 'Stop counting this link on every post that has it'}>
        <Icon name={watch ? 'arrow-counter-clockwise' : 'eye-slash'} />
        <span class="toggle-word">{watch ? 'Watch again' : 'Ignore'}</span>
      </button>
    </form>
  );
}

/** The link itself, opening in a new tab: host and path as its text, the full URL as its title. A bare host gets https. */
function LinkName({ matchKey, meta }: { matchKey: string; meta: string }) {
  return (
    <span class="watch-name">
      <a class="watch-url" href={/^https?:\/\//i.test(matchKey) ? matchKey : `https://${matchKey}`} target="_blank" rel="noopener noreferrer" title={matchKey}>
        {matchKey.replace(/^https?:\/\/(www\.)?/, '')}
        <span class="sr"> (opens in a new tab)</span>
      </a>
      <span class="watch-meta">{meta}</span>
    </span>
  );
}

const cap = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const onPosts = (n: number) => (n === 1 ? 'On 1 post' : `On ${n} posts`);

/** One line per link: its status, the link, the bars, the share of fresh days, Ignore. Phones wrap it to two. */
function LinkRow({ link, now, zone, index, csrf }: { link: WatchedLink; now: Date; zone: string; index: number; csrf?: string }) {
  const bars = dayBars(link.checks, now, HISTORY_DAYS, zone);
  const share = freshShare(bars);
  const status = STATUS[link.current?.verdict ?? 'none'];
  const tally = (['fresh', 'stale', 'cant_check', 'checking'] as const)
    .map((v) => [BAR_WORDS[v], bars.filter((bar) => bar.verdict === v).length] as const)
    .filter(([, n]) => n > 0)
    .map(([words, n]) => `${n} ${words.toLowerCase()}`);
  const unchecked = bars.filter((bar) => !bar.verdict).length;
  if (unchecked > 0) tally.push(`${unchecked} not checked`);
  return (
    <li class="watch" style={`--row: ${index}`}>
      <span class={`chip ${status.chip}`}>
        <Icon name={status.icon} spin={link.current?.verdict === 'checking'} />
        {curly(status.words)}
      </span>
      <LinkName matchKey={link.matchKey} meta={onPosts(link.posts)} />
      <div class="bars" role="img" aria-label={`Last ${HISTORY_DAYS} days: ${tally.join(', ')}`}>
        {bars.map((bar, i) => (
          <span
            class={`bar ${bar.verdict ? `v-${bar.verdict}` : 'v-none'}`}
            style={`--i: ${i}`}
            data-tip={`${dayLabel(bar.day)}: ${bar.verdict ? BAR_WORDS[bar.verdict] : 'Not checked'}`}
            {...(bar.reason && { 'data-tip-sub': curly(cap(reasonWords(bar.reason))) })}
          />
        ))}
      </div>
      <span class="watch-share">
        {share === undefined ? (
          'No checks yet'
        ) : (
          <>
            {share}%<span class="sr"> of checked days</span> fresh
          </>
        )}
      </span>
      <LinkToggle matchKey={link.matchKey} csrf={csrf} watch={false} />
    </li>
  );
}

const TONE_CHIP: Record<EntryTone, string> = { held: 'is-held', accent: 'is-held', fresh: 'is-fresh', stale: 'is-stale', quiet: 'is-query' };
const entries_ = (n: number) => (n === 1 ? '1 routine entry' : `${n} routine entries`);

function LogLine({ entry }: { entry: LogEntry }) {
  const { important, tone, chip } = importance(entry);
  const icon = kindIcon(entry.kind);
  return (
    <li class={important ? `log-key t-${tone ?? 'plain'}` : 'log-routine'}>
      <time class="log-time">{entry.time}</time>
      <span class="log-kind">
        <Icon name={icon} />
      </span>
      <span class="log-entry">
        {curly(entry.message)}
        {entry.repeats > 1 && <span class="repeats">×{entry.repeats}</span>}
      </span>
      {chip && tone && <span class={`chip ${TONE_CHIP[tone]}`}>{chip}</span>}
    </li>
  );
}

/**
 * The empty board: Lastcall's mark beside a departures board whose slots are still dashed, the lifted square about
 * to drop into the first one. One stroke weight; the slots flicker in turn and the square bobs (no motion if reduced).
 */
function EmptyBoard({ heading, children }: { heading: string; children: unknown }) {
  const rows = [44, 80, 116];
  return (
    <div class="empty-state card">
      <svg class="empty-board" viewBox="0 0 320 160" aria-hidden="true" focusable="false">
        <rect class="eb-frame" x="90" y="20" width="220" height="120" rx="12" />
        {rows.map((y, r) => (
          <g>
            <line class="eb-label" x1="108" y1={y} x2={r === 1 ? 138 : 148} y2={y} />
            {Array.from({ length: 8 }, (_, i) => (
              <rect class="eb-slot" x={164 + i * 17} y={y - 10} width="9" height="20" rx="2" style={`--i: ${r * 8 + i}`} />
            ))}
          </g>
        ))}
        <rect class="eb-block" x="18" y="88" width="24" height="24" rx="6" />
        <rect class="eb-block" x="18" y="116" width="24" height="24" rx="6" />
        <rect class="eb-block" x="46" y="116" width="24" height="24" rx="6" />
        <rect class="eb-gap" x="47" y="89" width="22" height="22" rx="5" />
        <g transform="rotate(12 66 88)">
          <rect class="eb-lift" x="54" y="76" width="24" height="24" rx="6" />
        </g>
      </svg>
      <div>
        <h3>{heading}</h3>
        {children}
      </div>
    </div>
  );
}

export function ActivityPage({
  links,
  ignored = [],
  rows,
  now,
  showAll = false,
  csrf,
  notice,
  zone = 'UTC',
}: {
  links: WatchedLink[];
  ignored?: IgnoredLink[];
  rows: ActivityRow[];
  now: Date;
  showAll?: boolean;
  csrf?: string;
  notice?: string;
  /** The zone the user's times show in (Settings → Preferences). */
  zone?: string;
}) {
  const state = queueState(links);
  const sorted = [...links].sort(
    (a, b) => ORDER.indexOf(a.current?.verdict ?? 'none') - ORDER.indexOf(b.current?.verdict ?? 'none') || a.matchKey.localeCompare(b.matchKey),
  );
  const lastCheck = links.reduce<Date | undefined>((max, link) => (link.current && (!max || link.current.decidedAt > max) ? link.current.decidedAt : max), undefined);
  return (
    <Layout title="Activity · Lastcall" nav="activity">
      <header class="page-head">
        <div>
          <h1>Activity</h1>
          <p>What Lastcall saw each day, and what it did.</p>
        </div>
      </header>
      {notice === 'ignored' && (
        <p class="notice">
          <Icon name="eye-slash" />
          <span>
            <b>Link ignored.</b> It no longer counts toward its posts’ badges.
          </span>
        </p>
      )}
      {notice === 'watching' && (
        <p class="notice">
          <Icon name="check-circle" />
          <span>
            <b>Watching this link again.</b> It counts toward its posts’ badges.
          </span>
        </p>
      )}

      <section class={`status-banner tone-${state.tone}`} aria-labelledby="queue-state">
        <span class="status-icon">
          <Icon name={TONE_ICON[state.tone]} />
        </span>
        <div>
          <h2 id="queue-state">{curly(state.words)}</h2>
          <p>
            {links.length === 0 ? (
              'Schedule a post with a link to start.'
            ) : (
              <>
                {links.length === 1 ? '1 watched link' : `${links.length} watched links`}
                {lastCheck && (
                  <>
                    {' · last check '}
                    <time datetime={lastCheck.toISOString()}>{zonedTime(lastCheck, zone)}</time>
                  </>
                )}
              </>
            )}
          </p>
        </div>
      </section>

      <section class="watched" aria-labelledby="watched-head">
        <div class="section-head">
          <h2 id="watched-head">Watched links</h2>
          {sorted.length > 0 && (
            <ul class="legend" aria-label="Key">
              <li><span class="bar v-fresh" />Fresh</li>
              <li><span class="bar v-stale" />Stale</li>
              <li><span class="bar v-cant_check" />Can’t check</li>
              <li><span class="bar v-none" />Not checked</li>
            </ul>
          )}
        </div>
        {sorted.length === 0 ? (
          <EmptyBoard heading="The board is empty">
            <p>Each scheduled link gets a row, and a bar for every day it’s checked.</p>
            <a class="button primary arrow" href="/try/real">
              Create a sample post
              <Icon name="arrow-right" />
            </a>
          </EmptyBoard>
        ) : (
          <>
            <p class="quiet">One bar per day for the last 30 days (14 on a phone), today on the right. Each bar shows the day’s worst verdict. Hover for details.</p>
            <ul class="watch-list card">
              {sorted.map((link, index) => (
                <LinkRow link={link} now={now} zone={zone} index={index} csrf={csrf} />
              ))}
            </ul>
          </>
        )}
      </section>

      {ignored.length > 0 && (
        <section class="watched" aria-labelledby="ignored-head">
          <div class="section-head">
            <h2 id="ignored-head">Ignored links</h2>
          </div>
          <p class="quiet">Lastcall isn’t checking these. Watch one again and it counts toward its posts.</p>
          <ul class="watch-list card">
            {ignored.map((link) => (
              <li class="watch is-quiet">
                <LinkName matchKey={link.matchKey} meta={onPosts(link.posts)} />
                <LinkToggle matchKey={link.matchKey} csrf={csrf} watch />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section class="history" aria-labelledby="history-head">
        <div class="section-head">
          <h2 id="history-head">History</h2>
          {rows.length > 0 && (
            <nav class="view-switch" aria-label="History view" data-keep-place="history">
              <a href="/activity" aria-current={showAll ? undefined : 'true'}>Show important only</a>
              <a href="/activity?show=all" aria-current={showAll ? 'true' : undefined}>Show everything</a>
            </nav>
          )}
        </div>
        {rows.length === 0 ? (
          sorted.length === 0 ? (
            <p class="quiet">Nothing yet. Lastcall’s actions show here for 30 days.</p>
          ) : (
            <EmptyBoard heading="Nothing yet">
              <p>Lastcall’s actions show here for 30 days.</p>
            </EmptyBoard>
          )
        ) : (
          <>
            <p class="quiet">
              Times are in {zone}. <a href="/settings#prefs">Change it in Preferences</a>.
            </p>
            {historyDays(rows, showAll, zone).map(({ day, items, hidden }) => (
              <section class="log-day" id={`day-${day}`}>
                <h3>
                  <time datetime={day}>{dayLabel(day, true)}</time>
                </h3>
                <ul class="log">
                  {items.map((item) =>
                    'entry' in item ? (
                      <LogLine entry={item.entry} />
                    ) : (
                      <li class="log-run">
                        <details>
                          <summary>
                            <Icon name="caret-right" />
                            {entries_(item.run.reduce((n, e) => n + e.repeats, 0))}
                            <span class="log-span">
                              {item.run.at(-1)!.time}–{item.run[0]!.time}
                            </span>
                          </summary>
                          <ul class="log">
                            {item.run.map((entry) => (
                              <LogLine entry={entry} />
                            ))}
                          </ul>
                        </details>
                      </li>
                    ),
                  )}
                  {hidden > 0 && (
                    <li class="log-hidden">
                      <a href={`/activity?show=all#day-${day}`}>{entries_(hidden)}</a> not shown: checks, syncs and post changes
                    </li>
                  )}
                </ul>
              </section>
            ))}
          </>
        )}
      </section>
    </Layout>
  );
}
