import { FEED_CHECKERS, route } from '../core/url/links';
import { postVerdict } from '../core/verdict/decide';
import type { LinkEvidence } from '../db/checks';
import type { TimelineRow } from '../db/queue';
import { BUSY, curly, Layout, Pencil, utcTime } from './pages';
import { serviceName } from './service';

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
const NOTICES = {
  held: "Held. It's in your Buffer drafts.",
  restored: 'Restored to its original time.',
  released: 'Changed by you in Buffer, so Lastcall let it go.',
  restored_slot: "Restored to the next free slot in its channel's posting schedule.",
  cant_restore: "Can't restore this post. The reason is on the post; it stays in your Buffer drafts.",
  ignored: "Ignored that link. The post's badge no longer counts it.",
  changed: 'This post changed in Buffer since the last sync. Reload and try again.',
  not_stale: 'Only Stale posts can be held.',
  already_held: 'This post is already held.',
  not_held: "This post isn't held any more. Reload to see its current state.",
  failed: "Buffer didn't confirm the change. Lastcall will check it again in a minute.",
  sample_created: 'Sample post created, scheduled 6 months ahead. Change its item in the demo shop, then watch this page.',
  samples_deleted: 'Sample posts deleted from Buffer.',
} as const;
export type NoticeCode = keyof typeof NOTICES;

/** The notices that report something going wrong, as opposed to the result of an action. */
const BAD_NOTICES: NoticeCode[] = ['cant_restore', 'changed', 'not_stale', 'already_held', 'not_held', 'failed'];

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
  if (badge === 'Checking') return 'Checking: confirming in 10 minutes';
  if (badge === 'Held' && row.hold) {
    const was = formatter(row.timezone, { day: 'numeric', month: 'short', ...HH_MM }).format(new Date(row.hold.originalDueAt));
    return `Held: ${row.hold.reason}, was ${was}`;
  }
  return badge;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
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

/** What happens to this post if nobody touches it. Fresh posts say nothing: only trouble earns a line. */
export function stakes(row: TimelineRow, badge: Badge, now: Date): string | undefined {
  if (badge === 'Stale') return `It publishes ${dueIn(now, row.dueAt)} unless you hold it.`;
  if (badge === 'Held') return row.hold?.reason === 'frozen' ? "It won't publish until you unfreeze." : "It won't publish. Lastcall puts it back when the link is fresh.";
  return badge === "Can't check" ? "Lastcall won't act on this post." : undefined;
}

/** The next 30 days, the span the queue covers. */
const RULER_DAYS = 30;

export type RulerMark = { at: number; kind: 'fresh' | 'stale' | 'held' | 'query' | 'nolink' };
const MARK_KIND: Record<Badge, RulerMark['kind']> = { Fresh: 'fresh', Stale: 'stale', Held: 'held', "Can't check": 'query', Checking: 'query', 'Not checked yet': 'query', 'No link': 'nolink' };

