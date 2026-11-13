import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { attachGrant, exportUserData, getGrantForUser, getUser, insertPendingGrant } from './accounts';

const key = Buffer.alloc(32, 7);
const now = new Date('2026-10-29T12:00:00Z');
const pair = { access_token: 'AT-plain', refresh_token: 'RT-plain', expires_in: 3600 };

describe('openDb', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lastcall-db-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('opens the same file twice without error and records each migration once', () => {
    const path = join(dir, 'nested', 'lastcall.sqlite');
    openDb(path).close();
    const db = openDb(path);
    const rows = db.prepare('SELECT name FROM schema_migrations').all();
    db.close();
    expect(rows).toEqual([{ name: '001-init.sql' }, { name: '002-tracer.sql' }, { name: '003-evidence-notice.sql' }, { name: '004-verdicts-v1.sql' }, { name: '005-link-resolution.sql' }, { name: '006-channel-schedule.sql' }, { name: '007-wal-kinds.sql' }, { name: '008-rules-ignore.sql' }, { name: '009-notifications-outbox.sql' }, { name: '010-refresh-count.sql' }, { name: '011-demo-jobs.sql' }, { name: '012-retired-user-ids.sql' }, { name: '013-demo-toggles.sql' }, { name: '014-digest.sql' }, { name: '015-post-assets.sql' }, { name: '016-lastcall-shop.sql' }, { name: '017-link-cards.sql' }, { name: '018-chat-webhook.sql' }, { name: '019-team-webhooks.sql' }, { name: '020-email-off-welcome.sql' }, { name: '021-time-zone.sql' }]);
  });
});

describe('grant store', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
  });
  afterEach(() => db.close());

  it('stores a pending grant sealed, version 1, expiring 60 s early, with no user', () => {
    const id = insertPendingGrant(db, pair, key, now);

    const row = db.prepare('SELECT * FROM grants WHERE id = ?').get(id) as Record<string, unknown>;
    for (const value of Object.values(row)) {
      expect(String(value)).not.toContain('AT-plain');
      expect(String(value)).not.toContain('RT-plain');
    }
    expect(row.version).toBe(1);
    expect(row.status).toBe('active');
    expect(row.expires_at).toBe('2026-10-29T12:59:00.000Z');
    expect(row.user_id).toBeNull();
  });

  it('keeps one user and only the newest grant when the same account signs in twice', () => {
    const first = insertPendingGrant(db, pair, key, now);
    const userA = attachGrant(db, first, { id: 'acct_1', email: 'old@example.com' }, now);
    const second = insertPendingGrant(db, pair, key, now);
    const userB = attachGrant(db, second, { id: 'acct_1', email: 'new@example.com' }, now);

    expect(userB).toBe(userA);
    expect(db.prepare('SELECT count(*) AS n FROM users').get()).toEqual({ n: 1 });
    expect(db.prepare('SELECT id FROM grants').all()).toEqual([{ id: second }]);
    expect(getUser(db, userA)).toEqual({ id: userA, email: 'new@example.com', sessionEpoch: 0, bufferAccountId: 'acct_1' });
    expect(getGrantForUser(db, userA)).toEqual({
      id: second,
      version: 1,
      expiresAt: new Date('2026-10-29T12:59:00.000Z'),
      status: 'active',
    });
  });

  it('keeps separate grants for separate users', () => {
    const a = attachGrant(db, insertPendingGrant(db, pair, key, now), { id: 'acct_a', email: 'a@example.com' }, now);
    const b = attachGrant(db, insertPendingGrant(db, pair, key, now), { id: 'acct_b', email: 'b@example.com' }, now);

    const grantA = getGrantForUser(db, a)!;
    const grantB = getGrantForUser(db, b)!;
    expect(grantA.id).not.toBe(grantB.id);
    const owner = db.prepare('SELECT user_id FROM grants WHERE id = ?');
    expect(owner.get(grantA.id)).toEqual({ user_id: a });
    expect(owner.get(grantB.id)).toEqual({ user_id: b });
  });

  it('refuses an unknown grant ID and keeps the user signed in', () => {
    const grant = insertPendingGrant(db, pair, key, now);
    const user = attachGrant(db, grant, { id: 'acct_1', email: 'old@example.com' }, now);

    expect(() => attachGrant(db, 999, { id: 'acct_1', email: 'new@example.com' }, now)).toThrow();

    expect(getGrantForUser(db, user)?.id).toBe(grant);
    expect(getUser(db, user)?.email).toBe('old@example.com');
  });

  it("refuses to move a grant that already belongs to another user", () => {
    const grantA = insertPendingGrant(db, pair, key, now);
    const userA = attachGrant(db, grantA, { id: 'acct_a', email: 'a@example.com' }, now);

    expect(() => attachGrant(db, grantA, { id: 'acct_b', email: 'b@example.com' }, now)).toThrow();

    expect(db.prepare('SELECT user_id FROM grants WHERE id = ?').get(grantA)).toEqual({ user_id: userA });
    expect(db.prepare('SELECT count(*) AS n FROM users').get()).toEqual({ n: 1 });
  });

  it('returns undefined for unknown users', () => {
    expect(getGrantForUser(db, 999)).toBeUndefined();
    expect(getUser(db, 999)).toBeUndefined();
  });
});

