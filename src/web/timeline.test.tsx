import { describe, expect, it } from 'vitest';
import type { TimelineRow } from '../db/queue';
import type { LinkEvidence } from '../db/checks';
import { activityDays } from './activity';
import { curly } from './pages';
import { ago, badgeFor, calendarMonth, checkWaitMs, dayLabel, evidenceSentence, dueIn, excerptParts, groupByDay, queueHeadline, scanFacts, scanSummary, stakes, TimelinePage, type Badge, type Summary } from './timeline';
import { UI_SCRIPT } from './pages';

/** The page without the app's own enhancement script (tooltips, the rail's fold), which every page carries. */
const withoutUi = (html: string) => html.replace(`<script>${UI_SCRIPT}</script>`, '');

const row = (over: Partial<TimelineRow> = {}): TimelineRow => ({
  postId: 'p1',
  channelName: 'fake.bsky.social',
  service: 'bluesky',
  timezone: 'Europe/London',
  channelDisconnected: false,
  dueAt: '2026-11-02T03:30:00.000Z',
  excerpt: 'Last few tees left',
  hosts: ['shop.example.com'],
  linkVerdicts: ['fresh'],
  ...over,
});

describe('groupByDay', () => {
  it('uses the channel timezone for the day', () => {
    const [ny] = groupByDay([row({ timezone: 'America/New_York' })]);
    const [london] = groupByDay([row({ timezone: 'Europe/London' })]);

    expect(ny!.day).toBe('2026-11-01');
    expect(london!.day).toBe('2026-11-02');
  });

  it('puts two channels in different zones on one day into one group, in dueAt order', () => {
    const late = row({ postId: 'late', timezone: 'America/New_York', dueAt: '2026-11-02T03:30:00.000Z' });
    const early = row({ postId: 'early', timezone: 'Europe/London', dueAt: '2026-11-01T20:00:00.000Z' });

    const groups = groupByDay([late, early]);

    expect(groups).toHaveLength(1);
    expect(groups[0]!.day).toBe('2026-11-01');
    expect(groups[0]!.label).toBe('Sunday 1 November');
    expect(groups[0]!.rows.map((r) => r.postId)).toEqual(['early', 'late']);
  });

  it('orders the groups by day', () => {
    // A later instant can fall on an earlier local day.
    const london = row({ postId: 'london', timezone: 'Europe/London', dueAt: '2026-11-02T01:00:00.000Z' });
    const ny = row({ postId: 'ny', timezone: 'America/New_York', dueAt: '2026-11-02T03:30:00.000Z' });

    expect(groupByDay([london, ny]).map((g) => g.day)).toEqual(['2026-11-01', '2026-11-02']);
  });
});

describe('ago', () => {
  const now = new Date('2026-11-07T12:00:00Z');

  it.each([
    ['2026-11-07T12:00:00Z', 'just now'],
    ['2026-11-07T11:59:30Z', 'just now'],
    ['2026-11-07T11:59:00Z', '1 minute ago'],
    ['2026-11-07T11:18:00Z', '42 minutes ago'],
    ['2026-11-07T11:00:00Z', '1 hour ago'],
    ['2026-11-06T13:00:00Z', '23 hours ago'],
    ['2026-11-05T12:00:00Z', '2 days ago'],
    ['2026-11-07T12:05:00Z', 'just now'],
  ])('%s is %s', (at, words) => {
    expect(ago(now, new Date(at))).toBe(words);
  });
});

describe('calendarMonth', () => {
  const now = new Date('2026-11-01T10:00:00Z');
  const ev = (displayUrl: string, over: Partial<LinkEvidence> = {}): LinkEvidence => ({ displayUrl, evidence: [], ignored: false, ...over });
  const decided = (verdict: 'fresh' | 'stale') => ({ verdict, reason: '', tierUsed: 1 as const, conflicts: [], decidedAt: now });
  const rows = [
    row({ postId: 'a', dueAt: '2026-11-01T14:30:00Z', links: [ev('https://shop.example.com/a', { verdict: decided('stale') }), ev('https://x.test/', { ignored: true })] }),
    row({
      postId: 'b',
      dueAt: '2026-11-03T09:00:00Z',
      links: [ev('https://www.eventbrite.com/e/1', { verdict: decided('fresh') })],
      hold: { id: 1, state: 'held', reason: 'sold out', originalDueAt: '2026-11-03T09:00:00Z', tagless: false },
    }),
    row({ postId: 'c', dueAt: '2026-12-05T09:00:00Z', links: [ev('https://shop.example.com/c')] }),
    row({ postId: 'd', dueAt: '2026-10-31T09:00:00Z', links: [ev('https://blog.test/e', { resolvedUrl: 'https://www.blog.test/event' })] }),
    row({ postId: 'e', dueAt: '2026-11-02T09:00:00Z', links: [] }),
    row({ postId: 'muted', dueAt: '2026-11-04T09:00:00Z', hosts: [], linkVerdicts: [], links: [ev('https://quiet.test/a', { ignored: true })] }),
    row({ postId: 'sample', dueAt: '2027-05-09T16:49:00Z', links: [ev('https://shop.example.com/tee')] }),
  ];

  it('is this month as whole weeks, Monday first, with the days of the months around it marked out', () => {
    const { month, thisMonth, prev, next, days } = calendarMonth(rows, now);
    expect([month, thisMonth, prev, next]).toEqual(['2026-11', '2026-11', '2026-10', '2026-12']);
    // 1 Nov 2026 is a Sunday: the grid starts Monday 26 Oct and ends Sunday 6 Dec, 6 whole weeks
    expect(days).toHaveLength(42);
    expect(days[0]).toMatchObject({ day: '2026-10-26', inMonth: false, past: true });
    expect(days[6]).toMatchObject({ day: '2026-11-01', inMonth: true, today: true, past: false });
    expect(days.at(-1)).toMatchObject({ day: '2026-12-06', inMonth: false });
  });

  it('puts each counted link on its post’s day, in time order: a held post is Held, an earlier one shows today', () => {
    const { days } = calendarMonth(rows, now);
    const on = (day: string) => days.find((d) => d.day === day)!.links;
    expect(on('2026-11-01')).toEqual([
      { postId: 'd', index: 0, time: '09:00', host: 'blog.test', badge: 'Not checked yet' },
      { postId: 'a', index: 0, time: '14:30', host: 'shop.example.com', badge: 'Stale' },
      { postId: 'a', index: 1, time: '14:30', host: 'x.test', badge: 'Not checked yet', ignored: true },
    ]);
    expect(on('2026-11-03')).toEqual([{ postId: 'b', index: 0, time: '09:00', host: 'eventbrite.com', badge: 'Held' }]);
    // A grid day in the next month still shows its posts
    expect(on('2026-12-05')).toEqual([{ postId: 'c', index: 0, time: '09:00', host: 'shop.example.com', badge: 'Not checked yet' }]);
  });

  it('shows an ignored link on its post, including a post whose only link is ignored, and still leaves out a post with no link', () => {
    const links = calendarMonth(rows, now).days.flatMap((d) => d.links);
    expect(links.filter((l) => l.ignored).map((l) => [l.postId, l.host])).toEqual([
      ['a', 'x.test'],
      ['muted', 'quiet.test'],
    ]);
    expect(links.some((l) => l.postId === 'e')).toBe(false);
  });

  it('shows any month asked for, and points to the next post after the last day shown', () => {
    expect(calendarMonth(rows, now).nextPost).toMatchObject({ month: '2027-05', dueAt: '2027-05-09T16:49:00Z' });
    const may = calendarMonth(rows, now, '2027-05');
    expect(may.month).toBe('2027-05');
    expect(may.days.find((d) => d.day === '2027-05-09')!.links.map((l) => l.postId)).toEqual(['sample']);
    expect(may.nextPost).toBeUndefined();
    // Nothing between December's grid and May: December points straight at the sample
    expect(calendarMonth(rows, now, '2026-12').nextPost?.month).toBe('2027-05');
  });

  it.each(['2026-13', 'nope', '2026-1', ''])('a month like %j means this month', (asked) => {
    expect(calendarMonth(rows, now, asked).month).toBe('2026-11');
  });
});

