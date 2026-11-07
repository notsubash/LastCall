import { FEED_CHECKERS, route } from '../core/url/links';
import { postVerdict } from '../core/verdict/decide';
import type { LinkEvidence } from '../db/checks';
import type { TimelineRow } from '../db/queue';
import { Layout, utcTime } from './pages';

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

/**
 * Why the post has its badge (FR-H2): each link, the evidence its latest verdict cites, conflicts and notice, and
 * "Ignore this link" (FR-F4) for each link that still counts.
 */
function EvidenceDrawer({ postId, links, summary, csrf }: { postId: string; links: LinkEvidence[]; summary: string; csrf: string }) {
  return (
    <details>
      <summary>Why: {summary}</summary>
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

/** What a badge looks like: filled tickets were read, hollow ones couldn't be, pale ones have nothing to read. */
const BADGE_LOOK: Record<Badge, { ticket: string; square: string }> = {
  Fresh: { ticket: 'post-fresh', square: 'sq-fresh' },
  Stale: { ticket: 'post-stale', square: 'sq-stale' },
  Held: { ticket: 'post-held', square: 'sq-held' },
  "Can't check": { ticket: 'post-hollow', square: 'sq-hollow' },
  Checking: { ticket: 'post-hollow', square: 'sq-hollow' },
  'Not checked yet': { ticket: 'post-hollow', square: 'sq-hollow' },
  'No link': { ticket: 'post-pale', square: 'sq-pale' },
};

/** Shorter than the live page's reload, so a move plays on one render only. */
const MOVE_MS = 3000;

/** `post-out` lifts a ticket out of the stack and `post-back` drops it in, on the render right after the change. */
function moveClass(row: TimelineRow, now: Date): string {
  const at = row.hold?.updatedAt;
  if (at === undefined || now.getTime() - Date.parse(at) >= MOVE_MS) return '';
  if (row.hold?.state === 'held') return ' post-out';
  return row.hold?.state === 'restored' ? ' post-back' : '';
}

function PostRow({ row, csrf, now }: { row: TimelineRow; csrf: string; now: Date }) {
  const badge = badgeFor(row);
  const error = row.hold?.lastError;
  return (
    <li id={`live-post-${row.postId}`} class={`post ${BADGE_LOOK[badge].ticket}${moveClass(row, now)}`}>
      <div class="slot">
        <span class="ticket">{formatter(row.timezone, HH_MM).format(new Date(row.dueAt))}</span>
      </div>
      <div>
        <p class="row-head">
          <span class="badge">{badgeText(row, badge)}</span>
          {row.sample && <span class="tag">Sample</span>}
          <span class="channel">
            {row.channelName} · {row.service}
            {row.channelDisconnected ? ' (disconnected)' : ''}
          </span>
        </p>
        <p class="excerpt">{row.excerpt}</p>
        {row.hosts.length > 0 && <p class="hosts">Links: {row.hosts.join(', ')}</p>}
        {row.links && row.links.length > 0 && <EvidenceDrawer postId={row.postId} links={row.links} summary={badgeText(row, badge)} csrf={csrf} />}
        {row.mediaProblems?.map((problem) => <p class="problem">Media problem: {problem}.</p>)}
        {badge === 'Held' && row.links !== undefined && row.links.length > 0 && row.links.every((l) => l.ignored) && (
          <p class="problem">Every link on this post is ignored, so Lastcall can't tell when to restore it. Use Restore now.</p>
        )}
        {badge === 'Held' && row.hold?.tagless && <p class="problem">Held without a tag: Buffer didn't let Lastcall add one. It's in your Buffer drafts.</p>}
        {error && (row.hold?.state === 'failed' || row.hold?.state === 'held') && (
          <p class="problem">
            {row.hold.state === 'failed' ? 'Hold failed' : 'Restore failed'}: {error}
          </p>
        )}
        {badge === 'Stale' && (
          <form method="post" action={`/posts/${encodeURIComponent(row.postId)}/hold`}>
            <input type="hidden" name="csrf" value={csrf} />
            <button type="submit" class="primary">
              Hold
            </button>
          </form>
        )}
        {badge === 'Held' && (
          <form method="post" action={`/holds/${row.hold!.id}/restore`}>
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
  if (s.withLinks > 0) parts.push(`We can read stock or status on ${s.readable}.`);
  if (s.blocked > 0) parts.push(`${s.blocked} link to sites that block checks.`);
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
      {[0, 1, 2].map(() => (
        <li class="skeleton">Loading a post…</li>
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
  return (
    <Layout title="Timeline · Lastcall" nav="timeline" email={email} {...(live && { refresh: LIVE_REFRESH })}>
      {notice && (
        <p class="notice" role="status">
          {notice}
        </p>
      )}
      <section id="live-board" class="board">
        <h2 class="headline" data-say>
          {loading ? 'Reading your queue' : (queueHeadline(summary.counts, pageOnlyPosts(rows)) ?? 'Upcoming posts')}
        </h2>
        {rows.length > 0 && (
          <ol class="queue-map" aria-hidden="true">
            {groups.flatMap((g) => g.rows).map((row) => (
              <li class={`sq ${BADGE_LOOK[badgeFor(row)].square}`} />
            ))}
          </ol>
        )}
        <p class="summary">
          {BADGES.filter((b) => summary.counts[b] > 0).map((b) => (
            <span>
              <span class={`sq ${BADGE_LOOK[b].square}`} /> {summary.counts[b]} {b}
            </span>
          ))}
        </p>
        {rows.length > 0 && (
          <p class="scan">
            {scanSentence(scan)} {scan.withLinks > 0 && <a href="/coverage">See what Lastcall can read</a>}
          </p>
        )}
        <p class="summary times">
          <span>{summary.lastSyncAt ? `Last sync ${utcTime(summary.lastSyncAt)}` : 'Not synced yet'}</span>
          {summary.nextSyncAt && <span>Next sync {utcTime(summary.nextSyncAt)}</span>}
          {summary.nextCheckAt && <span>Next check {utcTime(summary.nextCheckAt)}</span>}
        </p>
      </section>
      {summary.lastSyncFailed && <p class="notice">Last sync failed. This is what Lastcall saw before it.</p>}
      {summary.rateLimitedMinutes !== undefined && (
        <p class="notice">
          Buffer is busy. Lastcall will sync again in about {summary.rateLimitedMinutes} {summary.rateLimitedMinutes === 1 ? 'minute' : 'minutes'}.
        </p>
      )}
      {props.shopHost !== undefined && demoShopDown(rows, props.shopHost) && <p class="notice">{DEMO_DOWN}</p>}
      {frozen > 0 && (
        <p class="notice">
          {frozen === 1 ? '1 post is' : `${frozen} posts are`} frozen in your Buffer drafts. {frozenRows.some((r) => !r.hold?.lastError) && "Posts held for other reasons won't restore on their own until you unfreeze. "}
          <a href="/freeze">Unfreeze</a>
        </p>
      )}
      {loading ? (
        <Skeleton />
      ) : groups.length === 0 ? (
        <div class="panel">
          <p>Your queue has no upcoming posts in the next 30 days.</p>
          <p>
            <a class="button primary" href="/try">
              Try it with a sample post
            </a>
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <section>
            <h3 class="day">{group.label}</h3>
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
