import { reasonWords } from '../core/evidence';
import { heldTagName } from '../core/edits/edits';
import { FEED_CHECKERS, route } from '../core/url/links';
import { postVerdict } from '../core/verdict/decide';
import type { LinkEvidence } from '../db/checks';
import type { TimelineRow } from '../db/queue';
import { Icon, type IconName } from './icons';
import { BUSY, curly, DocLink, Layout, Notice, type Tone, zoned, zonedTime } from './pages';
import { readsLabel, ReadsChip } from './coverage';
import { Brand } from './brands';
import { serviceName } from './service';
import { SYNC_WINDOW_MS } from '../sync/sync';

export type Badge = 'Not checked yet' | 'No link' | 'Fresh' | 'Stale' | "Can't check" | 'Checking' | 'Held';
export type DayGroup = { day: string; label: string; rows: TimelineRow[] };
export type Summary = {
  counts: Record<Badge, number>;
  lastSyncAt?: Date;
  nextSyncAt?: Date;
  nextCheckAt?: Date;
  lastSyncFailed: boolean;
  /** Buffer answered the app-open sync 429: about this many minutes until it may sync again. */
  rateLimitedMinutes?: number;
  /** A sync of this user is running right now. */
  syncing?: boolean;
  /** How long until Sync with Buffer may run again (the app-open pause). */
  syncWait?: number;
  /** The budget has paused app-open syncs, and so Sync with Buffer. */
  syncPaused?: boolean;
};

export const BADGES: Badge[] = ['Stale', 'Held', "Can't check", 'Checking', 'Not checked yet', 'Fresh', 'No link'];

const VERDICT_BADGE: Record<ReturnType<typeof postVerdict>, Badge> = {
  no_link: 'No link',
  unchecked: 'Not checked yet',
  fresh: 'Fresh',
  stale: 'Stale',
  cant_check: "Can't check",
  checking: 'Checking',
};

/** The `?notice=` codes the hold and restore routes redirect with. Any other value shows nothing. */
/**
 * What a Timeline action says afterwards: its tone, a headline that says what happened, and what it means or what to do
 * next. `info` is for "nothing went wrong, and here's why nothing happened"; `problem` only when something failed.
 */
const NOTICES = {
  held: ['done', 'Held.', 'It’s in your Buffer drafts and won’t publish. Lastcall puts it back when the link is Fresh again.'],
  restored: ['done', 'Restored.', 'It’s back in your Buffer queue at its original time.'],
  released: ['info', 'Released.', 'You changed this post in Buffer, so Lastcall let go of its hold and touched nothing.'],
  restored_slot: ['done', 'Restored to the next free slot.', 'Its original time had passed or was too close, so it took the next slot in its channel’s schedule.'],
  cant_restore: ['problem', 'Couldn’t restore this post.', 'It’s safe in your Buffer drafts. The reason is on the post below.'],
  ignored: ['done', 'Link ignored.', 'It no longer counts toward the post’s badge.'],
  watching: ['done', 'Watching this link again.', 'It counts toward the post’s badge again.'],
  changed: ['info', 'This post changed in Buffer.', 'Lastcall didn’t act on it. Reload to see the latest, then try again.'],
  not_stale: ['info', 'Nothing to hold.', 'Only Stale posts can be held, and this one isn’t Stale now.'],
  already_held: ['info', 'Already held.', 'This post is already in your Buffer drafts.'],
  not_held: ['info', 'Not held any more.', 'Reload to see where this post is now.'],
  failed: ['problem', 'Buffer didn’t confirm the change.', 'Nothing is lost: Lastcall checks the post again within a minute and this page updates.'],
  sample_created: ['done', 'Sample post created.', 'Press Open demo shop on the post, then break the item with the Lastcall demo control at the bottom of its page. Keep this tab open to watch the post turn Stale, then Held.'],
  samples_deleted: ['done', 'Sample posts deleted.', 'They’re gone from your Buffer queue.'],
  checked: ['done', 'Checked your links.', ''],
  swapped: ['done', 'Link swapped.', 'The post is back at its original time, with the new link.'],
  swapped_slot: ['done', 'Link swapped.', 'The post took the next free slot in its channel’s schedule, with the new link.'],
  swap_not_fresh: ['problem', 'Nothing changed.', 'The new link isn’t Fresh either. Try another link.'],
  swap_cant_check: ['problem', 'Nothing changed.', 'Lastcall couldn’t confirm the new link is Fresh. Try another, or edit the post in Buffer.'],
  swap_bad_url: ['problem', 'That isn’t a web address.', 'Nothing changed. Paste a full link, starting with https://, and try again.'],
  swap_same_url: ['info', 'That’s the link the post has now.', 'Nothing changed. Paste the new link you want in its place.'],
  swap_wait: ['info', 'One moment.', 'A link was swapped less than 30 seconds ago. Try again shortly.'],
  swap_not_a_link: ['info', 'Nothing changed.', 'Only the Stale link of a held post can be swapped.'],
  swap_other_stale: ['info', 'Nothing changed.', 'Another link in this post is Stale too, so one swap wouldn’t make it true. Edit the post in Buffer.'],
  swap_in_card: ['info', 'Edit this link in Buffer.', 'It’s also in the post’s link card, which Lastcall never changes.'],
  swap_not_in_text: ['info', 'Edit this link in Buffer.', 'It isn’t in the post’s words (it may be in a link card), so Lastcall can’t swap it.'],
  check_wait: ['info', 'Checked a moment ago.', 'Links were checked less than 5 minutes ago. The button shows when you can check again.'],
  synced: ['done', 'Synced with Buffer.', 'This is your queue for the next 30 days, as Buffer has it now.'],
  sync_wait: ['info', 'Synced a moment ago.', 'Lastcall syncs at most once every 5 minutes, so every user gets a fair share of the Buffer allowance. The button shows when you can sync again.'],
  sync_paused: ['info', 'Syncing is paused for now.', 'Lastcall’s shared Buffer allowance is nearly used up. Holds and restores still work, and syncing resumes on its own.'],
} as const satisfies Record<string, readonly [Tone, string, string]>;
export type NoticeCode = keyof typeof NOTICES;

/** "Check links now" runs at most this often per user. */
const CHECK_EVERY_MS = 5 * 60_000;

/** How long until the user may check links again: 0 when they may now. */
export function checkWaitMs(lastAt: number | undefined, now: Date): number {
  return lastAt === undefined ? 0 : Math.max(0, lastAt + CHECK_EVERY_MS - now.getTime());
}

/** A live hold in `held` wins; otherwise the post verdict. A failed hold shows the verdict. */
export function badgeFor(row: TimelineRow): Badge {
  if (row.hold?.state === 'held') return 'Held';
  return VERDICT_BADGE[postVerdict(row.linkVerdicts)];
}

/** A formatter in `timeZone`, or in UTC if Buffer sent a zone this runtime doesn't know. */
function formatter(timeZone: string, options: Intl.DateTimeFormatOptions, locale = 'en-GB'): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone });
  } catch {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  }
}

const HH_MM: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
const YMD: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };

/** Rows grouped by their day in each row's channel timezone; days in order, rows in `dueAt` order within a day. */
export function groupByDay(rows: TimelineRow[]): DayGroup[] {
  const groups = new Map<string, TimelineRow[]>();
  const sorted = [...rows].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  for (const row of sorted) {
    const day = formatter(row.timezone, YMD, 'en-CA').format(new Date(row.dueAt));
    groups.set(day, [...(groups.get(day) ?? []), row]);
  }
  const label = formatter('UTC', { weekday: 'long', day: 'numeric', month: 'long' });
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, dayRows]) => ({ day, label: label.format(new Date(`${day}T12:00:00Z`)), rows: dayRows }));
}

