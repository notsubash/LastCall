import { FEED_CHECKERS, route } from '../core/url/links';
import type { WatchedLink } from '../db/activity';
import type { LinkEvidence } from '../db/checks';
import type { HoldStats } from '../db/insights';
import type { TimelineRow } from '../db/queue';
import { Brand } from './brands';
import { Icon, type IconName } from './icons';
import { curly, Layout } from './pages';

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
  };
}


/** Each way of reading a link as a chip: the two that read stock or status are solid, the rest quiet. */
export const READS_LOOK: Record<string, [string, IconName]> = {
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
const TOP = 5;

export type QueueInsights = {
  posts: number;
  links: number;
  noLink: number;
  channels: { name: string; service: string; posts: number; links: number }[];
  destinations: { host: string; posts: number }[];
  /** Posts per day, today first, for 30 days. */
  cadence: number[];
};

/** The next 30 days of the queue: per channel, per destination, per day. Ignored links don't count. */
export function queueInsights(rows: TimelineRow[], now: Date): QueueInsights {
  const zone = rows[0]?.timezone ?? 'UTC';
  const key = (at: Date, tz: string) => {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
    } catch {
      return at.toISOString().slice(0, 10);
    }
  };
  const days = new Map(Array.from({ length: WINDOW_DAYS }, (_, i) => [key(new Date(now.getTime() + i * DAY_MS), zone), i]));
  const cadence = Array<number>(WINDOW_DAYS).fill(0);
  const channels = new Map<string, QueueInsights['channels'][number]>();
  const destinations = new Map<string, Set<string>>();
  let posts = 0;
  let links = 0;
  let noLink = 0;
  for (const row of rows) {
    const at = new Date(row.dueAt);
    const day = at < now ? 0 : days.get(key(at, row.timezone));
    if (day === undefined) continue;
    const counted = (row.links ?? []).filter((l) => !l.ignored);
    posts++;
    links += counted.length;
    cadence[day]!++;
    if (row.hosts.length === 0) noLink++;
    const channel = channels.get(row.channelName) ?? { name: row.channelName, service: row.service, posts: 0, links: 0 };
    channel.posts++;
    channel.links += counted.length;
    channels.set(row.channelName, channel);
    for (const link of counted) {
      const host = hostOf(link).replace(/^www\./, '');
      destinations.set(host, (destinations.get(host) ?? new Set()).add(row.postId));
    }
  }
  return {
    posts,
    links,
    noLink,
    channels: [...channels.values()].sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name)),
    destinations: [...destinations]
      .map(([host, ids]) => ({ host, posts: ids.size }))
      .sort((a, b) => b.posts - a.posts || a.host.localeCompare(b.host))
      .slice(0, TOP),
    cadence,
  };
}