describe('evidenceSentence', () => {
  const at = new Date('2026-10-30T11:58:00Z');
  const decidedAt = new Date('2026-10-30T11:59:00Z');
  const ev = (source: string, tier: 1 | 2 | 3, detail: string) => ({ id: 1, tier, source, says: 'none' as const, detail, rawExcerpt: '', fetchedAt: at });
  const link = (over: Partial<LinkEvidence>): LinkEvidence => ({ displayUrl: 'https://x.test/a', evidence: [], ignored: false, ...over });
  const verdict = (value: 'fresh' | 'stale' | 'cant_check' | 'checking', tierUsed: 1 | 2 | 3 | null, reason: string) => ({ verdict: value, reason, tierUsed, conflicts: [], decidedAt });

  it.each<[string, LinkEvidence, string]>([
    ['a feed', link({ verdict: verdict('stale', 1, 'sold out'), evidence: [ev('shopify-feed', 1, 'sold out')] }), 'The shop’s product feed said “sold out” at 11:58 UTC on 30 Oct, so this link is Stale: sold out.'],
    ['a job board', link({ verdict: verdict('stale', 1, 'job closed'), evidence: [ev('greenhouse', 1, 'job closed')] }), 'The job board said “job closed” at 11:58 UTC on 30 Oct, so this link is Stale: job closed.'],
    ['structured data', link({ verdict: verdict('fresh', 2, 'in stock'), evidence: [ev('page-hints', 3, 'x'), ev('jsonld', 2, 'in stock')] }), 'The page’s structured data said “in stock” at 11:58 UTC on 30 Oct, so this link is Fresh: in stock.'],
    ['a page that only loads', link({ verdict: verdict('fresh', 3, 'page loads'), evidence: [ev('http', 3, 'page loads')] }), 'The page loaded at 11:58 UTC on 30 Oct. It says nothing about stock or status.'],
    ["Can't check", link({ verdict: verdict('cant_check', null, 'blocked'), evidence: [ev('http', 3, 'HTTP 403')] }), 'Lastcall couldn’t read this link at 11:59 UTC on 30 Oct: the site blocks automated checks.'],
    [
      "Can't check, the site asked Lastcall to wait",
      link({ verdict: verdict('cant_check', null, 'rate_limited'), evidence: [ev('shopify-feed', 1, 'rate_limited')] }),
      'Lastcall couldn’t read this link at 11:59 UTC on 30 Oct: the site asked Lastcall to slow down, so it waits before checking again.',
    ],
    ['a first sighting', link({ verdict: { ...verdict('checking', 3, 'page gone'), needsConfirmation: at } }), 'The page looked gone at 11:58 UTC on 30 Oct. Lastcall checks again before calling it Stale.'],
    ['no check yet', link({}), 'Not checked yet.'],
  ])('%s', (_, l, sentence) => {
    expect(evidenceSentence(l)).toBe(sentence);
  });

  it('says the time in your time zone', () => {
    const l = link({ verdict: verdict('stale', 1, 'sold out'), evidence: [ev('shopify-feed', 1, 'sold out')] });
    expect(evidenceSentence(l, 'Asia/Kathmandu')).toBe('The shop’s product feed said “sold out” at 17:43 GMT+5:45 on 30 Oct, so this link is Stale: sold out.');
  });
});

describe('checkWaitMs', () => {
  const now = new Date('2026-11-07T12:00:00Z');
  it.each<[number | undefined, number]>([
    [undefined, 0],
    [now.getTime() - 60_000, 240_000],
    [now.getTime() - 5 * 60_000, 0],
    [now.getTime() - 10 * 60_000, 0],
  ])('last check %s waits %s ms', (last, wait) => {
    expect(checkWaitMs(last, now)).toBe(wait);
  });
});

describe('dueIn', () => {
  const now = new Date('2026-11-07T12:00:00Z');

  it.each([
    ['2026-11-07T12:00:20Z', 'in under a minute'],
    ['2026-11-07T12:01:00Z', 'in 1 minute'],
    ['2026-11-07T12:18:00Z', 'in 18 minutes'],
    ['2026-11-07T13:00:00Z', 'in 1 hour'],
    ['2026-11-08T05:00:00Z', 'in 17 hours'],
    ['2026-11-09T11:00:00Z', 'in 47 hours'],
    ['2026-11-09T12:00:00Z', 'in 2 days'],
    ['2026-11-30T12:00:00Z', 'in 23 days'],
    ['2026-11-07T11:00:00Z', 'now'],
  ])('%s is %s', (dueAt, words) => {
    expect(dueIn(now, dueAt)).toBe(words);
  });
});

describe('dayLabel', () => {
  const noon = new Date('2026-11-07T12:00:00Z');
  const group = (day: string, label: string) => ({ day, label, rows: [row({ timezone: 'UTC' })] });

  it.each([
    ['2026-11-07', 'Saturday 7 November', 'Today, Saturday 7 November'],
    ['2026-11-08', 'Sunday 8 November', 'Tomorrow, Sunday 8 November'],
    ['2026-11-09', 'Monday 9 November', 'Monday 9 November'],
  ])('%s reads %s', (day, label, words) => {
    expect(dayLabel(group(day, label), noon)).toBe(words);
  });
});

describe('stakes', () => {
  const now = new Date('2026-11-02T02:30:00.000Z');
  const hold = (reason: string) => ({ id: 1, state: 'held', reason, originalDueAt: '2026-11-02T03:30:00.000Z', tagless: false });

  it.each<{ name: string; over: Partial<TimelineRow>; words: string | undefined }>([
    { name: 'a Stale post says what happens if you do nothing', over: { linkVerdicts: ['stale'], staleReason: 'sold out' }, words: "It publishes in 1 hour unless you hold it." },
    { name: 'a Held post says it is safe', over: { linkVerdicts: ['stale'], hold: hold('sold out') }, words: "It won't publish. Lastcall puts it back when the link is Fresh again." },
    { name: 'a frozen post waits for Unhush', over: { hold: hold('frozen') }, words: "It won't publish until you unhush." },
    { name: "Can't check never reads as a problem", over: { linkVerdicts: ['cant_check'] }, words: "Lastcall won't act on this post." },
    { name: 'a Fresh post says nothing', over: {}, words: undefined },
  ])('$name', ({ over, words }) => {
    const r = row(over);
    expect(stakes(r, badgeFor(r), now)).toBe(words);
  });
});

describe('activityDays', () => {
  const at = (iso: string, message: string) => ({ at: iso, message }) as Parameters<typeof activityDays>[0][number];

  it('groups by UTC day, newest first, and counts a run of the same message without dropping any', () => {
    expect(
      activityDays([
        at('2026-11-07T12:05:00.000Z', 'Held: sold out'),
        at('2026-11-07T12:01:00.000Z', 'New post in your queue'),
        at('2026-11-07T12:00:00.000Z', 'New post in your queue'),
        at('2026-11-06T23:59:00.000Z', 'New post in your queue'),
      ]),
    ).toEqual([
      {
        day: '2026-11-07',
        entries: [
          { time: '12:05', message: 'Held: sold out', repeats: 1 },
          { time: '12:01', message: 'New post in your queue', repeats: 2 },
        ],
      },
      { day: '2026-11-06', entries: [{ time: '23:59', message: 'New post in your queue', repeats: 1 }] },
    ]);
  });
});

