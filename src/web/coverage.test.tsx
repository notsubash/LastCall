import { describe, expect, it } from 'vitest';
import type { LinkEvidence } from '../db/checks';
import type { TimelineRow } from '../db/queue';
import { InsightsPage, coverageReport, linkHealth, queueInsights } from './coverage';

const AT = new Date('2026-11-05T12:00:00Z');
const verdict = (value: 'fresh' | 'stale' | 'cant_check' | 'checking', tierUsed: 1 | 2 | 3 | null, reason = 'in stock') => ({ verdict: value, reason, tierUsed, conflicts: [], decidedAt: AT });
const link = (displayUrl: string, over: Partial<LinkEvidence> = {}): LinkEvidence => ({ displayUrl, evidence: [], ignored: false, ...over });
let posts = 0;
const row = (...links: LinkEvidence[]) => ({ postId: `p${posts++}`, links }) as unknown as TimelineRow;
const NOW = new Date('2026-11-07T10:00:00Z');
const noQueue = { posts: 0, links: 0, noLink: 0, channels: [], destinations: [], cadence: Array<number>(30).fill(0) };
const noStats = { staleCaught: 0, held: 0, restored: 0 };
const page = (report: Parameters<typeof InsightsPage>[0]['report'], over: Partial<Parameters<typeof InsightsPage>[0]> = {}) =>
  String(<InsightsPage report={report} queue={noQueue} stats={noStats} health={{ fresh: 0, days: 0 }} now={NOW} {...over} />);

describe('the coverage sentence', () => {
  it('says how many links Lastcall can read, in words', async () => {
    const report = { total: 3, feed: 1, structured: 1, readable: 2, pageOnly: 1, pending: 0, cantCheck: 0, posts: 2, coveredPosts: 1, hosts: [] };
    const html = page(report);

    expect(html).toContain('Lastcall can read 2 of 3 links.');
    expect(html).not.toContain('queue-map');
  });
});

describe('coverageReport (FR-H4)', () => {
  it('lists every host once, with its links, what reads them and the Can\'t check share', () => {
    const report = coverageReport([
      row(link('https://shop.test/products/a', { verdict: verdict('fresh', 1) }), link('https://shop.test/products/b', { verdict: verdict('stale', 1, 'sold out') })),
      row(link('https://www.etsy.com/listing/1', { verdict: verdict('cant_check', null) })),
      row(link('https://blog.test/event', { verdict: verdict('fresh', 2) })),
      row(link('https://plain.test/about', { verdict: verdict('fresh', 3, 'page loads') })),
    ]);

    expect(report.total).toBe(5);
    expect(report.readable).toBe(3);
    expect(report).toMatchObject({ feed: 2, structured: 1, pageOnly: 1, pending: 0, cantCheck: 1, posts: 4, coveredPosts: 2 });
    expect(report.hosts).toEqual([
      { host: 'www.etsy.com', links: 1, posts: 1, reads: "Can't check", cantCheck: 1, cantCheckShare: 1, explanation: "etsy.com blocks automated checks, so Lastcall can't read this link." },
      { host: 'shop.test', links: 2, posts: 1, reads: 'Platform feed', cantCheck: 0, cantCheckShare: 0, explanation: "Lastcall reads stock or status from the platform's own feed." },
      { host: 'blog.test', links: 1, posts: 1, reads: 'Structured data', cantCheck: 0, cantCheckShare: 0, explanation: 'Lastcall reads stock or status from structured data on the page.' },
      { host: 'plain.test', links: 1, posts: 1, reads: 'Page status only', cantCheck: 0, cantCheckShare: 0, explanation: 'Lastcall can tell whether the page loads, but not its stock or status.' },
    ]);
  });

  it('counts a link on two posts once', () => {
    const shared = link('https://shop.test/products/a', { verdict: verdict('fresh', 1) });
    const report = coverageReport([row(shared), row(shared)]);
    expect(report).toMatchObject({ total: 1, posts: 2, coveredPosts: 2 });
    expect(report.hosts[0]).toMatchObject({ links: 1, posts: 2 });
  });

  it('leaves out ignored links', () => {
    expect(coverageReport([row(link('https://shop.test/products/a', { ignored: true }))]).hosts).toEqual([]);
  });

  it('reports a walled host before its first check, in the plural', () => {
    const [host] = coverageReport([row(link('https://www.etsy.com/listing/1'), link('https://www.etsy.com/listing/2'), link('https://www.etsy.com/listing/3'))]).hosts;
    expect(host).toMatchObject({ reads: "Can't check", cantCheckShare: 1, explanation: "etsy.com blocks automated checks, so Lastcall can't read these 3 links." });
  });

  it('names the reason when a site that is not walled can\'t be read', () => {
    const [host] = coverageReport([row(link('https://shy.test/x', { verdict: verdict('cant_check', null, 'blocked') }))]).hosts;
    expect(host).toMatchObject({ reads: "Can't check", cantCheckShare: 1, explanation: "Lastcall couldn't read this link: blocked." });
  });

  it('shows a partial share on a host with both kinds of link', () => {
    const [host] = coverageReport([row(link('https://mix.test/a', { verdict: verdict('cant_check', null, 'timeout') }), link('https://mix.test/b', { verdict: verdict('fresh', 2) }))]).hosts;
    expect(host).toMatchObject({ reads: 'Structured data', cantCheckShare: 0.5, explanation: "Lastcall can't read 1 of these 2 links right now." });
  });

  it('a page link with no check yet is pending, and a feed link already counts as a feed', () => {
    const report = coverageReport([row(link('https://blog.test/event')), row(link('https://shop.test/products/a'))]);
    expect(report.hosts.find((h) => h.host === 'blog.test')).toMatchObject({ reads: 'Not checked yet', explanation: 'Lastcall is still checking this link.' });
    expect(report.hosts.find((h) => h.host === 'shop.test')).toMatchObject({ reads: 'Platform feed' });
  });

  it('uses where a short link resolved to', () => {
    const [host] = coverageReport([row(link('https://bit.ly/x', { resolvedUrl: 'https://shop.test/products/a', verdict: verdict('fresh', 1) }))]).hosts;
    expect(host!.host).toBe('shop.test');
  });
});