/** Link health over the window: each watched link's checked days, judged by that day's last verdict (UTC). */
export function linkHealth(links: WatchedLink[]): { fresh: number; days: number } {
  let fresh = 0;
  let days = 0;
  for (const link of links) {
    const last = new Map<string, string>();
    for (const check of link.checks) last.set(check.decidedAt.toISOString().slice(0, 10), check.verdict);
    days += last.size;
    fresh += [...last.values()].filter((v) => v === 'fresh').length;
  }
  return { fresh, days };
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

/** A labelled bar: the share of `max`, never colour alone (the number is beside it). */
const Bar = ({ n, max }: { n: number; max: number }) => (
  <span class="ins-bar" aria-hidden="true">
    <i style={`width: ${max === 0 ? 0 : Math.max(4, (n / max) * 100)}%`} />
  </span>
);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function InsightsPage(props: { report: Coverage; queue: QueueInsights; stats: HoldStats; health: { fresh: number; days: number }; now: Date }) {
  const { report, queue, stats, health, now } = props;
  const { total, readable } = report;
  const tiers = [
    { key: 'feed', label: 'Platform feed', n: report.feed },
    { key: 'structured', label: 'Structured data', n: report.structured },
    { key: 'page', label: 'Page status only', n: report.pageOnly },
    { key: 'pending', label: 'Not checked yet', n: report.pending },
    { key: 'query', label: 'Can’t check', n: report.cantCheck },
  ].filter((t) => t.n > 0);
  const blocked = report.hosts.filter((h) => h.cantCheck > 0);
  const busiest = Math.max(1, ...queue.cadence);
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const healthPct = health.days === 0 ? undefined : Math.round((health.fresh / health.days) * 100);
  const maxChannel = Math.max(0, ...queue.channels.map((c) => c.posts));
  const maxHost = Math.max(0, ...queue.destinations.map((d) => d.posts));
  return (
    <Layout title="Insights · Lastcall" nav="insights">
      <header class="page-head">
        <div>
          <h1>Insights</h1>
          <p>Your next 30 days, and what Lastcall did in the last 30.</p>
        </div>
      </header>

      <section class="ins-section" aria-labelledby="ins-last">
        <h2 id="ins-last">Last 30 days</h2>
        <dl class="ins-stats">
          <div>
            <dt>Stale caught</dt>
            <dd class="ins-n">{stats.staleCaught}</dd>
          </div>
          <div>
            <dt>Posts held</dt>
            <dd class="ins-n">{stats.held}</dd>
          </div>
          <div>
            <dt>Restored</dt>
            <dd class="ins-n">{stats.restored}</dd>
          </div>
          <div>
            <dt>Median time held</dt>
            <dd class="ins-n">{stats.medianHeldMs === undefined ? '–' : span(stats.medianHeldMs)}</dd>
          </div>
          <div>
            <dt>Link health</dt>
            <dd class="ins-n">{healthPct === undefined ? '–' : `${healthPct}%`}</dd>
            <dd class="ins-sub">{health.days === 0 ? 'No checks yet' : `Fresh on ${health.fresh} of ${plural(health.days, 'checked link-day')}`}</dd>
          </div>
        </dl>
      </section>

      <section class="ins-section" aria-labelledby="ins-next">
        <h2 id="ins-next">Next 30 days</h2>
        {queue.posts === 0 ? (
          <div class="card ins-empty">
            <InsightsArt />
            <p>Nothing scheduled yet.</p>
          </div>
        ) : (
          <div class="ins-grid">
            <div class="card ins-cadence">
              <dl class="ins-row">
                <div>
                  <dt>Posts</dt>
                  <dd class="ins-n">{queue.posts}</dd>
                </div>
                <div>
                  <dt>Links</dt>
                  <dd class="ins-n">{queue.links}</dd>
                </div>
                <div>
                  <dt>No link</dt>
                  <dd class="ins-n">{queue.noLink}</dd>
                </div>
              </dl>
              <ol class="ins-days" aria-label="Posts per day">
                {queue.cadence.map((n, i) => (
                  <li style={`--h: ${(n / busiest) * 100}%`} class={n === 0 ? 'is-zero' : undefined} title={`${date.format(new Date(now.getTime() + i * DAY_MS))}: ${plural(n, 'post')}`}>
                    <span class="sr">
                      {date.format(new Date(now.getTime() + i * DAY_MS))}: {plural(n, 'post')}
                    </span>
                  </li>
                ))}
              </ol>
              <p class="ins-axis" aria-hidden="true">
                <span>Today</span>
                <span>{date.format(new Date(now.getTime() + (WINDOW_DAYS - 1) * DAY_MS))}</span>
              </p>
            </div>
            <div class="card ins-list">
              <h3>Channels</h3>
              <ul>
                {queue.channels.map((c) => (
                  <li>
                    <span class="ins-name">
                      <Brand service={c.service} />
                      <span>{c.name}</span>
                    </span>
                    <Bar n={c.posts} max={maxChannel} />
                    <span class="ins-count">
                      {plural(c.posts, 'post')} · {plural(c.links, 'link')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div class="card ins-list">
              <h3>Top destinations</h3>
              {queue.destinations.length === 0 ? (
                <p class="quiet">No links yet.</p>
              ) : (
                <ul>
                  {queue.destinations.map((d) => (
                    <li>
                      <span class="ins-name">{d.host}</span>
                      <Bar n={d.posts} max={maxHost} />
                      <span class="ins-count">{plural(d.posts, 'post')}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <section class="ins-section" aria-labelledby="ins-read">
        <h2 id="ins-read">What Lastcall can read</h2>
        {total === 0 ? (
          <p class="quiet">No links in your queue yet.</p>
        ) : (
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
        )}
      </section>
    </Layout>
  );
}