function badgeText(row: TimelineRow, badge: Badge): string {
  if (badge === 'Stale') return `Stale: ${row.staleReason ?? ''}`;
  if (badge === 'Checking') return 'Checking again in 10 min';
  if (badge === 'Held' && row.hold) {
    const was = formatter(row.timezone, { day: 'numeric', month: 'short', ...HH_MM }).format(new Date(row.hold.originalDueAt));
    return `Held: ${row.hold.reason === 'frozen' ? 'hushed' : row.hold.reason}, was ${was}`;
  }
  return badge;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** The pre-flight window (FR-D4), shown as Last call. */
const LAST_CALL_MS = 20 * MINUTE_MS;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** How soon a post publishes, in words. */
export function dueIn(now: Date, dueAt: string): string {
  const ms = Date.parse(dueAt) - now.getTime();
  if (ms <= 0) return 'now';
  if (ms < MINUTE_MS) return 'in under a minute';
  if (ms < HOUR_MS) return `in ${plural(Math.floor(ms / MINUTE_MS), 'minute')}`;
  if (ms < 2 * DAY_MS) return `in ${plural(Math.floor(ms / HOUR_MS), 'hour')}`;
  return `in ${plural(Math.floor(ms / DAY_MS), 'day')}`;
}

/** How long ago something happened, in words. A time a moment ahead (clock skew) is "just now". */
export function ago(now: Date, at: Date): string {
  const ms = now.getTime() - at.getTime();
  if (ms < MINUTE_MS) return 'just now';
  if (ms < HOUR_MS) return `${plural(Math.floor(ms / MINUTE_MS), 'minute')} ago`;
  if (ms < DAY_MS) return `${plural(Math.floor(ms / HOUR_MS), 'hour')} ago`;
  return `${plural(Math.floor(ms / DAY_MS), 'day')} ago`;
}

/** What happens to this post if nobody touches it. Fresh posts say nothing: only trouble earns a line. */
export function stakes(row: TimelineRow, badge: Badge, now: Date): string | undefined {
  if (badge === 'Stale') return `It publishes ${dueIn(now, row.dueAt)} unless you hold it.`;
  if (badge === 'Held') {
    if (row.hold?.reason === 'frozen') return "It won't publish until you unhush.";
    const wait = row.restoreWait;
    const at = wait && formatter(row.timezone, HH_MM).format(new Date(wait.at));
    if (wait?.kind === 'paused') return `Automatic restores on sample posts are paused until ${at} (3 a day). Restore it by hand any time.`;
    if (wait?.kind === 'confirming') return `Fresh again. One more check at ${at}, then Lastcall puts it back.`;
    return "It won't publish. Lastcall puts it back when the link is Fresh again.";
  }
  return badge === "Can't check" ? "Lastcall won't act on this post." : undefined;
}


/** One link of one post on the calendar: `index` is its place in the post's links (its evidence). An ignored link is shown and not tracked. */
export type CalendarLink = { postId: string; index: number; time: string; host: string; badge: Badge; ignored?: true };
export type CalendarDay = { day: string; today: boolean; inMonth: boolean; past: boolean; links: CalendarLink[] };
/** One month as a calendar: whole weeks, Monday first, and where to go from it. */
export type CalendarMonth = {
  /** "YYYY-MM" shown. */
  month: string;
  /** The current month, in the queue's zone. */
  thisMonth: string;
  prev: string;
  next: string;
  days: CalendarDay[];
  /** The first post with a link after the last day shown, to jump to. */
  nextPost?: { month: string; dueAt: string; timezone: string };
};

/** A link's own badge: Held while its post is held, otherwise its latest verdict. */
function linkBadge(row: TimelineRow, link: LinkEvidence): Badge {
  if (row.hold?.state === 'held') return 'Held';
  return link.verdict ? VERDICT_BADGE[link.verdict.verdict] : 'Not checked yet';
}

/** "YYYY-MM" a month away from `month`. */
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

/**
 * One month in `zone` as whole weeks, Monday first: each day with the counted links shared that day, in time order. A
 * post already due (a held post past its time) shows today. `month` is "YYYY-MM"; anything else means this month.
 */
export function calendarMonth(rows: TimelineRow[], now: Date, month?: string, zone = rows[0]?.timezone ?? 'UTC'): CalendarMonth {
  const key = (at: Date, tz: string) => formatter(tz, YMD, 'en-CA').format(at);
  const today = key(now, zone);
  const thisMonth = today.slice(0, 7);
  const shown = month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? month : thisMonth;
  const [y, m] = shown.split('-').map(Number) as [number, number];
  const first = Date.UTC(y, m - 1, 1);
  const last = Date.UTC(y, m, 0);
  const start = first - ((new Date(first).getUTCDay() + 6) % 7) * DAY_MS;
  const end = last + ((7 - new Date(last).getUTCDay()) % 7) * DAY_MS;
  const days: CalendarDay[] = [];
  for (let t = start; t <= end; t += DAY_MS) {
    const day = new Date(t).toISOString().slice(0, 10);
    days.push({ day, today: day === today, inMonth: day.startsWith(shown), past: day < today, links: [] });
  }
  const byDay = new Map(days.map((d) => [d.day, d]));
  const lastDay = days[days.length - 1]!.day;
  const sorted = [...rows].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
  let nextPost: CalendarMonth['nextPost'];
  for (const row of sorted) {
    const links = row.links ?? [];
    if (links.length === 0) continue;
    const at = new Date(row.dueAt);
    const dayKey = at < now ? today : key(at, row.timezone);
    if (!nextPost && dayKey > lastDay) nextPost = { month: dayKey.slice(0, 7), dueAt: row.dueAt, timezone: row.timezone };
    const day = byDay.get(dayKey);
    if (!day) continue;
    const time = formatter(row.timezone, HH_MM).format(at);
    links.forEach((link, index) => {
      const host = (URL.parse(link.resolvedUrl ?? link.displayUrl)?.hostname ?? link.displayUrl).replace(/^www\./, '');
      day.links.push({
        postId: row.postId,
        index,
        time,
        host,
        badge: link.ignored ? 'Not checked yet' : linkBadge(row, link),
        ...(link.ignored && { ignored: true as const }),
      });
    });
  }
  return { month: shown, thisMonth, prev: shiftMonth(shown, -1), next: shiftMonth(shown, 1), days, ...(nextPost && { nextPost }) };
}

/** A day heading, with "Today" or "Tomorrow" in the row's own time zone. */
export function dayLabel(group: DayGroup, now: Date): string {
  const zone = group.rows[0]?.timezone ?? 'UTC';
  const on = (at: Date) => formatter(zone, YMD, 'en-CA').format(at);
  if (group.day === on(now)) return `Today, ${group.label}`;
  return group.day === on(new Date(now.getTime() + DAY_MS)) ? `Tomorrow, ${group.label}` : group.label;
}

/** Excerpts are stored as the first 80 characters, so a longer post stops mid-word or mid-link. */
const EXCERPT_CHARS = 80;

export type ExcerptPart = { text: string; link?: true; marked?: true };

/**
 * A post's text for display: each link without its scheme, finished from `hosts` if the excerpt cut it inside the host,
 * and marked if it is one of `staleUrls`. Only the display changes: the post's text is never touched.
 */
export function excerptParts(excerpt: string, hosts: string[], staleUrls: string[]): ExcerptPart[] {
  const cut = [...excerpt].length >= EXCERPT_CHARS;
  const parts: ExcerptPart[] = [];
  let at = 0;
  for (const match of excerpt.matchAll(/https?:\/\/\S+/g)) {
    if (match.index > at) parts.push({ text: excerpt.slice(at, match.index) });
    const url = match[0];
    at = match.index + url.length;
    const shown = url.replace(/^https?:\/\//, '');
    const cutHere = cut && at === excerpt.length;
    const text = cutHere ? `${hosts.find((h) => h.startsWith(shown)) ?? shown}…` : shown;
    const marked = staleUrls.some((stale) => url.startsWith(stale) || (cutHere && stale.startsWith(url)));
    parts.push({ text, link: true, ...(marked && { marked: true as const }) });
  }
  if (at < excerpt.length) parts.push({ text: `${excerpt.slice(at)}${cut ? '…' : ''}` });
  return parts;
}

/** The post's own words, as written. Links show without their scheme; the Stale one is underlined in the status colour. */
function Excerpt({ parts }: { parts: ExcerptPart[] }) {
  const last = parts.length - 1;
  return (
    <p class="excerpt">
      {parts.map((part, i) => {
        const cut = i === last && part.text.endsWith('…');
        const text = cut ? part.text.slice(0, -1) : part.text;
        const shown = part.marked ? <span class="mark">{text}</span> : part.link ? <span class="url">{text}</span> : text;
        return cut ? (
          <>
            {shown}
            <span class="cut">…</span>
          </>
        ) : (
          shown
        );
      })}
    </p>
  );
}

/** A link's verdict in words: the badge, and the reason when there is one. */
function verdictText(link: LinkEvidence): string {
  if (!link.verdict) return 'Not checked yet';
  const badge = VERDICT_BADGE[link.verdict.verdict];
  return link.verdict.reason ? `${badge}: ${link.verdict.reason}` : badge;
}

/** Who said it, as a person would name it. Unknown sources keep their own name. */
const SOURCE_NAME: Record<string, string> = {
  'shopify-feed': 'the shop’s product feed',
  woocommerce: 'the shop’s product data',
  'youtube-oembed': 'YouTube',
  greenhouse: 'the job board',
  lever: 'the job board',
  ashby: 'the job board',
  smartrecruiters: 'the job board',
  recruitee: 'the job board',
  jsonld: 'the page’s structured data',
  'page-hints': 'the page’s text',
  http: 'the page',
  shortener: 'the short link',
};
/** "11:58 UTC on 30 Oct", in the user's zone. */
const at = (when: Date, zone: string) => {
  const { day, time, name } = zoned(when, zone);
  return `${time} ${name} on ${formatter('UTC', { day: 'numeric', month: 'short' }).format(new Date(`${day}T12:00:00Z`))}`;
};
const cap = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/**
 * What Lastcall read for a link, in one sentence, from stored fields only: the evidence its verdict rests on (the one
 * at the tier it used), what that said and when, and the verdict.
 */
export function evidenceSentence(link: LinkEvidence, zone = 'UTC'): string {
  const v = link.verdict;
  if (!v) return 'Not checked yet.';
  if (v.needsConfirmation) return `The page looked gone at ${at(v.needsConfirmation, zone)}. Lastcall checks again before calling it Stale.`;
  if (v.verdict === 'cant_check') return `Lastcall couldn’t read this link at ${at(v.decidedAt, zone)}: ${reasonWords(v.reason)}.`;
  const e = link.evidence.find((x) => x.tier === v.tierUsed) ?? link.evidence[0];
  if (!e) return `${verdictText(link)} at ${at(v.decidedAt, zone)}.`;
  if (v.verdict === 'fresh' && v.tierUsed === 3) return `The page loaded at ${at(e.fetchedAt, zone)}. It says nothing about stock or status.`;
  return `${cap(SOURCE_NAME[e.source] ?? e.source)} said “${e.detail}” at ${at(e.fetchedAt, zone)}, so this link is ${verdictText(link)}.`;
}

/**
 * One source Lastcall read for a link (FR-H2: tier, source, says, detail, excerpt, fetched, each labelled). The detail
 * leads; what the source says is a chip; the tier is a strength (more bars, more trusted), never a step number.
 */
function SourceCard({ e, used, zone }: { e: LinkEvidence['evidence'][number]; used: boolean; zone: string }) {
  return (
    <li class={`ev-src${used ? ' is-used' : ''}`}>
      <div class="ev-src-head">
        <p class="ev-src-name">{cap(SOURCE_NAME[e.source] ?? e.source)}</p>
        {used ? (
          <span class="ev-used">
            <Icon name="seal-check" />
            Decided the verdict
          </span>
        ) : (
          e.tier === 4 && <span class="ev-hint">Hint only, never decides</span>
        )}
      </div>
      <dl class="evidence">
        <div class="ev-detail">
          <dt>Detail</dt>
          <dd>{e.detail}</dd>
        </div>
        <div class={`ev-says-chip says-${e.says}`}>
          <dt>Says</dt>
          <dd>{e.says}</dd>
        </div>
        <div class="ev-raw">
          <dt>Excerpt</dt>
          <dd class="raw">{e.rawExcerpt}</dd>
        </div>
        <div class="ev-meta ev-tier" data-tier={e.tier}>
          <dt>Tier</dt>
          <dd>{e.tier}</dd>
        </div>
        <div class="ev-meta">
          <dt>Source</dt>
          <dd>{e.source}</dd>
        </div>
        <div class="ev-meta">
          <dt>Fetched</dt>
          <dd>{zonedTime(e.fetchedAt, zone)}</dd>
        </div>
      </dl>
    </li>
  );
}

const VERDICT_ICON: Record<string, IconName> = { fresh: 'check-circle', stale: 'warning-circle', cant_check: 'question', checking: 'hourglass-medium' };

/**
 * One link of a post (FR-H2): the sentence first, then the details behind it (where it redirects, what reads it,
 * every piece of evidence the verdict cites, conflicts, a notice), and "Ignore link" (FR-F4) while it still counts.
 */
function LinkFacts({ postId, link, csrf, zone }: { postId: string; link: LinkEvidence; csrf: string; zone: string }) {
  const redirect = link.resolvedUrl && link.resolvedUrl !== link.displayUrl ? link.resolvedUrl : undefined;
  const value = link.verdict?.verdict;
  // The source the verdict rests on leads; everything else Lastcall read follows, strongest tier first.
  const decider = link.verdict?.tierUsed ? link.evidence.find((e) => e.tier === link.verdict!.tierUsed) : undefined;
  const others = link.evidence.filter((e) => e !== decider);
  return (
    <section class={`link-evidence v-${link.ignored ? 'ignored' : (value ?? 'none')}`}>
      <div class="ev-head">
        <a class="ev-url" href={link.displayUrl} target="_blank" rel="noopener noreferrer">
          {link.displayUrl}
          <Icon name="arrow-square-out" />
          <span class="sr"> (opens in a new tab)</span>
        </a>
      </div>
      <p class="ev-says">
        <Icon name={link.ignored ? 'eye-slash' : (VERDICT_ICON[value ?? ''] ?? 'clock')} />
        <span>{link.ignored ? 'It no longer counts toward this post’s badge.' : curly(evidenceSentence(link, zone))}</span>
      </p>
      {link.ignored && <p class="ev-ignored">Ignored</p>}
      {link.verdict?.notice && <p class="ev-note">Notice: {link.verdict.notice}</p>}
      <details class="ev-more">
        <summary>
          How Lastcall read it
          {link.evidence.length > 0 && <span class="ev-count">{link.evidence.length === 1 ? '1 source' : `${link.evidence.length} sources`}</span>}
        </summary>
        <dl class="ev-facts">
          {redirect && (
            <div class="ev-fact-wide">
              <dt>Redirects to</dt>
              <dd class="ev-wrap">
                <a href={redirect} target="_blank" rel="noopener noreferrer">
                  {redirect}
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt>Read by</dt>
            <dd>
              <ReadsChip reads={readsLabel(link)} />
            </dd>
          </div>
          <div>
            <dt>Checked</dt>
            <dd>{link.verdict ? `Last checked ${zonedTime(link.verdict.decidedAt, zone)}` : 'Not checked yet'}</dd>
          </div>
        </dl>
        {decider && (
          <ul class="ev-trail">
            <SourceCard e={decider} used zone={zone} />
          </ul>
        )}
        {others.length > 0 && (
          <>
            <p class="ev-also">{decider ? 'Also read' : 'What Lastcall read'}</p>
            <ul class="ev-trail">
              {others.map((e) => (
                <SourceCard e={e} used={false} zone={zone} />
              ))}
            </ul>
          </>
        )}
        {link.verdict && link.verdict.conflicts.length > 0 && (
          <div class="ev-conflicts">
            <p class="ev-sub">
              <Icon name="warning-circle" />
              Conflicts
            </p>
            <ul>
              {link.verdict.conflicts.map((conflict) => (
                <li>{conflict}</li>
              ))}
            </ul>
          </div>
        )}
      </details>
      {link.ignored ? (
        <form method="post" action={`/posts/${encodeURIComponent(postId)}/watch`}>
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="matchKey" value={link.displayUrl} />
          <button type="submit" class="small ghost">
            <Icon name="arrow-counter-clockwise" />
            Watch again
          </button>
        </form>
      ) : (
        <form method="post" action={`/posts/${encodeURIComponent(postId)}/ignore`}>
          <input type="hidden" name="csrf" value={csrf} />
          <input type="hidden" name="matchKey" value={link.displayUrl} />
          <button type="submit" class="small ghost ignore-btn">
            <Icon name="eye-slash" />
            Ignore link
          </button>
        </form>
      )}
    </section>
  );
}

/** Buffer doesn't document an address for one post, so this opens Buffer and says exactly where the post is. */
function OpenBuffer({ row }: { row: TimelineRow }) {
  const held = row.hold?.state === 'held';
  return (
    <p class="ev-buffer">
      <a class="button small" href="https://publish.buffer.com" target="_blank" rel="noopener noreferrer">
        <Icon name="arrow-square-out" />
        Open Buffer
      </a>
      <span>
        {held
          ? `In ${row.channelName}’s drafts, tagged ${heldTagName(row.hold!.reason)}`
          : `In ${row.channelName}’s queue, ${formatter(row.timezone, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(row.dueAt))}`}
      </span>
    </p>
  );
}

/** The post's counted links that are Stale: a swap is offered only when there is exactly one. */
const staleCount = (row: TimelineRow) => (row.links ?? []).filter((l) => !l.ignored && l.verdict?.verdict === 'stale').length;

/**
 * Quick Swap (ADR-0009): give a held post a new link. Lastcall checks it, and only if it's Fresh swaps it into the
 * post's words in Buffer and puts the post back at its time. Nothing else in the post changes.
 */
function SwapLink({ holdId, link, csrf }: { holdId: number; link: string; csrf: string }) {
  const id = `swap-${holdId}-${safeId(link)}`;
  return (
    <form class="swap" method="post" action={`/holds/${holdId}/swap`} {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      <input type="hidden" name="oldUrl" value={link} />
      <label for={id}>
        <Icon name="swap" />
        Swap in another link
      </label>
      <p class="swap-why" id={`${id}-why`}>
        Lastcall checks it first. If it’s Fresh, the post gets the new link and goes back to its time. Nothing else in the post changes.
      </p>
      <div class="swap-row">
        <input id={id} name="newUrl" type="url" inputmode="url" required placeholder="https://" autocomplete="off" data-error="Paste the new link, starting with https://." aria-describedby={`${id}-why`} />
        <button type="submit" class="primary small">
          Check and swap
        </button>
      </div>
    </form>
  );
}

/** Why the post has its badge: each link, then where the post is in Buffer. Open when the page was asked for it. */
function EvidenceDrawer({ row, csrf, open, zone }: { row: TimelineRow; csrf: string; open: boolean; zone: string }) {
  const cut = [...row.excerpt].length >= EXCERPT_CHARS;
  return (
    <details {...(open && { open: true })}>
      <summary>Show evidence</summary>
      <div class="drawer">
        {row.links!.map((link) => (
          <>
            <LinkFacts postId={row.postId} link={link} csrf={csrf} zone={zone} />
            {row.hold?.state === 'held' && link.verdict?.verdict === 'stale' && !link.ignored && staleCount(row) === 1 && <SwapLink holdId={row.hold.id} link={link.displayUrl} csrf={csrf} />}
          </>
        ))}
        <OpenBuffer row={row} />
        {cut && <p class="ev-cut">Lastcall keeps only the first 80 characters of each post.</p>}
        <p class="ev-docs">
          <DocLink to="verdicts">How Lastcall decides</DocLink>
        </p>
      </div>
    </details>
  );
}

/** Each badge as a chip: its colour class and its icon. Colour is never alone: the word is always there. */
export const BADGE_CHIP: Record<Badge, [string, IconName]> = {
  Fresh: ['is-fresh', 'check-circle'],
  Stale: ['is-stale', 'warning-circle'],
  Held: ['is-held', 'pause-circle'],
  "Can't check": ['is-query', 'question'],
  Checking: ['is-pending', 'hourglass-medium'],
  'Not checked yet': ['is-pending', 'clock'],
  'No link': ['is-nolink', 'link-break'],
};

/** What each status means, as its chip's tooltip: a line, and what happens next. Shown on hover; the docs say it too. */
export const BADGE_TIP: Record<Badge, [string, string]> = {
  Fresh: ['Every link is still true', 'Read at the source, or for a plain page, the page still loads'],
  Stale: ['A link stopped being true', 'Hold it, or let a rule hold it for you'],
  Held: ['In your Buffer drafts', 'Lastcall puts it back when the link is Fresh again'],
  "Can't check": ['Lastcall couldn’t read the link', 'So it never acts on this post'],
  Checking: ['The page showed one sign of going Stale', 'Checked again 10 minutes later before it can turn Stale'],
  'Not checked yet': ['Waiting for its first check', 'Usually within a few minutes of a sync'],
  'No link': ['Nothing to check', 'This post has no links'],
};
const tip = (badge: Badge) => ({ 'data-tip': BADGE_TIP[badge][0], 'data-tip-sub': BADGE_TIP[badge][1] });

/** Every link on the post is ignored: the post stays visible, and nothing on it is tracked. */
function notTracked(row: TimelineRow): boolean {
  const links = row.links ?? [];
  return links.length > 0 && links.every((l) => l.ignored);
}

/** The chip on a post: Not tracked when every link is ignored, otherwise its badge. */
function badgeFace(row: TimelineRow): { chip: string; icon: IconName; words: string; tip: { 'data-tip': string; 'data-tip-sub': string } } {
  if (notTracked(row)) {
    return {
      chip: 'is-nolink',
      icon: 'eye-slash',
      words: 'Not tracked',
      tip: { 'data-tip': 'Not tracked', 'data-tip-sub': 'Lastcall isn’t checking this post’s links.' },
    };
  }
  const badge = badgeFor(row);
  const [chip, icon] = BADGE_CHIP[badge];
  return { chip, icon, words: badgeText(row, badge), tip: tip(badge) };
}

/** A row's class: only Stale and Held carry a mark; the rest are plain text. */
const BADGE_LOOK: Record<Badge, string> = {
  Fresh: 'post-fresh',
  Stale: 'post-stale',
  Held: 'post-held',
  "Can't check": 'post-query',
  Checking: 'post-query',
  'Not checked yet': 'post-query',
  'No link': 'post-nolink',
};

/** Shorter than the live page's reload, so a move plays on one render only. */
const MOVE_MS = 3000;

/** `post-out` draws a hold's bracket and `post-back` settles a restored post, on the render right after the change. */
function moveClass(row: TimelineRow, now: Date): string {
  const at = row.hold?.updatedAt;
  if (at !== undefined && now.getTime() - Date.parse(at) < MOVE_MS) {
    if (row.hold?.state === 'held') return ' post-out';
    if (row.hold?.state === 'restored') return ' post-back';
  }
  const justMarked = row.links?.some((l) => l.verdict?.verdict === 'stale' && now.getTime() - l.verdict.decidedAt.getTime() < MOVE_MS);
  return justMarked ? ' post-new' : '';
}

const safeId = (id: string) => id.replace(/[^\w-]/g, '-');

/** The one thing to do about a post, if any: Hold post when it is Stale, Restore post when it is held. */
function PostAction({ row, badge, csrf, calendar }: { row: TimelineRow; badge: Badge; csrf: string; calendar?: string }) {
  // From the calendar, the answer comes back to the calendar, on the same month
  const view = calendar && (
    <>
      <input type="hidden" name="view" value="calendar" />
      <input type="hidden" name="month" value={calendar} />
    </>
  );
  if (badge === 'Stale') {
    return (
      <form method="post" action={`/posts/${encodeURIComponent(row.postId)}/hold`} {...BUSY}>
        <input type="hidden" name="csrf" value={csrf} />
        {view}
        <button type="submit" class="primary">
          <Icon name="pause-circle" />
          Hold post
        </button>
      </form>
    );
  }
  if (badge !== 'Held') return null;
  return (
    <form method="post" action={`/holds/${row.hold!.id}/restore`} {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      {view}
      <button type="submit" class="primary">
        <Icon name="arrow-counter-clockwise" />
        Restore post
      </button>
    </form>
  );
}

/** The channel: its logo, and its name with the service in words. */
const Channel = ({ row }: { row: TimelineRow }) => (
  <span class="channel">
    <Brand service={row.service} />
    <span>
      {row.channelName} on {serviceName(row.service)}
      {row.channelDisconnected ? ' (disconnected)' : ''}
    </span>
  </span>
);

function PostRow({ row, csrf, now, open, zone }: { row: TimelineRow; csrf: string; now: Date; open: boolean; zone: string }) {
  const badge = badgeFor(row);
  const error = row.hold?.lastError;
  const staleUrls = (row.links ?? []).filter((l) => !l.ignored && l.verdict?.verdict === 'stale').flatMap((l) => [l.displayUrl, ...(l.resolvedUrl ? [l.resolvedUrl] : [])]);
  const parts = excerptParts(row.excerpt, row.hosts, staleUrls);
  const shown = parts.map((p) => p.text).join('');
  const offPage = row.hosts.filter((host) => !shown.includes(host));
  const move = moveClass(row, now);
  const next = stakes(row, badge, now);
  const shopLink = row.sample ? row.links?.[0]?.displayUrl : undefined;
  const face = badgeFace(row);
  const dueMs = Date.parse(row.dueAt) - now.getTime();
  const soon = badge !== 'Held' && dueMs < DAY_MS;
  // Last call (FR-D4): in its final 20 minutes a linked post's links are checked every 5 minutes, whatever the cadence.
  const lastCall = soon && row.hosts.length > 0 && dueMs > 0 && dueMs <= LAST_CALL_MS;
  return (
    <li id={`live-post-${row.postId}`} class={`post ${BADGE_LOOK[badge]}${move}`} style={`--vt: post-${safeId(row.postId)}`}>
      <p class="time">
        <time datetime={row.dueAt}>{formatter(row.timezone, HH_MM).format(new Date(row.dueAt))}</time>
        {soon && <span class="until">{dueIn(now, row.dueAt)}</span>}
        {lastCall && (
          <span class="last-call" data-tip="Checked again every 5 minutes until it publishes">
            <Icon name="alarm" />
            Last call
          </span>
        )}
      </p>
      <div class="copy">
        <Excerpt parts={parts} />
        <p class="byline">
          <Channel row={row} />
          {row.sample && <span class="tag">Sample</span>}
          {offPage.length > 0 && <span>Links: {offPage.join(', ')}</span>}
        </p>
        {row.links && row.links.length > 0 && <EvidenceDrawer row={row} csrf={csrf} open={open} zone={zone} />}
      </div>
      <div class="note">
        <p class="verdict">
          <span class={`chip ${face.chip}${move ? ' flap' : ''}`} {...face.tip}>
            <Icon name={face.icon} />
            {curly(face.words)}
          </span>
        </p>
        {move === ' post-back' && (
          <p class="restored">
            <Icon name="check-circle" />
            Restored
          </p>
        )}
        {next && <p class="stakes">{curly(next)}</p>}
        {(row.links ?? []).filter((link) => link.ignored).map((link) => (
          <form method="post" action={`/posts/${encodeURIComponent(row.postId)}/watch`}>
            <input type="hidden" name="csrf" value={csrf} />
            <input type="hidden" name="matchKey" value={link.displayUrl} />
            <button type="submit" class="small ghost">
              <Icon name="arrow-counter-clockwise" />
              Watch again
            </button>
          </form>
        ))}
        {/* Held, the shop is where the judge undoes the break and watches the restore */}
        {shopLink && (
          <p class="problem">
            <a href={shopLink} target="_blank" rel="noopener">
              <Icon name="storefront" />
              {badge === 'Held' ? 'Undo it in the demo shop' : 'Open demo shop'}
            </a>
          </p>
        )}
        {row.mediaProblems?.map((problem) => <p class="problem">Media problem: {problem}.</p>)}
        {row.cardProblems?.map((problem) => (
          <p class="problem">
            <Icon name="image-broken" />
            Link card: {problem}.
          </p>
        ))}
        {badge === 'Held' && row.links !== undefined && row.links.length > 0 && row.links.every((l) => l.ignored) && (
          <p class="problem">Every link is ignored, so Lastcall can’t tell when to restore it.</p>
        )}
        {badge === 'Held' && row.hold?.tagless && <p class="problem">Held without a tag: Buffer didn’t let Lastcall add one.</p>}
        {error && (row.hold?.state === 'failed' || row.hold?.state === 'held') && (
          <p class="problem problem-bad">
            {row.hold.state === 'failed' ? 'Hold failed' : 'Restore failed'}: {error}
          </p>
        )}
        <PostAction row={row} badge={badge} csrf={csrf} />
      </div>
    </li>
  );
}

const posts = (n: number) => (n === 1 ? '1 post' : `${n} posts`);

/** Fresh posts with a link Lastcall only saw load (§8.2 rule 7): it never read their stock or status. */
const pageOnlyPosts = (rows: TimelineRow[]) => rows.filter((r) => badgeFor(r) === 'Fresh' && (!r.links?.length || r.links.some((l) => !l.ignored && (l.verdict?.tierUsed ?? 3) > 2))).length;

/**
 * The queue in one sentence. "Still true" is only for Fresh posts read from a feed or structured data, and never for a
 * whole queue with a post it can't read. `pageOnly` is how many Fresh posts only loaded.
 */
export function queueHeadline(counts: Record<Badge, number>, pageOnly: number): string | undefined {
  const { Stale: stale, Held: held } = counts;
  if (stale > 0) return `${posts(stale)} need${stale === 1 ? 's' : ''} you`;
  if (held > 0) return `${posts(held)} held, and nothing needs you`;
  const read = counts.Fresh - pageOnly;
  const pending = counts.Checking + counts['Not checked yet'];
  const open = [
    ...(pageOnly > 0 ? [pageOnly === 1 ? '1 post whose page loads' : `${pageOnly} posts whose pages load`] : []),
    ...(counts["Can't check"] > 0 ? [`${posts(counts["Can't check"])} Lastcall can't check`] : []),
    ...(pending > 0 ? [`${posts(pending)} still being checked`] : []),
  ];
  if (open.length > 0) return [...(read > 0 ? [`${posts(read)} still true`] : []), ...open].join(', ');
  if (read > 0) return read === 1 ? 'Your 1 checked post is still true' : `All ${read} checked posts are still true`;
  return counts['No link'] > 0 ? 'No links to check in your queue' : undefined;
}

export type ScanSummary = { posts: number; withLinks: number; readable: number; blocked: number; pending: number };

/**
 * The first-scan summary (§4 step 2), counted per post from routes and the checks so far, so it shows straight after
 * the first sync (P4-04). A post is readable when any of its links is: a platform feed not checked yet, or a link whose
 * latest check found tier 1–2 evidence. It blocks checks when none is readable and one is walled or was blocked; it is pending
 * when a page link has no check yet.
 */
export function scanSummary(rows: TimelineRow[]): ScanSummary {
  const summary = { posts: rows.length, withLinks: 0, readable: 0, blocked: 0, pending: 0 };
  for (const row of rows) {
    const links = (row.links ?? []).filter((l) => !l.ignored);
    if (links.length === 0) continue;
    summary.withLinks++;
    const kinds = links.map((l) => {
      const checker = route(l.resolvedUrl ?? l.displayUrl);
      if ((FEED_CHECKERS.includes(checker) && l.evidence.length === 0) || l.evidence.some((e) => e.tier <= 2 && e.says !== 'none')) return 'readable';
      if (checker === 'walled' || l.evidence.some((e) => e.detail === 'blocked')) return 'blocked';
      // An unrouted link is never checked, so it is never pending.
      return l.evidence.length === 0 && checker !== 'unrouted' ? 'pending' : 'other';
    });
    if (kinds.includes('readable')) summary.readable++;
    else if (kinds.includes('blocked')) summary.blocked++;
    else if (kinds.includes('pending')) summary.pending++;
  }
  return summary;
}

/** The queue at a glance under the headline: short facts, each with its icon. "Read at the source" is stock or status. */
/** The summary row's less obvious facts, explained on hover. */
const SCAN_TIP: Partial<Record<IconName, string>> = {
  'seal-check': 'Read from the platform or the page’s own data, not only whether the page loads',
  'eye-slash': 'Sites that don’t allow automated checks. Lastcall leaves these posts alone',
  'hourglass-medium': 'Waiting on a first check, or confirming one',
};

export function scanFacts(s: ScanSummary): [IconName, string][] {
  const facts: [IconName, string][] = [
    ['calendar-dots', `${s.posts} upcoming`],
    ['link', `${s.withLinks} with ${s.withLinks === 1 ? 'a link' : 'links'}`],
  ];
  if (s.withLinks > 0) facts.push(['seal-check', `${s.readable} read at the source`]);
  if (s.blocked > 0) facts.push(['eye-slash', `${s.blocked} blocked`]);
  if (s.pending > 0) facts.push(['hourglass-medium', `${s.pending} checking`]);
  return facts;
}

const LIVE_REFRESH = '3;url=/?live=1';
const FIRST_CHECKS_MS = 10 * 60_000;

export const DEMO_DOWN = 'The demo shop isn’t answering right now.';

/** True when a demo-shop link's latest check couldn't reach the shop (a timeout or network error). */
export function demoShopDown(rows: TimelineRow[], shopHost: string): boolean {
  return rows.some((row) =>
    (row.links ?? []).some(
      (l) => URL.parse(l.displayUrl)?.hostname === shopHost && l.evidence.some((e) => e.says === 'none' && (e.detail === 'timeout' || e.detail === 'network')),
    ),
  );
}

/** Placeholder rows while the first sync runs: the page's shape, never a bare spinner (W4.3). */
function Skeleton({ calendar }: { calendar: boolean }) {
  if (calendar) {
    return (
      <ol id="live-loading" class="cal cal-sk" aria-busy="true" aria-label="Loading your queue">
        {Array.from({ length: 28 }, (_, i) => (
          <li class="cal-day">
            <span class="sk sk-dn" style={`--i: ${i % 7}`} />
            {i % 3 === 1 && <span class="sk sk-chip" style={`--i: ${i % 7}`} />}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ul id="live-loading" class="posts" aria-busy="true" aria-label="Loading your queue">
      {[0, 1, 2].map((i) => (
        <li class="skeleton" style={`--i: ${i}`} />
      ))}
    </ul>
  );
}

/** A day shows this many links; the rest open as a list of the day's posts. */
const DAY_CHIPS = 3;

/** Where a calendar card sends you for the evidence: the list, with that row's evidence open. */
const evidenceHref = (postId: string) => `/?evidence=${encodeURIComponent(postId)}#live-post-${postId}`;

/** One post as a card over the calendar: when, its status, its words, its channel, and the one thing to do. */
function PostCard({ row, csrf, now, id, month }: { row: TimelineRow; csrf: string; now: Date; id: string; month: string }) {
  const badge = badgeFor(row);
  const face = badgeFace(row);
  const due = new Date(row.dueAt);
  return (
    <div popover="auto" id={id} class="pop post-card" aria-label={`Post at ${formatter(row.timezone, HH_MM).format(due)}`}>
      <div class="pc-head">
        <p class="pc-when">
          <time datetime={row.dueAt}>{formatter(row.timezone, HH_MM).format(due)}</time>
          <span>{formatter(row.timezone, { weekday: 'short', day: 'numeric', month: 'short' }).format(due)}</span>
        </p>
        <span class={`chip ${face.chip}`} {...face.tip}>
          <Icon name={face.icon} />
          {curly(face.words)}
        </span>
      </div>
      <Excerpt parts={excerptParts(row.excerpt, row.hosts, [])} />
      <p class="byline">
        <Channel row={row} />
      </p>
      {stakes(row, badge, now) && <p class="stakes">{curly(stakes(row, badge, now)!)}</p>}
      <div class="pc-actions">
        <PostAction row={row} badge={badge} csrf={csrf} calendar={month} />
        {row.links && row.links.length > 0 && (
          <a class="button ghost" href={evidenceHref(row.postId)}>
            Show evidence
          </a>
        )}
        <button type="button" class="ghost pc-close" popovertarget={id} popovertargetaction="hide">
          <Icon name="x" />
          <span class="sr">Close post</span>
        </button>
      </div>
    </div>
  );
}

/** Where a calendar month lives, as a link. */
const monthHref = (month: string) => `/?view=calendar&month=${month}#live-calendar`;

/**
 * A month as a departures board, Monday first: a split-flap date per day, today lit, weekends tinted, the days of the
 * next and last month dimmed, and a chip per link being shared. A chip opens its post as a card; "+N more" opens the
 * whole day. Previous and next go a month at a time; "Next post" jumps to the month of the first post after this one.
 * Without popovers, chips are links to the list.
 */
function Calendar({ rows, now, csrf, month: asked }: { rows: TimelineRow[]; now: Date; csrf: string; month?: string }) {
  const cal = calendarMonth(rows, now, asked);
  const days = cal.days;
  const byId = new Map(rows.map((r) => [r.postId, r]));
  const weekday = formatter('UTC', { weekday: 'short' });
  const month = formatter('UTC', { month: 'short' });
  const longDate = formatter('UTC', { weekday: 'long', day: 'numeric', month: 'long' });
  const noon = (day: string) => new Date(`${day}T12:00:00Z`);
  const title = formatter('UTC', { month: 'long', year: 'numeric' }).format(noon(`${cal.month}-15`));
  const inMonth = days.filter((d) => d.inMonth);
  const linkCount = inMonth.reduce((n, d) => n + d.links.length, 0);
  const postCount = new Set(inMonth.flatMap((d) => d.links.map((l) => l.postId))).size;
  // Sync reads 30 days ahead: further out, the only posts Lastcall knows are its own samples
  const beyondSync = Date.parse(`${cal.month}-01T00:00:00Z`) > now.getTime() + SYNC_WINDOW_MS;
  // The month the window ends in: its later days look empty, so say where reading stops
  const edge = !beyondSync && Date.parse(`${cal.next}-01T00:00:00Z`) > now.getTime() + SYNC_WINDOW_MS && syncEnd(now, rows[0]?.timezone ?? 'UTC').words;
  const jump = cal.nextPost && formatter(cal.nextPost.timezone, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(cal.nextPost.dueAt));
  return (
    <section id="live-calendar" class="cal-wrap" aria-labelledby="cal-title">
      <header class="cal-head">
        <h2 id="cal-title" tabindex={-1} data-swap-flip>
          {title}
        </h2>
        {/* The arrows come first and never move: a press never leaves another button under the pointer */}
        <nav class="cal-nav" aria-label="Months">
          {cal.month > cal.thisMonth ? (
            <a class="button ghost small" href={monthHref(cal.prev)} aria-label="Previous month" data-tip="Previous month" data-tip-keys="[" data-shortcut="[" data-swap="live-calendar" data-dir="prev">
              <Icon name="caret-left" />
            </a>
          ) : (
            <span class="button ghost small cal-gap" aria-hidden="true">
              <Icon name="caret-left" />
            </span>
          )}
          <a class="button ghost small" href={monthHref(cal.next)} aria-label="Next month" data-tip="Next month" data-tip-keys="]" data-shortcut="]" data-swap="live-calendar" data-dir="next">
            <Icon name="caret-right" />
          </a>
          {cal.month !== cal.thisMonth && (
            <a class="button ghost small" href={monthHref(cal.thisMonth)} data-swap="live-calendar" data-dir={cal.month > cal.thisMonth ? 'prev' : 'next'}>
              Today
            </a>
          )}
          {cal.nextPost && (
            <a class="button small cal-jump" href={monthHref(cal.nextPost.month)} data-swap="live-calendar" data-dir="next">
              Next post: {jump}
              <Icon name="arrow-right" />
            </a>
          )}
        </nav>
        <p class="cal-count">
          <b>{postCount}</b> {postCount === 1 ? 'post' : 'posts'} with links · <b>{linkCount}</b> {linkCount === 1 ? 'link' : 'links'} this month
        </p>
      </header>
      {beyondSync && <p class="cal-note">Lastcall reads 30 days ahead, so only sample posts show this far out. Posts you schedule here appear once they’re within 30 days.</p>}
      {edge && <p class="cal-note">Lastcall reads your queue up to {edge}. Later posts appear as they come within 30 days.</p>}
      {postCount === 0 && <p class="cal-empty">No posts with links this month.</p>}
      <ol class="cal" data-swap-cells>
        {days.map((d, i) => {
          const date = noon(d.day);
          const first = i === 0 || d.day.endsWith('-01');
          const weekend = [0, 6].includes(date.getUTCDay());
          const more = d.links.length - DAY_CHIPS;
          const dayPosts = [...new Set(d.links.map((l) => l.postId))].map((id) => byId.get(id)!);
          const dayId = `pd-${d.day}`;
          return (
            <li class={`cal-day${d.today ? ' is-today' : ''}${weekend ? ' is-weekend' : ''}${d.links.length === 0 ? ' is-quiet' : ''}${d.inMonth ? '' : ' is-out'}${d.past ? ' is-past' : ''}`}>
              <p class="cal-date">
                <span class="cal-wd">{d.today ? 'Today' : weekday.format(date)}</span>
                <span class="cal-dn">{date.getUTCDate()}</span>
                {(first || !d.inMonth) && <span class="cal-mon">{month.format(date)}</span>}
              </p>
              {d.links.length > 0 && (
                <ul class="cal-links">
                  {d.links.slice(0, DAY_CHIPS).map((l) => {
                    const row = byId.get(l.postId)!;
                    const [chip, icon] = l.ignored ? (['is-ignored', 'eye-slash'] as const) : BADGE_CHIP[l.badge];
                    const words = l.ignored ? 'Not tracked' : curly(l.badge);
                    const name = `${l.time}, ${l.host}, ${words}, ${row.channelName}`;
                    const face = (
                      <>
                        <Brand service={row.service} />
                        <time>{l.time}</time>
                        <span class="cal-host">{l.host}</span>
                        <Icon name={icon} />
                      </>
                    );
                    return (
                      <li>
                        <button type="button" class={`cal-chip ${chip}`} popovertarget={`pc-${safeId(l.postId)}`} aria-label={name} data-tip={`${l.time} · ${words}`} data-tip-sub={row.excerpt}>
                          {face}
                        </button>
                        <a class={`cal-chip cal-chip-link ${chip}`} href={evidenceHref(l.postId)} aria-label={name}>
                          {face}
                        </a>
                      </li>
                    );
                  })}
                  {more > 0 && (
                    <li>
                      <button type="button" class="cal-more" popovertarget={dayId} aria-label={`${more} more on ${longDate.format(date)}`}>
                        +{more} more
                      </button>
                      <a class="cal-more cal-chip-link" href={`/#day-${d.day}`}>
                        +{more} more
                      </a>
                    </li>
                  )}
                </ul>
              )}
              {dayPosts.map((row) => (
                <PostCard row={row} csrf={csrf} now={now} id={`pc-${safeId(row.postId)}`} month={cal.month} />
              ))}
              {more > 0 && (
                <div popover="auto" id={dayId} class="pop day-card" aria-label={longDate.format(date)}>
                  <div class="pc-head">
                    <h3>{d.today ? 'Today' : longDate.format(date)}</h3>
                    <button type="button" class="ghost pc-close" popovertarget={dayId} popovertargetaction="hide">
                      <Icon name="x" />
                      <span class="sr">Close day</span>
                    </button>
                  </div>
                  <ul class="day-items">
                    {dayPosts.map((row) => {
                      const face = badgeFace(row);
                      return (
                        <li>
                          <button type="button" class={`day-item ${face.chip}`} popovertarget={`pc-${safeId(row.postId)}`}>
                            <time>{formatter(row.timezone, HH_MM).format(new Date(row.dueAt))}</time>
                            <span class="day-words">{excerptParts(row.excerpt, row.hosts, []).map((p) => p.text).join('')}</span>
                            <span class="day-meta">
                              <Brand service={row.service} />
                              <Icon name={face.icon} />
                              {curly(face.words)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The last day sync reads, as "9 Dec" in the queue's zone: a post due later isn't in Lastcall yet. */
const syncEnd = (now: Date, zone: string) => {
  const end = new Date(now.getTime() + SYNC_WINDOW_MS);
  // The day alone ("2026-12-09"), never the instant: the live page compares HTML every 3 seconds, and a time that moves
  // with the clock would redraw the board on every tick
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(end);
  return { day, words: formatter(zone, { day: 'numeric', month: 'short' }).format(end) };
};

/** Sync and check times in words, with the exact time in the user's zone a hover away, and how far ahead Lastcall reads. */
function Times({ summary, now, zone, userZone }: { summary: Summary; now: Date; zone: string; userZone: string }) {
  const { lastSyncAt, nextCheckAt } = summary;
  const at = (label: string, when: Date, words: string) => (
    <time datetime={when.toISOString()} data-tip={label} data-tip-sub={zonedTime(when, userZone)} tabindex={0}>
      {words}
    </time>
  );
  const { day, words } = syncEnd(now, zone);
  return (
    <p class="times">
      <Icon name="clock" />
      <span>{lastSyncAt ? <>Synced {at('Last sync', lastSyncAt, ago(now, lastSyncAt))}</> : 'Not synced yet'}</span>
      <span>
        Reads Buffer up to{' '}
        <time datetime={day} data-tip="Lastcall reads the next 30 days of your queue" data-tip-sub="A post scheduled later shows up here once it’s within 30 days" tabindex={0}>
          {words}
        </time>
      </span>
      {nextCheckAt && <span>Next check {at('Next check', nextCheckAt, dueIn(now, nextCheckAt.toISOString()))}</span>}
      <span>
        <DocLink to="getting-started#how-often">How often?</DocLink>
      </span>
    </p>
  );
}

/**
 * Sync with Buffer: the app-open sync on request, so a post just scheduled in Buffer shows now. It shares that sync's
 * 5-minute pause (reloading syncs too) and the budget's say, and says it spends the shared Buffer allowance.
 */
function SyncNow({ summary, csrf, now, calendar, month }: { summary: Summary; csrf: string; now: Date; calendar: boolean; month?: string | undefined }) {
  if (summary.syncPaused) {
    return (
      <button type="button" class="small check-now" disabled data-tip="Syncing is paused for now" data-tip-sub="Lastcall’s shared Buffer allowance is nearly used up. It resumes on its own">
        <Icon name="pause-circle" />
        Sync paused
      </button>
    );
  }
  const wait = summary.syncWait ?? 0;
  if (wait > 0) {
    return (
      <button type="button" class="small check-now" disabled data-tip="Lastcall syncs at most every 5 minutes" data-tip-sub="Reloading this page syncs too, once the 5 minutes are up">
        <Icon name="clock" />
        Sync again in {Math.ceil(wait / 60_000)} min
      </button>
    );
  }
  const next = summary.nextSyncAt ? dueIn(now, summary.nextSyncAt.toISOString()) : 'on its own, later';
  return (
    <form method="post" action="/sync" class="check-now" {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      {calendar && <input type="hidden" name="view" value="calendar" />}
      {calendar && month && <input type="hidden" name="month" value={month} />}
      <button type="submit" class="small ghost" data-tip="Read your queue from Buffer now" data-tip-sub={`Costs 1 request per organization from the Buffer allowance all Lastcall users share. Next automatic sync: ${next}`}>
        <Icon name="arrows-clockwise" />
        Sync with Buffer
      </button>
    </form>
  );
}

/** Check links now: a POST while it may run; while it cools down, the wait instead. */
function CheckNow({ csrf, waitMs, calendar, month }: { csrf: string; waitMs: number; calendar: boolean; month?: string | undefined }) {
  if (waitMs > 0) {
    return (
      <button type="button" class="small check-now" disabled>
        <Icon name="clock" />
        Check again in {Math.ceil(waitMs / 60_000)} min
      </button>
    );
  }
  return (
    <form method="post" action="/check" class="check-now" {...BUSY}>
      <input type="hidden" name="csrf" value={csrf} />
      {calendar && <input type="hidden" name="view" value="calendar" />}
      {calendar && month && <input type="hidden" name="month" value={month} />}
      <button type="submit" class="small" data-tip="Check every link in your queue now" data-tip-sub="Uses no Buffer requests. Otherwise links are checked every 15 minutes, or hourly for posts more than two days away">
        <Icon name="magnifying-glass" />
        Check links now
      </button>
    </form>
  );
}

/**
 * The empty queue, drawn for Lastcall: a departures board with nothing on it. A clock, split-flap tiles waiting at
 * 00:00, and in the last row the logo's lifted square, out of its dashed gap, ready for the first post.
 */
function EmptyBoard() {
  const tiles = (y: number) =>
    [16, 32, 52, 68].map((x) => (
      <g class="ill-tile">
        <rect x={x} y={y} width="14" height="20" rx="3" />
        <path d={`M${x} ${y + 10}h14`} />
      </g>
    ));
  return (
    <svg class="ill board-ill" viewBox="0 0 240 150" aria-hidden="true">
      <rect class="ill-card" x="4" y="4" width="232" height="142" rx="12" />
      <circle class="ill-line" cx="24" cy="24" r="9" />
      <path class="ill-hand" d="M24 24v-5.5" />
      <path class="ill-line" d="M24 24h4" />
      <rect class="ill-ink" x="40" y="20" width="44" height="8" rx="3" />
      <path class="ill-perf" d="M16 42h208" />
      {[54, 86, 118].map((y, i) => (
        <g class={`ill-row ill-row-${i}`}>
          {tiles(y)}
          <circle class="ill-colon" cx="49" cy={y + 6} r="1.2" />
          <circle class="ill-colon" cx="49" cy={y + 14} r="1.2" />
          <rect class="ill-soft" x="92" y={y + 6} width={[84, 64, 74][i]} height="8" rx="3" />
        </g>
      ))}
      <rect class="ill-ink" x="196" y="56" width="16" height="16" rx="4" />
      <rect class="ill-ink" x="196" y="88" width="16" height="16" rx="4" />
      <rect class="ill-gap" x="196.75" y="120.75" width="14.5" height="14.5" rx="3.5" />
      <g class="ill-lift">
        <rect x="208" y="104" width="16" height="16" rx="4" transform="rotate(12 216 112)" />
      </g>
    </svg>
  );
}

export function TimelinePage(props: {
  email: string;
  groups: DayGroup[];
  summary: Summary;
  csrf: string;
  notice?: string;
  /** For `?notice=checked`: how many links were checked. */
  noticeCount?: number;
  shopHost?: string;
  now?: Date;
  view?: 'list' | 'calendar';
  /** The calendar's month, "YYYY-MM"; this month when unset. */
  month?: string;
  /** The post whose evidence opens with the page (a calendar card's "Show evidence"). */
  openEvidence?: string;
  /** How long until Check links now may run again. */
  checkWait?: number;
  /** The zone the user's times show in (Settings → Preferences); posts keep their channel's zone, as in Buffer. */
  timeZone?: string;
}) {
  const { email, groups, summary, csrf } = props;
  const now = props.now ?? new Date();
  const calendar = props.view === 'calendar';
  const known = props.notice !== undefined && Object.hasOwn(NOTICES, props.notice);
  const count = props.noticeCount;
  const said = known ? NOTICES[props.notice as NoticeCode] : undefined;
  const title = said && (props.notice === 'checked' && count !== undefined ? `Checked ${count} ${count === 1 ? 'link' : 'links'}.` : said[1]);
  // P4-02: while a sample is watched or a link waits for its first check, reload from the cache (`live=1` never syncs).
  const rows = groups.flatMap((g) => g.rows);
  const zone = rows[0]?.timezone ?? 'UTC';
  const userZone = props.timeZone ?? 'UTC';
  const loading = summary.syncing === true && rows.length === 0;
  const scan = scanSummary(rows);
  const frozenRows = rows.filter((r) => r.hold?.state === 'held' && r.hold.reason === 'frozen');
  const frozen = frozenRows.length;
  // First checks land within minutes of a sync; a link that never gets one (at the check cap, say) stops the reloads.
  const sinceSync = summary.lastSyncAt ? now.getTime() - summary.lastSyncAt.getTime() : Infinity;
  const live = loading || rows.some((r) => r.sample) || (scan.pending > 0 && sinceSync < FIRST_CHECKS_MS);
  // The live reload keeps the page as it is: the same view, the same open evidence.
  const refresh = `${LIVE_REFRESH}${calendar ? `&view=calendar${props.month ? `&month=${props.month}` : ''}` : '&view=list'}${props.openEvidence ? `&evidence=${encodeURIComponent(props.openEvidence)}` : ''}`;
  const needs = rows.filter((r) => badgeFor(r) === 'Stale');
  const empty = 'Your queue has no upcoming posts';
  const heading = loading ? 'Reading your queue' : rows.length === 0 ? empty : (queueHeadline(summary.counts, pageOnlyPosts(rows)) ?? 'Upcoming posts');
  return (
    <Layout title="Timeline · Lastcall" nav="timeline" email={email} {...(live && { refresh })}>
      {said && title && (
        // A toast: the redirect lands on the post it acted on, often far below the top of the page
        <Notice tone={said[0]} title={title} dismiss={calendar ? '/?view=calendar' : '/'} extra="notice-toast">
          {said[2] || undefined}
        </Notice>
      )}
      {summary.lastSyncFailed && (
        <Notice tone="problem" title="Couldn’t reach Buffer on the last sync.">
          This is your queue as Lastcall last saw it. Links are still being checked, and Lastcall syncs again on its own.
        </Notice>
      )}
      {summary.rateLimitedMinutes !== undefined && (
        <Notice tone="info" icon="hourglass-medium" title="Buffer asked Lastcall to slow down.">
          {`Lastcall syncs again in about ${summary.rateLimitedMinutes} ${summary.rateLimitedMinutes === 1 ? 'minute' : 'minutes'}. Until then, this is your queue as it last saw it.`}
        </Notice>
      )}
      {props.shopHost !== undefined && demoShopDown(rows, props.shopHost) && (
        <Notice tone="info" icon="storefront" title={DEMO_DOWN}>
          Sample posts show Can’t check until it’s back. Try again in a minute.
        </Notice>
      )}
      {frozen > 0 && (
        <Notice tone="info" icon="hush" extra="notice-frozen" title={`${frozen === 1 ? '1 post is' : `${frozen} posts are`} hushed in your Buffer drafts.`}>
          {frozenRows.some((r) => !r.hold?.lastError) && 'Nothing else restores on its own until you unhush. '}
          <a href="/settings#freeze">Unhush posts</a>
        </Notice>
      )}
      <section id="live-board" class={`board${needs.length > 0 ? ' board-needs' : ''}`}>
        <div class="board-head">
          <h1 class="headline" data-say>
            {curly(heading)}
          </h1>
          {rows.length > 0 && (
            <ul class="scan" aria-label="Your queue">
              {scanFacts(scan).map(([icon, text]) => (
                <li {...(SCAN_TIP[icon] && { 'data-tip': SCAN_TIP[icon] })}>
                  <Icon name={icon} />
                  {text}
                </li>
              ))}
              {scan.withLinks > 0 && (
                <li>
                  <a href="/insights" class="scan-link">
                    Insights
                    <Icon name="arrow-right" />
                  </a>
                </li>
              )}
            </ul>
          )}
        </div>
        {needs.length > 0 && (
          <ul class="needs" aria-label="Posts that need you">
            {needs.map((row) => (
              <li>
                <a href={calendar ? evidenceHref(row.postId) : `#live-post-${row.postId}`} class="need">
                  <span class="needs-top">
                    <span class="needs-when">
                      <Icon name="warning-circle" />
                      {dueIn(now, row.dueAt)}
                    </span>
                    <span class="needs-what">{row.staleReason ?? 'stale'}</span>
                  </span>
                  <span class="needs-post">{excerptParts(row.excerpt, row.hosts, []).map((p) => p.text).join('')}</span>
                  <span class="needs-go">
                    <Brand service={row.service} />
                    <span>{row.channelName}</span>
                    <Icon name="arrow-right" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {!loading && groups.length === 0 && (
          <div class="tl-empty card">
            <EmptyBoard />
            <div class="empty-copy">
              <p class="empty-lead">Posts you schedule up to {syncEnd(now, zone).words} appear here. Lastcall reads 30 days ahead.</p>
              <p class="quiet">Try the whole story on a sample post first.</p>
              <a class="button primary big arrow" href="/try/real">
                Create a sample post
              </a>
            </div>
          </div>
        )}
        {!loading && (
          <div class={rows.length > 0 ? 'glance card' : 'glance glance-bare'}>
            {rows.length > 0 && (
              <ul class="tally" aria-label="Posts by status">
                {BADGES.filter((b) => summary.counts[b] > 0).map((b) => {
                  const [chip, icon] = BADGE_CHIP[b];
                  // Each status jumps to its first post; from the calendar, to that post in the list
                  const first = rows.find((r) => badgeFor(r) === b);
                  const body = (
                    <>
                      <Icon name={icon} />
                      {summary.counts[b]} {curly(b)}
                    </>
                  );
                  return (
                    <li>
                      {first ? (
                        <a class={`chip ${chip}`} href={calendar ? evidenceHref(first.postId) : `#live-post-${first.postId}`} {...tip(b)}>
                          {body}
                        </a>
                      ) : (
                        <span class={`chip ${chip}`} {...tip(b)}>
                          {body}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div class="glance-foot">
              <Times summary={summary} now={now} zone={zone} userZone={userZone} />
              <div class="glance-actions">
                <SyncNow summary={summary} csrf={csrf} now={now} calendar={calendar} month={props.month} />
                {scan.withLinks > 0 && <CheckNow csrf={csrf} waitMs={props.checkWait ?? 0} calendar={calendar} month={props.month} />}
              </div>
            </div>
          </div>
        )}
      </section>
      {loading ? (
        <section class="day">
          <div class="sk sk-glance" aria-hidden="true" />
          <Skeleton calendar={calendar} />
        </section>
      ) : (
        rows.length > 0 && (
          <>
            <nav class="view-switch" aria-label="View" data-keep-place="view">
              <a href="/?view=list" {...(calendar ? { 'data-tip': 'Switch to list', 'data-tip-keys': 'V' } : { 'aria-current': 'page' })}>
                <Icon name="list-bullets" />
                List
              </a>
              <a href="/?view=calendar" {...(calendar ? { 'aria-current': 'page' } : { 'data-tip': 'Switch to calendar', 'data-tip-keys': 'V' })}>
                <Icon name="calendar-dots" />
                Calendar
              </a>
            </nav>
            {calendar ? (
              <Calendar rows={rows} now={now} csrf={csrf} {...(props.month && { month: props.month })} />
            ) : (
              groups.map((group) => {
                const label = dayLabel(group, now);
                const near = /^(Today|Tomorrow), /.exec(label);
                return (
                  <section class="day" id={`day-${group.day}`}>
                    <h2 class="day-head">
                      <span class="day-name">
                        {near ? near[1] : label}
                        {near && <span class="day-date"> {label.slice(near[0].length)}</span>}
                      </span>
                      <span class="day-count">{posts(group.rows.length)}</span>
                    </h2>
                    <ul class="posts">
                      {group.rows.map((row) => (
                        <PostRow row={row} csrf={csrf} now={now} open={props.openEvidence === row.postId} zone={userZone} />
                      ))}
                    </ul>
                  </section>
                );
              })
            )}
          </>
        )
      )}
    </Layout>
  );
}
