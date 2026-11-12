import { describe, expect, it } from 'vitest';
import type { LinkEvidence } from '../db/checks';
import type { TimelineRow } from '../db/queue';
import { InsightsPage, blindSpots, coverageReport, healthDays, linkHealth, linkReach, queueInsights } from './coverage';

const AT = new Date('2026-11-05T12:00:00Z');
const verdict = (value: 'fresh' | 'stale' | 'cant_check' | 'checking', tierUsed: 1 | 2 | 3 | null, reason = 'in stock') => ({ verdict: value, reason, tierUsed, conflicts: [], decidedAt: AT });
const link = (displayUrl: string, over: Partial<LinkEvidence> = {}): LinkEvidence => ({ displayUrl, evidence: [], ignored: false, ...over });
let posts = 0;
const row = (...links: LinkEvidence[]) => ({ postId: `p${posts++}`, links }) as unknown as TimelineRow;
const NOW = new Date('2026-11-07T10:00:00Z');
const noQueue = queueInsights([], NOW);
const noStats = { staleCaught: 0, held: 0, restored: 0 };
const page = (report: Parameters<typeof InsightsPage>[0]['report'], over: Partial<Parameters<typeof InsightsPage>[0]> = {}) =>
  String(<InsightsPage report={report} queue={noQueue} stats={noStats} health={{ fresh: 0, days: 0 }} healthDays={healthDays([], NOW)} checks={0} now={NOW} {...over} />);

