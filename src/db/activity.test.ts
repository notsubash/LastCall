import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { linkHistory } from './activity';

const NOW = new Date('2026-11-07T12:00:00.000Z');
const SINCE = new Date('2026-10-09T00:00:00.000Z');

describe('linkHistory', () => {
  let db: Database;
  const addUser = (id: number) =>
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (?, ?, 'x@example.com', ?)`).run(id, `a${id}`, NOW.toISOString());
  const addLink = (key: string, checker = 'page') =>
    db.prepare('INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, ?, ?)').run(key, key, checker, NOW.toISOString());
  const addPost = (userId: number, postId: string, keys: string[], opts: { left?: boolean; ignored?: boolean } = {}) => {
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, text_excerpt, text_hash, updated_at, left_queue_at)
       VALUES (?, ?, 'o', 'c', 'scheduled', 'x', 'h', ?, ?)`,
    ).run(userId, postId, NOW.toISOString(), opts.left ? NOW.toISOString() : null);
    for (const key of keys)
      db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source, ignored) VALUES (?, ?, ?, 'text', ?)").run(userId, postId, key, opts.ignored ? 1 : 0);
  };
  const addVerdict = (key: string, verdict: string, at: string, reason = '') =>
    db.prepare("INSERT INTO verdicts (match_key, verdict, reason, evidence_ids, decided_at) VALUES (?, ?, ?, '[]', ?)").run(key, verdict, reason, at);

  beforeEach(() => {
    db = openDb(':memory:');
    addUser(1);
    addUser(2);
    for (const key of ['https://a.test/tee', 'https://a.test/mug', 'https://b.test/job', 'https://a.test/gone', 'https://a.test/muted']) addLink(key);
    addLink('https://a.test/unrouted', 'unrouted');
    addPost(1, 'p1', ['https://a.test/tee', 'https://a.test/mug', 'https://a.test/unrouted']);
    addPost(1, 'p2', ['https://a.test/tee']);
    addPost(1, 'p3', ['https://a.test/gone'], { left: true });
    addPost(1, 'p4', ['https://a.test/muted'], { ignored: true });
    addPost(2, 'p1', ['https://b.test/job']);
  });
  afterEach(() => db.close());

  it("returns only the user's queued, watched links: none of another user's, none that left the queue, ignored or unrouted", () => {
    expect(linkHistory(db, 1, SINCE).map((l) => [l.matchKey, l.posts])).toEqual([
      ['https://a.test/mug', 1],
      ['https://a.test/tee', 2],
    ]);
    expect(linkHistory(db, 2, SINCE).map((l) => l.matchKey)).toEqual(['https://b.test/job']);
    expect(linkHistory(db, 3, SINCE)).toEqual([]);
  });

  it('carries the checks since the window opened, oldest first, and the current verdict even when it is older', () => {
    addVerdict('https://a.test/tee', 'stale', '2026-10-01T10:00:00.000Z', 'sold out');
    addVerdict('https://a.test/tee', 'fresh', '2026-11-06T10:00:00.000Z', 'in stock');
    addVerdict('https://a.test/tee', 'stale', '2026-11-07T10:00:00.000Z', 'sold out');
    addVerdict('https://a.test/mug', 'cant_check', '2026-10-01T10:00:00.000Z', 'blocked');

    const [mug, tee] = linkHistory(db, 1, SINCE);
    expect(tee!.checks).toEqual([
      { verdict: 'fresh', reason: 'in stock', decidedAt: new Date('2026-11-06T10:00:00.000Z') },
      { verdict: 'stale', reason: 'sold out', decidedAt: new Date('2026-11-07T10:00:00.000Z') },
    ]);
    expect(tee!.current).toEqual({ verdict: 'stale', reason: 'sold out', decidedAt: new Date('2026-11-07T10:00:00.000Z') });
    expect(mug!.checks).toEqual([]);
    expect(mug!.current).toEqual({ verdict: 'cant_check', reason: 'blocked', decidedAt: new Date('2026-10-01T10:00:00.000Z') });
  });

  it('a link never checked has no current verdict', () => {
    expect(linkHistory(db, 2, SINCE)).toEqual([{ matchKey: 'https://b.test/job', posts: 1, checks: [] }]);
  });
});
