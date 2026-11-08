import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';

const TABLES = [
  'organizations',
  'channels',
  'posts',
  'links',
  'post_links',
  'evidence',
  'verdicts',
  'held_tags',
  'holds',
  'buffer_writes',
  'activity_log',
  'notifications',
  'sample_posts',
  'demo_items',
];

describe('schema v1', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
  });
  afterEach(() => db.close());

  const addUser = (id: number) =>
    db
      .prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (?, ?, 'x@example.com', '2026-10-30T00:00:00.000Z')`)
      .run(id, `acct_${id}`);

  const insertPost = (userId: number, id: string, excerpt: string) =>
    db
      .prepare(
        `INSERT INTO posts (user_id, id, org_id, channel_id, status, text_excerpt, text_hash, updated_at)
         VALUES (?, ?, 'org', 'chan', 'scheduled', ?, 'hash', '2026-10-30T00:00:00.000Z')`,
      )
      .run(userId, id, excerpt);

  it('creates every table', () => {
    const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map(
      (row) => row.name,
    );
    expect(names).toEqual(expect.arrayContaining(TABLES));
  });

  it('stores post text as an excerpt and a hash, never the full text', () => {
    const columns = (db.prepare('PRAGMA table_info(posts)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toEqual(expect.arrayContaining(['text_excerpt', 'text_hash']));
    expect(columns).not.toContain('text');
    expect(columns).not.toContain('body');
  });

  it('stores an evidence notice', () => {
    const columns = (db.prepare('PRAGMA table_info(evidence)').all() as { name: string }[]).map((c) => c.name);
    expect(columns).toContain('notice');
  });

  it('caps text_excerpt at 80 characters', () => {
    addUser(1);
    expect(() => insertPost(1, 'p-long', 'a'.repeat(81))).toThrow(/CHECK constraint/);
    expect(() => insertPost(1, 'p-exact', 'a'.repeat(80))).not.toThrow();
  });

  it('lets two users hold a post with the same Buffer ID', () => {
    addUser(1);
    addUser(2);
    insertPost(1, 'same-id', 'first user');
    insertPost(2, 'same-id', 'second user');
    expect(db.prepare("SELECT count(*) AS n FROM posts WHERE id = 'same-id'").get()).toEqual({ n: 2 });
  });

  it('seeds the four toggleable demo items at their default state', () => {
    const rows = db.prepare('SELECT id, kind, state, default_state FROM demo_items ORDER BY id').all();
    expect(rows).toEqual([
      { id: 'barista', kind: 'job', state: 'open', default_state: 'open' },
      { id: 'lastcall-cap', kind: 'product', state: 'live', default_state: 'live' },
      { id: 'lastcall-live', kind: 'event', state: 'on_sale', default_state: 'on_sale' },
      { id: 'lastcall-tee', kind: 'product', state: 'in_stock', default_state: 'in_stock' },
    ]);
  });

  it('seeds the demo tee as in stock, stamped in the same ISO format as the app', () => {
    const row = db.prepare("SELECT kind, state, updated_at FROM demo_items WHERE id = 'lastcall-tee'").get() as {
      kind: string;
      state: string;
      updated_at: string;
    };
    expect(row).toMatchObject({ kind: 'product', state: 'in_stock' });
    expect(row.updated_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});
