import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { dropOrphanLinks, pruneOld } from './retention';
import { staleCandidates } from './holds';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const A = 'https://shop.example/products/a';
const B = 'https://shop.example/products/b';

describe('retention', () => {
  let db: Database;

  const user = (id: number) =>
    db.prepare("INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (?, ?, 'u@example.com', ?)").run(id, `acct${id}`, ago(90));
  const post = (userId: number, id: string, key: string, leftDaysAgo: number | null) => {
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at, left_queue_at)
       VALUES (?, ?, 'o1', 'c1', 'scheduled', ?, 'text', 'h', ?, ?)`,
    ).run(userId, id, ago(40), ago(40), leftDaysAgo === null ? null : ago(leftDaysAgo));
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, ?, ?, 'text')").run(userId, id, key);
    db.prepare("INSERT INTO post_assets (user_id, post_id, url) VALUES (?, ?, 'https://cdn.example/x.png')").run(userId, id);
  };
  const link = (key: string) =>
    db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'page', ?)").run(key, key, ago(0));
  /** One check: an evidence row and the verdict citing it. Returns [verdictId, evidenceId]. */
  const check = (key: string, verdict: string, daysAgo: number) => {
    const evidenceId = Number(
      db.prepare("INSERT INTO evidence (match_key, tier, source, says, fetched_at) VALUES (?, 3, 'http', 'available', ?)").run(key, ago(daysAgo)).lastInsertRowid,
    );
    const verdictId = Number(
      db.prepare('INSERT INTO verdicts (match_key, verdict, evidence_ids, decided_at) VALUES (?, ?, ?, ?)').run(key, verdict, `[${evidenceId}]`, ago(daysAgo)).lastInsertRowid,
    );
    return [verdictId, evidenceId] as const;
  };
  const verdictIds = (key: string) => (db.prepare('SELECT id FROM verdicts WHERE match_key = ? ORDER BY id').all(key) as { id: number }[]).map((r) => r.id);
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

  beforeEach(() => {
    db = openDb(':memory:');
    user(1);
    link(A);
  });
  afterEach(() => db.close());

  describe('check results', () => {
    beforeEach(() => post(1, 'p1', A, null));

    it('after 5 weeks keeps only the changes and the latest two, so a Stale streak keeps its start', () => {
      const [fresh1] = check(A, 'fresh', 60);
      check(A, 'fresh', 59);
      const [stale1] = check(A, 'stale', 50);
      check(A, 'stale', 49);
      check(A, 'stale', 48);
      const [late1] = check(A, 'stale', 2);
      const [late2] = check(A, 'stale', 1);

      pruneOld(db, NOW);

      expect(verdictIds(A)).toEqual([fresh1, stale1, late1, late2]);
    });

    it('keeps every check from the last 5 weeks: Insights draws 31 days of them', () => {
      const ids = [check(A, 'fresh', 34)[0], check(A, 'fresh', 20)[0], check(A, 'fresh', 10)[0], check(A, 'fresh', 1)[0]];
      pruneOld(db, NOW);
      expect(verdictIds(A)).toEqual(ids);
    });

    it('drops old evidence no kept verdict cites, and keeps evidence a hold cites', () => {
      check(A, 'fresh', 60);
      const [, citedByHold] = check(A, 'fresh', 59);
      check(A, 'fresh', 58);
      check(A, 'fresh', 1);
      check(A, 'fresh', 0);
      db.prepare(
        `INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, evidence_id, state, held_at, updated_at)
         VALUES (1, 'p1', 'o1', 'c1', 'sold out', ?, 'restored', ?, ?)`,
      ).run(citedByHold, ago(59), ago(58));

      pruneOld(db, NOW);

      const left = (db.prepare('SELECT id FROM evidence ORDER BY id').all() as { id: number }[]).map((r) => r.id);
      // The first check (a change), the hold's evidence, and the latest two
      expect(left).toHaveLength(4);
      expect(left).toContain(citedByHold);
    });
  });

  describe('posts', () => {
    it('forgets a post 30 days after it left the queue, with its links and media, and keeps newer ones', () => {
      post(1, 'gone', A, 31);
      post(1, 'recent', A, 29);
      post(1, 'queued', A, null);

      pruneOld(db, NOW);

      expect((db.prepare('SELECT id FROM posts ORDER BY id').all() as { id: string }[]).map((r) => r.id)).toEqual(['queued', 'recent']);
      expect(count('post_links')).toBe(2);
      expect(count('post_assets')).toBe(2);
    });
  });

  describe('never changes what an action reads', () => {
    const activeGrant = () =>
      db
        .prepare("INSERT INTO grants (user_id, access_enc, refresh_enc, version, expires_at, status, created_at) VALUES (1, 'a', 'r', 1, ?, 'active', ?)")
        .run(ago(-1), ago(90));

    it('a Stale streak keeps its start through old Stale → Fresh → Stale runs, and a post released in the first run is not held again', () => {
      activeGrant();
      post(1, 'p1', A, null);
      check(A, 'stale', 70);
      check(A, 'stale', 69);
      check(A, 'fresh', 60);
      check(A, 'fresh', 59);
      check(A, 'stale', 50);
      check(A, 'stale', 49);
      check(A, 'stale', 1);
      db.prepare(
        `INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, state, held_at, updated_at)
         VALUES (1, 'p1', 'o1', 'c1', 'sold out', 'released', ?, ?)`,
      ).run(ago(48), ago(48));
      const before = staleCandidates(db);

      pruneOld(db, NOW);

      expect(staleCandidates(db)).toEqual(before);
      // Released after the current run began: still not a candidate
      expect(before).toEqual([]);
    });

    it('the same streak start is found when the post was never acted on', () => {
      activeGrant();
      post(1, 'p1', A, null);
      check(A, 'fresh', 60);
      check(A, 'fresh', 59);
      const [start] = check(A, 'stale', 50);
      check(A, 'stale', 49);
      check(A, 'stale', 1);

      pruneOld(db, NOW);

      expect(staleCandidates(db)).toMatchObject([{ postId: 'p1', staleSinceVerdictId: start }]);
    });

    it('a held post long past its time keeps its post, links and latest two verdicts', () => {
      post(1, 'held', A, null);
      db.prepare("UPDATE posts SET status = 'draft', due_at = ? WHERE id = 'held'").run(ago(40));
      db.prepare(
        `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, reason, state, held_at, updated_at)
         VALUES (1, 'held', 'o1', 'c1', ?, 'sold out', 'held', ?, ?)`,
      ).run(ago(40), ago(45), ago(45));
      check(A, 'stale', 45);
      const [newer] = check(A, 'stale', 44);
      const [newest] = check(A, 'stale', 43);

      pruneOld(db, NOW);

      expect(count('posts')).toBe(1);
      expect(count('post_links')).toBe(1);
      expect(verdictIds(A).slice(-2)).toEqual([newer, newest]);
    });
  });

  it('keeps the Buffer request log for 31 days: the budget reads 30', () => {
    const request = db.prepare("INSERT INTO buffer_requests (user_id, purpose, status, at) VALUES (1, 'sync', 200, ?)");
    request.run(ago(32));
    request.run(ago(30));
    pruneOld(db, NOW);
    expect(db.prepare('SELECT at FROM buffer_requests').all()).toEqual([{ at: ago(30) }]);
  });

  describe('orphan links', () => {
    it('removes a link no post points at, with its checks, and keeps evidence a hold cites', () => {
      link(B);
      post(1, 'p1', A, null);
      check(A, 'fresh', 1);
      check(B, 'stale', 1);
      const [, holdEvidence] = check(B, 'stale', 0);
      db.prepare(
        `INSERT INTO holds (user_id, post_id, org_id, channel_id, reason, evidence_id, state, held_at, updated_at)
         VALUES (1, 'p0', 'o1', 'c1', 'sold out', ?, 'released', ?, ?)`,
      ).run(holdEvidence, ago(1), ago(1));

      dropOrphanLinks(db);

      expect((db.prepare('SELECT match_key FROM links').all() as { match_key: string }[]).map((r) => r.match_key)).toEqual([A]);
      expect(verdictIds(B)).toEqual([]);
      expect((db.prepare('SELECT id FROM evidence WHERE match_key = ?').all(B) as { id: number }[]).map((r) => r.id)).toEqual([holdEvidence]);
    });

    it('runs as part of pruning, so a link is forgotten once its last post is', () => {
      post(1, 'gone', A, 31);
      check(A, 'fresh', 31);
      pruneOld(db, NOW);
      expect(count('links')).toBe(0);
      expect(count('verdicts')).toBe(0);
    });
  });
});
