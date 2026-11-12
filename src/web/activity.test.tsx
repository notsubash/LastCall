import { describe, expect, it } from 'vitest';
import type { WatchedLink } from '../db/activity';
import { ActivityPage, dayBars, freshShare, historyDays, importance, kindIcon, queueState } from './activity';

const NOW = new Date('2026-11-07T12:00:00.000Z');
const check = (iso: string, verdict: WatchedLink['checks'][number]['verdict'], reason = '') => ({ verdict, reason, decidedAt: new Date(iso) });

describe('dayBars', () => {
  it('has one bar per UTC day, oldest first, ending today', () => {
    const bars = dayBars([], NOW, 30);
    expect(bars).toHaveLength(30);
    expect(bars[0]!.day).toBe('2026-10-09');
    expect(bars.at(-1)!.day).toBe('2026-11-07');
    expect(bars.every((bar) => bar.verdict === undefined)).toBe(true);
  });

  it.each([
    ['fresh only', [check('2026-11-07T01:00:00Z', 'fresh')], 'fresh', undefined],
    ['stale beats fresh', [check('2026-11-07T01:00:00Z', 'fresh'), check('2026-11-07T02:00:00Z', 'stale', 'sold out'), check('2026-11-07T03:00:00Z', 'fresh')], 'stale', 'sold out'],
    ["stale beats can't check", [check('2026-11-07T01:00:00Z', 'stale', 'job closed'), check('2026-11-07T02:00:00Z', 'cant_check', 'blocked')], 'stale', 'job closed'],
    ["can't check beats fresh", [check('2026-11-07T01:00:00Z', 'cant_check', 'blocked'), check('2026-11-07T02:00:00Z', 'fresh')], 'cant_check', 'blocked'],
    ['checking beats can’t check but not stale', [check('2026-11-07T01:00:00Z', 'cant_check', 'blocked'), check('2026-11-07T02:00:00Z', 'checking', 'page gone')], 'checking', 'page gone'],
    ['the latest reason of the worst verdict', [check('2026-11-07T01:00:00Z', 'stale', 'sold out'), check('2026-11-07T02:00:00Z', 'stale', 'page gone')], 'stale', 'page gone'],
  ] as const)('worst of the day: %s', (_, checks, verdict, reason) => {
    const today = dayBars([...checks], NOW, 30).at(-1)!;
    expect(today.verdict).toBe(verdict);
    expect(today.reason).toBe(reason);
  });

  it('splits days at UTC midnight', () => {
    const bars = dayBars([check('2026-11-06T23:59:59.999Z', 'stale', 'sold out'), check('2026-11-07T00:00:00.000Z', 'fresh')], NOW, 30);
    expect(bars.at(-2)).toEqual({ day: '2026-11-06', verdict: 'stale', reason: 'sold out' });
    expect(bars.at(-1)).toEqual({ day: '2026-11-07', verdict: 'fresh' });
  });

  it('in your time zone, days split at your midnight and today is your today', () => {
    // 12:00 UTC on 7 Nov is 17:45 in Kathmandu; 19:00 UTC on 6 Nov is already 7 Nov there.
    const bars = dayBars([check('2026-11-06T18:00:00Z', 'stale', 'sold out'), check('2026-11-06T19:00:00Z', 'fresh')], NOW, 30, 'Asia/Kathmandu');
    expect(bars.at(-1)).toEqual({ day: '2026-11-07', verdict: 'fresh' });
    expect(bars.at(-2)).toEqual({ day: '2026-11-06', verdict: 'stale', reason: 'sold out' });
    expect(bars[0]!.day).toBe('2026-10-09');
  });

  it('leaves days with no check empty, and drops checks outside the window', () => {
    const bars = dayBars([check('2026-10-08T23:00:00Z', 'stale', 'sold out'), check('2026-10-09T00:00:00Z', 'fresh'), check('2026-11-05T10:00:00Z', 'fresh')], NOW, 30);
    expect(bars[0]).toEqual({ day: '2026-10-09', verdict: 'fresh' });
    expect(bars.filter((bar) => bar.verdict)).toHaveLength(2);
    expect(bars.at(-2)).toEqual({ day: '2026-11-06' });
  });
});

