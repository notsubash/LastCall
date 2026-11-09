import { FEED_CHECKERS, route } from '../core/url/links';
import type { WatchedLink } from '../db/activity';
import type { LinkEvidence } from '../db/checks';
import { scheduleDates } from '../core/schedule/slots';
import type { HoldStats } from '../db/insights';
import type { ChannelSchedule, TimelineRow } from '../db/queue';
import { Brand, SourceMark } from './brands';
import { Icon, type IconName } from './icons';
import { curly, DocLink, Layout } from './pages';
import { badgeFor, BADGE_CHIP, BADGE_TIP, type Badge } from './timeline';

// Insights: the next 30 days of the queue, the last 30 days of Lastcall's work, and the coverage report (FR-H4, W5.6):
// what Lastcall can read, and which hosts it can't.

type HostCoverage = { host: string; links: number; posts: number; reads: string; cantCheck: number; cantCheckShare: number; explanation: string };
/**
 * Every count is of links once each, however many posts carry them: `feed` and `structured` are read for stock or
 * status (`readable` is both), `pageOnly` only loads, `pending` has no check yet, `cantCheck` has no usable evidence.
 * `posts` carry at least one counted link; `coveredPosts` have every counted link readable.
 */
export type Coverage = {
  total: number;
  feed: number;
  structured: number;
  readable: number;
  pageOnly: number;
  pending: number;
  cantCheck: number;
  posts: number;
  coveredPosts: number;
  hosts: HostCoverage[];
  /** What reads the links, read ones first, then most links: a platform's own feed, schema.org data, the page's status, or nothing. */
  sources: Source[];
};

/** One way links are read, as "Read by" lists it: a platform (`brand` is its Simple Icons slug) or a kind of check. */
export type Source = { label: string; links: number; brand?: string; icon: IconName; read: boolean };

const PLATFORMS: Partial<Record<string, [string, string | undefined, IconName]>> = {
  'shopify-feed': ['Shopify', 'shopify', 'shopping-bag'],
  woocommerce: ['WooCommerce', 'woocommerce', 'shopping-bag'],
  greenhouse: ['Greenhouse', 'greenhouse', 'briefcase'],
  lever: ['Lever', undefined, 'briefcase'],
  ashby: ['Ashby', undefined, 'briefcase'],
  smartrecruiters: ['SmartRecruiters', undefined, 'briefcase'],
  recruitee: ['Recruitee', undefined, 'briefcase'],
  'youtube-oembed': ['YouTube', 'youtube', 'play'],
};

/** How one link is read: a tier that decided, or why none did. */
type Read = 1 | 2 | 3 | 'walled' | 'cant_check' | 'pending';

const READS_LABEL: Record<Read, string> = {
  1: 'Platform feed',
  2: 'Structured data',
  3: 'Page status only',
  walled: "Can't check",
  cant_check: "Can't check",
  pending: 'Not checked yet',
};
const STRONGEST_FIRST: Read[] = [1, 2, 3, 'pending', 'cant_check', 'walled'];

function readOf(link: LinkEvidence): Read {
  const checker = route(link.resolvedUrl ?? link.displayUrl);
  if (checker === 'walled') return 'walled';
  if (link.verdict) return link.verdict.tierUsed ?? 'cant_check';
  if (FEED_CHECKERS.includes(checker)) return 1;
  return checker === 'unrouted' ? 'cant_check' : 'pending';
}

/** What reads one link, as the coverage table says it (the evidence drawer shows the same words). */
export const readsLabel = (link: LinkEvidence): string => READS_LABEL[readOf(link)];

const blocked = (r: Read) => r === 'walled' || r === 'cant_check';
/** Who reads one link: its platform's feed by name, else the kind of check that decided, else why none did. */
function sourceOf(link: LinkEvidence): Omit<Source, 'links'> {
  const read = readOf(link);
  if (blocked(read)) return { label: "Can't check", icon: 'question', read: false };
  if (read === 'pending') return { label: 'Not checked yet', icon: 'clock', read: false };
  const platform = PLATFORMS[route(link.resolvedUrl ?? link.displayUrl)];
  if (platform && read === 1) return { label: platform[0], ...(platform[1] && { brand: platform[1] }), icon: platform[2], read: true };
  if (read === 2) return { label: 'Structured data on the page', icon: 'file-text', read: true };
  if (read === 3) return { label: 'Page status only', icon: 'monitor', read: false };
  return { label: 'Platform feed', icon: 'broadcast', read: true };
}

const these = (n: number) => (n === 1 ? 'this link' : `these ${n} links`);

