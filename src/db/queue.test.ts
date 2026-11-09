import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { applyPosts, channelSchedules, upsertChannels, type QueuePost } from './queue';

const NOW = new Date('2026-10-30T12:00:00.000Z');

describe('applyPosts link index', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)`).run(NOW.toISOString());
  });
  afterEach(() => db.close());

  const post = (url: string): QueuePost => ({
    id: 'p1',
    dueAt: '2026-11-10T12:00:00.000Z',
    textHash: 'h',
    assets: [],
    linkKeys: [],
    channelId: 'c1',
    status: 'scheduled',
    shareMode: 'customScheduled',
    excerpt: 'x',
    tagIds: [],
    links: [{ url, source: 'text' }],
  });

  it('re-routes a link stored with an older routing table on the next sync', () => {
    const url = 'https://blog.example/post';
    db.prepare(`INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'unrouted', ?)`).run(
      url,
      url,
      NOW.toISOString(),
    );
    applyPosts(db, 1, 'o1', [post(url)], 'sync-1', NOW);
    expect(db.prepare('SELECT checker_id FROM links WHERE match_key = ?').get(url)).toEqual({ checker_id: 'page' });
  });

  it('§8.5-11 a post edited in Buffer to remove its link drops that link on the next sync', () => {
    const url = 'https://shop.example/products/tee';
    applyPosts(db, 1, 'o1', [post(url)], 'sync-1', NOW);
    expect(db.prepare('SELECT match_key FROM post_links WHERE user_id = 1').all()).toEqual([{ match_key: url }]);

    applyPosts(db, 1, 'o1', [{ ...post(url), links: [] }], 'sync-2', NOW);
    expect(db.prepare('SELECT match_key FROM post_links WHERE user_id = 1').all()).toEqual([]);
  });
});

describe('channelSchedules', () => {
  it("returns each of the user's channels with its schedule and its queued, scheduled posts' due times only", () => {
    const db = openDb(':memory:');
    for (const id of [1, 2]) db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (?, ?, 'a@example.com', ?)`).run(id, `a${id}`, NOW.toISOString());
    const schedule = [{ day: 'mon' as const, paused: false, times: ['09:00'] }];
    upsertChannels(db, 1, 'o1', [{ id: 'c1', name: 'shop.bsky', service: 'bluesky', timezone: 'Europe/London', isDisconnected: false, postingSchedule: schedule }], NOW);
    upsertChannels(db, 2, 'o2', [{ id: 'c9', name: 'other', service: 'mastodon', timezone: 'UTC', isDisconnected: true }], NOW);
    const at = '2026-11-10T09:00:00.000Z';
    const insert = db.prepare(`INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at, left_queue_at) VALUES (1, ?, 'o1', 'c1', ?, ?, 'x', 'h', ?, ?)`);
    insert.run('queued', 'scheduled', at, NOW.toISOString(), null);
    insert.run('draft', 'draft', at, NOW.toISOString(), null);
    insert.run('gone', 'scheduled', at, NOW.toISOString(), NOW.toISOString());

    expect(channelSchedules(db, 1)).toEqual([{ name: 'shop.bsky', service: 'bluesky', timeZone: 'Europe/London', disconnected: false, schedule, dueAts: [new Date(at)] }]);
    db.close();
  });
});
