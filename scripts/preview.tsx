// Renders every page with sample data to .preview/*.html, for screenshots during design work. Not shipped.
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import type { TimelineRow } from '../src/db/queue';
import { SignedOutPage } from '../src/web/home';
import { NotFoundPage, DeleteAccountPage, DeletedPage, ConfirmPage } from '../src/web/pages';
import { ActivityPage } from '../src/web/activity';
import { groupByDay, TimelinePage, BADGES, badgeFor, type Badge } from '../src/web/timeline';
import { SettingsPage } from '../src/web/settings';
import { TryPage } from '../src/web/try';
import { InsightsPage, coverageReport, healthDays, queueInsights, scheduleFill } from '../src/web/coverage';

const out = process.argv[2] ?? '.preview';
mkdirSync(`${out}/fonts`, { recursive: true });
copyFileSync('src/web/fonts/sofia-sans.woff2', `${out}/fonts/sofia-sans.woff2`);
copyFileSync('src/web/icons.svg', `${out}/icons.svg`);
for (const f of ['demo.js', 'demo.css', 'kit/stageshow.css']) { mkdirSync(`${out}/kit`, { recursive: true }); copyFileSync(`src/web/static/${f}`, `${out}/${f}`); }
const now = new Date('2026-11-07T12:00:00Z');
const at = (h: number) => new Date(now.getTime() + h * 3600_000).toISOString();
const ev = (verdict: 'fresh' | 'stale' | 'cant_check', reason?: string) => ({
  verdict: { verdict, reason: reason ?? (verdict === 'fresh' ? 'in stock' : 'blocked'), tierUsed: verdict === 'cant_check' ? null : 1, decidedAt: now, conflicts: [] } as never,
  evidence: [{ tier: 1, source: 'shopify-feed', says: verdict === 'stale' ? 'unavailable' : 'available', detail: `available=${verdict !== 'stale'} variants=1`, rawExcerpt: `{"available": ${verdict !== 'stale'}, "title": "Kenya AA"}`, fetchedAt: now } as never],
  ignored: false,
});
const row = (o: Partial<TimelineRow>): TimelineRow => ({
  postId: String(Math.random()),
  channelName: 'harbourcoffee.bsky.social',
  service: 'bluesky',
  timezone: 'Europe/London',
  channelDisconnected: false,
  dueAt: at(3),
  excerpt: 'Our winter roast is back for a week only. Grab a bag before it goes: https://shop.example.com/winter',
  hosts: ['shop.example.com'],
  linkVerdicts: ['fresh'],
  ...o,
});
const rows: TimelineRow[] = [
  row({ postId: 'a', dueAt: at(2), staleReason: 'sold out', linkVerdicts: ['stale'], excerpt: 'Last 20 bags of the Kenya AA. Ships Monday. https://shop.example.com/kenya', links: [{ displayUrl: 'https://shop.example.com/kenya', ...ev('stale', 'sold out') }] }),
  row({ postId: 'b', dueAt: at(5), links: [{ displayUrl: 'https://shop.example.com/winter', ...ev('fresh') }] }),
  row({ postId: 'c', dueAt: at(26), service: 'mastodon', channelName: '@harbour@mastodon.social', excerpt: 'We are hiring a weekend barista in Leith. Apply here: https://boards.greenhouse.io/harbour/jobs/42', hosts: ['boards.greenhouse.io'], linkVerdicts: ['stale'], staleReason: 'job closed', hold: { id: 1, state: 'held', reason: 'job closed', originalDueAt: at(26), tagless: false }, links: [{ displayUrl: 'https://boards.greenhouse.io/harbour/jobs/42', ...ev('stale', 'job closed') }] }),
  row({ postId: 'd', dueAt: at(30), excerpt: 'Tasting night on the 21st, tickets on Eventbrite https://www.eventbrite.com/e/123', hosts: ['www.eventbrite.com'], linkVerdicts: ['cant_check'], links: [{ displayUrl: 'https://www.eventbrite.com/e/123', ...ev('cant_check', 'blocked'), evidence: [] }] }),
  row({ postId: 'e', dueAt: at(52), excerpt: 'Good morning from the roastery. Monday beans are on.', hosts: [], linkVerdicts: [], links: [] }),
  row({ postId: 'f', dueAt: at(75), excerpt: 'New brew guide on the blog https://harbour.example.com/guide', hosts: ['harbour.example.com'], linkVerdicts: [undefined], links: [{ displayUrl: 'https://harbour.example.com/guide', evidence: [], ignored: false }] }),
  row({ postId: 'g', dueAt: at(200), excerpt: 'Our Black Friday bundle https://shop.example.com/bundle', linkVerdicts: ['fresh'], links: [{ displayUrl: 'https://shop.example.com/bundle', ...ev('fresh') }] }),
  row({ postId: 'h', dueAt: at(98), excerpt: 'Cupping class this Thursday: six seats left, coffee and pastries on us. Book via https://bit.ly/harb', hosts: ['bit.ly'], linkVerdicts: ['fresh'], links: [{ displayUrl: 'https://bit.ly/harb', resolvedUrl: 'https://shop.example.com/products/cupping-class', ...ev('fresh') }] }),
  row({ postId: 'i', dueAt: at(101), excerpt: 'Restock alert: Ethiopia Guji is back https://shop.example.com/guji', linkVerdicts: ['fresh'], links: [{ displayUrl: 'https://shop.example.com/guji', ...ev('fresh') }] }),
  row({ postId: 'j', dueAt: at(104), excerpt: 'Our Etsy mugs https://www.etsy.com/listing/1', hosts: ['www.etsy.com'], linkVerdicts: ['cant_check'], links: [{ displayUrl: 'https://www.etsy.com/listing/1', ...ev('cant_check'), evidence: [] }] }),
  row({ postId: 'k', dueAt: at(108), excerpt: 'Weekend hours https://harbour.example.com/hours', hosts: ['harbour.example.com'], linkVerdicts: ['fresh'], links: [{ displayUrl: 'https://harbour.example.com/hours', ...ev('fresh') }] }),
  row({ postId: 'l', dueAt: at(340), excerpt: 'Advent calendar pre-orders https://shop.example.com/advent', linkVerdicts: ['fresh'], links: [{ displayUrl: 'https://shop.example.com/advent', ...ev('fresh') }] }),
  row({ postId: 'm', dueAt: at(500), excerpt: 'Gift cards for the holidays https://shop.example.com/gift', linkVerdicts: ['fresh'], links: [{ displayUrl: 'https://shop.example.com/gift', ...ev('fresh') }] }),
];
// A busy day: eight posts on one day, for the "+N more" list.
const dense: TimelineRow[] = Array.from({ length: 8 }, (_, i) =>
  row({
    postId: `busy-${i}`,
    dueAt: at(148 + i),
    service: ['instagram', 'facebook', 'bluesky', 'mastodon'][i % 4]!,
    channelName: ['harbourcoffee', 'Harbour Coffee', 'harbourcoffee.bsky.social', '@harbour@mastodon.social'][i % 4]!,
    excerpt: `Saturday market stall ${i + 1}: come and say hello https://shop.example.com/market-${i}`,
    linkVerdicts: [i === 2 ? 'stale' : 'fresh'],
    ...(i === 2 && { staleReason: 'sold out' }),
    links: [{ displayUrl: `https://shop.example.com/market-${i}`, ...ev(i === 2 ? 'stale' : 'fresh', i === 2 ? 'sold out' : undefined) }],
  }),
);
const counts = Object.fromEntries(BADGES.map((b) => [b, 0])) as Record<Badge, number>;
for (const r of rows) counts[badgeFor(r)]++;
const summary = { counts, lastSyncAt: new Date(now.getTime() - 120_000), nextSyncAt: new Date(now.getTime() + 600_000), nextCheckAt: new Date(now.getTime() + 300_000), lastSyncFailed: false };

