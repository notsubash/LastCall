import { FEED_CHECKERS, matchKey, route } from '../core/url/links';
import type { VerdictValue } from '../core/verdict/decide';
import type { WatchedLink } from '../db/activity';
import type { LinkEvidence } from '../db/checks';
import type { HoldStats } from '../db/insights';
import type { TimelineRow } from '../db/queue';
import { Brand, SourceMark } from './brands';
import { Icon, type IconName } from './icons';
import { curly, DocLink, Layout } from './pages';
import { badgeFor, BADGE_CHIP, BADGE_TIP, excerptParts, type Badge } from './timeline';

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
/** A day shows this many posts as squares; the rest are counted. */
const DAY_SQUARES = 8;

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
};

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
  }
  return { posts, links, noLink, badges, days };
}

const urlHost = (url: string) => (URL.parse(url)?.hostname ?? url).replace(/^www\./, '');

/** A post as the foresight sections list it. */
type UpcomingPost = { postId: string; dueAt: string; timezone: string; channelName: string; service: string; excerpt: string };
const upcoming = (row: TimelineRow): UpcomingPost => ({
  postId: row.postId,
  dueAt: row.dueAt,
  timezone: row.timezone,
  channelName: row.channelName,
  service: row.service,
  // The post's words as the Timeline shows them: links without their scheme
  excerpt: excerptParts(row.excerpt, row.hosts, []).map((p) => p.text).join(''),
});

/** One link that several upcoming posts depend on. */
export type LinkReach = { label: string; url: string; verdict?: VerdictValue; channels: number; posts: UpcomingPost[] };

/**
 * One link, many posts: the period's upcoming posts grouped by the link they carry (the same match key sync uses, so
 * tracking parameters don't split a link), keeping links two or more posts share. Most posts first, then soonest.
 */
export function linkReach(rows: TimelineRow[], now: Date, window: number = WINDOW_DAYS): LinkReach[] {
  const end = now.getTime() + window * DAY_MS;
  const groups = new Map<string, { url: string; verdict?: VerdictValue; rows: TimelineRow[] }>();
  for (const row of [...rows].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))) {
    const due = Date.parse(row.dueAt);
    if (due < now.getTime() || due > end) continue;
    for (const link of row.links ?? []) {
      if (link.ignored) continue;
      const key = matchKey(link.displayUrl);
      const group = groups.get(key) ?? { url: link.displayUrl, rows: [] };
      if (!group.rows.includes(row)) group.rows.push(row);
      if (link.verdict) group.verdict = link.verdict.verdict;
      groups.set(key, group);
    }
  }
  return [...groups.values()]
    .filter((g) => g.rows.length >= 2)
    .map((g) => {
      const url = URL.parse(g.url);
      const label = url ? `${url.hostname.replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}` : g.url;
      return { label, url: g.url, ...(g.verdict && { verdict: g.verdict }), channels: new Set(g.rows.map((r) => r.channelName)).size, posts: g.rows.map(upcoming) };
    })
    .sort((a, b) => b.posts.length - a.posts.length || Date.parse(a.posts[0]!.dueAt) - Date.parse(b.posts[0]!.dueAt));
}

/** Why Lastcall can't vouch for a post: worst first. */
const BLIND_ORDER = ['disconnected', 'blocked', 'unreadable', 'page only'] as const;
export type BlindWhy = (typeof BLIND_ORDER)[number];
export type BlindSpot = UpcomingPost & { host: string; why: BlindWhy; detail?: string };
/** One cause behind several blind spots: a host that blocks checks, a channel that's disconnected, and so on. */
export type BlindGroup = { why: BlindWhy; host: string; posts: number; firstPostId: string; detail?: string };
export type BlindSpots = { posts: number; week: { date: string; vouched: number; blind: number }[]; spots: BlindSpot[]; groups: BlindGroup[] };
const BLIND_DAYS = 7;

/**
 * Blind spots this week: each post with a link in the next 7 days that Lastcall can't vouch for, and why: its channel
 * is disconnected (it won't publish), the site blocks checks, the last read failed, or only the page's HTTP answer
 * was readable. A link not checked yet isn't a blind spot; it's about to be checked.
 */