function explain(host: string, links: LinkEvidence[], reads: Read[]): string {
  const cant = reads.filter(blocked).length;
  if (reads.every((r) => r === 'walled')) return `${host.replace(/^www\./, '')} blocks automated checks, so Lastcall can't read ${these(links.length)}.`;
  if (cant === links.length) return `Lastcall couldn't read ${these(links.length)}: ${links[0]?.verdict?.reason ?? 'no readable data'}.`;
  if (cant > 0) return `Lastcall can't read ${cant} of ${these(links.length)} right now.`;
  const strongest = STRONGEST_FIRST.find((r) => reads.includes(r));
  if (strongest === 1) return "Lastcall reads stock or status from the platform's own feed.";
  if (strongest === 2) return 'Lastcall reads stock or status from structured data on the page.';
  if (strongest === 3) return 'Lastcall can tell whether the page loads, but not its stock or status.';
  return `Lastcall is still checking ${these(links.length)}.`;
}

const hostOf = (link: LinkEvidence) => URL.parse(link.resolvedUrl ?? link.displayUrl)?.hostname ?? link.displayUrl;

/** Counts each link once, however many posts carry it. Hosts with the most Can't check come first. */
export function coverageReport(rows: TimelineRow[]): Coverage {
  const links = new Map<string, LinkEvidence>();
  const postsOn = new Map<string, Set<string>>();
  let posts = 0;
  let coveredPosts = 0;
  for (const row of rows) {
    const counted = (row.links ?? []).filter((l) => !l.ignored);
    if (counted.length === 0) continue;
    posts++;
    if (counted.every((l) => [1, 2].includes(readOf(l) as number))) coveredPosts++;
    for (const link of counted) {
      links.set(link.displayUrl, link);
      postsOn.set(hostOf(link), (postsOn.get(hostOf(link)) ?? new Set()).add(row.postId));
    }
  }
  const byHost = new Map<string, LinkEvidence[]>();
  for (const link of links.values()) byHost.set(hostOf(link), [...(byHost.get(hostOf(link)) ?? []), link]);
  const hosts = [...byHost].map(([host, hostLinks]) => {
    const reads = hostLinks.map(readOf);
    const cantCheck = reads.filter(blocked).length;
    return {
      host,
      links: hostLinks.length,
      posts: postsOn.get(host)?.size ?? 0,
      reads: READS_LABEL[STRONGEST_FIRST.find((r) => reads.includes(r))!],
      cantCheck,
      cantCheckShare: cantCheck / hostLinks.length,
      explanation: explain(host, hostLinks, reads),
    };
  });
  hosts.sort((a, b) => b.cantCheckShare - a.cantCheckShare || b.links - a.links || a.host.localeCompare(b.host));
  const reads = [...links.values()].map(readOf);
  const count = (r: Read) => reads.filter((x) => x === r).length;
  const sources = new Map<string, Source>();
  for (const link of links.values()) {
    const source = sourceOf(link);
    const seen = sources.get(source.label) ?? { ...source, links: 0 };
    seen.links++;
    sources.set(source.label, seen);
  }
  const [feed, structured] = [count(1), count(2)];
  return {
    total: links.size,
    feed,
    structured,
    readable: feed + structured,
    pageOnly: count(3),
    pending: count('pending'),
    cantCheck: reads.filter(blocked).length,
    posts,
    coveredPosts,
    hosts,
    sources: [...sources.values()].sort((a, b) => Number(b.read) - Number(a.read) || b.links - a.links || a.label.localeCompare(b.label)),
  };
}


/** Each way of reading a link as a chip: the two that read stock or status are solid, the rest quiet. */
const READS_LOOK: Record<string, [string, IconName]> = {
  'Platform feed': ['is-read', 'broadcast'],
  'Structured data': ['is-read', 'file-text'],
  'Page status only': ['is-page', 'monitor'],
  "Can't check": ['is-query', 'question'],
  'Not checked yet': ['is-pending', 'clock'],
};

export function ReadsChip({ reads }: { reads: string }) {
  const [look, icon] = READS_LOOK[reads] ?? ['is-pending', 'clock'];
  return (
    <span class={`chip ${look}`}>
      <Icon name={icon} />
      {curly(reads)}
    </span>
  );
}

const DAY_MS = 86_400_000;
const WINDOW_DAYS = 30;
/** Insights' period filter: how many days ahead and back each section covers. */
export type Period = 7 | 30;
const SCHEDULE_DAYS = 7;
/** A day shows this many posts as squares; the rest are counted. */
const DAY_SQUARES = 8;
/** Posts this close that Lastcall can't vouch for are listed by name. */
const SOON_MS = 3 * DAY_MS;

/** A post as one square of the queue chart. */
export type PostSquare = { postId: string; badge: Badge; time: string; excerpt: string };