/** Each post's place on the ruler, as a percentage of the next 30 days. Anything later sits at the far end. */
export function rulerMarks(rows: TimelineRow[], now: Date): RulerMark[] {
  return rows.map((row) => {
    const at = ((Date.parse(row.dueAt) - now.getTime()) / (RULER_DAYS * DAY_MS)) * 100;
    return { at: Math.round(Math.min(100, Math.max(0, at)) * 10) / 10, kind: MARK_KIND[badgeFor(row)] };
  });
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

/** The post's own words in serif. The marked link's underline runs on as the leader to the margin. */
function Excerpt({ parts }: { parts: ExcerptPart[] }) {
  const firstMark = parts.findIndex((p) => p.marked);
  return (
    <p class="excerpt">
      {parts.map((part, i) => {
        if (part.marked) {
          return (
            <>
              <span class="mark">{part.text}</span>
              {i === firstMark && <span class="leader" aria-hidden="true" />}
            </>
          );
        }
        return firstMark >= 0 && i > firstMark ? <span class="after">{part.text}</span> : part.text;
      })}
    </p>
  );
}

/**
 * Why the post has its badge (FR-H2): each link, the evidence its latest verdict cites, conflicts and notice, and
 * "Ignore this link" (FR-F4) for each link that still counts.
 */
function EvidenceDrawer({ postId, links, csrf }: { postId: string; links: LinkEvidence[]; csrf: string }) {
  return (
    <details>
      <summary>Evidence</summary>
      {links.map((link) => (
        <div class="link-evidence">
          <p>
            {link.displayUrl}
            {link.resolvedUrl && link.resolvedUrl !== link.displayUrl ? ` → ${link.resolvedUrl}` : ''}
          </p>
          <p>{link.verdict ? `Last checked ${utcTime(link.verdict.decidedAt)}` : 'Not checked yet'}</p>
          {link.ignored ? (
            <p>
              <strong>Ignored</strong>
            </p>
          ) : (
            <form method="post" action={`/posts/${encodeURIComponent(postId)}/ignore`}>
              <input type="hidden" name="csrf" value={csrf} />
              <input type="hidden" name="matchKey" value={link.displayUrl} />
              <button type="submit">Ignore this link</button>
            </form>
          )}
          {link.verdict?.notice && <p>Notice: {link.verdict.notice}</p>}
          {link.evidence.map((e) => (
            <dl class="evidence">
              <dt>Tier</dt>
              <dd>{e.tier}</dd>
              <dt>Source</dt>
              <dd>{e.source}</dd>
              <dt>Says</dt>
              <dd>{e.says}</dd>
              <dt>Detail</dt>
              <dd>{e.detail}</dd>
              <dt>Excerpt</dt>
              <dd class="raw">{e.rawExcerpt}</dd>
              <dt>Fetched</dt>
              <dd>{utcTime(e.fetchedAt)}</dd>
            </dl>
          ))}
          {link.verdict && link.verdict.conflicts.length > 0 && (
            <>
              <p>Conflicts</p>
              <ul>
                {link.verdict.conflicts.map((conflict) => (
                  <li>{conflict}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      ))}
    </details>
  );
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

function PostRow({ row, csrf, now }: { row: TimelineRow; csrf: string; now: Date }) {
  const badge = badgeFor(row);
  const error = row.hold?.lastError;
  const staleUrls = (row.links ?? []).filter((l) => !l.ignored && l.verdict?.verdict === 'stale').flatMap((l) => [l.displayUrl, ...(l.resolvedUrl ? [l.resolvedUrl] : [])]);
  const parts = excerptParts(row.excerpt, row.hosts, staleUrls);
  const shown = parts.map((p) => p.text).join('');
  const offPage = row.hosts.filter((host) => !shown.includes(host));
  const move = moveClass(row, now);
  const next = stakes(row, badge, now);
  const shopLink = row.sample ? row.links?.[0]?.displayUrl : undefined;
  return (
    <li id={`live-post-${row.postId}`} class={`post ${BADGE_LOOK[badge]}${move}`} style={`--vt: post-${row.postId.replace(/[^\w-]/g, '-')}`}>
      <p class="time">{formatter(row.timezone, HH_MM).format(new Date(row.dueAt))}</p>
      <div class="copy">
        <Excerpt parts={parts} />
        <p class="byline">
          <span>
            {row.channelName} on {serviceName(row.service)}
            {row.channelDisconnected ? ' (disconnected)' : ''}
          </span>
          {row.sample && <span class="tag">Sample</span>}
          {offPage.length > 0 && <span>Links: {offPage.join(', ')}</span>}
        </p>
      </div>
      <div class="note">
        <p class="verdict">{curly(badgeText(row, badge))}</p>
        {move === ' post-back' && (
          <p class="restored">
            Restored
            <Pencil mark="tick" />
          </p>
        )}
        {next && <p class="stakes">{curly(next)}</p>}
        {row.links && row.links.length > 0 && <EvidenceDrawer postId={row.postId} links={row.links} csrf={csrf} />}
        {shopLink && badge !== 'Held' && (
          <p class="problem">
            <a href={shopLink} target="_blank" rel="noopener">
              Open in the demo shop
            </a>
          </p>
        )}
        {row.mediaProblems?.map((problem) => <p class="problem">Media problem: {problem}.</p>)}
        {badge === 'Held' && row.links !== undefined && row.links.length > 0 && row.links.every((l) => l.ignored) && (
          <p class="problem">Every link on this post is ignored, so Lastcall can’t tell when to restore it. Use Restore now.</p>
        )}
        {badge === 'Held' && row.hold?.tagless && <p class="problem">Held without a tag: Buffer didn’t let Lastcall add one. It’s in your Buffer drafts.</p>}
        {error && (row.hold?.state === 'failed' || row.hold?.state === 'held') && (
          <p class="problem problem-bad">
            {row.hold.state === 'failed' ? 'Hold failed' : 'Restore failed'}: {error}
          </p>
        )}
        {badge === 'Stale' && (
          <form method="post" action={`/posts/${encodeURIComponent(row.postId)}/hold`} {...BUSY}>
            <input type="hidden" name="csrf" value={csrf} />
            <button type="submit" class="primary">
              Hold
            </button>
          </form>
        )}
        {badge === 'Held' && (
          <form method="post" action={`/holds/${row.hold!.id}/restore`} {...BUSY}>
            <input type="hidden" name="csrf" value={csrf} />
            <button type="submit" class="primary">
              Restore now
            </button>
          </form>
        )}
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

export function scanSentence(s: ScanSummary): string {
  const parts = [`${s.posts} upcoming ${s.posts === 1 ? 'post' : 'posts'}, ${s.withLinks} with ${s.withLinks === 1 ? 'a link' : 'links'}.`];
  if (s.withLinks > 0) parts.push(`Lastcall can read stock or status on ${s.readable}.`);
  if (s.blocked > 0) parts.push(s.blocked === 1 ? '1 post links to a site that blocks checks.' : `${s.blocked} posts link to sites that block checks.`);
  if (s.pending > 0) parts.push(`${s.pending} still being checked.`);
  return parts.join(' ');
}

const LIVE_REFRESH = '3;url=/?live=1';
const FIRST_CHECKS_MS = 10 * 60_000;

export const DEMO_DOWN = "The demo shop isn't answering right now. Try again in a minute.";

/** True when a demo-shop link's latest check couldn't reach the shop (a timeout or network error). */
export function demoShopDown(rows: TimelineRow[], shopHost: string): boolean {
  return rows.some((row) =>
    (row.links ?? []).some(
      (l) => URL.parse(l.displayUrl)?.hostname === shopHost && l.evidence.some((e) => e.says === 'none' && (e.detail === 'timeout' || e.detail === 'network')),
    ),
  );
}

/** Placeholder rows while the first sync runs: the page's shape, never a bare spinner (W4.3). */
function Skeleton() {
  return (
    <ul id="live-loading" class="posts" aria-busy="true" aria-label="Loading your queue">
      {[0, 1, 2].map((i) => (
        <li class="skeleton" style={`--i: ${i}`} />
      ))}
    </ul>
  );
}

export function TimelinePage(props: {
  email: string;
  groups: DayGroup[];
  summary: Summary;
  csrf: string;
  notice?: string;
  shopHost?: string;
  now?: Date;
}) {
  const { email, groups, summary, csrf } = props;
  const now = props.now ?? new Date();
  const known = props.notice !== undefined && Object.hasOwn(NOTICES, props.notice);
  const notice = known ? NOTICES[props.notice as NoticeCode] : undefined;
  // P4-02: while a sample is watched or a link waits for its first check, reload from the cache (`live=1` never syncs).
  const rows = groups.flatMap((g) => g.rows);
  const loading = summary.syncing === true && rows.length === 0;
  const scan = scanSummary(rows);
  const frozenRows = rows.filter((r) => r.hold?.state === 'held' && r.hold.reason === 'frozen');
  const frozen = frozenRows.length;
  // First checks land within minutes of a sync; a link that never gets one (at the check cap, say) stops the reloads.
  const sinceSync = summary.lastSyncAt ? now.getTime() - summary.lastSyncAt.getTime() : Infinity;
  const live = loading || rows.some((r) => r.sample) || (scan.pending > 0 && sinceSync < FIRST_CHECKS_MS);
  const needs = groups.flatMap((g) => g.rows.filter((r) => badgeFor(r) === 'Stale').map((row) => ({ row })));
  const empty = 'Your queue has no upcoming posts';
  const heading = loading ? 'Reading your queue' : rows.length === 0 ? empty : (queueHeadline(summary.counts, pageOnlyPosts(rows)) ?? 'Upcoming posts');
  return (
    <Layout title="Timeline · Lastcall" nav="timeline" email={email} {...(live && { refresh: LIVE_REFRESH })}>
      {notice && (
        <p class={`notice${BAD_NOTICES.includes(props.notice as NoticeCode) ? ' notice-bad' : ''}`} role="status">
          {curly(notice)}
        </p>
      )}
      {summary.lastSyncFailed && <p class="notice notice-bad">Last sync failed. This is what Lastcall saw before it.</p>}
      {summary.rateLimitedMinutes !== undefined && (
        <p class="notice notice-bad">
          Buffer is busy. Lastcall will sync again in about {summary.rateLimitedMinutes} {summary.rateLimitedMinutes === 1 ? 'minute' : 'minutes'}.
        </p>
      )}
      {props.shopHost !== undefined && demoShopDown(rows, props.shopHost) && <p class="notice notice-bad">{curly(DEMO_DOWN)}</p>}
      {frozen > 0 && (
        <p class="notice">
          {frozen === 1 ? '1 post is' : `${frozen} posts are`} frozen in your Buffer drafts. {frozenRows.some((r) => !r.hold?.lastError) && 'Posts held for other reasons won’t restore on their own until you unfreeze. '}
          <a href="/freeze">Unfreeze</a>
        </p>
      )}
      <section id="live-board" class="board wide ruled">
        <div class="board-copy">
          <h1 class="headline" data-say>
            {curly(heading)}
          </h1>
          {needs.length > 0 && (
            <ul class="needs">
              {needs.map(({ row }) => (
                <li>
                  <a href={`#live-post-${row.postId}`}>
                    <span class="needs-when">{dueIn(now, row.dueAt)}</span>
                    <span class="needs-what">{row.staleReason ?? 'stale'}</span>
                    <span class="needs-post">{excerptParts(row.excerpt, row.hosts, []).map((p) => p.text).join('')}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && (
            <div class="ruler" aria-hidden="true">
              {rulerMarks(rows, now).map((mark) => (
                <i class={`on-${mark.kind}`} style={`left: ${mark.at}%`} />
              ))}
              <span>Today</span>
              <span>30 days</span>
            </div>
          )}
          {rows.length > 0 && (
            <p class="scan">
              {scanSentence(scan)} {scan.withLinks > 0 && <a href="/coverage">See what Lastcall can read</a>}
            </p>
          )}
          {!loading && groups.length === 0 && (
            <div class="empty">
              <p>Posts you schedule for the next 30 days appear here.</p>
              <a class="button primary" href="/try">
                Try it with a sample post
              </a>
              <Pencil mark="caret" />
            </div>
          )}
        </div>
        <div class="board-note">
          {rows.length > 0 && (
            <ul class="tally">
              {BADGES.filter((b) => summary.counts[b] > 0).map((b) => (
                <li>
                  {summary.counts[b]} {curly(b)}
                </li>
              ))}
            </ul>
          )}
          <p class="times">
            <span>{summary.lastSyncAt ? `Last sync ${utcTime(summary.lastSyncAt)}` : 'Not synced yet'}</span>
            {summary.nextSyncAt && <span>Next sync {utcTime(summary.nextSyncAt)}</span>}
            {summary.nextCheckAt && <span>Next check {utcTime(summary.nextCheckAt)}</span>}
          </p>
        </div>
      </section>
      {loading ? (
        <section class="day wide ruled">
          <Skeleton />
        </section>
      ) : (
        groups.map((group) => (
          <section class="day wide ruled">
            <h2>{dayLabel(group, now)}</h2>
            <ul class="posts">
              {group.rows.map((row) => (
                <PostRow row={row} csrf={csrf} now={now} />
              ))}
            </ul>
          </section>
        ))
      )}
    </Layout>
  );
}
