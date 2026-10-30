import { describe, expect, it } from 'vitest';
import type { TimelineRow } from '../db/queue';
import { badgeFor, groupByDay, TimelinePage, type Badge } from './timeline';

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

describe('badgeFor', () => {
  const hold = (state: string) => ({ id: 1, state, reason: 'sold out', originalDueAt: '2026-11-02T03:30:00.000Z' });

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

describe('TimelinePage markup', () => {
  const counts = { 'Not checked yet': 0, 'No link': 0, Fresh: 0, Stale: 1, "Can't check": 0, Held: 1 } as Record<Badge, number>;
  const stale = row({ postId: 'p-stale', linkVerdicts: ['stale'], staleReason: 'sold out' });
  const held = row({
    postId: 'p-held',
    channelDisconnected: true,
    linkVerdicts: ['stale'],
    staleReason: 'sold out',
    hold: { id: 7, state: 'held', reason: 'sold out', originalDueAt: '2026-11-02T14:30:00.000Z' },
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
    expect(html).not.toContain('<script');
  });

  it('shows badges as text, Hold only on Stale and Restore only on Held, each a form with the CSRF token', async () => {
    const html = await render();

    expect(html).toContain('>Stale: sold out<');
    expect(html).toMatch(/>Held: sold out, was 2 Nov, 14:30</);
    expect(html).toContain('fake.bsky.social · bluesky (disconnected)');
    expect(html).toContain('03:30');
    expect(html).toContain('shop.example.com');
    expect(html.match(/action="\/posts\/[^"]+\/hold"/g)).toEqual(['action="/posts/p-stale/hold"']);
    expect(html.match(/action="\/holds\/[^"]+\/restore"/g)).toEqual(['action="/holds/7/restore"']);
    expect(html.match(/<form method="post"/g)).toHaveLength(2);
    expect(html.match(/name="csrf" value="token-123"/g)).toHaveLength(2);
    const buttons = [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]!.trim());
    expect(buttons).toEqual(['Hold', 'Restore']);
  });

  it('shows a known notice and the summary', async () => {
    const html = await render('held');

    expect(html).toMatch(/Held\. It(&#39;|')s in your Buffer drafts\./);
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