describe('InsightsPage', () => {
  it('lists only the hosts Lastcall can’t check, with how many of their links', () => {
    const html = page(coverageReport([row(link('https://www.etsy.com/listing/1'), link('https://shop.test/products/a'))]));
    expect(html).toContain('Lastcall can read 1 of 2 links.');
    expect(html).toContain('www.etsy.com');
    expect(html).toContain('1 of 1');
    expect(html).not.toContain('<strong>shop.test</strong>');
  });

  it('says 1 link in the singular', () => {
    expect(page(coverageReport([row(link('https://shop.test/products/a'))]))).toContain('Lastcall can read 1 of 1 link.');
  });

  it('has empty states for no links and no posts', () => {
    const html = page(coverageReport([]));
    expect(html).toContain('No links in your queue yet');
    expect(html).toContain('Nothing scheduled yet.');
  });

  it('shows the last 30 days and link health as numbers, with a dash when there is nothing to measure', () => {
    const html = page(coverageReport([]), { stats: { staleCaught: 3, held: 2, restored: 1, medianHeldMs: 4 * 3_600_000 }, health: { fresh: 46, days: 50 } });
    expect(html).toMatch(/Stale caught<\/dt><dd class="ins-n">3</);
    expect(html).toContain('>4 h<');
    expect(html).toContain('>92%<');
    expect(page(coverageReport([]))).toMatch(/Median time held<\/dt><dd class="ins-n">–</);
  });

  it('shows each channel with its logo and counts', () => {
    const queue = { ...noQueue, posts: 2, links: 1, channels: [{ name: 'shop.bsky', service: 'bluesky', posts: 2, links: 1 }], cadence: [2, ...Array<number>(29).fill(0)] };
    const html = page(coverageReport([]), { queue });
    expect(html).toContain('brand-bluesky');
    expect(html).toContain('2 posts · 1 link');
  });
});

describe('queueInsights', () => {
  const now = new Date('2026-11-07T10:00:00Z');
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const post = (postId: string, channelName: string, service: string, dueAt: string, links: LinkEvidence[], hosts = links.map((l) => new URL(l.displayUrl).hostname)) =>
    ({ postId, channelName, service, timezone: 'UTC', dueAt, links, hosts }) as unknown as TimelineRow;

  const insights = queueInsights(
    [
      post('a', 'shop.bsky', 'bluesky', at(2), [link('https://shop.test/a'), link('https://shop.test/b', { ignored: true })]),
      post('b', 'shop.bsky', 'bluesky', at(26), [link('https://www.etsy.com/l/1')]),
      post('c', '@m@masto', 'mastodon', at(27), []),
      post('d', '@m@masto', 'mastodon', at(24 * 40), [link('https://later.test/x')]),
    ],
    now,
  );

  it('counts posts and counted links per channel in the next 30 days, busiest first', () => {
    expect(insights.channels).toEqual([
      { name: 'shop.bsky', service: 'bluesky', posts: 2, links: 2 },
      { name: '@m@masto', service: 'mastodon', posts: 1, links: 0 },
    ]);
  });

  it('ranks destinations by posts, and counts posts with no link', () => {
    expect(insights.destinations).toEqual([
      { host: 'etsy.com', posts: 1 },
      { host: 'shop.test', posts: 1 },
    ]);
    expect(insights.noLink).toBe(1);
  });

  it('counts posts per day for 30 days from today', () => {
    expect(insights.cadence).toHaveLength(30);
    expect(insights.cadence.slice(0, 3)).toEqual([1, 2, 0]);
    expect(insights.cadence.reduce((a, b) => a + b, 0)).toBe(3);
  });
});

describe('linkHealth', () => {
  const check = (verdict: 'fresh' | 'stale' | 'cant_check', at: string) => ({ verdict, reason: '', decidedAt: new Date(at) });

  it("counts each link's checked days by the day's last verdict", () => {
    const health = linkHealth([
      { matchKey: 'a', posts: 1, checks: [check('fresh', '2026-11-01T10:00:00Z'), check('stale', '2026-11-01T12:00:00Z'), check('fresh', '2026-11-02T09:00:00Z')] },
      { matchKey: 'b', posts: 1, checks: [check('cant_check', '2026-11-01T10:00:00Z')] },
      { matchKey: 'c', posts: 1, checks: [] },
    ]);
    expect(health).toEqual({ fresh: 1, days: 3 });
  });
});
