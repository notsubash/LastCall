import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BufferError } from '../buffer/gateway';
import { PAGE_SIZE, syncDocument } from '../buffer/documents';
import { parseSyncPage } from './parse';

function fixture(name: string): { data: Record<string, any> } {
  return JSON.parse(readFileSync(new URL(`../../test/fixtures/buffer/${name}`, import.meta.url), 'utf8'));
}

describe('syncDocument', () => {
  it('always asks for the upcoming page and adds channels and held only when asked', () => {
    const bare = syncDocument({ channels: false, held: false });
    expect(bare).toMatch(/^query Sync\(/);
    expect(bare).toContain('upcoming: posts(first: $first, after: $after');
    expect(bare).toContain('... on BlueskyPostMetadata { linkAttachment { url } }');
    expect(bare).not.toContain('channels:');
    expect(bare).not.toContain('held:');
    expect(bare).not.toContain('$heldTags');

    const full = syncDocument({ channels: true, held: true });
    expect(full).toContain('channels: channels(input: {organizationId: $org}) { id name service timezone isDisconnected postingSchedule { day paused times } }');
    expect(full).toContain('held: posts(first: $first, input:');
    expect(full).toContain('$heldTags: [TagId!]!');
  });

  it('pages by a positive whole number', () => {
    expect(Number.isInteger(PAGE_SIZE) && PAGE_SIZE > 0).toBe(true);
  });
});

describe('parseSyncPage', () => {
  describe('assets (FR-C4)', () => {
    const page = (assets: unknown) => {
      const data = structuredClone(fixture('sync-page.json').data);
      data.upcoming.edges[0].node.assets = assets;
      return parseSyncPage(data).upcoming[0]!.assets;
    };

    it('keeps each asset URL', () => {
      expect(page([{ source: 'https://cdn.test/a.png' }, { source: 'https://cdn.test/b.mp4' }])).toEqual(['https://cdn.test/a.png', 'https://cdn.test/b.mp4']);
    });

    it.each([
      ['missing', undefined],
      ['null', null],
      ['not a list', 'nope'],
      ['a null entry', [null]],
      ['an entry with no source', [{}]],
      ['a non-web URL', [{ source: 'data:image/png;base64,AAA' }]],
    ])('%s never fails the sync', (_, assets) => {
      expect(page(assets)).toEqual([]);
    });
  });

  it('reads posts, channels and the next cursor from the first page', () => {
    const page = parseSyncPage(fixture('sync-page.json').data);
    expect(page.channels).toEqual([
      { id: 'chan_fake_0001', name: 'fake.bsky.social', service: 'bluesky', timezone: 'Europe/London', isDisconnected: false, postingSchedule: [] },
      { id: 'chan_fake_0002', name: 'fake@mastodon.example', service: 'mastodon', timezone: 'America/New_York', isDisconnected: true, postingSchedule: [] },
    ]);
    expect(page.next).toBe('cur_fake_0003');
    expect(page.held).toEqual([]);
    expect(page.upcoming).toEqual([
      {
        id: 'post_fake_0001',
        channelId: 'chan_fake_0001',
        status: 'scheduled',
        dueAt: '2026-11-02T09:00:00.000Z',
        shareMode: 'customScheduled',
        text: 'Good morning, no link today.',
        tagIds: [],
        metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null },
        assets: [],
      },
      {
        id: 'post_fake_0002',
        channelId: 'chan_fake_0002',
        status: 'scheduled',
        dueAt: '2026-11-03T15:30:00.000Z',
        shareMode: 'addToQueue',
        text: 'Tickets are live: https://shop.example.com/products/tee',
        tagIds: ['tag_fake_0001'],
        metadata: null,
        assets: [],
      },
      {
        id: 'post_fake_0003',
        channelId: 'chan_fake_0001',
        status: 'scheduled',
        dueAt: '2026-11-05T18:00:00.000Z',
        shareMode: 'customScheduled',
        text: 'Our new drop is out',
        tagIds: [],
        assets: [],
        metadata: {
          __typename: 'BlueskyPostMetadata',
          linkAttachment: { url: 'https://shop.example.com/products/hoodie' },
        },
      },
    ]);
  });

  it('reads a posting schedule, lowercasing days and dropping values it cannot use', () => {
    const data = fixture('sync-page.json').data;
    data.channels[0].postingSchedule = [
      { day: 'MON', paused: false, times: ['09:00', 'nope', '17:30'] },
      { day: 'funday', paused: false, times: ['10:00'] },
      { day: 'tue', paused: true, times: [] },
    ];
    expect(parseSyncPage(data).channels![0]!.postingSchedule).toEqual([
      { day: 'mon', paused: false, times: ['09:00', '17:30'] },
      { day: 'tue', paused: true, times: [] },
    ]);
  });

  it('ends paging on the last page and leaves channels out when not asked', () => {
    const page = parseSyncPage(fixture('sync-page-2.json').data);
    expect(page.next).toBeNull();
    expect(page.channels).toBeUndefined();
    expect(page.upcoming.map((p) => p.id)).toEqual(['post_fake_0004']);
  });

  it('reads held drafts', () => {
    const data = fixture('sync-page-2.json').data;
    const draft = { ...data.upcoming.edges[0].node, id: 'post_fake_0009', status: 'draft' };
    data.held = { edges: [{ cursor: 'c', node: draft }], pageInfo: { hasNextPage: false, endCursor: 'c' } };
    expect(parseSyncPage(data).held.map((p) => [p.id, p.status])).toEqual([['post_fake_0009', 'draft']]);
  });

  it('reads a media-only post (text null) as empty text', () => {
    const data = fixture('sync-page-2.json').data;
    data.upcoming.edges[0].node.text = null;
    expect(parseSyncPage(data).upcoming[0]!.text).toBe('');
  });

  type Data = Record<string, any>;
  it.each<[string, (d: Data) => void, string]>([
    ['edges dropped', (d) => delete d.upcoming.edges, 'upcoming.edges'],
    ['numeric id', (d) => (d.upcoming.edges[1].node.id = 5), 'upcoming.edges[1].node.id'],
    ['unparseable dueAt', (d) => (d.upcoming.edges[0].node.dueAt = 'x'), 'upcoming.edges[0].node.dueAt'],
    ['sent status', (d) => (d.upcoming.edges[2].node.status = 'sent'), 'upcoming.edges[2].node.status'],
    ['upcoming missing', (d) => delete d.upcoming, 'upcoming'],
    ['tag without id', (d) => (d.upcoming.edges[1].node.tags = [{ name: 'x' }]), 'upcoming.edges[1].node.tags[0].id'],
    ['hasNextPage missing', (d) => delete d.upcoming.pageInfo.hasNextPage, 'upcoming.pageInfo.hasNextPage'],
    ['next page without a cursor', (d) => (d.upcoming.pageInfo.endCursor = null), 'upcoming.pageInfo.endCursor'],
    ['channel flag not boolean', (d) => (d.channels[1].isDisconnected = 'yes'), 'channels[1].isDisconnected'],
  ])('throws BufferError naming the path: %s', (_, mutate, path) => {
    const data = fixture('sync-page.json').data;
    mutate(data);
    const error = (() => {
      try {
        parseSyncPage(data);
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(BufferError);
    expect(error).toMatchObject({ status: 200, message: `malformed sync response: ${path}` });
  });

  it('rejects a response that is not an object', () => {
    expect(() => parseSyncPage(null)).toThrow(BufferError);
  });
});