export function blindSpots(rows: TimelineRow[], now: Date): BlindSpots {
  const zone = rows[0]?.timezone ?? 'UTC';
  const week = Array.from({ length: BLIND_DAYS }, (_, i) => ({ date: dayKey(new Date(now.getTime() + i * DAY_MS), zone), vouched: 0, blind: 0 }));
  const index = new Map(week.map((d, i) => [d.date, i]));
  const spots: BlindSpot[] = [];
  let posts = 0;
  for (const row of [...rows].sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))) {
    const at = new Date(row.dueAt);
    const day = at < now ? undefined : index.get(dayKey(at, zone));
    const counted = (row.links ?? []).filter((l) => !l.ignored);
    if (day === undefined || counted.length === 0) continue;
    posts++;
    const found: { why: BlindWhy; host: string; detail?: string }[] = [];
    if (row.channelDisconnected) found.push({ why: 'disconnected', host: urlHost(counted[0]!.displayUrl) });
    for (const link of counted) {
      const read = readOf(link);
      const host = urlHost(link.resolvedUrl ?? link.displayUrl);
      if (read === 'walled') found.push({ why: 'blocked', host });
      else if (read === 'cant_check') found.push({ why: 'unreadable', host, ...(link.verdict?.reason && { detail: link.verdict.reason }) });
      else if (read === 3) found.push({ why: 'page only', host });
    }
    const worst = found.sort((a, b) => BLIND_ORDER.indexOf(a.why) - BLIND_ORDER.indexOf(b.why))[0];
    if (worst) {
      week[day]!.blind++;
      spots.push({ ...upcoming(row), ...worst });
    } else {
      week[day]!.vouched++;
    }
  }
  // The pattern: one row per cause (a host, or a disconnected channel), most posts first, then soonest
  const groups = new Map<string, BlindGroup>();
  for (const spot of spots) {
    const host = spot.why === 'disconnected' ? spot.channelName : spot.host;
    const key = `${spot.why}|${host}`;
    const group = groups.get(key);
    if (group) group.posts++;
    else groups.set(key, { why: spot.why, host, posts: 1, firstPostId: spot.postId, ...(spot.detail && { detail: spot.detail }) });
  }
  return { posts, week, spots, groups: [...groups.values()].sort((a, b) => b.posts - a.posts) };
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