describe('freshShare', () => {
  it.each([
    ['no checked days', [], undefined],
    ['all fresh', ['fresh', 'fresh'], 100],
    ['one of four stale, empty days not counted', ['fresh', undefined, 'stale', 'fresh', 'fresh'], 75],
    ['rounds down so a stale day never reads 100 %', [...Array(199).fill('fresh'), 'stale'], 99],
  ] as const)('%s', (_, verdicts, share) => {
    expect(freshShare(verdicts.map((verdict, i) => ({ day: String(i), ...(verdict && { verdict }) })))).toBe(share);
  });
});

describe('queueState', () => {
  const link = (verdict?: WatchedLink['checks'][number]['verdict']): WatchedLink => ({
    matchKey: 'https://s.test/x',
    posts: 1,
    checks: [],
    ...(verdict && { current: check('2026-11-07T01:00:00Z', verdict) }),
  });

  it.each([
    ['no links', [], 'quiet', 'No links in your upcoming posts to watch yet'],
    ['all fresh', [link('fresh'), link('fresh')], 'fresh', 'All watched links are Fresh'],
    ['one stale', [link('fresh'), link('stale')], 'stale', '1 link is Stale'],
    ['stale wins over the rest', [link('stale'), link('stale'), link('cant_check'), link()], 'stale', '2 links are Stale'],
    ["can't check", [link('fresh'), link('cant_check')], 'quiet', "Lastcall can't check 1 link; the rest are Fresh"],
    ['not checked yet', [link('fresh'), link(), link('checking')], 'quiet', 'Checking 2 links; the rest are Fresh'],
  ] as const)('%s', (_, links, tone, words) => {
    expect(queueState([...links])).toEqual({ tone, words });
  });
});

describe('kindIcon', () => {
  it.each([
    ['hold', 'pause-circle'],
    ['restore', 'arrow-counter-clockwise'],
    ['verdict_changed', 'pulse'],
    ['sync_finished', 'arrows-clockwise'],
    ['email_sent', 'envelope-simple'],
    ['restore_failed', 'warning-circle'],
    ['something_new', 'info'],
  ] as const)('%s → %s', (kind, icon) => {
    expect(kindIcon(kind)).toBe(icon);
  });
});

describe('ActivityPage', () => {
  const links: WatchedLink[] = [
    { matchKey: 'https://s.test/fresh', posts: 1, current: check('2026-11-07T08:00:00Z', 'fresh'), checks: [check('2026-11-07T08:00:00Z', 'fresh')] },
    {
      matchKey: 'https://s.test/kenya',
      posts: 2,
      current: check('2026-11-07T09:00:00Z', 'stale', 'sold out'),
      checks: [check('2026-11-06T09:00:00Z', 'fresh'), check('2026-11-07T09:00:00Z', 'stale', 'sold out')],
    },
  ];
  const html = String(<ActivityPage links={links} rows={[{ at: '2026-11-07T09:01:00.000Z', kind: 'hold', message: "Held: sold out, it's in drafts", refs: null }]} now={NOW} />);

  it('states the queue in one line, lists stale links first, and titles each bar in words', () => {
    expect(html).toContain('1 link is Stale');
    expect(html.indexOf('s.test/kenya')).toBeLessThan(html.indexOf('s.test/fresh'));
    expect(html).toContain('data-tip="7 Nov: Stale" data-tip-sub="Sold out"');
    expect(html).toContain('data-tip="6 Nov: Fresh"');
    expect(html).toContain('data-tip="5 Nov: Not checked"');
    expect(html).toContain('50%<span class="sr"> of checked days</span> fresh');
    // The reason is the bars' to tell: the row names only how many posts carry the link
    expect(html).toContain('<span class="watch-meta">On 2 posts</span>');
  });

  it('puts each link on one compact row and links its URL, opening in a new tab', () => {
    expect(html).toContain('<a class="watch-url" href="https://s.test/kenya" target="_blank" rel="noopener noreferrer" title="https://s.test/kenya">s.test/kenya<span class="sr"> (opens in a new tab)</span></a>');
    expect(html).not.toContain('class="axis"');
    const bare = String(<ActivityPage links={[{ matchKey: 'www.etsy.com/listing/1', posts: 1, checks: [] }]} rows={[]} now={NOW} />);
    expect(bare).toContain('href="https://www.etsy.com/listing/1"');
    expect(bare).toContain('No checks yet');
  });

  it('keeps the history: times in your zone (UTC unless you chose one), an icon for the kind, the message', () => {
    expect(html).toContain('Times are in UTC');
    expect(html).toContain('09:01');
    expect(html).toContain('#pause-circle');
    expect(html).toContain('Held: sold out, it’s in drafts');
  });

  it('offers Ignore on a watched link and Watch again on an ignored one', () => {
    const html = String(
      <ActivityPage links={links} ignored={[{ matchKey: 'https://quiet.test/a', posts: 1 }]} rows={[]} now={NOW} csrf="tok" />,
    );
    expect(html).toContain('action="/links/ignore"');
    expect(html).toContain('name="matchKey" value="https://s.test/fresh"');
    expect(html).toContain('action="/links/watch"');
    expect(html).toContain('name="matchKey" value="https://quiet.test/a"');
    expect(html).toContain('name="csrf" value="tok"');
    expect(html).toContain('>Ignored links<');
    expect(html).toContain('class="watch is-quiet"');
    expect(html).toContain('<a class="watch-url" href="https://quiet.test/a" target="_blank" rel="noopener noreferrer" title="https://quiet.test/a">quiet.test/a<span class="sr"> (opens in a new tab)</span></a>');
  });

  it('says when there is nothing yet', () => {
    const empty = String(<ActivityPage links={[]} rows={[]} now={NOW} />);
    expect(empty).toContain('No links in your upcoming posts to watch yet');
    expect(empty).toContain('Nothing yet.');
  });
});