export type QueueInsights = {
  posts: number;
  links: number;
  noLink: number;
  /** Posts per status. */
  badges: Partial<Record<Badge, number>>;
  /** The next 30 days, today first: each day's date (YYYY-MM-DD, in the queue's zone) and its posts, earliest first. */
  days: { date: string; posts: PostSquare[] }[];
  /** Posts in the next 3 days whose links Lastcall can't vouch for yet: Can't check, Checking or Not checked yet. */
  soon: (PostSquare & { dueAt: string; channelName: string; service: string; host?: string })[];
};

const UNVOUCHED: Badge[] = ["Can't check", 'Checking', 'Not checked yet'];

function inZone(tz: string, options: Intl.DateTimeFormatOptions, locale: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: tz });
  } catch {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
  }
}
const dayKey = (at: Date, tz: string) => inZone(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA').format(at);
const hhmm = (at: Date, tz: string) => inZone(tz, { hour: '2-digit', minute: '2-digit' }, 'en-GB').format(at);

/** The next `window` days (30 unless filtered) of the queue, post by post, with each post's status. Ignored links don't count. */
export function queueInsights(rows: TimelineRow[], now: Date, window: number = WINDOW_DAYS): QueueInsights {
  const zone = rows[0]?.timezone ?? 'UTC';
  const days = Array.from({ length: window }, (_, i) => ({ date: dayKey(new Date(now.getTime() + i * DAY_MS), zone), posts: [] as PostSquare[] }));
  const index = new Map(days.map((d, i) => [d.date, i]));
  const badges: QueueInsights['badges'] = {};
  const soon: QueueInsights['soon'] = [];
  let posts = 0;
  let links = 0;
  let noLink = 0;
  for (const row of rows) {
    const at = new Date(row.dueAt);
    const day = at < now ? 0 : index.get(dayKey(at, zone));
    if (day === undefined) continue;
    const badge = badgeFor(row);
    const square = { postId: row.postId, badge, time: hhmm(at, row.timezone), excerpt: row.excerpt };
    posts++;
    links += (row.links ?? []).filter((l) => !l.ignored).length;
    if (row.hosts.length === 0) noLink++;
    badges[badge] = (badges[badge] ?? 0) + 1;
    days[day]!.posts.push(square);
    if (UNVOUCHED.includes(badge) && at.getTime() - now.getTime() < SOON_MS) {
      soon.push({ ...square, dueAt: row.dueAt, channelName: row.channelName, service: row.service, ...(row.hosts[0] && { host: row.hosts[0].replace(/^www\./, '') }) });
    }
  }
  return { posts, links, noLink, badges, days, soon };
}

/** One channel's next 7 days against its Buffer posting schedule: which slots have a post, and posts at other times. */
export type ScheduleFill = {
  name: string;
  service: string;
  disconnected: boolean;
  /** Queued posts on this channel, all dates. */
  queued: number;
  hasSchedule: boolean;
  days: { date: string; paused: boolean; slots: { time: string; taken: boolean }[]; offSlot: number }[];
  /** Slots on days that aren't paused. */
  taken: number;
  open: number;
};

/** Each channel's next 7 days: a slot is taken when a queued post is due in its minute. */
export function scheduleFill(channels: ChannelSchedule[], now: Date, window: number = SCHEDULE_DAYS): ScheduleFill[] {
  const minute = (t: Date) => Math.floor(t.getTime() / 60_000);
  return channels.map((c) => {
    const due = c.dueAts.filter((t) => t >= now);
    const days = scheduleDates(c.schedule, c.timeZone, now, window).map((d) => {
      const onSlot = new Set(d.slots.map(minute));
      return {
        date: d.date,
        paused: d.paused,
        slots: d.slots.map((at) => ({ time: hhmm(at, c.timeZone), taken: due.some((t) => minute(t) === minute(at)) })),
        offSlot: due.filter((t) => dayKey(t, c.timeZone) === d.date && !onSlot.has(minute(t))).length,
      };
    });
    const live = days.filter((d) => !d.paused).flatMap((d) => d.slots);
    return {
      name: c.name,
      service: c.service,
      disconnected: c.disconnected,
      queued: c.dueAts.length,
      hasSchedule: c.schedule.some((d) => d.times.length > 0),
      days,
      taken: live.filter((s) => s.taken).length,
      open: live.filter((s) => !s.taken).length,
    };
  });
}

/** Each watched link's checked days in the window (UTC), mapped to that day's last verdict. */
function lastVerdictPerDay(link: WatchedLink): Map<string, string> {
  const last = new Map<string, string>();
  for (const check of link.checks) last.set(check.decidedAt.toISOString().slice(0, 10), check.verdict);
  return last;
}

/** Link health over the window: each watched link's checked days, judged by that day's last verdict (UTC). */
export function linkHealth(links: WatchedLink[]): { fresh: number; days: number } {
  let fresh = 0;
  let days = 0;
  for (const link of links) {
    const last = lastVerdictPerDay(link);
    days += last.size;
    fresh += [...last.values()].filter((v) => v === 'fresh').length;
  }
  return { fresh, days };
}

/** One day of link health: how many watched links ended it Fresh, Stale or Can't check (UTC). */
export type HealthDay = { date: string; fresh: number; stale: number; cantCheck: number };

/** The last `window` days (30 unless filtered), oldest first, ending today. */
export function healthDays(links: WatchedLink[], now: Date, window: number = WINDOW_DAYS): HealthDay[] {
  const days: HealthDay[] = Array.from({ length: window }, (_, i) => ({
    date: new Date(now.getTime() - (window - 1 - i) * DAY_MS).toISOString().slice(0, 10),
    fresh: 0,
    stale: 0,
    cantCheck: 0,
  }));
  const index = new Map(days.map((d, i) => [d.date, i]));
  for (const link of links) {
    for (const [date, verdict] of lastVerdictPerDay(link)) {
      const day = days[index.get(date) ?? -1];
      if (!day) continue;
      if (verdict === 'fresh') day.fresh++;
      else if (verdict === 'stale') day.stale++;
      else if (verdict === 'cant_check') day.cantCheck++;
    }
  }
  return days;
}

/** "4 h", "2 d", "35 min": a duration at a glance. */
function span(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const hours = Math.round(min / 60);
  return hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} d`;
}

/** A post card with a ticket's stub, the logo's stack on the stub, and a reading line passing over the words. */
function InsightsArt() {
  return (
    <svg class="ill cover-ill" viewBox="0 0 240 140" aria-hidden="true">
      <path class="ill-card" d="M12 20a8 8 0 0 1 8-8h148a8 8 0 0 0 16 0h36a8 8 0 0 1 8 8v100a8 8 0 0 1-8 8h-36a8 8 0 0 0-16 0H20a8 8 0 0 1-8-8z" />
      <path class="ill-perf" d="M176 24v92" />
      <rect class="ill-ink" x="28" y="32" width="26" height="10" rx="3" />
      <rect class="ill-soft" x="28" y="54" width="120" height="8" rx="3" />
      <rect class="ill-soft" x="28" y="70" width="96" height="8" rx="3" />
      <path class="ill-link" d="M28 98h52" />
      <rect class="ill-soft" x="88" y="94" width="40" height="8" rx="3" />
      <rect class="ill-scan" x="22" y="26" width="3" height="88" rx="1.5" />
      <rect class="ill-ink" x="188" y="72" width="14" height="14" rx="3.5" />
      <rect class="ill-ink" x="188" y="90" width="14" height="14" rx="3.5" />
      <rect class="ill-ink" x="206" y="90" width="14" height="14" rx="3.5" />
      <rect class="ill-gap" x="207" y="73" width="12" height="12" rx="3" />
      <g class="ill-lift">
        <rect x="210" y="52" width="14" height="14" rx="3.5" transform="rotate(12 217 59)" />
      </g>
    </svg>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const noon = (date: string) => new Date(`${date}T12:00:00Z`);
const SHORT = inZone('UTC', { day: 'numeric', month: 'short' }, 'en-GB');
const WEEKDAY = inZone('UTC', { weekday: 'short' }, 'en-GB');
const NARROW = inZone('UTC', { weekday: 'narrow' }, 'en-GB');
/** The order the queue chart keys its statuses: the ones that need you first. */
const KEY_ORDER: Badge[] = ['Stale', 'Held', "Can't check", 'Checking', 'Not checked yet', 'Fresh', 'No link'];
const evidenceHref = (postId: string) => `/?evidence=${encodeURIComponent(postId)}#live-post-${postId}`;

/** Next 30 days, post by post: a column per day, a square per post in its status colour, today first. */
function QueueChart({ queue }: { queue: QueueInsights }) {
  const decided = (queue.badges.Fresh ?? 0) + (queue.badges.Stale ?? 0) + (queue.badges.Held ?? 0);
  const withLink = queue.posts - queue.noLink;
  return (
    <div class="card ins-queue">
      <p class="ins-big">
        <span class="ins-n">
          {decided}
          <span class="ins-of">/{withLink}</span>
        </span>
        <span class="ins-line">
          {plural(withLink, 'post')} with links, {decided} checked and decided. {plural(queue.posts, 'post')} in all.
        </span>
      </p>
      <ol class="qc" aria-label="Posts per day, next 30 days" style={`--rows: ${Math.min(DAY_SQUARES, Math.max(1, ...queue.days.map((d) => d.posts.length)))}`}>
        {queue.days.map((d, i) => {
          const date = noon(d.date);
          const weekend = [0, 6].includes(date.getUTCDay());
          const shown = d.posts.slice(0, DAY_SQUARES);
          const more = d.posts.length - shown.length;
          const counts = KEY_ORDER.map((b) => [b, d.posts.filter((p) => p.badge === b).length] as const).filter(([, n]) => n > 0);
          const name = `${i === 0 ? 'Today' : `${WEEKDAY.format(date)} ${SHORT.format(date)}`}: ${d.posts.length === 0 ? 'no posts' : counts.map(([b, n]) => `${n} ${curly(b)}`).join(', ')}`;
          return (
            <li class={`qc-day${i === 0 ? ' is-today' : ''}${weekend ? ' is-weekend' : ''}`} style={`--i: ${i}`}>
              <span class="sr">{name}</span>
              <span class="qc-stack" aria-hidden="true">
                {more > 0 && <span class="qc-more">+{more}</span>}
                {shown.map((p) => (
                  <a class={`qc-sq ${BADGE_CHIP[p.badge][0]}`} href={evidenceHref(p.postId)} data-tip={`${WEEKDAY.format(date)} ${SHORT.format(date)}, ${p.time} · ${curly(p.badge)}`} data-tip-sub={p.excerpt} tabindex={-1} />
                ))}
              </span>
              <span class="qc-date" aria-hidden="true">
                <span class="qc-wd">{NARROW.format(date)}</span>
                <span class="qc-dn">{date.getUTCDate()}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <ul class="ins-key">
        {KEY_ORDER.filter((b) => (queue.badges[b] ?? 0) > 0).map((b) => (
          <li>
            <i class={`qc-sq ${BADGE_CHIP[b][0]}`} aria-hidden="true" />
            <b>{queue.badges[b]}</b> {curly(b)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Posts in the next 3 days that Lastcall can't vouch for: worth a look by hand. */
function Soon({ soon }: { soon: QueueInsights['soon'] }) {
  if (soon.length === 0) return null;
  return (
    <div class="card ins-soon">
      <h3>
        <Icon name="eye-slash" />
        Check these yourself
      </h3>
      <p class="ins-why">{plural(soon.length, 'post')} in the next 3 days link to pages Lastcall hasn’t read yet, or can’t.</p>
      <ul>
        {soon.slice(0, 5).map((p) => {
          const [chip, icon] = BADGE_CHIP[p.badge];
          return (
            <li>
              <a href={evidenceHref(p.postId)}>
                <time datetime={p.dueAt}>
                  {WEEKDAY.format(new Date(p.dueAt))} {p.time}
                </time>
                <span class="soon-words">{p.excerpt}</span>
                <span class="soon-meta">
                  <Brand service={p.service} />
                  <span>{p.host ?? p.channelName}</span>
                </span>
                <span class={`chip ${chip}`} data-tip={BADGE_TIP[p.badge][0]} data-tip-sub={BADGE_TIP[p.badge][1]}>
                  <Icon name={icon} />
                  {curly(p.badge)}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      {soon.length > 5 && <p class="ins-note">And {soon.length - 5} more on the Timeline.</p>}
    </div>
  );
}

/** Each channel's next 7 days against its Buffer posting schedule: a dot per slot, filled when a post takes it. */
function ScheduleChart({ fill }: { fill: ScheduleFill[] }) {
  const scheduled = fill.filter((c) => c.hasSchedule);
  const taken = scheduled.reduce((n, c) => n + c.taken, 0);
  const open = scheduled.reduce((n, c) => n + c.open, 0);
  const days = scheduled[0]?.days ?? [];
  const off = fill.filter((c) => c.disconnected && c.queued > 0);
  return (
    <div class="card ins-sched">
      {off.map((c) => (
        <p class="ins-alert">
          <Icon name="link-break" />
          <span>
            <strong>{c.name}</strong> is disconnected in Buffer, so its {plural(c.queued, 'queued post')} won’t publish. Reconnect it in Buffer.
          </span>
        </p>
      ))}
      {scheduled.length === 0 ? (
        <p class="quiet">None of your channels has a posting schedule in Buffer.</p>
      ) : (
        <>
          <p class="ins-big">
            <span class="ins-n">
              {taken}
              <span class="ins-of">/{taken + open}</span>
            </span>
            <span class="ins-line">
              slots taken. {open === 0 ? 'No open slots.' : `${plural(open, 'open slot')}: a restored post that missed its time goes into the first one.`}
            </span>
          </p>
          <div class="sc-scroll" tabindex={0} role="region" aria-label="Posting schedule, scrolls sideways">
            <div class={days.length > 7 ? 'sc sc-long' : 'sc'} style={`--days: ${days.length}`}>
              <span class="sc-corner" aria-hidden="true" />
              {days.map((d) => (
                <span class="sc-head" aria-hidden="true">
                  {days.length > 7 ? WEEKDAY.format(noon(d.date)).charAt(0) : WEEKDAY.format(noon(d.date))} <b>{noon(d.date).getUTCDate()}</b>
                </span>
              ))}
              {scheduled.map((c) => (
                <>
                  <span class="sc-name">
                    <Brand service={c.service} />
                    <span>{c.name}</span>
                  </span>
                  {c.days.map((d) => (
                    <span class={`sc-day${d.paused ? ' is-paused' : ''}`}>
                      <span class="sr">
                        {`${c.name}, ${WEEKDAY.format(noon(d.date))} ${SHORT.format(noon(d.date))}: ${d.paused ? 'paused' : `${d.slots.filter((s) => s.taken).length} of ${plural(d.slots.length, 'slot')} taken`}${d.offSlot > 0 ? `, ${d.offSlot} at other times` : ''}`}
                      </span>
                      {d.slots.map((s) => (
                        <i
                          class={`sc-dot${s.taken ? ' is-taken' : ''}`}
                          data-tip={`${WEEKDAY.format(noon(d.date))} ${SHORT.format(noon(d.date))}, ${s.time}`}
                          data-tip-sub={d.paused ? 'Paused in Buffer' : s.taken ? 'A post is scheduled here' : 'Open. A restored post can go here'}
                          aria-hidden="true"
                        />
                      ))}
                      {d.offSlot > 0 && (
                        <em class="sc-plus" aria-hidden="true" data-tip={plural(d.offSlot, 'post')} data-tip-sub="At a custom time, outside the schedule">
                          +{d.offSlot}
                        </em>
                      )}
                    </span>
                  ))}
                </>
              ))}
            </div>
          </div>
          <ul class="ins-key">
            <li>
              <i class="sc-dot is-taken" aria-hidden="true" /> Taken
            </li>
            <li>
              <i class="sc-dot" aria-hidden="true" /> Open
            </li>
            <li>
              <i class="sc-dot is-off" aria-hidden="true" /> Paused day
            </li>
            <li>
              <em class="sc-plus" aria-hidden="true">
                +1
              </em>
              At a custom time
            </li>
          </ul>
        </>
      )}
    </div>
  );
}

/** The last 30 days as a route line: every check, the Stale ones caught, the posts held, the ones put back. */
function Route({ stats, checks }: { stats: HoldStats; checks: number }) {
  const stops: [string, number, string][] = [
    ['Checks', checks, 'fg'],
    ['Stale caught', stats.staleCaught, 'stale'],
    ['Held', stats.held, 'held'],
    ['Restored', stats.restored, 'fresh'],
  ];
  return (
    <ol class="route">
      {stops.map(([label, n, tone], i) => (
        <li class={`route-stop rt-${tone}`} style={`--i: ${i}`}>
          <span class="route-dot" aria-hidden="true" />
          <span class="ins-n">{n}</span>
          <span class="route-label">{label}</span>
        </li>
      ))}
    </ol>
  );
}

/** Link health day by day: a column per day, as tall as the links checked, split by how each ended the day. */
function HealthChart({ days }: { days: HealthDay[] }) {
  const most = Math.max(1, ...days.map((d) => d.fresh + d.stale + d.cantCheck));
  return (
    <>
      <ol class="hc" aria-label="Watched links per day, last 30 days">
        {days.map((d, i) => {
          const total = d.fresh + d.stale + d.cantCheck;
          const said = `${SHORT.format(noon(d.date))}: ${total === 0 ? 'no checks' : `${d.fresh} Fresh, ${d.stale} Stale, ${d.cantCheck} Can’t check`}`;
          return (
            <li
              style={`--h: ${(total / most) * 100}%; --i: ${i}`}
              class={total === 0 ? 'is-zero' : undefined}
              data-tip={i === days.length - 1 ? 'Today' : SHORT.format(noon(d.date))}
              data-tip-sub={total === 0 ? 'No checks' : `${d.fresh} Fresh · ${d.stale} Stale · ${d.cantCheck} Can’t check`}
            >
              <span class="sr">{said}</span>
              {d.fresh > 0 && <i class="hc-fresh" style={`flex: ${d.fresh}`} />}
              {d.stale > 0 && <i class="hc-stale" style={`flex: ${d.stale}`} />}
              {d.cantCheck > 0 && <i class="seg-query" style={`flex: ${d.cantCheck}`} />}
            </li>
          );
        })}
      </ol>
      <p class="ins-axis" aria-hidden="true">
        <span>{SHORT.format(noon(days[0]!.date))}</span>
        <span>Today</span>
      </p>
      <ul class="ins-key">
        <li>
          <i class="hc-fresh" aria-hidden="true" /> Fresh
        </li>
        <li>
          <i class="hc-stale" aria-hidden="true" /> Stale
        </li>
        <li>
          <i class="seg-query" aria-hidden="true" /> Can’t check
        </li>
      </ul>
    </>
  );
}

/** A labelled bar: the share of `max`, never colour alone (the number is beside it). */
const Bar = ({ n, max }: { n: number; max: number }) => (
  <span class="ins-bar" aria-hidden="true">
    <i style={`width: ${max === 0 ? 0 : Math.max(4, (n / max) * 100)}%`} />
  </span>
);

/** Placeholder cards in the page's shape while the first sync runs, never a bare spinner. */
function InsightsLoading() {
  return (
    <div class="ins-loading" aria-busy="true" aria-label="Loading your insights">
      <p class="sr" role="status">
        Reading your queue
      </p>
      <div class="sk sk-card sk-tall" style="--i: 0" />
      <div class="ins-grid">
        <div class="sk sk-card" style="--i: 1" />
        <div class="sk sk-card" style="--i: 2" />
      </div>
      <div class="sk sk-card" style="--i: 3" />
    </div>
  );
}

/** The channel and period the page is filtered to, and the channels to choose from. */
export type InsightsFilter = { channels: { id: string; name: string; service: string }[]; channel?: string; days: Period };

/** A filter link: the page with this channel and period, the defaults (all channels, 30 days) left out of the URL. */
const filterHref = (channel: string | undefined, days: Period) => {
  const q = new URLSearchParams();
  if (channel) q.set('channel', channel);
  if (days !== WINDOW_DAYS) q.set('days', String(days));
  return `/insights${q.size ? `?${q}` : ''}`;
};

/**
 * The filter bar: channels as chips with their logos (All first), then the period as a two-way switch. Plain links,
 * so it works without script; the page keeps your place when one reloads it (data-keep-place).
 */
function Filters({ filter }: { filter: InsightsFilter }) {
  const { channels, channel, days } = filter;
  return (
    <nav class="ins-filters" aria-label="Filter insights" data-keep-place="insights">
      <div class="ins-filter" role="group" aria-label="Channel">
        <a href={filterHref(undefined, days)} aria-current={channel === undefined ? 'true' : undefined} class="ins-chip">
          <Icon name="list-bullets" />
          All channels
        </a>
        {channels.map((c) => (
          <a href={filterHref(c.id, days)} aria-current={channel === c.id ? 'true' : undefined} class="ins-chip">
            <Brand service={c.service} />
            <span class="ins-chip-name">{c.name}</span>
          </a>
        ))}
      </div>
      <div class="ins-filter ins-period" role="group" aria-label="Period">
        {([7, 30] as const).map((n) => (
          <a href={filterHref(channel, n)} aria-current={days === n ? 'true' : undefined}>
            {n} days
          </a>
        ))}
      </div>
    </nav>
  );
}

export function InsightsPage(props: {
  report: Coverage;
  queue: QueueInsights;
  stats: HoldStats;
  health: { fresh: number; days: number };
  healthDays: HealthDay[];
  /** Verdicts decided on the user's watched links in the last 30 days. */
  checks: number;
  schedule: ScheduleFill[];
  /** The first sync is still running and nothing is cached yet. */
  loading?: boolean;
  now: Date;
  /** Without it, the page shows every channel over 30 days and no filter bar. */
  filter?: InsightsFilter;
}) {
  const days = props.filter?.days ?? WINDOW_DAYS;
  const on = props.filter?.channels.find((c) => c.id === props.filter?.channel)?.name;
  const { report, queue, stats, health } = props;
  const { total, readable } = report;
  const tiers = [
    { key: 'feed', label: 'Platform feed', n: report.feed },
    { key: 'structured', label: 'Structured data', n: report.structured },
    { key: 'page', label: 'Page status only', n: report.pageOnly },
    { key: 'pending', label: 'Not checked yet', n: report.pending },
    { key: 'query', label: 'Can’t check', n: report.cantCheck },
  ].filter((t) => t.n > 0);
  const blocked = report.hosts.filter((h) => h.cantCheck > 0);
  const healthPct = health.days === 0 ? undefined : Math.round((health.fresh / health.days) * 100);
  const maxSource = Math.max(0, ...report.sources.map((s) => s.links));
  const head = (
    <header class="page-head">
      <div>
        <h1>Insights</h1>
        <p>{`Your next ${days} days${on ? ` on ${on}` : ''}, and what Lastcall did in the last ${days}.`}</p>
      </div>
    </header>
  );
  const filters = props.filter && props.filter.channels.length > 0 && <Filters filter={props.filter} />;
  if (props.loading) {
    return (
      <Layout title="Insights · Lastcall" nav="insights" reload={3}>
        {head}
        <InsightsLoading />
      </Layout>
    );
  }
  return (
    <Layout title="Insights · Lastcall" nav="insights">
      {head}
      {filters}

      <section class="ins-section" aria-labelledby="ins-next">
        <h2 id="ins-next">{`Next ${days} days, post by post`}</h2>
        {queue.posts === 0 ? (
          <div class="card ins-empty">
            <InsightsArt />
            <p>Nothing scheduled yet.</p>
          </div>
        ) : (
          <>
            <QueueChart queue={queue} />
            <Soon soon={queue.soon} />
          </>
        )}
      </section>

      <section class="ins-section" aria-labelledby="ins-sched">
        <h2 id="ins-sched">{`Your posting schedule, next ${days} days`}</h2>
        {props.schedule.length === 0 ? <p class="quiet">No channels yet.</p> : <ScheduleChart fill={props.schedule} />}
      </section>

      <section class="ins-section" aria-labelledby="ins-last">
        <h2 id="ins-last">{`Last ${days} days`}</h2>
        <div class="ins-grid">
          <div class="card ins-did">
            <h3>What Lastcall did</h3>
            <Route stats={stats} checks={props.checks} />
            <dl class="ins-row">
              <div>
                <dt>Median time held</dt>
                <dd class="ins-n">{stats.medianHeldMs === undefined ? '–' : span(stats.medianHeldMs)}</dd>
              </div>
            </dl>
          </div>
          <div class="card ins-health">
            <h3>Link health</h3>
            <dl class="ins-row">
              <div>
                <dt>{health.days === 0 ? 'No checks yet' : `Fresh on ${health.fresh} of ${plural(health.days, 'checked link-day')}`}</dt>
                <dd class="ins-n">{healthPct === undefined ? '–' : `${healthPct}%`}</dd>
              </div>
            </dl>
            <HealthChart days={props.healthDays} />
          </div>
        </div>
      </section>

      <section class="ins-section" aria-labelledby="ins-read">
        <div class="ins-head">
          <h2 id="ins-read">What Lastcall can read</h2>
          <DocLink to="coverage">Platforms and coverage</DocLink>
        </div>
        {total === 0 ? (
          <p class="quiet">No links in your queue yet.</p>
        ) : (
          <div class="ins-grid">
            <div class="card ins-read">
              <p class="ins-big">
                <span class="ins-n">
                  {readable}
                  <span class="ins-of">/{total}</span>
                </span>
                <span class="ins-line">
                  Lastcall can read {readable} of {total} {total === 1 ? 'link' : 'links'}.
                </span>
              </p>
              <div class="cover-bar" aria-hidden="true">
                {tiers.map((t) => (
                  <i class={`seg-${t.key}`} style={`flex: ${t.n}`} />
                ))}
              </div>
              <ul class="ins-key">
                {tiers.map((t) => (
                  <li>
                    <i class={`seg-${t.key}`} aria-hidden="true" />
                    <b>{t.n}</b> {t.label}
                  </li>
                ))}
              </ul>
              <h3>Can’t check</h3>
              {blocked.length === 0 ? (
                <p class="quiet">None. Every host answers.</p>
              ) : (
                <ul class="ins-blocked">
                  {blocked.map((h) => (
                    <li>
                      <strong>{h.host}</strong>
                      <span class="ins-count">{`${h.cantCheck} of ${h.links}`}</span>
                      <span class="ins-why">{curly(h.explanation)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p class="ins-note">Lastcall never acts on a link it can’t check.</p>
            </div>
            <div class="card ins-list">
              <h3>Read by</h3>
              <ul>
                {report.sources.map((s) => (
                  <li class={s.read ? undefined : 'is-unread'}>
                    <span class="ins-name">
                      <SourceMark icon={s.icon} {...(s.brand && { brand: s.brand })} />
                      <span>{curly(s.label)}</span>
                    </span>
                    <Bar n={s.links} max={maxSource} />
                    <span class="ins-count">{plural(s.links, 'link')}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </section>
    </Layout>
  );
}
