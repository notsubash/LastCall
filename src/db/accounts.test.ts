import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from './db';
import { attachGrant, getGrantForUser, getUser, insertPendingGrant } from './accounts';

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
    expect(rows).toEqual([{ name: '001-init.sql' }, { name: '002-tracer.sql' }, { name: '003-evidence-notice.sql' }, { name: '004-verdicts-v1.sql' }, { name: '005-link-resolution.sql' }, { name: '006-channel-schedule.sql' }, { name: '007-wal-kinds.sql' }, { name: '008-rules-ignore.sql' }, { name: '009-notifications-outbox.sql' }, { name: '010-refresh-count.sql' }, { name: '011-demo-jobs.sql' }, { name: '012-retired-user-ids.sql' }, { name: '013-demo-toggles.sql' }, { name: '014-digest.sql' }, { name: '015-post-assets.sql' }, { name: '016-lastcall-shop.sql' }, { name: '017-link-cards.sql' }, { name: '018-chat-webhook.sql' }, { name: '019-team-webhooks.sql' }, { name: '020-email-off-welcome.sql' }, { name: '021-time-zone.sql' }, { name: '022-usage.sql' }]);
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