describe('importance', () => {
  it.each([
    ['hold', 'Held: sold out', { important: true, tone: 'held', chip: 'Held' }],
    ['hold_tagless', 'Couldn’t create the tag', { important: true, tone: 'held', chip: 'Held' }],
    ['restore', 'Restored to its original time', { important: true, tone: 'fresh', chip: 'Restored' }],
    ['verdict_changed', 'shop.test changed from Fresh to Stale (sold out)', { important: true, tone: 'stale', chip: 'Stale' }],
    ['verdict_changed', "shop.test changed from Stale to Can't check (blocked)", { important: true, tone: 'quiet', chip: 'Can’t check' }],
    ['verdict_changed', 'shop.test changed from Stale to Fresh (in stock)', { important: true, tone: 'fresh', chip: 'Fresh' }],
    ['cant_restore', "Can't restore: post deleted", { important: true, tone: 'stale', chip: 'Needs you' }],
    ['restore_failed', 'Restore failed: x', { important: true, tone: 'stale', chip: 'Needs you' }],
    ['hold_failed', 'Hold failed: x', { important: true, tone: 'stale', chip: 'Needs you' }],
    ['sync_failed', 'Sync failed: x', { important: true, tone: 'stale', chip: 'Needs you' }],
    ['grant_status', 'Lost the Buffer connection. Sign in again to resume.', { important: true, tone: 'stale', chip: 'Needs you' }],
    ['channel_disconnected', 'Channel disconnected in Buffer', { important: true, tone: 'stale', chip: 'Needs you' }],
    ['hold_uncertain', "Buffer didn't confirm the hold", { important: true, tone: 'quiet', chip: 'Unconfirmed' }],
    ['release', 'Changed by you in Buffer', { important: true, tone: 'quiet', chip: 'Released' }],
    ['email_sent', 'Emailed you: 1 post is stale', { important: true, tone: 'accent', chip: 'Emailed' }],
    ['freeze', 'Hushed 3 of 3 posts', { important: true, tone: 'held', chip: 'Hushed' }],
    ['link_ignored', 'Ignored a link: shop.test', { important: true }],
    ['link_watched', 'Watching a link again: shop.test', { important: true }],
    ['check', 'Checked shop.test: Fresh (in stock)', { important: false }],
    ['sync_started', 'Sync started', { important: false }],
    ['sync_finished', 'Sync finished', { important: false }],
    ['post_new', 'New post in your queue', { important: false }],
    ['token_refreshed', 'Renewed the Buffer connection.', { important: false }],
    ['some_new_kind', 'Anything', { important: false }],
  ] as const)('%s: %s', (kind, message, expected) => {
    expect(importance({ kind, message })).toEqual(expected);
  });
});

