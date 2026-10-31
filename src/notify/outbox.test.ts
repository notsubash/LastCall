import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { listActivity } from '../db/activity';
import { createMemoryMailer } from '../../test/support/memoryMailer';
import { enqueue, sendPending } from './outbox';

const NOW = new Date('2026-10-31T14:05:00.000Z');
const KEY = 'https://shop.example.com/products/tee';
const APP = 'https://lastcall.example';

describe('email outbox (P3-08)', () => {
  let db: Database;
  let mailer: ReturnType<typeof createMemoryMailer>;
  const deps = () => ({ db, mailer, appBaseUrl: APP, now: () => NOW });
  const row = (key: string) => db.prepare('SELECT sent_at, attempts FROM notifications WHERE dedupe_key = ?').get(key);

  beforeEach(() => {
    db = openDb(':memory:');
    mailer = createMemoryMailer();
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)`).run(NOW.toISOString());
    db.prepare(
      `INSERT INTO channels (user_id, id, org_id, name, service, timezone, fetched_at)
       VALUES (1, 'c1', 'o1', 'fake.bsky.social', 'bluesky', 'America/New_York', ?)`,
    ).run(NOW.toISOString());
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'p1', 'o1', 'c1', 'scheduled', '2026-11-02T03:30:00.000Z', 'Last few tees left', 'h', ?)`,
    ).run(NOW.toISOString());
    db.prepare("INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'shopify', ?)").run(KEY, KEY, NOW.toISOString());
    db.prepare("INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'p1', ?, 'text')").run(KEY);
    const evidenceId = db
      .prepare(
        `INSERT INTO evidence (match_key, tier, source, says, reason, detail, raw_excerpt, fetched_at)
         VALUES (?, 1, 'shopify-feed', 'unavailable', 'sold out', 'available: false', '', ?)`,
      )
      .run(KEY, NOW.toISOString()).lastInsertRowid;
    db.prepare(
      "INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'stale', 'sold out', 1, ?, ?)",
    ).run(KEY, JSON.stringify([Number(evidenceId)]), NOW.toISOString());
  });
  afterEach(() => db.close());

  it('P3-08 enqueue twice with one key → one row', () => {
    expect(enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW)).toBe(true);
    expect(enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW)).toBe(false);
    expect(db.prepare('SELECT count(*) AS n FROM notifications').get()).toEqual({ n: 1 });
  });

  it("sends to the user's address with the post, link, reason and evidence, then marks it sent and logs it", async () => {
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);

    expect(await sendPending(deps())).toBe(1);

    expect(mailer.sent).toHaveLength(1);
    const email = mailer.sent[0]!;
    expect(email.to).toBe('a@example.com');
    expect(email.subject).toBe('Stale: sold out · fake.bsky.social');
    for (const field of ['Last few tees left', KEY, 'Sun 1 Nov', '22:30', 'Shopify feed: available: false · checked 10:05']) {
      expect(email.text).toContain(field);
    }
    expect(row('stale:p1:1')).toEqual({ sent_at: NOW.toISOString(), attempts: 0 });
    expect(listActivity(db, 1, 5)).toMatchObject([{ kind: 'email_sent', message: 'Emailed you: Stale: sold out · fake.bsky.social' }]);
    expect(await sendPending(deps())).toBe(0);
  });

  it('a failing send is retried on the next call and given up after 5 attempts', async () => {
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
    for (let i = 1; i <= 5; i++) {
      mailer.failNext();
      expect(await sendPending(deps())).toBe(0);
      expect(row('stale:p1:1')).toEqual({ sent_at: null, attempts: i });
    }

    expect(await sendPending(deps())).toBe(0);
    expect(mailer.sent).toHaveLength(0);
  });

  it('a row that cannot be rendered counts as a failed attempt and does not block the rows after it', async () => {
    enqueue(db, 1, 'restored', 'restored:bad', 'p1', { at: 'not a date' }, NOW);
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);

    expect(await sendPending(deps())).toBe(1);

    expect(row('restored:bad')).toEqual({ sent_at: null, attempts: 1 });
    expect(mailer.sent.map((e) => e.subject)).toEqual(['Stale: sold out · fake.bsky.social']);
  });

  it('the reconnect email lists held posts', async () => {
    db.prepare(
      `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, reason, state, held_at, updated_at)
       VALUES (1, 'p1', 'o1', 'c1', '2026-11-02T03:30:00.000Z', 'sold out', 'held', ?, ?)`,
    ).run(NOW.toISOString(), NOW.toISOString());
    enqueue(db, 1, 'reconnect', 'reconnect:1', null, {}, NOW);

    await sendPending(deps());

    expect(mailer.sent[0]!.subject).toBe('Reconnect Lastcall to Buffer');
    expect(mailer.sent[0]!.text).toContain('Last few tees left');
  });

  it('a row whose post is gone is still sent, without the post block', async () => {
    enqueue(db, 1, 'heads_up', 'heads-up:1:gone', 'gone', {}, NOW);

    expect(await sendPending(deps())).toBe(1);
    expect(mailer.sent[0]!.text).not.toContain('Last few tees left');
  });

  it('rows queued before emails existed are never sent (migration 009)', () => {
    const rows = db.prepare("SELECT count(*) AS n FROM notifications WHERE sent_at IS NULL").get();
    expect(rows).toEqual({ n: 0 });
  });
});