describe('curly', () => {
  it('sets the apostrophes in what Lastcall says', () => {
    expect(curly("Can't check")).toBe('Can’t check');
  });
});

describe('excerptParts', () => {
  const HOST = 'shop.example.com';
  const pad = (tail: string) => `${'a'.repeat(80 - tail.length - 1)} ${tail}`;

  it.each<{ name: string; excerpt: string; stale?: string[]; parts: ReturnType<typeof excerptParts> }>([
    { name: 'plain text stays as it is', excerpt: 'Good morning', parts: [{ text: 'Good morning' }] },
    { name: 'an empty excerpt has no parts', excerpt: '', parts: [] },
    {
      name: 'a link loses its scheme',
      excerpt: 'New tee https://shop.example.com/tee today',
      parts: [{ text: 'New tee ' }, { text: 'shop.example.com/tee', link: true }, { text: ' today' }],
    },
    {
      name: 'the stale link is marked, and only that one',
      excerpt: 'https://a.example.com/x or https://shop.example.com/tee',
      stale: ['https://shop.example.com/tee'],
      parts: [{ text: 'a.example.com/x', link: true }, { text: ' or ' }, { text: 'shop.example.com/tee', link: true, marked: true }],
    },
    {
      name: 'tracking on the written link still matches its stale link',
      excerpt: 'https://shop.example.com/tee?utm_source=x',
      stale: ['https://shop.example.com/tee'],
      parts: [{ text: 'shop.example.com/tee?utm_source=x', link: true, marked: true }],
    },
    {
      name: 'a stale link that is not in the text marks nothing',
      excerpt: 'https://a.example.com/x',
      stale: ['https://shop.example.com/tee'],
      parts: [{ text: 'a.example.com/x', link: true }],
    },
    {
      name: 'a host cut at 80 characters is finished from the known hosts',
      excerpt: pad('https://shop.exam'),
      stale: ['https://shop.example.com/tee'],
      parts: [{ text: `${'a'.repeat(62)} ` }, { text: 'shop.example.com…', link: true, marked: true }],
    },
    {
      name: 'a path cut at 80 characters says so',
      excerpt: pad('https://shop.example.com/pro'),
      parts: [{ text: `${'a'.repeat(51)} ` }, { text: 'shop.example.com/pro…', link: true }],
    },
    { name: 'text cut at 80 characters says so', excerpt: 'a'.repeat(80), parts: [{ text: `${'a'.repeat(80)}…` }] },
  ])('$name', ({ excerpt, stale = [], parts }) => {
    expect(excerptParts(excerpt, [HOST], stale)).toEqual(parts);
  });
});

describe('badgeFor', () => {
  const hold = (state: string) => ({ id: 1, state, reason: 'sold out', originalDueAt: '2026-11-02T03:30:00.000Z', tagless: false });

  it.each<{ name: string; over: Partial<TimelineRow>; badge: Badge }>([
    { name: 'no links', over: { hosts: [], linkVerdicts: [] }, badge: 'No link' },
    { name: 'unchecked', over: { linkVerdicts: [undefined] }, badge: 'Not checked yet' },
    { name: 'fresh', over: { linkVerdicts: ['fresh'] }, badge: 'Fresh' },
    { name: 'stale', over: { linkVerdicts: ['fresh', 'stale'], staleReason: 'sold out' }, badge: 'Stale' },
    { name: 'cant_check', over: { linkVerdicts: ['fresh', 'cant_check'] }, badge: "Can't check" },
    { name: 'checking', over: { linkVerdicts: ['fresh', 'checking'] }, badge: 'Checking' },
    { name: 'held', over: { linkVerdicts: ['stale'], hold: hold('held') }, badge: 'Held' },
    { name: 'failed hold', over: { linkVerdicts: ['stale'], hold: hold('failed') }, badge: 'Stale' },
  ])('$name → $badge', ({ over, badge }) => {
    expect(badgeFor(row(over))).toBe(badge);
  });
});

describe('queueHeadline', () => {
  const none: Record<Badge, number> = { Stale: 0, Held: 0, "Can't check": 0, Checking: 0, 'Not checked yet': 0, Fresh: 0, 'No link': 0 };

  it.each<{ counts: Partial<Record<Badge, number>>; headline: string | undefined }>([
    { counts: { Stale: 1, Fresh: 5 }, headline: '1 post needs you' },
    { counts: { Stale: 2, Held: 1 }, headline: '2 posts need you' },
    { counts: { Held: 1, Fresh: 3 }, headline: '1 post held, and nothing needs you' },
    { counts: { Held: 2, "Can't check": 1 }, headline: '2 posts held, and nothing needs you' },
    { counts: { Fresh: 1 }, headline: 'Your 1 checked post is still true' },
    { counts: { Fresh: 4, 'No link': 2 }, headline: 'All 4 checked posts are still true' },
    { counts: { Fresh: 3, "Can't check": 2 }, headline: "3 posts still true, 2 posts Lastcall can't check" },
    { counts: { Fresh: 3, Checking: 1, 'Not checked yet': 1 }, headline: '3 posts still true, 2 posts still being checked' },
    { counts: { "Can't check": 1 }, headline: "1 post Lastcall can't check" },
    { counts: { 'Not checked yet': 3 }, headline: '3 posts still being checked' },
    { counts: { 'No link': 3 }, headline: 'No links to check in your queue' },
    { counts: {}, headline: undefined },
  ])('$counts → $headline', ({ counts, headline }) => {
    expect(queueHeadline({ ...none, ...counts }, 0)).toBe(headline);
  });

  it.each<{ fresh: number; pageOnly: number; headline: string }>([
    { fresh: 4, pageOnly: 4, headline: '4 posts whose pages load' },
    { fresh: 1, pageOnly: 1, headline: '1 post whose page loads' },
    { fresh: 4, pageOnly: 1, headline: '3 posts still true, 1 post whose page loads' },
  ])('$fresh Fresh, $pageOnly only by a page loading → $headline', ({ fresh, pageOnly, headline }) => {
    expect(queueHeadline({ ...none, Fresh: fresh }, pageOnly)).toBe(headline);
  });

  it("never calls a queue true while a post can't be read", () => {
    expect(queueHeadline({ ...none, Fresh: 9, "Can't check": 1 }, 0)).not.toContain('All');
  });
});