// Activity: six watched links over 30 days, two checks a day; `pick(daysAgo)` gives that day's verdict and reason.
const history = (days: number, pick: (d: number) => ['fresh' | 'stale' | 'cant_check' | 'checking', string]) =>
  Array.from({ length: days * 2 }, (_, i) => {
    const d = days - 1 - Math.floor(i / 2);
    const [verdict, reason] = pick(d);
    return { verdict, reason, decidedAt: new Date(now.getTime() - d * 86_400_000 - (i % 2 ? 2 : 8) * 3600_000) };
  });
const watched = (matchKey: string, posts: number, checks: ReturnType<typeof history>) => ({ matchKey, posts, checks, current: checks.at(-1)! });
const activityLinks = [
  watched('https://shop.example.com/products/kenya-aa', 2, history(30, (d) => (d >= 9 && d <= 11 ? ['stale', 'sold out'] : ['fresh', 'in stock']))),
  watched('https://shop.example.com/products/winter-roast', 1, history(30, () => ['fresh', 'in stock'])),
  watched('https://boards.greenhouse.io/harbour/jobs/42', 1, history(30, (d) => (d === 0 ? ['stale', 'job closed'] : ['fresh', 'open']))),
  watched('https://www.eventbrite.com/e/tasting-night-123', 1, history(22, () => ['cant_check', 'blocked'])),
  watched('https://harbour.example.com/brew-guide', 1, history(4, () => ['fresh', 'page up'])),
  watched('https://www.youtube.com/watch?v=roastery-tour', 1, history(30, (d) => (d === 17 ? ['cant_check', 'timed out'] : ['fresh', 'video up']))),
];
const log = (h: number, kind: string, message: string) => ({ at: at(h), kind, message, refs: null });
const activityRows = [
  log(-2, 'email_sent', 'Emailed you: A post is held: job closed'),
  log(-2.01, 'hold', 'Held: job closed'),
  log(-2.02, 'verdict_changed', "boards.greenhouse.io changed from Fresh to Stale (job closed)"),
  log(-2.03, 'check', 'Checked boards.greenhouse.io: Stale (job closed)'),
  log(-2.04, 'check', 'Checked shop.example.com: Fresh (in stock)'),
  log(-2.05, 'check', 'Checked shop.example.com: Fresh (in stock)'),
  log(-2.06, 'check', 'Checked www.youtube.com: Fresh (video up)'),
  log(-2.07, 'check', 'Checked harbour.example.com: Fresh (page up)'),
  log(-3, 'sync_finished', 'Sync finished'),
  log(-3.01, 'post_new', 'New post in your queue'),
  log(-3.02, 'sync_started', 'Sync started'),
  log(-5, 'token_refreshed', 'Renewed the Buffer connection.'),
  log(-20, 'sync_finished', 'Sync finished'),
  log(-20.01, 'sync_started', 'Sync started'),
  log(-26, 'restore', 'Restored to its original time'),
  log(-26.01, 'verdict_changed', 'shop.example.com changed from Stale to Fresh (in stock)'),
  log(-26.02, 'check', 'Checked shop.example.com: Fresh (in stock)'),
  log(-28, 'check', "Checked www.eventbrite.com: Can't check (blocked)"),
  log(-29, 'check', 'Checked shop.example.com: Fresh (in stock)'),
  log(-30, 'restore_failed', "Restore failed: Buffer didn't answer the re-read"),
  log(-31, 'link_ignored', 'Ignored a link: shop.example.com'),
  log(-32, 'sync_finished', 'Sync finished'),
];