describe('exportUserData', () => {
  let db: Database;
  beforeEach(() => {
    db = openDb(':memory:');
  });
  afterEach(() => db.close());

  /** One user's rows in every table the export reads, the secrets included, so the test can prove they stay out. */
  function seed(userId: number, tag: string): void {
    const at = now.toISOString();
    const grant = insertPendingGrant(db, pair, key, now);
    attachGrant(db, grant, { id: `acct_${tag}`, email: `${tag}@example.com` }, now);
    db.prepare(`UPDATE users SET time_zone = 'Asia/Kathmandu' WHERE id = ?`).run(userId);
    db.prepare(`INSERT INTO organizations (user_id, id, name) VALUES (?, ?, ?)`).run(userId, `org_${tag}`, `Org ${tag}`);
    db.prepare(`INSERT INTO channels (user_id, id, org_id, name, service, fetched_at) VALUES (?, ?, ?, ?, 'bluesky', ?)`).run(userId, `chan_${tag}`, `org_${tag}`, `${tag}.bsky.social`, at);
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at) VALUES (?, ?, ?, ?, 'scheduled', ?, ?, 'hash', ?)`,
    ).run(userId, `post_${tag}`, `org_${tag}`, `chan_${tag}`, at, `Post by ${tag}`, at);
    db.prepare(`INSERT OR IGNORE INTO links (match_key, display_url, checker_id, next_check_at) VALUES (?, ?, 'http', ?)`).run(`${tag}.example/p`, `https://${tag}.example/p?utm=x`, at);
    db.prepare(`INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (?, ?, ?, 'text')`).run(userId, `post_${tag}`, `${tag}.example/p`);
    db.prepare(`INSERT INTO verdicts (match_key, verdict, reason, tier_used, decided_at) VALUES (?, 'stale', 'sold out', 1, ?)`).run(`${tag}.example/p`, at);
    db.prepare(`INSERT INTO post_assets (user_id, post_id, url, problem, checked_at) VALUES (?, ?, ?, NULL, ?)`).run(userId, `post_${tag}`, `https://cdn.example/${tag}.png`, at);
    db.prepare(`INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, reason, state, held_at, updated_at) VALUES (?, ?, ?, ?, ?, 'sold out', 'held', ?, ?)`).run(
      userId, `post_${tag}`, `org_${tag}`, `chan_${tag}`, at, at, at,
    );
    db.prepare(`INSERT INTO activity_log (user_id, at, kind, message) VALUES (?, ?, 'held', ?)`).run(userId, at, `Held a post for ${tag}`);
    db.prepare(`INSERT INTO rules (user_id, reason, action) VALUES (?, 'sold out', 'hold')`).run(userId);
    db.prepare(`INSERT INTO team_webhooks (user_id, kind, sealed, connected_at) VALUES (?, 'slack', ?, ?)`).run(userId, `SEALED-WEBHOOK-${tag}`, at);
    db.prepare(`INSERT INTO buffer_requests (user_id, purpose, status, at) VALUES (?, 'sync', 200, ?)`).run(userId, at);
    db.prepare(`INSERT INTO buffer_writes (user_id, post_id, kind, request_body, sent_at, result) VALUES (?, ?, 'hold', '{"text":"sha256:ab"}', ?, 'PostActionSuccess')`).run(userId, `post_${tag}`, at);
    db.prepare(`INSERT INTO notifications (user_id, event, dedupe_key, created_at, post_id) VALUES (?, 'held', ?, ?, ?)`).run(userId, `held:${tag}`, at, `post_${tag}`);
    db.prepare(`INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)`).run(userId, `sample_${tag}`, at);
    db.prepare(`INSERT INTO held_tags (user_id, org_id, name, tag_id) VALUES (?, ?, 'held: sold out', ?)`).run(userId, `org_${tag}`, `tag_${tag}`);
  }

  it('gives the user everything Lastcall keeps about them, and nothing about anyone else', () => {
    seed(1, 'me');
    seed(2, 'other');

    const data = exportUserData(db, 1, now)!;

    expect(data.exportedAt).toBe(now.toISOString());
    expect(data.account).toMatchObject({ email: 'me@example.com', bufferAccountId: 'acct_me', timeZone: 'Asia/Kathmandu', emailOff: false });
    expect(data.organizations).toEqual([{ id: 'org_me', name: 'Org me' }]);
    expect(data.channels).toMatchObject([{ id: 'chan_me', name: 'me.bsky.social', service: 'bluesky' }]);
    expect(data.posts).toMatchObject([
      {
        id: 'post_me',
        textExcerpt: 'Post by me',
        links: [{ url: 'me.example/p', ignored: false, verdict: 'stale', reason: 'sold out' }],
        media: [{ url: 'https://cdn.example/me.png', problem: null }],
      },
    ]);
    expect(data.holds).toMatchObject([{ postId: 'post_me', reason: 'sold out', state: 'held' }]);
    expect(data.activity).toMatchObject([{ kind: 'held', message: 'Held a post for me' }]);
    expect(data.rules).toEqual([{ reason: 'sold out', scope: 'every site', action: 'hold' }]);
    expect(data.teamAlerts).toEqual([{ service: 'slack', connectedAt: now.toISOString() }]);
    expect(data.bufferRequests).toEqual([{ at: now.toISOString(), purpose: 'sync', status: 200 }]);
    expect(data.bufferWrites).toEqual([{ kind: 'hold', postId: 'post_me', sentAt: now.toISOString(), result: 'PostActionSuccess', reconciledAt: null }]);
    expect(data.notifications).toEqual([{ event: 'held', postId: 'post_me', createdAt: now.toISOString(), sentAt: null }]);
    expect(data.samplePosts).toEqual([{ postId: 'sample_me', createdAt: now.toISOString() }]);
    expect(data.heldTags).toEqual([{ orgId: 'org_me', name: 'held: sold out' }]);
    expect(JSON.stringify(data)).not.toContain('other');
  });

  it('never includes a token, a sealed webhook or the session counter', () => {
    seed(1, 'me');

    const json = JSON.stringify(exportUserData(db, 1, now));

    const sealed = db.prepare('SELECT access_enc, refresh_enc FROM grants').get() as { access_enc: string; refresh_enc: string };
    for (const secret of ['AT-plain', 'RT-plain', sealed.access_enc, sealed.refresh_enc, 'SEALED-WEBHOOK', 'session_epoch', 'sessionEpoch']) expect(json).not.toContain(secret);
  });

  it('a link shared with an earlier poster shows the shared key, never their URL and its tracking parameters', () => {
    seed(1, 'first');
    seed(2, 'me');
    const at = now.toISOString();
    // links is shared: display_url keeps the first poster's URL. Both users schedule the same page.
    db.prepare(`INSERT INTO links (match_key, display_url, checker_id, next_check_at) VALUES ('shop.example/p', 'https://shop.example/p?utm_campaign=secret-launch&mc_eid=8f3a', 'http', ?)`).run(at);
    db.prepare(`INSERT INTO post_links (user_id, post_id, match_key, source) VALUES (1, 'post_first', 'shop.example/p', 'text'), (2, 'post_me', 'shop.example/p', 'text')`).run();

    const json = JSON.stringify(exportUserData(db, 2, now));

    expect(json).toContain('"url":"shop.example/p"');
    expect(json).not.toContain('secret-launch');
    expect(json).not.toContain('8f3a');
  });

  it('returns undefined for an unknown user', () => {
    expect(exportUserData(db, 999, now)).toBeUndefined();
  });
});