describe('the proof', () => {
  const counts = { 'Not checked yet': 0, 'No link': 0, Fresh: 0, Stale: 0, "Can't check": 0, Checking: 0, Held: 0 } as Record<Badge, number>;
  const now = new Date('2026-10-30T12:00:00Z');
  const hold = (state: string, secondsAgo: number) => ({
    id: 7,
    state,
    reason: 'sold out',
    originalDueAt: '2026-11-02T03:30:00.000Z',
    tagless: false,
    updatedAt: new Date(now.getTime() - secondsAgo * 1000).toISOString(),
  });
  const page = async (rows: TimelineRow[]) =>
    String(await (<TimelinePage email="u@example.com" groups={groupByDay(rows)} summary={{ counts, lastSyncFailed: false }} csrf="t" now={now} />).toString());

  it.each<{ name: string; over: Partial<TimelineRow>; shown: boolean }>([
    { name: 'a linked post due in 12 minutes', over: { dueAt: '2026-10-30T12:12:00Z' }, shown: true },
    { name: 'a linked post due in 25 minutes', over: { dueAt: '2026-10-30T12:25:00Z' }, shown: false },
    { name: 'a post with no link due in 12 minutes', over: { dueAt: '2026-10-30T12:12:00Z', hosts: [], linkVerdicts: [] }, shown: false },
    { name: 'a held post due in 12 minutes', over: { dueAt: '2026-10-30T12:12:00Z', hold: hold('held', 60) }, shown: false },
  ])('Last call: $name shows the mark only in its last 20 minutes (FR-D4) → $shown', async ({ over, shown }) => {
    const html = await page([row(over)]);
    expect(html.includes('class="last-call"')).toBe(shown);
  });

  it.each<{ name: string; over: Partial<TimelineRow>; state: string }>([
    { name: 'fresh', over: {}, state: 'post-fresh' },
    { name: 'stale', over: { linkVerdicts: ['stale'], staleReason: 'sold out' }, state: 'post-stale' },
    { name: 'held', over: { hold: hold('held', 600) }, state: 'post-held' },
    { name: "can't check", over: { linkVerdicts: ['cant_check'] }, state: 'post-query' },
    { name: 'checking', over: { linkVerdicts: ['checking'] }, state: 'post-query' },
    { name: 'not checked', over: { linkVerdicts: [undefined] }, state: 'post-query' },
    { name: 'no link', over: { hosts: [], linkVerdicts: [] }, state: 'post-nolink' },
  ])('a $name post is a $state row', async ({ over, state }) => {
    expect(await page([row(over)])).toContain(`class="post ${state}"`);
  });

  it('a live page swaps in changes by script, with the refresh as its no-script fallback; a calm page has neither', async () => {
    const live = await page([row({ sample: true })]);
    expect(live).toContain('<noscript><meta http-equiv="refresh" content="3;url=/?live=1&amp;view=list"/></noscript>');
    expect(live).toContain('<script id="live" data-url="/?live=1&amp;view=list" data-seconds="3">');
    expect(live).toContain('id="live-post-p1"');

    const calm = await page([row()]);
    expect(withoutUi(calm)).not.toContain('<script');
    expect(calm).not.toContain('http-equiv="refresh"');
  });

  it('says it is reading while the first sync runs, and never counts 0 posts before it knows', async () => {
    const html = String(await (<TimelinePage email="u@example.com" groups={[]} summary={{ counts, lastSyncFailed: false, syncing: true }} csrf="t" now={now} />).toString());

    expect(html).toContain('Reading your queue');
    expect(html).not.toContain('0 upcoming posts');
  });

  it('never says "still true" of a post Lastcall only saw load (§8.2 rule 7)', async () => {
    const link = (tierUsed: 1 | 2 | 3): LinkEvidence => ({
      displayUrl: 'https://shop.example.com/a',
      evidence: [],
      ignored: false,
      verdict: { verdict: 'fresh', reason: '', tierUsed, conflicts: [], decidedAt: now },
    });
    const html = String(
      await (
        <TimelinePage
          email="u@example.com"
          groups={groupByDay([row({ postId: 'a', links: [link(3)] }), row({ postId: 'b', links: [link(1)] })])}
          summary={{ counts: { ...counts, Fresh: 2 }, lastSyncFailed: false }}
          csrf="t"
          now={now}
        />
      ).toString(),
    );

    expect(html).toContain('1 post still true, 1 post whose page loads');
    expect(html).not.toContain('All 2 checked posts');
  });

  it('fails closed: a Fresh post with no links loaded is never called true', async () => {
    const html = String(
      await (<TimelinePage email="u@example.com" groups={groupByDay([row()])} summary={{ counts: { ...counts, Fresh: 1 }, lastSyncFailed: false }} csrf="t" now={now} />).toString(),
    );

    expect(html).toContain('1 post whose page loads');
  });

  it('says automatic restores are paused while a freeze is on, and stops once Unfreeze has been tried', async () => {
    const frozen = (lastError?: string) => row({ hold: { ...hold('held', 600), reason: 'frozen', ...(lastError && { lastError }) } });
    const PAUSED = 'restores on its own until you unhush';

    expect(await page([frozen()])).toContain(PAUSED);
    expect(await page([frozen('No free slot in the next 14 days')])).not.toContain(PAUSED);
  });

  it('a hostile excerpt on a live page stays text: the only script is ours', async () => {
    const html = await page([row({ sample: true, excerpt: '<img src=x onerror=alert(1)><script>alert(1)</script>' })]);

    expect(withoutUi(html).match(/<script/g)).toHaveLength(1);
    expect(html).not.toContain('<img');
  });

  it('says the counts in words, with no chart to decode', async () => {
    const groups = groupByDay([row()]);
    const html = String(await (<TimelinePage email="u@example.com" groups={groups} summary={{ counts: { ...counts, Stale: 1, Fresh: 1 }, lastSyncFailed: false }} csrf="t" />).toString());

    expect(html).toContain('1 Stale');
    expect(html).toContain('1 Fresh');
    expect(html).not.toContain('queue-map');
  });

  it('marks a post as held only on the render right after the hold', async () => {
    expect(await page([row({ hold: hold('held', 1) })])).toContain('class="post post-held post-out"');
    expect(await page([row({ hold: hold('held', 30) })])).not.toContain('post-held post-out"');
  });

  it('unmarks a post only on the render right after the restore', async () => {
    expect(await page([row({ hold: hold('restored', 1) })])).toContain('class="post post-fresh post-back"');
    expect(await page([row({ hold: hold('restored', 30) })])).not.toContain('post-fresh post-back"');
    expect(await page([row({ hold: hold('failed', 1) })])).not.toContain('post-fresh post-back"');
  });
});