describe('historyDays', () => {
  const row = (at: string, kind: string, message: string) => ({ at, kind, message, refs: null });
  const rows = [
    row('2026-11-07T12:00:00.000Z', 'hold', 'Held: sold out'),
    row('2026-11-07T11:00:00.000Z', 'check', 'Checked a.test: Fresh'),
    row('2026-11-07T10:00:00.000Z', 'check', 'Checked b.test: Fresh'),
    row('2026-11-07T10:00:00.000Z', 'check', 'Checked b.test: Fresh'),
    row('2026-11-07T09:00:00.000Z', 'sync_finished', 'Sync finished'),
    row('2026-11-07T08:00:00.000Z', 'email_sent', 'Emailed you'),
    row('2026-11-07T07:00:00.000Z', 'sync_started', 'Sync started'),
    row('2026-11-06T07:00:00.000Z', 'check', 'Checked a.test: Fresh'),
  ];

  it('important only: drops routine entries and counts every row it hid, repeats included', () => {
    expect(historyDays(rows, false).map(({ day, items, hidden }) => ({ day, kinds: items.map((i) => ('run' in i ? 'run' : i.entry.kind)), hidden }))).toEqual([
      { day: '2026-11-07', kinds: ['hold', 'email_sent'], hidden: 5 },
      { day: '2026-11-06', kinds: [], hidden: 1 },
    ]);
  });

  it('everything: a run of three or more routine entries folds into one item; shorter runs stay as they are', () => {
    const [today, yesterday] = historyDays(rows, true);
    expect(today!.hidden).toBe(0);
    expect(today!.items.map((i) => ('run' in i ? `run of ${i.run.length}` : i.entry.kind))).toEqual(['hold', 'run of 3', 'email_sent', 'sync_started']);
    expect(yesterday!.items.map((i) => ('run' in i ? 'run' : i.entry.kind))).toEqual(['check']);
  });
});

describe('historyDays in your time zone', () => {
  it('groups by your day and shows your time, and the page names the zone', () => {
    const rows = [{ at: '2026-11-06T19:00:00.000Z', kind: 'hold', message: 'Held: sold out', refs: null }];
    expect(historyDays(rows, false, 'Asia/Kathmandu')).toEqual([{ day: '2026-11-07', items: [{ entry: { time: '00:45', kind: 'hold', message: 'Held: sold out', repeats: 1 } }], hidden: 0 }]);
    const html = String(<ActivityPage links={[]} rows={rows} now={NOW} zone="Asia/Kathmandu" />);
    expect(html).toContain('Times are in Asia/Kathmandu');
    expect(html).toContain('href="/settings#prefs"');
  });

  it('an unknown zone reads as UTC', () => {
    const rows = [{ at: '2026-11-06T19:00:00.000Z', kind: 'hold', message: 'Held', refs: null }];
    expect(historyDays(rows, false, 'Mars/Olympus')[0]!.day).toBe('2026-11-06');
  });
});

describe('ActivityPage history views', () => {
  const rows = [
    { at: '2026-11-07T10:00:00.000Z', kind: 'restore', message: 'Restored to its original time', refs: null },
    { at: '2026-11-07T09:00:00.000Z', kind: 'sync_finished', message: 'Sync finished', refs: null },
  ];

  it('shows important entries by default, says how many routine ones it left out, and links to everything', () => {
    const html = String(<ActivityPage links={[]} rows={rows} now={NOW} />);
    expect(html).toContain('Restored to its original time');
    expect(html).toContain('>Restored<');
    expect(html).not.toContain('Sync finished');
    expect(html).toContain('1 routine entry');
    expect(html).toContain('href="/activity?show=all"');
    expect(html).toContain('Show everything');
  });

  it('?show=all shows routine entries too, and links back', () => {
    const html = String(<ActivityPage links={[]} rows={rows} now={NOW} showAll />);
    expect(html).toContain('Sync finished');
    expect(html).toContain('Show important only');
    expect(html).toContain('href="/activity"');
  });

  it('draws the empty board once when nothing is watched yet', () => {
    const html = String(<ActivityPage links={[]} rows={[]} now={NOW} />);
    expect(html.match(/class="empty-board"/g)).toHaveLength(1);
    expect(html).toContain('Create a sample post');
  });
});