describe('the coverage sentence', () => {
  it('says how many links Lastcall can read, in words', async () => {
    const report = { total: 3, feed: 1, structured: 1, readable: 2, pageOnly: 1, pending: 0, cantCheck: 0, posts: 2, coveredPosts: 1, hosts: [], sources: [] };
    const html = page(report);

    expect(html).toContain('Lastcall reads stock or status for 2 of 3 links.');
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
    expect(host).toMatchObject({ reads: "Can't check", cantCheckShare: 1, explanation: "Lastcall couldn't read this link: the site blocks automated checks." });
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
  it('counts what Lastcall can read, and leaves the hosts it can’t check to Blind spots', () => {
    const html = page(coverageReport([row(link('https://www.etsy.com/listing/1'), link('https://shop.test/products/a'))]));
    expect(html).toContain('Lastcall reads stock or status for 1 of 2 links.');
    expect(html).not.toContain('www.etsy.com');
    expect(html).not.toContain('ins-blocked');
    const at = (id: string) => html.indexOf(`id="${id}"`);
    expect(at('ins-last')).toBeLessThan(at('ins-read'));
    expect(at('ins-read')).toBeLessThan(at('ins-reach'));
    expect(at('ins-reach')).toBeLessThan(at('ins-blind'));
  });

  it('says 1 link in the singular', () => {
    expect(page(coverageReport([row(link('https://shop.test/products/a'))]))).toContain('Lastcall reads stock or status for 1 of 1 link.');
  });

  it('has empty states for no links and no posts', () => {
    const html = page(coverageReport([]));
    expect(html).toContain('No links in your queue yet');
    expect(html).toContain('Nothing scheduled yet.');
  });

  it('shows the last 30 days as numbers, with a dash when there is nothing to measure', () => {
    const html = page(coverageReport([]), { stats: { staleCaught: 3, held: 2, restored: 1, medianHeldMs: 4 * 3_600_000 }, health: { fresh: 46, days: 50 }, checks: 120 });
    expect(html).toMatch(/<span class="ins-n">120<\/span><span class="route-label">Checks</);
    expect(html).toMatch(/<span class="ins-n">3<\/span><span class="route-label">Stale caught</);
    expect(html).toContain('>4 h<');
    expect(html).toContain('>92%<');
    expect(page(coverageReport([]))).toMatch(/Median time held<\/dt><dd class="ins-n">–</);
  });

  it('shows a skeleton, and reloads, while the first sync runs', () => {
    const html = page(coverageReport([]), { loading: true });
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('<meta http-equiv="refresh" content="3"/>');
    expect(html).not.toContain('Nothing scheduled yet.');
  });

  it('shows the two foresight sections, with their empty states', () => {
    const html = page(coverageReport([]));
    expect(html).toContain('One link, many posts');
    expect(html).toContain('No link is shared by two or more upcoming posts.');
    expect(html).toContain('Blind spots this week');
    expect(html).toContain('Lastcall can vouch for every post with a link this week.');
    expect(html).not.toContain('posting schedule');
    expect(html).not.toContain('blind-week');
  });

  it('lists the links and platforms Lastcall can’t check, one link under its platform', () => {
    const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();
    const post = (postId: string, dueAt: string, links: LinkEvidence[]) =>
      ({ postId, channelName: 'shop.bsky', service: 'bluesky', timezone: 'UTC', channelDisconnected: false, dueAt, excerpt: `Post ${postId}`, links, hosts: [], linkVerdicts: [] }) as unknown as TimelineRow;
    const html = page(coverageReport([]), {
      rows: [
        post('b', at(26), [link('https://www.etsy.com/listing/1'), link('https://www.etsy.com/listing/2')]),
        post('d', at(40), [link('https://slow.test/x', { verdict: verdict('cant_check', null, 'timed out') })]),
      ],
    });
    expect(html).toContain('etsy.com/listing/1');
    expect(html).toContain('etsy.com/listing/2');
    expect(html).toContain('slow.test/x');
    expect(html).toContain('>etsy.com<');
    expect(html).toContain('>slow.test<');
    expect(html).toContain('Post b');
    expect(html).toContain('href="/?evidence=b#live-post-b"');
    expect(html).toContain('href="/?evidence=d#live-post-d"');
    expect(html).not.toContain('blind-week');
    expect(html).not.toContain('blind-sq');
  });

  it('draws each shared link in from the start of the period', () => {
    const at = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString();
    const tee = link('https://shop.test/products/tee', { verdict: verdict('fresh', 1) });
    const post = (postId: string, dueAt: string) =>
      ({ postId, channelName: 'shop.bsky', service: 'bluesky', timezone: 'UTC', dueAt, excerpt: `Post ${postId}`, links: [tee], hosts: [], linkVerdicts: [] }) as unknown as TimelineRow;
    const html = page(coverageReport([]), { rows: [post('a', at(2)), post('b', at(30))] });
    expect(html).toContain('class="reach-row" style="--i: 0"');
    expect(html).toContain('class="reach-dot" style="--x:');
  });

  it('spreads post-by-post and health charts across the 7-day or 30-day window', () => {
    const postRow = {
      postId: 'p1',
      channelName: 'shop.bsky',
      service: 'bluesky',
      timezone: 'UTC',
      dueAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
      excerpt: 'Post p1',
      links: [link('https://shop.test/a', { verdict: verdict('fresh', 1) })],
      hosts: ['shop.test'],
      linkVerdicts: ['fresh'],
    } as unknown as TimelineRow;

    const html7 = page(coverageReport([postRow]), {
      queue: queueInsights([postRow], NOW, 7),
      healthDays: healthDays([], NOW, 7),
      filter: { channels: [], days: 7 },
    });
    expect(html7).toContain('class="qc qc-7" aria-label="Posts per day, next 7 days" style="--cols: 7;');
    expect(html7).toContain('class="hc hc-7" aria-label="Watched links per day, last 7 days" style="--cols: 7"');

    const html30 = page(coverageReport([postRow]), {
      queue: queueInsights([postRow], NOW, 30),
      healthDays: healthDays([], NOW, 30),
      filter: { channels: [], days: 30 },
    });
    expect(html30).toContain('class="qc qc-30" aria-label="Posts per day, next 30 days" style="--cols: 30;');
    expect(html30).toContain('class="hc hc-30" aria-label="Watched links per day, last 30 days" style="--cols: 30"');
  });
});

describe('the Read by list', () => {
  it('names the platform whose feed reads a link, then the kind of check, read ones first', () => {
    const report = coverageReport([
      row(link('https://shop.test/products/a', { verdict: verdict('fresh', 1) }), link('https://shop.test/products/b', { verdict: verdict('stale', 1, 'sold out') })),
      row(link('https://www.youtube.com/watch?v=abc', { verdict: verdict('fresh', 1) })),
      row(link('https://blog.test/event', { verdict: verdict('fresh', 2) })),
      row(link('https://www.etsy.com/listing/1', { verdict: verdict('cant_check', null) })),
    ]);
    expect(report.sources.map((s) => [s.label, s.links, s.read])).toEqual([
      ['Shopify', 2, true],
      ['Structured data on the page', 1, true],
      ['YouTube', 1, true],
      ["Can't check", 1, false],
    ]);
    expect(page(report)).toContain('brand-shopify');
  });
});

describe('queueInsights', () => {
  const now = new Date('2026-11-07T10:00:00Z');
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const post = (postId: string, dueAt: string, links: LinkEvidence[], linkVerdicts: (string | undefined)[], hosts = links.map((l) => new URL(l.displayUrl).hostname)) =>
    ({ postId, channelName: 'shop.bsky', service: 'bluesky', timezone: 'UTC', dueAt, excerpt: `Post ${postId}`, links, hosts, linkVerdicts }) as unknown as TimelineRow;

  const insights = queueInsights(
    [
      post('a', at(2), [link('https://shop.test/a'), link('https://shop.test/b', { ignored: true })], ['fresh']),
      post('b', at(26), [link('https://www.etsy.com/l/1')], ['cant_check']),
      post('c', at(27), [], []),
      post('e', at(24 * 5), [link('https://later.test/y')], [undefined]),
      post('d', at(24 * 40), [link('https://later.test/x')], ['fresh']),
    ],
    now,
  );

  it('puts each post of the next 30 days on its day, as a square in its status', () => {
    expect(insights.days).toHaveLength(30);
    expect(insights.days[0]!.posts).toEqual([{ postId: 'a', badge: 'Fresh', time: '12:00', excerpt: 'Post a' }]);
    expect(insights.days[1]!.posts.map((p) => p.badge)).toEqual(["Can't check", 'No link']);
    expect(insights.days.reduce((n, d) => n + d.posts.length, 0)).toBe(4);
  });

  it('counts posts, counted links, posts with no link and posts per status', () => {
    expect(insights).toMatchObject({ posts: 4, links: 3, noLink: 1, badges: { Fresh: 1, "Can't check": 1, 'No link': 1, 'Not checked yet': 1 } });
  });
});

describe('linkReach: one link, many posts', () => {
  const now = new Date('2026-11-07T10:00:00Z');
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const post = (postId: string, dueAt: string, links: LinkEvidence[], service = 'bluesky', channelName = 'shop.bsky') =>
    ({ postId, channelName, service, timezone: 'UTC', dueAt, excerpt: `Post ${postId}`, links, hosts: [], linkVerdicts: [] }) as unknown as TimelineRow;
  const tee = 'https://shop.test/products/tee';
  const hoodie = 'https://shop.test/products/hoodie';
  const rows = [
    post('a', at(2), [link(tee, { verdict: verdict('fresh', 1) })]),
    post('b', at(30), [link(`${tee}?utm_source=x`)]),
    post('c', at(50), [link(tee), link(hoodie)], 'mastodon', '@shop@mastodon.social'),
    post('d', at(3), [link(hoodie)]),
    post('lonely', at(4), [link('https://shop.test/products/cap')]),
    post('ignored', at(5), [link(tee, { ignored: true })]),
    post('past', at(-1), [link(tee)]),
    post('later', at(24 * 40), [link(tee)]),
  ];

  it('groups upcoming posts by link (tracking parameters and all), keeps links shared by 2 or more, most posts first', () => {
    const reach = linkReach(rows, now, 30);
    expect(reach.map((r) => [r.label, r.posts.map((p) => p.postId), r.channels])).toEqual([
      ['shop.test/products/tee', ['a', 'b', 'c'], 2],
      ['shop.test/products/hoodie', ['d', 'c'], 2],
    ]);
    expect(reach[0]!.verdict).toBe('fresh');
  });

  it('only counts posts inside the period', () => {
    expect(linkReach(rows, now, 1).map((r) => r.label)).toEqual([]);
    expect(linkReach(rows, now, 7)[0]!.posts).toHaveLength(3);
  });
});

describe('blindSpots: the posts Lastcall can’t vouch for this week', () => {
  const now = new Date('2026-11-07T10:00:00Z');
  const at = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const post = (postId: string, dueAt: string, links: LinkEvidence[], over: Partial<TimelineRow> = {}) =>
    ({ postId, channelName: 'shop.bsky', service: 'bluesky', timezone: 'UTC', channelDisconnected: false, dueAt, excerpt: `Post ${postId}`, links, hosts: [], linkVerdicts: [], ...over }) as unknown as TimelineRow;
  const rows = [
    post('a', at(2), [link('https://shop.test/a', { verdict: verdict('fresh', 1) })]),
    post('b', at(26), [link('https://www.etsy.com/listing/1')]),
    post('c', at(30), [link('https://example.com/offer', { verdict: verdict('fresh', 3, 'page loads') })]),
    post('d', at(40), [link('https://slow.test/x', { verdict: verdict('cant_check', null, 'timed out') })]),
    post('f', at(60), [link('https://shop.test/f', { verdict: verdict('fresh', 1) })], { channelDisconnected: true }),
    post('g', at(24 * 9), [link('https://slow.test/y', { verdict: verdict('cant_check', null, 'timed out') })]),
    post('h', at(3), []),
  ];
  const spots = blindSpots(rows, now);

  it('lists each post of the next 7 days Lastcall can’t vouch for, and why, soonest first', () => {
    expect(spots.spots.map((s) => [s.postId, s.why, s.host])).toEqual([
      ['b', 'blocked', 'etsy.com'],
      ['c', 'page only', 'example.com'],
      ['d', 'unreadable', 'slow.test'],
      ['f', 'disconnected', 'shop.test'],
    ]);
    expect(spots.spots[2]!.detail).toBe('timed out');
  });

  it('groups the blind spots by platform and lists each link under it, most posts first', () => {
    const more = [...rows, post('e', at(70), [link('https://www.etsy.com/listing/2')]), post('k', at(80), [link('https://www.etsy.com/listing/3')])];
    expect(blindSpots(more, now).groups.map((g) => [g.why, g.host, g.posts, g.firstPostId, g.links.map((l) => l.label)])).toEqual([
      ['blocked', 'etsy.com', 3, 'b', ['etsy.com/listing/1', 'etsy.com/listing/2', 'etsy.com/listing/3']],
      ['page only', 'example.com', 1, 'c', ['example.com/offer']],
      ['unreadable', 'slow.test', 1, 'd', ['slow.test/x']],
      ['disconnected', 'shop.bsky', 1, 'f', ['shop.test/f']],
    ]);
  });

  it('is empty, not alarming, when every post can be vouched for', () => {
    expect(blindSpots([rows[0]!], now).spots).toEqual([]);
  });
});

describe('healthDays', () => {
  it("counts each day's watched links by how they ended the day, oldest day first", () => {
    const now = new Date('2026-11-07T10:00:00Z');
    const check = (verdict: 'fresh' | 'stale' | 'cant_check', at: string) => ({ verdict, reason: '', decidedAt: new Date(at) });
    const days = healthDays(
      [
        { matchKey: 'a', posts: 1, checks: [check('fresh', '2026-11-07T08:00:00Z'), check('stale', '2026-11-07T09:00:00Z')] },
        { matchKey: 'b', posts: 1, checks: [check('cant_check', '2026-11-06T10:00:00Z'), check('fresh', '2026-11-07T09:30:00Z')] },
      ],
      now,
    );
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toEqual({ date: '2026-11-07', fresh: 1, stale: 1, cantCheck: 0 });
    expect(days.at(-2)).toEqual({ date: '2026-11-06', fresh: 0, stale: 0, cantCheck: 1 });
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