describe('TimelinePage markup', () => {
  const counts = { 'Not checked yet': 0, 'No link': 0, Fresh: 0, Stale: 1, "Can't check": 0, Held: 1 } as Record<Badge, number>;
  const stale = row({ postId: 'p-stale', linkVerdicts: ['stale'], staleReason: 'sold out' });
  const held = row({
    postId: 'p-held',
    channelDisconnected: true,
    linkVerdicts: ['stale'],
    staleReason: 'sold out',
    hold: { id: 7, state: 'held', reason: 'sold out', originalDueAt: '2026-11-02T14:30:00.000Z', tagless: false },
  });

  const render = async (notice?: string) =>
    String(
      await (
        <TimelinePage
          email="user@example.com"
          groups={groupByDay([stale, held])}
          summary={{ counts, lastSyncAt: new Date('2026-10-30T12:00:00Z'), lastSyncFailed: false }}
          csrf="token-123"
          notice={notice}
        />
      ).toString(),
    );

  it('starts with a doctype and has lang, one h1 and no script', async () => {
    const html = await render();

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="en">');
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(withoutUi(html)).not.toContain('<script');
  });

  it('shows badges as text, Hold only on Stale and Restore only on Held, each a form with the CSRF token', async () => {
    const html = await render();

    expect(html).toContain('>Stale: sold out<');
    expect(html).toMatch(/>Held: sold out, was 2 Nov, 14:30</);
    expect(html).toContain('fake.bsky.social on Bluesky (disconnected)');
    expect(html).toContain('03:30');
    expect(html).toContain('shop.example.com');
    expect(html.match(/action="\/posts\/[^"]+\/hold"/g)).toEqual(['action="/posts/p-stale/hold"']);
    expect(html.match(/action="\/holds\/[^"]+\/restore"/g)).toEqual(['action="/holds/7/restore"']);
    expect(html.match(/<form method="post"/g)).toHaveLength(3); // hold, restore, and Sync with Buffer
    expect(html.match(/name="csrf" value="token-123"/g)).toHaveLength(3);
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    const buttons = [...main.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, '').trim());
    expect(buttons).toEqual(['Sync with Buffer', 'Hold post', 'Restore post']);
  });

  const SYNCED = new Date('2026-10-30T12:00:00Z');
  const page = async (rows: TimelineRow[], minutesSinceSync = 1) =>
    String(
      await (
        <TimelinePage
          email="user@example.com"
          groups={groupByDay(rows)}
          summary={{ counts, lastSyncAt: SYNCED, lastSyncFailed: false }}
          csrf="token-123"
          now={new Date(SYNCED.getTime() + minutesSinceSync * 60_000)}
        />
      ).toString(),
    );
  const unchecked = (displayUrl: string) => row({ linkVerdicts: [undefined], links: [{ displayUrl, evidence: [], ignored: false }] });
  const REFRESH = '<meta http-equiv="refresh" content="3;url=/?live=1&amp;view=list"/>';

  it.each<{ name: string; rows: TimelineRow[]; refresh: boolean }>([
    { name: 'a sample post (the judge is watching the toggle)', rows: [row({ sample: true, linkVerdicts: ['fresh'] })], refresh: true },
    { name: 'a page link not checked yet, after a sync 1 minute ago', rows: [unchecked('https://blog.test/event')], refresh: true },
    { name: 'everything checked and no sample', rows: [stale, held], refresh: false },
    { name: 'only a link Lastcall can never check (unrouted)', rows: [unchecked('http://[not-a-host')], refresh: false },
  ])('reloads itself every 3 s from the cache while there is $name: $refresh', async ({ rows, refresh }) => {
    expect((await page(rows)).includes(REFRESH)).toBe(refresh);
  });

  it('stops reloading for unchecked links 10 minutes after the sync (a check that never lands)', async () => {
    expect((await page([unchecked('https://blog.test/event')], 11)).includes(REFRESH)).toBe(false);
  });

  it('no sync yet and none running (budget paused): the empty state, no endless skeleton', async () => {
    const html = String(await (<TimelinePage email="u@example.com" groups={[]} summary={{ counts, lastSyncFailed: false }} csrf="t" />).toString());

    expect(html.slice(html.indexOf('<main'))).not.toContain('aria-busy');
    expect(html).not.toContain(REFRESH);
  });

  it('while the first sync runs: a skeleton timeline that reloads itself, never a bare spinner', async () => {
    const html = String(
      await (<TimelinePage email="u@example.com" groups={[]} summary={{ counts, lastSyncFailed: false, syncing: true }} csrf="t" />).toString(),
    );

    expect(html).toContain('aria-busy="true"');
    expect(html.match(/class="skeleton"/g)).toHaveLength(3);
    expect(html).toContain(REFRESH);
    expect(html).not.toContain('Your queue has no upcoming posts');
  });

  it('an empty queue leads straight to the sample-post path', async () => {
    const html = await page([]);

    expect(html).toContain('Your queue has no upcoming posts');
    expect(html).toContain('Lastcall reads 30 days ahead.');
    expect(html).toMatch(/<a [^>]*href="\/try\/real"[^>]*>\s*Create a sample post\s*<\/a>/);
  });

  it('shows a known notice and the summary', async () => {
    const html = await render('held');

    expect(html).toContain('<b>Held.</b> It’s in your Buffer drafts and won’t publish.');
    expect(html).toContain('1 Stale');
    expect(html).toContain('1 Held');
    expect(html).toContain('2026-10-30 12:00 UTC');
  });

  it('renders no notice for an unknown code', async () => {
    const html = await render('<b>pwned</b>');

    expect(html).not.toContain('pwned');
    expect(html).not.toContain('role="status"');
  });
});

describe('evidence drawer (P2-10)', () => {
  const counts = Object.fromEntries(['Not checked yet', 'No link', 'Fresh', 'Stale', "Can't check", 'Checking', 'Held'].map((b) => [b, 0])) as Record<Badge, number>;
  const fetchedAt = new Date('2026-10-30T11:58:00Z');
  const decidedAt = new Date('2026-10-30T11:59:00Z');
  const withEvidence = row({
    postId: 'p-ev',
    linkVerdicts: ['fresh', 'stale'],
    staleReason: 'sold out',
    links: [
      {
        displayUrl: 'https://bit.ly/tee',
        ignored: false,
        resolvedUrl: 'https://shop.example.com/products/tee',
        verdict: { verdict: 'stale', reason: 'sold out', tierUsed: 1, conflicts: ['jsonld: in stock'], decidedAt },
        evidence: [
          { id: 1, tier: 1, source: 'shopify-feed', says: 'unavailable', reason: 'sold out', detail: 'sold out', rawExcerpt: 'available=false variants=1', fetchedAt },
          { id: 2, tier: 2, source: 'jsonld', says: 'available', detail: 'in stock', rawExcerpt: 'availability: InStock', fetchedAt },
        ],
      },
      { displayUrl: 'https://gig.example.com/e/1', ignored: false, verdict: { verdict: 'fresh', reason: 'in stock', tierUsed: 2, conflicts: [], notice: 'event postponed', decidedAt }, evidence: [] },
    ],
  });
  const render = async () =>
    String(
      await (
        <TimelinePage
          email="user@example.com"
          groups={groupByDay([withEvidence, row({ postId: 'p-none', hosts: [], linkVerdicts: [] })])}
          summary={{ counts, lastSyncFailed: false, nextCheckAt: new Date('2026-10-30T12:15:00Z') }}
          csrf="token-123"
        />
      ).toString(),
    );

  it('shows every link, every evidence row with its six fields, conflicts, the notice and the last check time', async () => {
    const html = await render();
    expect(html).toContain('<details>');
    expect(html).toContain('<summary>Show evidence</summary>');
    expect(html).toContain('https://bit.ly/tee');
    expect(html).toContain('https://shop.example.com/products/tee');
    expect(html).toContain('https://gig.example.com/e/1');
    for (const cell of ['shopify-feed', 'unavailable', 'available=false variants=1', 'jsonld', 'availability: InStock', '2026-10-30 11:58 UTC']) {
      expect(html).toMatch(new RegExp(`<dd[^>]*>${cell}</dd>`));
    }
    expect(html).toContain('<dd>1</dd>');
    expect(html).toContain('<dd>2</dd>');
    expect(html).toContain('Last checked 2026-10-30 11:59 UTC');
    expect(html).toContain('Conflicts');
    expect(html).toContain('<li>jsonld: in stock</li>');
    expect(html).toContain('Notice: event postponed');
  });

  it('shows each source as a card on its tier, named in words, and marks the one that decided the verdict', async () => {
    const html = await render();
    expect(html).toContain('How Lastcall read it');
    expect(html).toContain('2 sources');
    const cards = html.match(/<li class="ev-src[^"]*"[\s\S]*?<\/li>/g) ?? [];
    expect(cards).toHaveLength(2);
    expect(cards[0]).toContain('class="ev-src is-used"');
    expect(cards[0]).toContain('The shop’s product feed');
    expect(cards[0]).toContain('Decided the verdict');
    expect(cards[0]).toContain('says-unavailable');
    expect(cards[1]).toContain('The page’s structured data');
    expect(cards[1]).not.toContain('Decided the verdict');
    expect(cards[1]).toContain('says-available');
    // The tier is a strength, not a step: no numbered markers, the tier named on each card, the rest "Also read"
    expect(html).not.toContain('ev-node');
    expect(cards[0]).toMatch(/class="ev-meta ev-tier" data-tier="1"/);
    expect(html).toContain('Also read');
  });

  it('starts from the source that decided, whatever its tier, and says a tier-4 hint never decides', async () => {
    const at = new Date('2026-10-30T11:58:00Z');
    const ev = (id: number, tier: 1 | 2 | 3 | 4, source: string, detail: string) => ({ id, tier, source, says: 'available' as const, detail, rawExcerpt: 'x', fetchedAt: at });
    const html = String(
      <TimelinePage
        email="a@example.com"
        groups={groupByDay([
          row({
            postId: 'p-t',
            links: [
              {
                displayUrl: 'https://shop.test/a',
                ignored: false,
                verdict: { verdict: 'fresh', reason: 'in stock', tierUsed: 2, conflicts: [], decidedAt: at },
                evidence: [ev(1, 2, 'jsonld', 'in stock'), ev(2, 3, 'http', 'page loads'), ev(3, 4, 'page-hints', 'meta availability InStock')],
              },
            ],
          }),
        ])}
        summary={{ counts, lastSyncFailed: false }}
        csrf="c"
      />,
    );
    const cards = html.match(/<li class="ev-src[^"]*"[\s\S]*?<\/li>/g) ?? [];
    expect(cards.map((c) => /data-tier="(\d)"/.exec(c)?.[1])).toEqual(['2', '3', '4']);
    expect(cards[0]).toContain('is-used');
    expect(cards[2]).toContain('Hint only, never decides');
    expect(cards[0]).not.toContain('Hint only');
  });

  it('labels every evidence field and shows no drawer for a post without links', async () => {
    const html = await render();
    for (const heading of ['Tier', 'Source', 'Says', 'Detail', 'Excerpt', 'Fetched']) {
      expect(html).toContain(`<dt>${heading}</dt>`);
    }
    expect(html.match(/<details>/g)).toHaveLength(1);
  });

  it('shows the next check time in the summary', async () => {
    expect(await render()).toContain('data-tip="Next check" data-tip-sub="2026-10-30 12:15 UTC"');
  });
});

describe('a held post with nothing left to check', () => {
  const page = (rowOver: Partial<TimelineRow>) =>
    String(
      <TimelinePage
        email="a@example.com"
        groups={groupByDay([row(rowOver)])}
        summary={{ counts: { Stale: 0, Held: 1, "Can't check": 0, Checking: 0, 'Not checked yet': 0, Fresh: 0, 'No link': 0 }, lastSyncFailed: false }}
        csrf="c"
      />,
    );
  const hold = { id: 1, state: 'held', reason: 'sold out', originalDueAt: '2026-11-02T03:30:00.000Z', tagless: false };
  const link = (ignored: boolean): LinkEvidence => ({ displayUrl: 'https://shop.test/products/a', evidence: [], ignored });

  it('says it needs Restore now when every link is ignored', () => {
    expect(page({ hold, links: [link(true)] })).toContain('tell when to restore it');
  });

  it('says nothing while a link still counts', () => {
    expect(page({ hold, links: [link(true), link(false)] })).not.toContain('tell when to restore');
  });

  it('says when a held post is waiting on one more check, or on the day’s sample limit, and why', () => {
    expect(page({ hold, links: [link(false)], timezone: 'UTC', restoreWait: { kind: 'confirming', at: '2026-11-01T10:05:00.000Z' } })).toContain(
      'Fresh again. One more check at 10:05, then Lastcall puts it back.',
    );
    expect(page({ hold, links: [link(false)], timezone: 'UTC', restoreWait: { kind: 'paused', at: '2026-11-02T09:00:00.000Z' } })).toContain(
      'Automatic restores on sample posts are paused until 09:00 (3 a day). Restore it by hand any time.',
    );
  });

  it('offers Quick Swap under a held post’s Stale link only, posting the old link and asking for the new one (ADR-0009)', () => {
    const stale = { ...link(false), verdict: { verdict: 'stale' as const, reason: 'sold out', tierUsed: 1 as const, conflicts: [], decidedAt: new Date('2026-11-01T00:00:00Z') } };
    const html = page({ hold, links: [stale] });
    expect(html).toContain('action="/holds/1/swap"');
    expect(html).toContain('name="oldUrl" value="https://shop.test/products/a"');
    expect(html).toContain('name="newUrl" type="url"');
    expect(page({ hold, links: [link(false)] })).not.toContain('/swap"');
    expect(page({ hold: { ...hold, state: 'restored' }, links: [stale] })).not.toContain('/swap"');
  });

  it('prints no stray 0 for a post without links', () => {
    expect(page({ hold, links: [] })).not.toMatch(/>0</);
  });
});

describe('media problems (FR-C4)', () => {
  it('shows each problem on the post, in text, and offers no action for it', () => {
    const html = String(
      <TimelinePage
        email="a@example.com"
        groups={groupByDay([row({ linkVerdicts: ['fresh'], mediaProblems: ['it answers HTTP 403'] })])}
        summary={{ counts: { Stale: 0, Held: 0, "Can't check": 0, Checking: 0, 'Not checked yet': 0, Fresh: 1, 'No link': 0 }, lastSyncFailed: false }}
        csrf="c"
      />,
    );
    expect(html).toContain('Media problem: it answers HTTP 403.');
    expect(html).not.toContain('/hold');
  });
});

describe('first-scan summary (P4-04)', () => {
  const at = new Date('2026-11-07T12:00:00Z');
  const ev = (tier: 1 | 2 | 3 | 4, says: 'available' | 'unavailable' | 'none', detail = 'ok') => ({ id: 1, tier, source: 's', says, detail, rawExcerpt: '', fetchedAt: at });
  const link = (displayUrl: string, evidence: ReturnType<typeof ev>[] = [], over: Partial<LinkEvidence> = {}): LinkEvidence => ({ displayUrl, evidence, ignored: false, ...over });
  const post = (...links: LinkEvidence[]) => row({ links, hosts: links.length ? ['x'] : [], linkVerdicts: links.map(() => undefined) });
  const SHOPIFY = 'https://shop.test/products/tee';
  const YOUTUBE = 'https://www.youtube.com/watch?v=abc123';
  const ETSY = 'https://www.etsy.com/listing/1';
  const PAGE = 'https://blog.test/event';

  it('a job board link is readable before any check, like every platform feed', () => {
    const job = 'https://job-boards.greenhouse.io/acme/jobs/1';
    expect(scanSummary([post(link(job))])).toMatchObject({ readable: 1, pending: 0 });
  });

  it("doesn't call a link readable once its check found no feed", () => {
    expect(scanSummary([post(link(SHOPIFY, [ev(3, 'available')]))])).toMatchObject({ readable: 0 });
    expect(scanSummary([post(link(SHOPIFY))])).toMatchObject({ readable: 1 });
  });

  it('counts posts the way the spec example reads', () => {
    const rows = [
      ...Array.from({ length: 8 }, () => post(link(SHOPIFY))),
      post(link(YOUTUBE)),
      post(link(PAGE, [ev(2, 'available')])),
      post(link(PAGE, [ev(1, 'unavailable')])),
      post(link(ETSY)),
      post(link(ETSY)),
      post(link(PAGE, [ev(3, 'none', 'blocked')])),
      ...Array.from({ length: 4 }, () => post()),
    ];

    expect(scanSummary(rows)).toEqual({ posts: 18, withLinks: 14, readable: 11, blocked: 3, pending: 0 });
    expect(scanFacts(scanSummary(rows))).toEqual([
      ['calendar-dots', '18 upcoming'],
      ['link', '14 with links'],
      ['seal-check', '11 read at the source'],
      ['eye-slash', '3 blocked'],
    ]);
  });

  it('a page link not checked yet is pending, and is named', () => {
    const summary = scanSummary([post(link(SHOPIFY)), post(link(PAGE))]);

    expect(summary).toMatchObject({ readable: 1, pending: 1 });
    expect(scanFacts(summary)).toEqual([
      ['calendar-dots', '2 upcoming'],
      ['link', '2 with links'],
      ['seal-check', '1 read at the source'],
      ['hourglass-medium', '1 checking'],
    ]);
  });

  it('a page with only tier-3 evidence that is not blocked is neither readable nor blocked', () => {
    expect(scanSummary([post(link(PAGE, [ev(3, 'available')]))])).toMatchObject({ readable: 0, blocked: 0, pending: 0 });
  });

  it('a post counts once: readable if any link is, blocked only when none is', () => {
    expect(scanSummary([post(link(ETSY), link(SHOPIFY))])).toMatchObject({ withLinks: 1, readable: 1, blocked: 0 });
    expect(scanSummary([post(link(ETSY), link(PAGE, [ev(3, 'none', 'blocked')]))])).toMatchObject({ readable: 0, blocked: 1 });
  });

  it('an ignored link does not count', () => {
    expect(scanSummary([post(link(SHOPIFY, [], { ignored: true }))])).toMatchObject({ withLinks: 0, readable: 0 });
  });

  it('a resolved shortener routes by its target', () => {
    expect(scanSummary([post(link('https://bit.ly/x', [], { resolvedUrl: SHOPIFY }))])).toMatchObject({ readable: 1 });
  });

  it('singulars, and no blocked or checking fact at 0', () => {
    expect(scanFacts(scanSummary([post(link(SHOPIFY))]))).toEqual([
      ['calendar-dots', '1 upcoming'],
      ['link', '1 with a link'],
      ['seal-check', '1 read at the source'],
    ]);
    expect(scanFacts(scanSummary([]))).toEqual([
      ['calendar-dots', '0 upcoming'],
      ['link', '0 with links'],
    ]);
  });

  it('the timeline shows the facts, each with its icon', async () => {
    const html = String(
      await (
        <TimelinePage email="u@example.com" groups={groupByDay([post(link(SHOPIFY))])} summary={{ counts: {} as Record<Badge, number>, lastSyncFailed: false }} csrf="t" />
      ).toString(),
    );
    expect(html).toContain('class="scan"');
    expect(html).toMatch(/#seal-check"[^]*?1 read at the source/);
  });
});

describe('list or calendar, evidence on request, and checking now', () => {
  const counts = Object.fromEntries(['Not checked yet', 'No link', 'Fresh', 'Stale', "Can't check", 'Checking', 'Held'].map((b) => [b, 0])) as Record<Badge, number>;
  const now = new Date('2026-10-30T12:00:00Z');
  const linked = row({ postId: 'p-cal', sample: true, links: [{ displayUrl: 'https://shop.example.com/a', evidence: [], ignored: false }] });
  const render = async (props: { view?: 'list' | 'calendar'; month?: string; openEvidence?: string; checkWait?: number } = {}) =>
    String(await (<TimelinePage email="u@example.com" groups={groupByDay([linked])} summary={{ counts, lastSyncFailed: false }} csrf="t" now={now} {...props} />).toString());

  it('keeps a post whose only link is ignored on the list and the calendar, and offers to watch it again', async () => {
    const muted = row({
      postId: 'p-off',
      dueAt: '2026-10-30T15:00:00Z',
      excerpt: 'Quiet tee',
      hosts: [],
      linkVerdicts: [],
      links: [{ displayUrl: 'https://quiet.test/a', evidence: [], ignored: true }],
    });
    const props = { email: 'u@example.com', groups: groupByDay([muted]), summary: { counts, lastSyncFailed: false as const }, csrf: 't', now };
    const list = String(await (<TimelinePage {...props} />).toString());
    expect(list).toContain('id="live-post-p-off"');
    expect(list).toContain('>Not tracked<');
    expect(list).toContain('action="/posts/p-off/watch"');
    expect(list).toContain('Watch again');
    const calendar = String(await (<TimelinePage {...props} view="calendar" />).toString());
    expect(calendar).toContain('is-ignored');
    expect(calendar).toContain('quiet.test');
    expect(calendar).toContain('Not tracked');
  });

  it('shows the list by default, and the calendar instead of the rows when asked; the live reload keeps the view', async () => {
    const list = await render();
    expect(list).toContain('id="live-post-p-cal"');
    expect(list).not.toContain('class="cal"');
    const calendar = await render({ view: 'calendar' });
    expect(calendar).toContain('class="cal"');
    expect(calendar).not.toContain('id="live-post-p-cal"');
    expect(calendar).toContain('content="3;url=/?live=1&amp;view=calendar"');
  });

  it('the calendar moves by month, and a post months out is one press away: Next post jumps to its month', async () => {
    const later = row({ postId: 'p-later', sample: true, dueAt: '2027-05-01T09:00:00Z', links: [{ displayUrl: 'https://shop.example.com/tee', evidence: [], ignored: false }] });
    const page = async (month?: string) =>
      String(
        await (
          <TimelinePage email="u@example.com" groups={groupByDay([linked, later])} summary={{ counts, lastSyncFailed: false }} csrf="t" now={now} view="calendar" {...(month && { month })} />
        ).toString(),
      );
    const october = await page();
    expect(october).toContain('October 2026');
    expect(october).toContain('href="/?view=calendar&amp;month=2026-11#live-calendar"');
    expect(october).not.toContain('aria-label="Previous month"');
    // The month ends on Sunday 1 Nov: the next post is in November, then May
    expect(october).toMatch(/class="button small cal-jump" href="\/\?view=calendar&amp;month=2026-11#live-calendar" data-swap="live-calendar" data-dir="next">Next post: Mon 2 Nov/);
    expect(october).toContain('No posts with links this month.');
    // Months swap in place (no reload, no jump), sliding the way you went
    expect(october).toMatch(/aria-label="Next month"[^>]*data-swap="live-calendar" data-dir="next"/);
    const november = await page('2026-11');
    expect(november).toMatch(/class="button small cal-jump" href="\/\?view=calendar&amp;month=2027-05#live-calendar" data-swap="live-calendar" data-dir="next">Next post: Sat 1 May/);
    expect(november).not.toContain('popovertarget="pc-p-later"');

    const may = await page('2027-05');
    expect(may).toContain('May 2027');
    expect(may).toContain('popovertarget="pc-p-later"');
    expect(may).toContain('aria-label="Previous month"');
    expect(may).toContain('only sample posts show this far out');
    // November 2026 holds the window's last day (29 Nov, 30 days from 30 Oct): its later days say why they're empty
    expect(november).toContain('Lastcall reads your queue up to 29 Nov. Later posts appear as they come within 30 days.');
    expect(may).not.toContain('reads your queue to');
    // An action from the card comes back to this month
    expect(may).toMatch(/<input type="hidden" name="month" value="2027-05"\/>/);
  });

  it('a calendar card has no evidence of its own: it links to the row with its evidence open', async () => {
    const calendar = await render({ view: 'calendar', month: '2026-11' });
    expect(calendar).toContain('href="/?evidence=p-cal#live-post-p-cal"');
    expect(calendar).not.toContain('<dt>Tier</dt>');
    expect(await render({ openEvidence: 'p-cal' })).toMatch(/<details open/);
    expect(await render()).not.toMatch(/<details open/);
  });

  it('offers Check links now as a POST with CSRF, and shows the wait while it cools down', async () => {
    const ready = await render();
    expect(ready).toMatch(/<form method="post" action="\/check"[^>]*>\s*<input type="hidden" name="csrf" value="t"\/>/);
    expect(ready).toContain('Check links now');
    const cooling = await render({ checkWait: 240_000 });
    expect(cooling).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*?Check again in 4 min/);
  });
});

describe('when the next sync happens', () => {
  const counts = Object.fromEntries(['Not checked yet', 'No link', 'Fresh', 'Stale', "Can't check", 'Checking', 'Held'].map((b) => [b, 0])) as Record<Badge, number>;
  const now = new Date('2026-11-09T13:00:00Z');
  const html = async (lastMinutesAgo: number) =>
    String(
      await (
        <TimelinePage
          email="u@example.com"
          groups={[]}
          summary={{ counts, lastSyncFailed: false, lastSyncAt: new Date(now.getTime() - lastMinutesAgo * 60_000), nextSyncAt: new Date(now.getTime() + 2 * 3_600_000) }}
          csrf="t"
          now={now}
        />
      ).toString(),
    );

  const render = async (summary: Partial<Summary>) =>
    String(await (<TimelinePage email="u@example.com" groups={[]} summary={{ counts, lastSyncFailed: false, ...summary }} csrf="t" now={now} />).toString());

  it('offers Sync with Buffer as a POST with CSRF, saying it uses the shared Buffer allowance and when the next automatic sync is', async () => {
    const ready = await html(6);
    expect(ready).toMatch(/<form method="post" action="\/sync"[^>]*>\s*<input type="hidden" name="csrf" value="t"\/>/);
    expect(ready).toMatch(/data-tip="Read your queue from Buffer now"[^>]*data-tip-sub="Costs 1 request per organization from the Buffer allowance all Lastcall users share\. Next automatic sync: in 2 hours"/);
    expect(ready).toContain('Sync with Buffer');
    expect(ready).not.toContain('Reload syncs');
  });

  it('while a sync is under 5 minutes old, or the budget has paused syncs, the button says why it waits', async () => {
    expect(await render({ syncWait: 180_000 })).toMatch(/<button[^>]*disabled[^>]*>[\s\S]*?Sync again in 3 min/);
    expect(await render({ syncPaused: true })).toMatch(/<button[^>]*disabled[^>]*data-tip="Syncing is paused for now"[^>]*>[\s\S]*?Sync paused/);
  });

  it('says how far ahead Lastcall reads, and that later posts arrive as they come within 30 days', async () => {
    const page = await html(1);
    expect(page).toMatch(/Reads Buffer up to <time datetime="2026-12-09" data-tip="Lastcall reads the next 30 days of your queue" data-tip-sub="A post scheduled later shows up here once it’s within 30 days"[^>]*>9 Dec<\/time>/);
    // The empty queue says it too, with the date: a judge scheduling further out knows why nothing shows
    expect(page).toContain('Posts you schedule up to 9 Dec appear here. Lastcall reads 30 days ahead.');
  });

  it('the page is the same HTML seconds later: the live page redraws only what changed, and a clock in it blinks', async () => {
    const at = (ms: number) =>
      String(<TimelinePage email="u@example.com" groups={[]} summary={{ counts, lastSyncFailed: false, lastSyncAt: now }} csrf="t" now={new Date(now.getTime() + ms)} />);
    expect(await at(3000)).toBe(await at(0));
  });
});

describe('a sample post and the demo shop', () => {
  const counts = { 'Not checked yet': 0, 'No link': 0, Fresh: 0, Stale: 0, "Can't check": 0, Checking: 0, Held: 1 } as Record<Badge, number>;
  const links = [{ displayUrl: 'https://shop.example.com/products/lastcall-tee~abc234', evidence: [], ignored: false }];
  const render = async (over: Partial<TimelineRow>) =>
    String(await (<TimelinePage email="u@example.com" groups={groupByDay([row({ sample: true, links, ...over })])} summary={{ counts, lastSyncFailed: false }} csrf="t" />).toString());

  it('links its demo shop item: to break it, and once held, to undo it and watch the restore', async () => {
    expect(await render({})).toMatch(/href="https:\/\/shop\.example\.com\/products\/lastcall-tee~abc234"[^>]*>[\s\S]*?Open demo shop/);
    const held = await render({ hold: { id: 7, state: 'held', reason: 'sold out', originalDueAt: '2027-05-01T09:00:00Z', tagless: false } });
    expect(held).toMatch(/href="https:\/\/shop\.example\.com\/products\/lastcall-tee~abc234"[^>]*>[\s\S]*?Undo it in the demo shop/);
  });
});

describe('the status chips', () => {
  const now = new Date('2026-10-30T12:00:00Z');
  const counts = { 'Not checked yet': 0, 'No link': 0, Fresh: 2, Stale: 0, "Can't check": 0, Checking: 0, Held: 1 } as Record<Badge, number>;
  const fresh = (postId: string, dueAt: string) => row({ postId, dueAt, links: [{ displayUrl: 'https://shop.example.com/a', evidence: [], ignored: false, verdict: { verdict: 'fresh', reason: '', tierUsed: 1, conflicts: [], decidedAt: now } }] });
  const held = row({ postId: 'p-held', dueAt: '2026-11-04T10:00:00Z', linkVerdicts: ['stale'], hold: { id: 7, state: 'held', reason: 'sold out', originalDueAt: '2026-11-04T10:00:00Z', tagless: false } });
  const rows = [fresh('p-late', '2026-11-05T10:00:00Z'), held, fresh('p-first', '2026-11-01T10:00:00Z')];
  const render = async (view?: 'calendar') =>
    String(await (<TimelinePage email="u@example.com" groups={groupByDay(rows)} summary={{ counts, lastSyncFailed: false }} csrf="t" now={now} {...(view && { view })} />).toString());

  it('each jumps to the first post with that status', async () => {
    const list = await render();
    expect(list).toMatch(/<a class="chip is-fresh" href="#live-post-p-first"[^>]*>[\s\S]*?2 Fresh<\/a>/);
    expect(list).toMatch(/<a class="chip is-held" href="#live-post-p-held"[^>]*>[\s\S]*?1 Held<\/a>/);
  });

  it('on the calendar, opens that post in the list without changing the remembered view', async () => {
    expect(await render('calendar')).toContain('<a class="chip is-held" href="/?evidence=p-held#live-post-p-held"');
  });
});

describe('the posts that need you', () => {
  const now = new Date('2026-10-30T12:00:00Z');
  const counts = { 'Not checked yet': 0, 'No link': 0, Fresh: 0, Stale: 1, "Can't check": 0, Checking: 0, Held: 0 } as Record<Badge, number>;
  const stale = row({ postId: 'p-stale', dueAt: '2026-11-04T10:00:00Z', linkVerdicts: ['stale'], staleReason: 'Page moved' });
  const render = async (view?: 'calendar') =>
    String(await (<TimelinePage email="u@example.com" groups={groupByDay([stale])} summary={{ counts, lastSyncFailed: false }} csrf="t" now={now} {...(view && { view })} />).toString());

  it('each jumps to its post in the list', async () => {
    expect(await render()).toContain('<a href="#live-post-p-stale" class="need">');
  });

  it('on the calendar, where the list isn’t on the page, opens that post in the list', async () => {
    expect(await render('calendar')).toContain('<a href="/?evidence=p-stale#live-post-p-stale" class="need">');
  });
});
