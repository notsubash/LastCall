import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { holdStats } from './insights';

const NOW = new Date('2026-11-07T12:00:00.000Z');
const SINCE = new Date('2026-10-08T12:00:00.000Z');
const HOUR = 3_600_000;

describe('holdStats', () => {
  let db: Database;
  const addUser = (id: number) =>
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (?, ?, 'x@example.com', ?)`).run(id, `a${id}`, NOW.toISOString());
  const log = (userId: number, at: string, kind: string, message: string) =>
    db.prepare('INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, ?, ?, ?)').run(userId, at, kind, message);
  const addHold = (userId: number, state: string, heldAt: Date, updatedAt: Date) =>
    db
      .prepare("INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, state, held_at, updated_at) VALUES (?, 'p', 'o', 'c', 'sold out', ?, ?, ?)")
      .run(userId, state, heldAt.toISOString(), updatedAt.toISOString());
  const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);

  beforeEach(() => {
    db = openDb(':memory:');
    addUser(1);
    addUser(2);
  });
  afterEach(() => db.close());

  it('counts Stale verdicts caught in the window, and nothing older or not to Stale', () => {
    log(1, ago(2).toISOString(), 'verdict_changed', 'shop.test changed from Fresh to Stale (sold out)');
    log(1, ago(3).toISOString(), 'verdict_changed', 'shop.test changed from Stale to Fresh (in stock)');
    log(1, ago(800).toISOString(), 'verdict_changed', 'shop.test changed from Fresh to Stale (sold out)');
    log(1, ago(2).toISOString(), 'check', 'Checked shop.test: Stale (sold out)');
    expect(holdStats(db, 1, SINCE).staleCaught).toBe(1);
  });

  it('counts holds that reached the drafts and restores, with the median time held', () => {
    addHold(1, 'restored', ago(30), ago(28));
    addHold(1, 'restored', ago(30), ago(26));
    addHold(1, 'restored', ago(30), ago(24));
    addHold(1, 'held', ago(5), ago(5));
    addHold(1, 'failed', ago(5), ago(5));
    addHold(1, 'restored', ago(900), ago(890));
    expect(holdStats(db, 1, SINCE)).toEqual({ staleCaught: 0, held: 4, restored: 3, medianHeldMs: 4 * HOUR });
  });

  it('for one channel, counts only its holds and the Stale verdicts on its posts’ links', () => {
    db.prepare("INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, state, held_at, updated_at) VALUES (1, 'p2', 'o', 'other', 'sold out', 'held', ?, ?)").run(ago(5).toISOString(), ago(5).toISOString());
    addHold(1, 'held', ago(5), ago(5));
    db.prepare("INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at) VALUES (1, 'p', 'o', 'c', 'scheduled', ?, 'x', 'h', ?)").run(NOW.toISOString(), NOW.toISOString());
    db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES ('shop.test/a', 'https://shop.test/a', 'page', ?)").run(NOW.toISOString());
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'p', 'shop.test/a', 'text')").run();
    const logRef = (key: string) =>
      db.prepare("INSERT INTO activity_log (user_id, at, kind, message, refs) VALUES (1, ?, 'verdict_changed', 'x changed from Fresh to Stale (sold out)', ?)").run(ago(2).toISOString(), JSON.stringify({ matchKey: key }));
    logRef('shop.test/a');
    logRef('elsewhere.test/b');
    expect(holdStats(db, 1, SINCE, 'c')).toEqual({ staleCaught: 1, held: 1, restored: 0 });
    expect(holdStats(db, 1, SINCE)).toMatchObject({ staleCaught: 2, held: 2 });
  });

  it("never counts another user's activity or holds", () => {
    log(2, ago(2).toISOString(), 'verdict_changed', 'b.test changed from Fresh to Stale (job closed)');
    addHold(2, 'restored', ago(30), ago(28));
    expect(holdStats(db, 1, SINCE)).toEqual({ staleCaught: 0, held: 0, restored: 0 });
    expect(holdStats(db, 2, SINCE)).toMatchObject({ staleCaught: 1, held: 1, restored: 1, medianHeldMs: 2 * HOUR });
  });
});
