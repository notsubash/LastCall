import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import type { FetchOptions, FetchResult } from '../fetcher/fetcher';
import { checkDueMedia } from './mediaJob';

const NOW = new Date('2026-11-05T12:00:00.000Z');
const DUE = '2026-11-10T12:00:00.000Z';
const HOUR = 3_600_000;
const IMAGE = 'https://cdn.test/a.png';

const answer = (status: number, contentType = 'image/png'): FetchResult => ({ ok: true, status, url: IMAGE, finalUrl: IMAGE, redirects: [], contentType, body: '' });

describe('media check job (FR-C4)', () => {
  let db: Database;
  let clock: Date;
  let fetched: { url: string; options?: FetchOptions }[];
  let result: FetchResult;
  const deps = () => ({
    db,
    now: () => clock,
    fetchPage: async (url: string, options?: FetchOptions) => {
      fetched.push({ url, ...(options && { options }) });
      return result;
    },
  });
  const asset = () => db.prepare('SELECT problem, checked_at FROM post_assets').get() as { problem: string | null; checked_at: string | null };
  const emails = () => db.prepare('SELECT event, dedupe_key, refs FROM notifications').all() as { event: string; dedupe_key: string; refs: string }[];

  beforeEach(() => {
    db = openDb(':memory:');
    clock = NOW;
    fetched = [];
    result = answer(200);
    db.prepare("INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)").run(NOW.toISOString());
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'p1', 'o1', 'c1', 'scheduled', ?, 'tee', 'h', ?)`,
    ).run(DUE, NOW.toISOString());
    db.prepare('INSERT INTO post_assets (user_id, post_id, url) VALUES (1, ?, ?)').run('p1', IMAGE);
  });
  afterEach(() => db.close());

  it('reads the headers only, and records a clean check', async () => {
    expect(await checkDueMedia(deps())).toBe(1);
    expect(fetched).toEqual([{ url: IMAGE, options: { peek: true } }]);
    expect(asset()).toEqual({ problem: null, checked_at: NOW.toISOString() });
    expect(emails()).toEqual([]);
  });

  it('P5-06 a problem is stored and emailed once, naming no signed URL', async () => {
    result = answer(403, 'text/html');

    await checkDueMedia(deps());
    clock = new Date(NOW.getTime() + 7 * HOUR);
    await checkDueMedia(deps());

    expect(asset().problem).toBe('it answers HTTP 403');
    expect(emails()).toHaveLength(1);
    expect(emails()[0]).toMatchObject({ event: 'media' });
    expect(emails()[0]!.refs).not.toContain(IMAGE);
  });

  it('P5-06 never holds: no hold row, no write, no Buffer call', async () => {
    result = answer(403, 'text/html');
    await checkDueMedia(deps());
    expect(db.prepare('SELECT count(*) AS n FROM holds').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM buffer_writes').get()).toEqual({ n: 0 });
    expect(db.prepare('SELECT count(*) AS n FROM buffer_requests').get()).toEqual({ n: 0 });
  });

  it('a problem that clears is cleared', async () => {
    result = answer(403, 'text/html');
    await checkDueMedia(deps());
    result = answer(200);
    clock = new Date(NOW.getTime() + 7 * HOUR);
    await checkDueMedia(deps());
    expect(asset().problem).toBeNull();
  });

  it('a failed check keeps the last finding: a timeout proves nothing either way', async () => {
    result = answer(403, 'text/html');
    await checkDueMedia(deps());
    result = { ok: false, error: 'timeout', redirects: [] };
    clock = new Date(NOW.getTime() + 7 * HOUR);
    await checkDueMedia(deps());
    expect(asset().problem).toBe('it answers HTTP 403');
  });

  it.each([503, 429])('a %i keeps the last finding too: a busy server proves nothing either way', async (status) => {
    result = answer(404);
    await checkDueMedia(deps());
    const before = asset().problem;
    clock = new Date(NOW.getTime() + 7 * HOUR);
    result = answer(status);

    await checkDueMedia(deps());

    expect(asset().problem).toBe(before);
    expect(before).not.toBeNull();
  });

  it('checks an asset at most every 6 hours', async () => {
    await checkDueMedia(deps());
    clock = new Date(NOW.getTime() + 5 * HOUR);
    expect(await checkDueMedia(deps())).toBe(0);
    clock = new Date(NOW.getTime() + 6 * HOUR);
    expect(await checkDueMedia(deps())).toBe(1);
  });

  it('skips posts that left the queue or are already due', async () => {
    db.prepare("UPDATE posts SET left_queue_at = ? WHERE id = 'p1'").run(NOW.toISOString());
    expect(await checkDueMedia(deps())).toBe(0);
    db.prepare("UPDATE posts SET left_queue_at = NULL, due_at = '2026-11-01T00:00:00.000Z' WHERE id = 'p1'").run();
    expect(await checkDueMedia(deps())).toBe(0);
  });

  it('a broken URL never stops the job', async () => {
    db.prepare("UPDATE post_assets SET url = 'not a url'").run();
    await expect(checkDueMedia(deps())).resolves.toBe(0);
  });
});