/** Next days (30 or 7), post by post: a column per day, a square per post in its status colour, today first. */
function QueueChart({ queue }: { queue: QueueInsights }) {
  const decided = (queue.badges.Fresh ?? 0) + (queue.badges.Stale ?? 0) + (queue.badges.Held ?? 0);
  const withLink = queue.posts - queue.noLink;
  const numDays = queue.days.length;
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
      <ol class={`qc qc-${numDays}`} aria-label={`Posts per day, next ${numDays} days`} style={`--cols: ${numDays}; --rows: ${Math.min(DAY_SQUARES, Math.max(1, ...queue.days.map((d) => d.posts.length)))}`}>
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

const verdictTone: Partial<Record<VerdictValue, [string, string]>> = {
  fresh: ['is-fresh', 'Fresh'],
  stale: ['is-stale', 'Stale'],
  cant_check: ['is-query', 'Can’t check'],
  checking: ['is-pending', 'Checking'],
};

/** One link, many posts: each shared link as a line through the period, a dot at each post's time. */
function Reach({ reach, now, days }: { reach: LinkReach[]; now: Date; days: number }) {
  if (reach.length === 0) return <p class="quiet">No link is shared by two or more upcoming posts.</p>;
  const span = days * DAY_MS;
  const x = (dueAt: string) => Math.min(100, Math.max(0, ((Date.parse(dueAt) - now.getTime()) / span) * 100));
  return (
    <div class="card ins-reach">
      <p class="ins-why">If one of these links breaks, every post on its line is affected at once.</p>
      <ol>
        {reach.slice(0, 6).map((r) => {
          const tone = r.verdict && verdictTone[r.verdict];
          return (
            <li class={r.verdict === 'stale' ? 'is-stale' : undefined}>
              <p class="reach-head">
                <a class="reach-link" href={evidenceHref(r.posts[0]!.postId)}>
                  {r.label}
                </a>
                {tone && <span class={`chip ${tone[0]}`}>{tone[1]}</span>}
                <span class="reach-n">
                  {plural(r.posts.length, 'post')} · {plural(r.channels, 'channel')}
                </span>
              </p>
              <div class="reach-line" role="img" aria-label={`${plural(r.posts.length, 'post')} between ${WEEKDAY.format(new Date(r.posts[0]!.dueAt))} and ${WEEKDAY.format(new Date(r.posts.at(-1)!.dueAt))}`}>
                {r.posts.map((p) => (
                  <span class="reach-dot" style={`--x: ${x(p.dueAt)}%`} data-tip={`${WEEKDAY.format(new Date(p.dueAt))} ${hhmm(new Date(p.dueAt), p.timezone)} · ${p.channelName}`} data-tip-sub={p.excerpt}>
                    <Brand service={p.service} />
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <p class="reach-axis">
        <span>Now</span>
        <span>{`In ${days} days`}</span>
      </p>
    </div>
  );
}

const BLIND_SAYS: Record<BlindWhy, (g: BlindGroup) => string> = {
  disconnected: (g) => `${g.host} is disconnected in Buffer, so its posts won’t publish`,
  blocked: (g) => `${g.host} blocks automated checks`,
  unreadable: (g) => `Lastcall couldn’t read ${g.host}${g.detail ? `: ${g.detail}` : ''}`,
  'page only': (g) => `${g.host} loads, but its stock or status isn’t readable`,
};
const BLIND_ICON: Record<BlindWhy, IconName> = { disconnected: 'link-break', blocked: 'eye-slash', unreadable: 'question', 'page only': 'monitor' };
const DAY_DOTS = 6;

/** Blind spots this week: a square per post, solid when Lastcall can vouch for it, dashed when not; then each blind spot and why. */
function Blind({ blind }: { blind: BlindSpots }) {
  if (blind.spots.length === 0) return <p class="quiet">Lastcall can vouch for every post with a link this week.</p>;
  return (
    <div class="card ins-blind">
      <p class="ins-big">
        <span class="ins-n">{blind.spots.length}</span>
        <span class="ins-of">{`of ${plural(blind.posts, 'post')} this week Lastcall can’t vouch for. Give ${blind.spots.length === 1 ? 'it' : 'them'} a look yourself.`}</span>
      </p>
      <ul class="ins-key">
        <li>
          <i class="blind-sq is-ok" />
          Lastcall can vouch for it
        </li>
        <li>
          <i class="blind-sq is-blind" />
          It can’t
        </li>
      </ul>
      <ol class="blind-week" aria-hidden="true">
        {blind.week.map((d) => {
          const all = [...Array<boolean>(d.vouched).fill(true), ...Array<boolean>(d.blind).fill(false)];
          return (
            <li>
              <span class="blind-day">{WEEKDAY.format(new Date(`${d.date}T12:00:00Z`))}</span>
              <span class="blind-dots">
                {all.slice(0, DAY_DOTS).map((ok) => (
                  <i class={ok ? 'is-ok' : 'is-blind'} />
                ))}
                {all.length > DAY_DOTS && <small>+{all.length - DAY_DOTS}</small>}
              </span>
            </li>
          );
        })}
      </ol>
      <ul class="blind-list">
        {blind.groups.map((g) => (
          <li>
            <Icon name={BLIND_ICON[g.why]} />
            <span class="blind-why">{curly(BLIND_SAYS[g.why](g))}</span>
            <span class="blind-n">{plural(g.posts, 'post')}</span>
            <a href={evidenceHref(g.firstPostId)}>{g.posts === 1 ? 'Show it' : 'Show the first'}</a>
          </li>
        ))}
      </ul>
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
  const numDays = days.length;
  return (
    <>
      <ol class={`hc hc-${numDays}`} aria-label={`Watched links per day, last ${numDays} days`} style={`--cols: ${numDays}`}>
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
        <span>{days[0]?.date ? SHORT.format(noon(days[0].date)) : ''}</span>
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
  /** The first sync is still running and nothing is cached yet. */
  loading?: boolean;
  now: Date;
  /** The timeline rows the foresight sections read (blind spots, one link many posts). */
  rows?: TimelineRow[];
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
          <QueueChart queue={queue} />
        )}
      </section>

      <section class="ins-section" aria-labelledby="ins-blind">
        <h2 id="ins-blind">Blind spots this week</h2>
        <Blind blind={blindSpots(props.rows ?? [], props.now)} />
      </section>

      <section class="ins-section" aria-labelledby="ins-reach">
        <h2 id="ins-reach">One link, many posts</h2>
        <Reach reach={linkReach(props.rows ?? [], props.now, days)} now={props.now} days={days} />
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
