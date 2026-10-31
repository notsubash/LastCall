import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { saveCheck } from './checks';
import { getPostForHold } from './holds';

const NOW = new Date('2026-10-30T12:00:00.000Z');
const KEY = 'https://s.test/products/tee';

describe('getPostForHold', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)`).run(NOW.toISOString());
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'p1', 'o', 'c', 'scheduled', '2026-11-20T12:00:00.000Z', 'x', 'h', ?)`,
    ).run(NOW.toISOString());
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'p1', ?, 'text')").run(KEY);
  });
  afterEach(() => db.close());

  it('cites the evidence that decided the Stale verdict, not the first one stored', () => {
    const at = NOW;
    saveCheck(
      db,
      KEY,
      [
        { tier: 1, source: 'shopify-feed', says: 'none', detail: 'no feed', rawExcerpt: '', fetchedAt: at },
        { tier: 2, source: 'jsonld', says: 'unavailable', reason: 'sold out', detail: 'sold out', rawExcerpt: '', fetchedAt: at },
        { tier: 3, source: 'http', says: 'available', detail: 'page loads', rawExcerpt: '', fetchedAt: at },
      ],
      { verdict: 'stale', reason: 'sold out', tierUsed: 2, conflicts: [] },
      at,
    );
    const decidingId = (db.prepare("SELECT id FROM evidence WHERE source = 'jsonld'").get() as { id: number }).id;
    expect(getPostForHold(db, 1, 'p1')!.stale).toEqual({ reason: 'sold out', tier: 2, evidenceId: decidingId });
  });
});