const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const previewChannels = [
  { name: 'harbourcoffee.bsky.social', service: 'bluesky', timeZone: 'Europe/London', disconnected: false, schedule: weekdays.map((day) => ({ day, paused: day === 'sun', times: ['09:00', '12:30', '17:00'] })), dueAts: rows.map((r) => new Date(r.dueAt)) },
  { name: '@harbour@mastodon.social', service: 'mastodon', timeZone: 'Europe/London', disconnected: true, schedule: weekdays.map((day) => ({ day, paused: false, times: ['10:00'] })), dueAts: [new Date(now.getTime() + 26 * 3600_000)] },
];

const pages: Record<string, unknown> = {
  signedout: <SignedOutPage />,
  timeline: <TimelinePage email="maya@harbour.example" groups={groupByDay(rows)} summary={summary} csrf="x" now={now} />,
  'timeline-empty': <TimelinePage email="maya@harbour.example" groups={[]} summary={{ counts: Object.fromEntries(BADGES.map((b) => [b, 0])) as never, lastSyncFailed: false, lastSyncAt: now }} csrf="x" now={now} />,
  settings: <SettingsPage rules={[{ action: 'hold', reason: 'sold out', scopeHost: '' } as never]} gateOpen={true} csrf="x" saved="holds" defaultTimeZone="Europe/London" email="maya@harbour.example" orgs={[{ id: 'o1', name: 'Harbour Coffee', upcoming: 12, frozen: 0, within: { 24: 2, 72: 5 } }, { id: 'o2', name: 'Side project', upcoming: 3, frozen: 3, within: { 24: 0, 72: 1 } }]} />,
  'settings-gate': <SettingsPage rules={[]} gateOpen={false} csrf="x" digestTimeZone="Europe/London" defaultTimeZone="Europe/London" orgs={[]} />,
  freeze: <SettingsPage rules={[]} gateOpen={true} csrf="x" defaultTimeZone="Europe/London" email="maya@harbour.example" orgs={[{ id: 'o1', name: 'Harbour Coffee', upcoming: 12, frozen: 4, within: { 24: 2, 72: 5 } }, { id: 'o2', name: 'Side project', upcoming: 3, frozen: 0, within: { 24: 0, 72: 1 } }]} run={{ kind: 'freeze', orgId: 'o1', total: 12, done: 4, skipped: 0, cancelled: false, finished: false }} />,
  try: <TryPage channels={[{ id: 'c1', name: 'harbourcoffee.bsky.social', service: 'bluesky', disconnected: false }, { id: 'c2', name: '@harbour@mastodon.social', service: 'mastodon', disconnected: false }]} samples={1} shopHost="lastcall-shop.subash-pandey.com" copy="k7f3q2" csrf="x" demoDown={false} />,
  'timeline-loading': <TimelinePage email="maya@harbour.example" groups={[]} summary={{ counts: Object.fromEntries(BADGES.map((b) => [b, 0])) as never, lastSyncFailed: false, syncing: true }} csrf="x" now={now} />,
  insights: <InsightsPage report={coverageReport(rows)} queue={queueInsights(rows, now)} stats={{ staleCaught: 4, held: 3, restored: 2, medianHeldMs: 5 * 3600_000 }} health={{ fresh: 141, days: 156 }} healthDays={healthDays(activityLinks, now)} checks={212} schedule={scheduleFill(previewChannels, now)} now={now} />,
  'insights-empty': <InsightsPage report={coverageReport([])} queue={queueInsights([], now)} stats={{ staleCaught: 0, held: 0, restored: 0 }} health={{ fresh: 0, days: 0 }} healthDays={healthDays([], now)} checks={0} schedule={[]} now={now} />,
  'insights-loading': <InsightsPage report={coverageReport([])} queue={queueInsights([], now)} stats={{ staleCaught: 0, held: 0, restored: 0 }} health={{ fresh: 0, days: 0 }} healthDays={healthDays([], now)} checks={0} schedule={[]} loading now={now} />,
  'insights-one': <InsightsPage report={coverageReport(rows.slice(1, 2))} queue={queueInsights(rows.slice(1, 2), now)} stats={{ staleCaught: 0, held: 0, restored: 0 }} health={{ fresh: 2, days: 2 }} healthDays={healthDays(activityLinks.slice(0, 1), now)} checks={2} schedule={scheduleFill(previewChannels.slice(0, 1), now)} now={now} />,
  'timeline-calendar': <TimelinePage email="maya@harbour.example" groups={groupByDay([...rows, ...dense])} summary={summary} csrf="x" now={now} view="calendar" />,
  'timeline-evidence': <TimelinePage email="maya@harbour.example" groups={groupByDay(rows)} summary={summary} csrf="x" now={now} openEvidence="h" checkWait={180_000} />,
  activity: <ActivityPage now={now} links={activityLinks} rows={activityRows} />,
  'activity-all': <ActivityPage now={now} links={activityLinks} rows={activityRows} showAll />,
  'activity-empty': <ActivityPage now={now} links={[]} rows={[]} />,
  notfound: <NotFoundPage />,
  delete: <DeleteAccountPage held={[]} csrf="x" />,
  'delete-held': <DeleteAccountPage held={[{ excerpt: 'We are hiring a weekend barista in Leith. Apply here: https://boards.greenhouse.io/harbour/jobs/42', channelName: '@harbour@mastodon.social' }]} csrf="x" />,
  deleted: <DeletedPage leftInDrafts={[{ excerpt: 'Last 20 bags of the Kenya AA. Ships Monday.', channelName: 'harbourcoffee.bsky.social' }]} samplesLeft={1} />,
  confirm: <ConfirmPage question="Hold this post?" excerpt="Last 20 bags of the Kenya AA. Ships Monday. https://shop.example.com/kenya" channelName="harbourcoffee.bsky.social" consequence="Hold moves this post to your Buffer drafts with a held: tag." action="/posts/a/hold" fields={{}} csrf="x" button="Hold this post" />,
};
for (const [name, el] of Object.entries(pages)) {
  const html = String(el);
  writeFileSync(`${out}/${name}.html`, html);
  writeFileSync(`${out}/${name}-dark.html`, html.replace("<html lang=\"en\">", "<html lang=\"en\" data-theme=\"dark\">"));
  writeFileSync(`${out}/${name}-light.html`, html.replace("<html lang=\"en\">", "<html lang=\"en\" data-theme=\"light\">"));
}
console.log(`wrote ${Object.keys(pages).length} pages to ${out}`);
