import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../db/db';
import { listActivity } from '../db/activity';
import { createMemoryMailer } from '../../test/support/memoryMailer';
import { open, seal } from '../auth/seal';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adoptLegacyWebhooks, emailOff, listWebhooks, setDigestTimeZone, setEmailOff, setWebhook } from '../db/rules';
import { digestDay, enqueue, enqueueFirstLink, enqueuePastTime, enqueueWelcome, sendChat, sendDigests, sendPending } from './outbox';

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
    expect(email.subject).toBe('Stale: “Last few tees left” · sold out');
    for (const field of ['Last few tees left', KEY, 'Sun 1 Nov', '22:30', 'Shopify feed: available: false · checked 10:05']) {
      expect(email.text).toContain(field);
    }
    expect(row('stale:p1:1')).toEqual({ sent_at: NOW.toISOString(), attempts: 0 });
    expect(listActivity(db, 1, 5)).toMatchObject([{ kind: 'email_sent', message: 'Emailed you: Stale: “Last few tees left” · sold out' }]);
    expect(await sendPending(deps())).toBe(0);
  });

  it('a heads-up says why Lastcall couldn’t read the link in words, never as an error code', async () => {
    db.prepare("INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'cant_check', 'rate_limited', NULL, '[]', ?)").run(
      KEY,
      new Date(NOW.getTime() + 60_000).toISOString(),
    );
    enqueue(db, 1, 'heads_up', 'heads-up:1:p1', 'p1', { matchKey: KEY }, NOW);

    expect(await sendPending(deps())).toBe(1);

    const email = mailer.sent[0]!;
    expect(email.text).toContain('the site asked Lastcall to slow down');
    expect(email.text).not.toContain('rate_limited');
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
    expect(mailer.sent.map((e) => e.subject)).toEqual(['Stale: “Last few tees left” · sold out']);
  });

  it('the reconnect email lists held posts', async () => {
    db.prepare(
      `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, reason, state, held_at, updated_at)
       VALUES (1, 'p1', 'o1', 'c1', '2026-11-02T03:30:00.000Z', 'sold out', 'held', ?, ?)`,
    ).run(NOW.toISOString(), NOW.toISOString());
    enqueue(db, 1, 'reconnect', 'reconnect:1', null, {}, NOW);

    await sendPending(deps());

    expect(mailer.sent[0]!.subject).toBe('Sign in again: Lastcall lost access to Buffer');
    expect(mailer.sent[0]!.text).toContain('Last few tees left');
  });

  describe('a held post whose time passes', () => {
    const hold = (id: number, due: string, reason = 'sold out', state = 'held') =>
      db
        .prepare(
          `INSERT INTO holds (id, user_id, post_id, org_id, channel_id, original_due_at, reason, causing_tier, state, held_at, updated_at)
           VALUES (?, 1, 'p1', 'o1', 'c1', ?, ?, 1, ?, ?, ?)`,
        )
        .run(id, due, reason, state, NOW.toISOString(), NOW.toISOString());

    it('is queued once, the first tick after its original time', () => {
      hold(1, '2026-10-31T14:00:00.000Z');
      expect(enqueuePastTime(db, NOW)).toBe(1);
      expect(enqueuePastTime(db, NOW)).toBe(0);
      expect(db.prepare('SELECT event, dedupe_key, post_id, refs FROM notifications').all()).toEqual([
        { event: 'past_time', dedupe_key: 'past-time:1', post_id: 'p1', refs: JSON.stringify({ holdId: 1 }) },
      ]);
    });

    it('is not queued before its time, for a freeze the user chose, or once the hold has ended', () => {
      hold(1, '2026-10-31T14:30:00.000Z');
      hold(2, '2026-10-31T13:00:00.000Z', 'frozen');
      hold(3, '2026-10-31T13:00:00.000Z', 'sold out', 'restored');
      expect(enqueuePastTime(db, NOW)).toBe(0);
    });

    it('says it stays in drafts until the link is Fresh, and offers Restore now', async () => {
      hold(1, '2026-10-31T14:00:00.000Z');
      enqueuePastTime(db, NOW);
      await sendPending(deps());
      const email = mailer.sent[0]!;
      expect(email.subject).toBe('Still held: “Last few tees left” · its time has passed');
      expect(email.text).toContain('Its time passed while it was held in your Buffer drafts, so it didn’t publish.');
      expect(email.text).toContain('Lastcall puts it back at the next free slot once its link is Fresh again.');
      expect(email.text).toContain(`${APP}/confirm?action=restore&hold=1`);
    });

    it('says Lastcall won’t restore it by itself when every link is ignored', async () => {
      db.prepare("UPDATE post_links SET ignored = 1 WHERE post_id = 'p1'").run();
      hold(1, '2026-10-31T14:00:00.000Z');
      enqueuePastTime(db, NOW);
      await sendPending(deps());
      expect(mailer.sent[0]!.text).toContain('Every link in it is ignored, so Lastcall won’t restore it by itself.');
    });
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

  describe('welcome email', () => {
    it('goes out once, at once, even for a digest user, and a second enqueue changes nothing', async () => {
      setDigestTimeZone(db, 1, 'Europe/London');
      expect(enqueueWelcome(db, 1, NOW)).toBe(true);
      expect(enqueueWelcome(db, 1, NOW)).toBe(false);

      expect(await sendPending(deps())).toBe(1);
      expect(await sendPending(deps())).toBe(0);
      expect(mailer.sent.map((e) => e.subject)).toEqual(['Welcome to Lastcall']);
      expect(enqueueWelcome(db, 1, NOW)).toBe(false);
    });

    const synced = () => db.prepare('UPDATE users SET last_sync_at = ? WHERE id = 1').run(NOW.toISOString());
    const welcomeRefs = () => db.prepare("SELECT refs FROM notifications WHERE event = 'welcome'").get();

    it('after the first read, counts the posts with links it found', async () => {
      synced();
      enqueueWelcome(db, 1, NOW);
      await sendPending(deps());
      expect(mailer.sent[0]!.subject).toBe('Lastcall is now checking your Buffer queue');
      expect(mailer.sent[0]!.text).toContain('Lastcall found 1 post with a link');
      expect(welcomeRefs()).toEqual({ refs: '{}' });
    });

    it('with nothing to check, says so and remembers it, so the first link gets its own email', async () => {
      db.prepare('DELETE FROM post_links').run();
      synced();
      enqueueWelcome(db, 1, NOW);
      await sendPending(deps());
      expect(mailer.sent[0]!.subject).toBe('Lastcall is ready: no links to check yet');
      expect(welcomeRefs()).toEqual({ refs: JSON.stringify({ nothingToCheck: true }) });
    });

    it('counts only queued posts: one that left the queue is not in it', async () => {
      db.prepare("UPDATE posts SET left_queue_at = ? WHERE id = 'p1'").run(NOW.toISOString());
      synced();
      enqueueWelcome(db, 1, NOW);
      await sendPending(deps());
      expect(mailer.sent[0]!.subject).toBe('Lastcall is ready: your Buffer queue is empty');
    });

    it('is never part of a digest', async () => {
      setDigestTimeZone(db, 1, 'America/New_York');
      enqueueWelcome(db, 1, NOW);
      mailer.failNext();
      await sendPending(deps());
      expect(await sendDigests({ ...deps(), now: () => new Date('2026-11-02T13:00:00.000Z') })).toBe(0);
    });

    it('migration 020 marks everyone who signed in before it as already welcomed', () => {
      const path = join(mkdtempSync(join(tmpdir(), 'lc-welcome-')), 'db.sqlite');
      const before = openDb(path);
      before.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (5, 'old', 'old@example.com', ?)`).run(NOW.toISOString());
      // Back to the schema before 020, with a user in it.
      before.exec("ALTER TABLE users DROP COLUMN email_off; DELETE FROM schema_migrations WHERE name LIKE '020-%'");
      before.close();

      const after = openDb(path);
      expect(enqueueWelcome(after, 5, NOW)).toBe(false);
      expect(after.prepare("SELECT count(*) AS n FROM notifications WHERE sent_at IS NULL").get()).toEqual({ n: 0 });
      after.close();
    });
  });

  describe('first link', () => {
    const welcomed = (nothingToCheck: boolean) =>
      db
        .prepare("INSERT INTO notifications (user_id, event, dedupe_key, refs, created_at, sent_at) VALUES (1, 'welcome', 'welcome:1', ?, ?, ?)")
        .run(JSON.stringify(nothingToCheck ? { nothingToCheck: true } : {}), NOW.toISOString(), NOW.toISOString());

    it('is queued once, when a user whose welcome had nothing to check first has a post with a link', async () => {
      welcomed(true);
      expect(enqueueFirstLink(db, NOW)).toBe(1);
      expect(enqueueFirstLink(db, NOW)).toBe(0);
      await sendPending(deps());
      expect(mailer.sent[0]!.subject).toBe('Lastcall is checking your first link: “Last few tees left”');
      expect(mailer.sent[0]!.text).toContain('Lastcall checks its link until the post publishes, and tells you if it goes Stale.');
    });

    it('is not queued while the only link is ignored, or when the welcome already had links to check', () => {
      welcomed(true);
      db.prepare('UPDATE post_links SET ignored = 1').run();
      expect(enqueueFirstLink(db, NOW)).toBe(0);
      db.prepare('UPDATE post_links SET ignored = 0').run();
      db.prepare("UPDATE notifications SET refs = '{}'").run();
      expect(enqueueFirstLink(db, NOW)).toBe(0);
    });
  });

  describe('email off (only while a chat webhook is connected)', () => {
    const HOOK = 'https://discord.com/api/webhooks/123456/secret-token';
    const connect = () => setWebhook(db, 1, 'discord', seal(HOOK, Buffer.alloc(32, 7)), new Date(NOW.getTime() - 60_000));

    const delivery = (key: string, over: { posted?: boolean; attempts?: number }) =>
      db
        .prepare("INSERT INTO alert_deliveries (notification_id, kind, posted_at, attempts) SELECT id, 'discord', ?, ? FROM notifications WHERE dedupe_key = ?")
        .run(over.posted ? NOW.toISOString() : null, over.attempts ?? 0, key);

    it('with a webhook, an alert waits for chat and is done once chat posts it, never emailed; sign in again and welcome still are', async () => {
      connect();
      setEmailOff(db, 1, true);
      enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
      enqueue(db, 1, 'reconnect', 'reconnect:1', null, {}, NOW);
      enqueueWelcome(db, 1, NOW);

      expect(await sendPending(deps())).toBe(2);
      expect(mailer.sent.map((e) => e.subject).sort()).toEqual(['Sign in again: Lastcall lost access to Buffer', 'Welcome to Lastcall']);
      expect(row('stale:p1:1')).toMatchObject({ sent_at: null });

      delivery('stale:p1:1', { posted: true });
      expect(await sendPending(deps())).toBe(0);
      expect(row('stale:p1:1')).toMatchObject({ sent_at: NOW.toISOString() });
      expect(mailer.sent).toHaveLength(2);
    });

    it('when chat gives up on an alert (a webhook deleted on Discord’s side), it is emailed after all, digest or not', async () => {
      connect();
      setEmailOff(db, 1, true);
      setDigestTimeZone(db, 1, 'America/New_York');
      enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
      delivery('stale:p1:1', { attempts: 4 });
      expect(await sendPending(deps())).toBe(0);

      db.prepare('UPDATE alert_deliveries SET attempts = 5').run();
      expect(await sendPending(deps())).toBe(1);
      expect(mailer.sent[0]!.subject).toMatch(/^Stale: /);
    });

    it('an alert queued before the webhook was connected, which chat never posts, is emailed', async () => {
      enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, new Date(NOW.getTime() - 120_000));
      connect();
      setEmailOff(db, 1, true);
      expect(await sendPending(deps())).toBe(1);
    });

    it('a digest user with email off gets no digest', async () => {
      connect();
      setEmailOff(db, 1, true);
      setDigestTimeZone(db, 1, 'America/New_York');
      enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
      expect(await sendDigests({ ...deps(), now: () => new Date('2026-11-02T13:00:00.000Z') })).toBe(0);
    });

    it('can’t be turned on without a webhook, and disconnecting the last one turns email back on', async () => {
      expect(setEmailOff(db, 1, true)).toBe(false);
      expect(emailOff(db, 1)).toBe(false);

      connect();
      setWebhook(db, 1, 'slack', seal('https://hooks.slack.com/services/T0/B0/x', Buffer.alloc(32, 7)), NOW);
      expect(setEmailOff(db, 1, true)).toBe(true);
      setWebhook(db, 1, 'discord', null, NOW);
      expect(emailOff(db, 1)).toBe(true);
      setWebhook(db, 1, 'slack', null, NOW);
      expect(emailOff(db, 1)).toBe(false);

      enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
      expect(await sendPending(deps())).toBe(1);
    });

    it('a flag left on with no webhook (written by hand) still emails', async () => {
      db.prepare('UPDATE users SET email_off = 1 WHERE id = 1').run();
      enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
      expect(await sendPending(deps())).toBe(1);
    });
  });

  describe('daily digest (FR-G3, P5-07)', () => {
    // 08:00 in New York on 2 November 2026 (EST, UTC−5).
    const EIGHT = new Date('2026-11-02T13:00:00.000Z');
    const at = (time: Date) => ({ db, mailer, appBaseUrl: APP, now: () => time });
    const digestMode = () => db.prepare("UPDATE users SET digest_timezone = 'America/New_York' WHERE id = 1").run();
    const queued = () => (db.prepare('SELECT count(*) AS n FROM notifications WHERE sent_at IS NULL').get() as { n: number }).n;

    describe('digestDay', () => {
      it.each([
        ['07:59 local is too early', '2026-11-02T12:59:00.000Z', undefined, undefined],
        ['08:00 local is due', '2026-11-02T13:00:00.000Z', undefined, '2026-11-02'],
        ['08:59 local is still due: a slow tick', '2026-11-02T13:59:00.000Z', undefined, '2026-11-02'],
        ['09:00 local is over until tomorrow', '2026-11-02T14:00:00.000Z', undefined, undefined],
        ['already sent today', '2026-11-02T13:30:00.000Z', '2026-11-02', undefined],
        ['sent yesterday', '2026-11-02T13:30:00.000Z', '2026-11-01', '2026-11-02'],
        ['the zone follows daylight saving: 08:00 EDT is 12:00 UTC', '2026-10-30T12:00:00.000Z', undefined, '2026-10-30'],
      ])('%s', (_, now, sent, expected) => {
        expect(digestDay('America/New_York', new Date(now), sent)).toBe(expected);
      });

      it('an unknown zone counts as UTC', () => {
        expect(digestDay('Mars/Olympus', new Date('2026-11-02T08:00:00.000Z'), undefined)).toBe('2026-11-02');
      });
    });

    it('P5-07 changes wait, then one email at 08:00 lists all of them, holds and restores included', async () => {
      digestMode();
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      enqueue(db, 1, 'held', 'held:1', 'p1', { holdId: 1, matchKey: KEY }, NOW);
      enqueue(db, 1, 'restored', 'restored:1', 'p1', { holdId: 1, at: '2026-11-03T15:00:00.000Z' }, NOW);

      expect(await sendPending(at(EIGHT))).toBe(0);
      expect(mailer.sent).toHaveLength(0);

      expect(await sendDigests(at(EIGHT))).toBe(1);

      expect(mailer.sent).toHaveLength(1);
      const email = mailer.sent[0]!;
      expect(email.to).toBe('a@example.com');
      expect(email.subject).toBe('Lastcall digest: 1 Stale, 1 Held, 1 Restored');
      for (const part of [email.text, email.html]) {
        for (const line of ['Stale: “Last few tees left” · sold out', 'Held: “Last few tees left” · sold out', 'Restored: “Last few tees left”', 'Last few tees left']) {
          expect(part).toContain(line);
        }
      }
      expect(queued()).toBe(0);
    });

    it('drops a Stale row whose post has left the queue, and sends nothing if that was all', async () => {
      digestMode();
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      db.prepare("UPDATE posts SET left_queue_at = ? WHERE id = 'p1'").run(NOW.toISOString());

      expect(await sendDigests(at(EIGHT))).toBe(0);

      expect(mailer.sent).toHaveLength(0);
      expect(queued()).toBe(0);
    });

    it('drops a Stale row whose link is Fresh again, and keeps the rest of the digest', async () => {
      digestMode();
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      enqueue(db, 1, 'restored', 'restored:1', 'p1', { holdId: 1, at: '2026-11-03T15:00:00.000Z' }, NOW);
      db.prepare("INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'fresh', NULL, 1, '[]', ?)").run(KEY, new Date(NOW.getTime() + 60_000).toISOString());

      await sendDigests(at(EIGHT));

      expect(mailer.sent[0]!.subject).toBe('Lastcall digest: 1 Restored');
      expect(mailer.sent[0]!.text).not.toContain('Hold this post');
    });

    it('a held row for a hold since restored offers no Restore', async () => {
      digestMode();
      db.prepare(
        `INSERT INTO holds (id, user_id, post_id, org_id, channel_id, original_due_at, original_share_mode, tag_ids_before, reason, tagless, state, held_at, updated_at)
         VALUES (1, 1, 'p1', 'o1', 'c1', ?, 'customScheduled', '[]', 'sold out', 0, 'restored', ?, ?)`,
      ).run(NOW.toISOString(), NOW.toISOString(), NOW.toISOString());
      enqueue(db, 1, 'held', 'held:1', 'p1', { holdId: 1, matchKey: KEY }, NOW);

      await sendDigests(at(EIGHT));

      expect(mailer.sent[0]!.text).toContain('Held: “Last few tees left” · sold out');
      expect(mailer.sent[0]!.text).not.toContain('Restore this post');
    });

    it('P5-07 one digest a day: a second tick and a later change wait for tomorrow', async () => {
      digestMode();
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      await sendDigests(at(EIGHT));
      enqueue(db, 1, 'stale', 'stale:2', 'p1', { matchKey: KEY }, EIGHT);

      expect(await sendDigests(at(new Date(EIGHT.getTime() + 60_000)))).toBe(0);
      expect(mailer.sent).toHaveLength(1);

      expect(await sendDigests(at(new Date(EIGHT.getTime() + 86_400_000)))).toBe(1);
      expect(mailer.sent).toHaveLength(2);
    });

    it('P5-07 a quiet day sends nothing', async () => {
      digestMode();
      expect(await sendDigests(at(EIGHT))).toBe(0);
      expect(mailer.sent).toHaveLength(0);
    });

    it('P5-07 reconnect is still immediate, and never waits for the digest', async () => {
      digestMode();
      enqueue(db, 1, 'reconnect', 'reconnect:1', null, {}, NOW);
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);

      expect(await sendPending(at(new Date('2026-11-02T20:00:00.000Z')))).toBe(1);

      expect(mailer.sent.map((e) => e.subject)).toEqual(['Sign in again: Lastcall lost access to Buffer']);
      expect(queued()).toBe(1);
    });

    it('per-change users get no digest', async () => {
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      expect(await sendDigests(at(EIGHT))).toBe(0);
      expect(await sendPending(at(EIGHT))).toBe(1);
    });

    it('a failed send is retried on the next tick, and the rows stay queued', async () => {
      digestMode();
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      mailer.failNext();

      expect(await sendDigests(at(EIGHT))).toBe(0);
      expect(queued()).toBe(1);

      expect(await sendDigests(at(EIGHT))).toBe(1);
      expect(mailer.sent).toHaveLength(1);
    });

    it('a mailer outage uses up no attempts: the rows survive it and go out once it recovers', async () => {
      digestMode();
      enqueue(db, 1, 'cant_restore', 'cant:1', 'p1', { holdId: 1, why: 'no slot' }, NOW);
      for (let i = 0; i < 8; i++) {
        mailer.failNext();
        await sendDigests(at(EIGHT));
      }

      expect(row('cant:1')).toEqual({ sent_at: null, attempts: 0 });
      expect(await sendDigests(at(new Date(EIGHT.getTime() + 86_400_000)))).toBe(1);
    });

    it('one row that can not be built never blocks the rest of the digest', async () => {
      digestMode();
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      enqueue(db, 1, 'stale', 'stale:bad', 'p1', { matchKey: KEY }, NOW);
      db.prepare("UPDATE notifications SET refs = 'not json' WHERE dedupe_key = 'stale:bad'").run();

      expect(await sendDigests(at(EIGHT))).toBe(1);

      expect(mailer.sent[0]!.subject).toBe('Lastcall digest: 1 Stale');
      expect(row('stale:bad')).toEqual({ sent_at: null, attempts: 1 });
    });

    it('logs the digest in the activity log', async () => {
      digestMode();
      enqueue(db, 1, 'stale', 'stale:1', 'p1', { matchKey: KEY }, NOW);
      await sendDigests(at(EIGHT));
      expect(listActivity(db, 1, 5).map((r) => r.message)).toContain('Emailed you: Lastcall digest: 1 Stale');
    });
  });
});

describe('team alerts (ADR-0012)', () => {
  const HOOK = 'https://discord.com/api/webhooks/123456/secret-token';
  const SLACK = 'https://hooks.slack.com/services/T000/B000/slacksecret';
  const KEY32 = Buffer.alloc(32, 7);
  /** Webhooks connect a minute before the changes in these tests are queued. */
  const CONNECTED = new Date(NOW.getTime() - 60_000);
  let db: Database;
  let posted: { url: string; body: Record<string, unknown> }[];
  let failFor: (url: string) => number | undefined;
  const fakeFetch = (async (url: string, init: RequestInit) => {
    posted.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(null, { status: failFor(url) ?? 204 });
  }) as unknown as typeof fetch;
  const deps = () => ({ db, fetch: fakeFetch, tokenKey: KEY32, appBaseUrl: APP, now: () => NOW });
  const delivery = (key: string, kind: string) =>
    db
      .prepare('SELECT d.posted_at, d.attempts FROM alert_deliveries d JOIN notifications n ON n.id = d.notification_id WHERE n.dedupe_key = ? AND d.kind = ?')
      .get(key, kind);

  beforeEach(() => {
    db = openDb(':memory:');
    posted = [];
    failFor = () => undefined;
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (1, 'a', 'a@example.com', ?)`).run(NOW.toISOString());
    db.prepare(
      `INSERT INTO channels (user_id, id, org_id, name, service, timezone, fetched_at)
       VALUES (1, 'c1', 'o1', 'fake.bsky.social', 'bluesky', 'America/New_York', ?)`,
    ).run(NOW.toISOString());
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (1, 'p1', 'o1', 'c1', 'scheduled', '2026-11-02T03:30:00.000Z', 'Last few tees left', 'h', ?)`,
    ).run(NOW.toISOString());
  });
  afterEach(() => db.close());

  it('posts nothing for a user without a webhook', async () => {
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
    expect(await sendChat(deps())).toBe(0);
    expect(posted).toEqual([]);
  });

  it("posts the change with the email's words to the user's webhook at once, digest or not, then marks it and logs it", async () => {
    setWebhook(db, 1, 'discord', seal(HOOK, KEY32), CONNECTED);
    setDigestTimeZone(db, 1, 'Europe/London');
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY, reason: 'sold out' }, NOW);

    expect(await sendChat(deps())).toBe(1);

    expect(posted).toHaveLength(1);
    expect(posted[0]!.url).toBe(HOOK);
    const content = posted[0]!.body.content as string;
    expect(content).toContain('**Stale: “Last few tees left” · sold out**');
    expect(content).toContain('Last few tees left');
    expect(content).toContain('Sun 1 Nov, 22:30');
    // The email's first line is the news; its first action is a real link
    expect(content.split('\n')[1]).toMatch(/^The link in this post is Stale: sold out\./);
    expect(content).toContain(`[Hold this post](<${APP}/confirm?action=hold&post=p1>)`);
    expect(delivery('stale:p1:1', 'discord')).toMatchObject({ posted_at: NOW.toISOString() });
    const logged = listActivity(db, 1, 10).map((a) => a.message).join(' ');
    expect(logged).toContain('Posted to Discord: Stale: “Last few tees left”');
    expect(logged).not.toContain('secret-token');
    // Once only
    expect(await sendChat(deps())).toBe(0);
  });

  it('with Discord and Slack both connected, each change goes to both', async () => {
    setWebhook(db, 1, 'discord', seal(HOOK, KEY32), CONNECTED);
    setWebhook(db, 1, 'slack', seal(SLACK, KEY32), CONNECTED);
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY, reason: 'sold out' }, NOW);
    expect(await sendChat(deps())).toBe(2);
    expect(posted.map((p) => p.url).sort()).toEqual([HOOK, SLACK].sort());
    expect(posted.find((p) => p.url === SLACK)!.body.text).toContain('*Stale: “Last few tees left” · sold out*');
  });

  it('one service failing never holds the other back: Slack posts, Discord retries on its own', async () => {
    setWebhook(db, 1, 'discord', seal(HOOK, KEY32), CONNECTED);
    setWebhook(db, 1, 'slack', seal(SLACK, KEY32), CONNECTED);
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    failFor = (url) => (url === HOOK ? 500 : undefined);
    expect(await sendChat(deps())).toBe(1);
    expect(delivery('stale:p1:1', 'slack')).toMatchObject({ posted_at: NOW.toISOString() });
    expect(delivery('stale:p1:1', 'discord')).toMatchObject({ posted_at: null, attempts: 1 });
    failFor = () => undefined;
    expect(await sendChat(deps())).toBe(1);
    expect(posted.filter((p) => p.url === SLACK)).toHaveLength(1);
    log.mockRestore();
  });

  it('a new webhook starts with the next change: nothing already queued is replayed', async () => {
    enqueue(db, 1, 'stale', 'stale:p1:old', 'p1', { matchKey: KEY }, CONNECTED);
    setWebhook(db, 1, 'discord', seal(HOOK, KEY32), NOW);
    expect(await sendChat(deps())).toBe(0);
  });

  it('a webhook removed while a batch is posting gets nothing more', async () => {
    setWebhook(db, 1, 'discord', seal(HOOK, KEY32), CONNECTED);
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
    enqueue(db, 1, 'stale', 'stale:p1:2', 'p1', { matchKey: KEY }, NOW);
    const removeAfterFirst = (async (url: string, init: RequestInit) => {
      posted.push({ url, body: JSON.parse(String(init.body)) });
      setWebhook(db, 1, 'discord', null, NOW);
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;
    expect(await sendChat({ ...deps(), fetch: removeAfterFirst })).toBe(1);
    expect(posted).toHaveLength(1);
  });

  it("posts at most 5 of one user's changes per service per run, so one busy or broken webhook can't hold up everyone else", async () => {
    setWebhook(db, 1, 'discord', seal(HOOK, KEY32), CONNECTED);
    db.prepare(`INSERT INTO users (id, buffer_account_id, email, created_at) VALUES (2, 'b', 'b@example.com', ?)`).run(NOW.toISOString());
    setWebhook(db, 2, 'discord', seal('https://discord.com/api/webhooks/2/other', KEY32), CONNECTED);
    for (let i = 0; i < 8; i++) enqueue(db, 1, 'reconnect', `r:1:${i}`, null, {}, NOW);
    enqueue(db, 2, 'reconnect', 'r:2:0', null, {}, NOW);
    expect(await sendChat(deps())).toBe(6);
    expect(posted.filter((p) => p.url.endsWith('/other'))).toHaveLength(1);
  });

  it('a failed post is retried, up to 5 tries, and never logs the address', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    setWebhook(db, 1, 'discord', seal(HOOK, KEY32), CONNECTED);
    enqueue(db, 1, 'stale', 'stale:p1:1', 'p1', { matchKey: KEY }, NOW);
    failFor = () => 429;
    for (let i = 0; i < 7; i++) await sendChat(deps());
    expect(posted).toHaveLength(5);
    expect(delivery('stale:p1:1', 'discord')).toMatchObject({ posted_at: null, attempts: 5 });
    expect(log.mock.calls.flat().join(' ')).toContain('Discord HTTP 429');
    expect(log.mock.calls.flat().join(' ')).not.toContain('secret-token');
    log.mockRestore();
  });

  it('a webhook saved before both services could connect moves to its service at startup, and gets only later changes', async () => {
    db.prepare('UPDATE users SET webhook_sealed = ? WHERE id = 1').run(seal(SLACK, KEY32));
    enqueue(db, 1, 'stale', 'stale:p1:before', 'p1', { matchKey: KEY }, CONNECTED);
    const kindOf = (sealed: string) => (open(sealed, KEY32).includes('hooks.slack.com') ? ('slack' as const) : ('discord' as const));
    expect(adoptLegacyWebhooks(db, kindOf, CONNECTED)).toBe(1);
    expect(db.prepare('SELECT webhook_sealed FROM users WHERE id = 1').get()).toEqual({ webhook_sealed: null });
    expect(listWebhooks(db, 1).map((w) => w.kind)).toEqual(['slack']);
    enqueue(db, 1, 'stale', 'stale:p1:after', 'p1', { matchKey: KEY }, NOW);
    expect(await sendChat(deps())).toBe(1);
    expect(posted[0]!.url).toBe(SLACK);
  });
});
