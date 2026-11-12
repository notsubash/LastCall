import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { openDb } from '../db/db';
import { attachGrant, insertPendingGrant } from '../db/accounts';
import { listActivity } from '../db/activity';
import { createMockTokenServer, MOCK_ACCESS_PREFIX, MOCK_REFRESH_PREFIX } from '../../test/support/mockTokenServer';
import { open, seal } from './seal';
import { createTokenOwner, SignInAgainError, type TokenOwnerDeps } from './tokenOwner';
import { sendPending } from '../notify/outbox';
import { createMemoryMailer } from '../../test/support/memoryMailer';

const tokenKey = Buffer.alloc(32, 5);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const issuedAt = new Date('2026-10-30T12:00:00Z');
/** insertPendingGrant stores expires_in − 60 s. */
const firstExpiry = new Date(issuedAt.getTime() + 3600_000 - 60_000);
const minutes = (n: number) => n * 60_000;

/** Lets parked promises and polling loops run. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

const captured: string[] = [];
beforeAll(() => {
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      captured.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a) ?? String(a))).join(' '));
    });
  }
});
afterAll(() => vi.restoreAllMocks());

type Row = { version: number; status: string; expires_at: string; access_enc: string; refresh_enc: string };

describe('token owner', () => {
  let db: Database;
  let server: ReturnType<typeof createMockTokenServer>;
  let seeded: { access_token: string; refresh_token: string };
  let grantId: number;
  let userId: number;
  let now: Date;

  const deps = (ownerId = 'owner-a'): TokenOwnerDeps => ({
    db,
    fetch: server.fetch,
    now: () => now,
    tokenKey,
    config,
    sleep: () => new Promise((resolve) => setImmediate(resolve)),
    ownerId,
  });
  const grant = () => db.prepare('SELECT * FROM grants WHERE id = ?').get(grantId) as Row;
  const notifications = () => db.prepare('SELECT user_id, event, dedupe_key FROM notifications').all();

  beforeEach(() => {
    db = openDb(':memory:');
    server = createMockTokenServer();
    seeded = server.seedGrant();
    now = issuedAt;
    grantId = insertPendingGrant(db, { ...seeded, expires_in: 3600 }, tokenKey, now);
    userId = attachGrant(db, grantId, { id: 'acct_1', email: 'user@example.com' }, now);
  });
  afterEach(() => db.close());

  it('P3-09 50 concurrent callers at expiry share exactly 1 refresh and all get the new token', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    const release = server.hold();

    const pending = Array.from({ length: 50 }, () => owner.getAccessToken(grantId));
    await tick();
    release();
    const results = await Promise.all(pending);

    expect(server.refreshCalls).toBe(1);
    const token = results[0]!.token;
    expect(token).not.toBe(seeded.access_token);
    expect(results.every((r) => r.token === token && r.version === 2)).toBe(true);
    expect(server.isAccessTokenValid(token)).toBe(true);
    expect(grant().version).toBe(2);
    expect(open(grant().access_enc, tokenKey)).toBe(token);
  });

  it('two owners on the same DB still refresh once, through the lease', async () => {
    const a = createTokenOwner(deps('owner-a'));
    const b = createTokenOwner(deps('owner-b'));
    now = new Date(firstExpiry.getTime() - minutes(4));
    const release = server.hold();

    const pa = a.getAccessToken(grantId);
    const pb = b.getAccessToken(grantId);
    await tick();
    release();
    const [ra, rb] = await Promise.all([pa, pb]);

    expect(server.refreshCalls).toBe(1);
    expect(rb).toEqual(ra);
    expect(ra.version).toBe(2);
    expect(server.isAccessTokenValid(ra.token)).toBe(true);
  });

  it('an expired lease left by a dead owner → uncertain and the current token, never a resend', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    db.prepare("UPDATE grants SET lease_owner = 'dead', lease_until = ? WHERE id = ?").run(
      new Date(now.getTime() - 1000).toISOString(),
      grantId,
    );

    expect(await owner.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
    expect(server.refreshCalls).toBe(0);
    const row = db.prepare('SELECT status, lease_owner, lease_until FROM grants WHERE id = ?').get(grantId);
    expect(row).toEqual({ status: 'uncertain', lease_owner: null, lease_until: null });
    expect(listActivity(db, userId, 10).filter((r) => r.kind === 'grant_status')).toHaveLength(1);
  });

  it('clears an abandoned lease only together with marking the grant uncertain', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    db.prepare("UPDATE grants SET lease_owner = 'dead', lease_until = ? WHERE id = ?").run(
      new Date(now.getTime() - 1000).toISOString(),
      grantId,
    );
    db.exec("CREATE TEMP TRIGGER no_status BEFORE UPDATE OF status ON grants BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END");

    await expect(owner.getAccessToken(grantId)).rejects.toThrow('disk I/O error');

    expect(db.prepare('SELECT status, lease_owner FROM grants WHERE id = ?').get(grantId)).toEqual({ status: 'active', lease_owner: 'dead' });
    expect(server.refreshCalls).toBe(0);
  });

  describe('a refresh that succeeded but could not be stored', () => {
    const failCommit = () =>
      db.exec("CREATE TEMP TRIGGER no_commit BEFORE UPDATE OF access_enc ON grants BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END");

    it('P3-09 marks the grant uncertain, so the next caller never resends the spent refresh token', async () => {
      const owner = createTokenOwner(deps());
      now = new Date(firstExpiry.getTime() - minutes(4));
      failCommit();

      await expect(owner.getAccessToken(grantId)).rejects.toThrow('disk I/O error');
      db.exec('DROP TRIGGER no_commit');

      expect(grant()).toMatchObject({ status: 'uncertain', version: 1 });
      expect(await owner.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
      expect(server.refreshCalls).toBe(1);
    });

    it('keeps the lease when even the status cannot be written, so it is found abandoned later', async () => {
      const owner = createTokenOwner(deps());
      now = new Date(firstExpiry.getTime() - minutes(4));
      failCommit();
      db.exec("CREATE TEMP TRIGGER no_status BEFORE UPDATE OF status ON grants BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END");

      await expect(owner.getAccessToken(grantId)).rejects.toThrow('disk I/O error');
      db.exec('DROP TRIGGER no_commit');
      db.exec('DROP TRIGGER no_status');

      expect(grant()).toMatchObject({ status: 'active', version: 1 });
      now = new Date(now.getTime() + 31_000);
      expect(await owner.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
      expect(grant().status).toBe('uncertain');
      expect(server.refreshCalls).toBe(1);
    });
  });

  it('P3-09 a token-endpoint timeout → uncertain, and 10 later callers make no second token call', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    server.failNext('timeout');

    expect(await owner.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
    const results = await Promise.all(Array.from({ length: 10 }, () => owner.getAccessToken(grantId)));

    expect(results.every((r) => r.token === seeded.access_token)).toBe(true);
    expect(grant().status).toBe('uncertain');
    expect(server.refreshCalls).toBe(1);
  });

  it('P3-09 after a crash before commit, a new token owner (a restart) never calls the token endpoint', async () => {
    now = new Date(firstExpiry.getTime() - minutes(4));
    db.exec("CREATE TEMP TRIGGER no_commit BEFORE UPDATE OF access_enc ON grants BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END");
    db.exec("CREATE TEMP TRIGGER no_status BEFORE UPDATE OF status ON grants BEGIN SELECT RAISE(ABORT, 'disk I/O error'); END");
    await expect(createTokenOwner(deps('before-crash')).getAccessToken(grantId)).rejects.toThrow('disk I/O error');
    db.exec('DROP TRIGGER no_commit');
    db.exec('DROP TRIGGER no_status');

    now = new Date(now.getTime() + minutes(1));
    const restarted = createTokenOwner(deps('after-restart'));

    expect(await restarted.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
    expect(grant().status).toBe('uncertain');
    expect(server.refreshCalls).toBe(1);
  });

  it('P3-09 invalid_grant → exactly one reconnect email listing held posts, holds untouched, no more token calls', async () => {
    db.prepare(
      `INSERT INTO posts (user_id, id, org_id, channel_id, status, due_at, text_excerpt, text_hash, updated_at)
       VALUES (?, 'p1', 'o1', 'c1', 'draft', '2026-11-20T12:00:00.000Z', 'Held tee post', 'h', ?)`,
    ).run(userId, now.toISOString());
    for (let i = 0; i < 2; i++) {
      db.prepare(
        `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, reason, state, held_at, updated_at)
         VALUES (?, 'p1', 'o1', 'c1', '2026-11-20T12:00:00.000Z', 'sold out', 'held', ?, ?)`,
      ).run(userId, now.toISOString(), now.toISOString());
    }
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    server.failNext('invalid_grant');
    await expect(owner.getAccessToken(grantId)).rejects.toBeInstanceOf(SignInAgainError);
    const mailer = createMemoryMailer();

    await sendPending({ db, mailer, appBaseUrl: 'https://lastcall.example', now: () => now });
    await sendPending({ db, mailer, appBaseUrl: 'https://lastcall.example', now: () => now });

    expect(mailer.sent.map((e) => [e.to, e.subject])).toEqual([['user@example.com', 'Sign in again: Lastcall lost access to Buffer']]);
    expect(mailer.sent[0]!.text).toContain('Held tee post');
    expect(db.prepare("SELECT count(*) AS n FROM holds WHERE state = 'held'").get()).toEqual({ n: 2 });
    const calls = server.calls;
    for (let i = 0; i < 3; i++) await expect(owner.getAccessToken(grantId)).rejects.toBeInstanceOf(SignInAgainError);
    expect(server.calls).toBe(calls);
  });

  it('P3-09 the 31st refresh in a UTC day warns once; the count resets the next day', async () => {
    const owner = createTokenOwner(deps());
    const alerts = () => captured.filter((line) => line.startsWith('Refresh alert')).length;
    const before = alerts();
    now = new Date('2026-10-30T00:30:00Z');
    const refreshNow = async () => {
      db.prepare('UPDATE grants SET expires_at = ? WHERE id = ?').run(new Date(now.getTime() + minutes(4)).toISOString(), grantId);
      await owner.getAccessToken(grantId);
      now = new Date(now.getTime() + minutes(1));
    };

    for (let i = 0; i < 30; i++) await refreshNow();
    expect(db.prepare('SELECT refreshes_today, refreshes_day FROM grants WHERE id = ?').get(grantId)).toEqual({
      refreshes_today: 30,
      refreshes_day: '2026-10-30',
    });
    expect(alerts()).toBe(before);

    await refreshNow();
    await refreshNow();
    expect(alerts()).toBe(before + 1);
    expect(captured.find((line) => line.startsWith('Refresh alert'))).toBe(`Refresh alert: grant ${grantId} refreshed 31 times today`);

    now = new Date('2026-10-31T00:05:00Z');
    await refreshNow();
    expect(db.prepare('SELECT refreshes_today, refreshes_day FROM grants WHERE id = ?').get(grantId)).toEqual({
      refreshes_today: 1,
      refreshes_day: '2026-10-31',
    });
  });

  it('does not refresh at expiry − 6 min and does at expiry − 4 min', async () => {
    const owner = createTokenOwner(deps());

    now = new Date(firstExpiry.getTime() - minutes(6));
    expect(await owner.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
    expect(server.refreshCalls).toBe(0);

    now = new Date(firstExpiry.getTime() - minutes(4));
    const refreshed = await owner.getAccessToken(grantId);
    expect(server.refreshCalls).toBe(1);
    expect(refreshed.version).toBe(2);
    expect(grant().expires_at).toBe(new Date(now.getTime() + 3600_000 - 60_000).toISOString());
  });

  it('reportUnauthorized with a stale version returns the stored token without refreshing', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    const v2 = await owner.getAccessToken(grantId);

    expect(await owner.reportUnauthorized(grantId, 1)).toEqual(v2);
    expect(server.refreshCalls).toBe(1);
  });

  it('reportUnauthorized with the current version refreshes even far from expiry', async () => {
    const owner = createTokenOwner(deps());

    const fresh = await owner.reportUnauthorized(grantId, 1);

    expect(server.refreshCalls).toBe(1);
    expect(fresh.version).toBe(2);
    expect(server.isAccessTokenValid(fresh.token)).toBe(true);
  });

  it('P3-09 invalid_grant → needs_reconnect, one notification, a grant_status row, then no further token calls', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    server.failNext('invalid_grant');

    await expect(owner.getAccessToken(grantId)).rejects.toBeInstanceOf(SignInAgainError);

    expect(grant().status).toBe('needs_reconnect');
    expect(notifications()).toEqual([{ user_id: userId, event: 'reconnect', dedupe_key: `reconnect:${grantId}` }]);
    expect(listActivity(db, userId, 10).filter((r) => r.kind === 'grant_status')).toHaveLength(1);

    const callsBefore = server.calls;
    await expect(owner.getAccessToken(grantId)).rejects.toBeInstanceOf(SignInAgainError);
    expect(server.calls).toBe(callsBefore);

    owner.markNeedsReconnect(grantId, 'again');
    expect(notifications()).toHaveLength(1);
  });

  it('a lost response → uncertain, the old token until expiry, then needs_reconnect, never resending', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    server.failNext('network');

    expect(await owner.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
    expect(grant().status).toBe('uncertain');
    expect(server.refreshCalls).toBe(1);

    now = new Date(firstExpiry.getTime() - minutes(1));
    expect(await owner.getAccessToken(grantId)).toEqual({ token: seeded.access_token, version: 1 });
    expect(server.refreshCalls).toBe(1);

    now = firstExpiry;
    await expect(owner.getAccessToken(grantId)).rejects.toBeInstanceOf(SignInAgainError);
    expect(grant().status).toBe('needs_reconnect');
    expect(server.refreshCalls).toBe(1);
    expect(notifications()).toHaveLength(1);
  });

  it('P3-09 a stale writer discards its pair and returns the one written behind its back', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));
    const release = server.hold();

    const pending = owner.getAccessToken(grantId);
    await tick();
    db.prepare('UPDATE grants SET access_enc = ?, refresh_enc = ?, version = version + 1 WHERE id = ?').run(
      seal('behind-access', tokenKey),
      seal('behind-refresh', tokenKey),
      grantId,
    );
    release();

    expect(await pending).toEqual({ token: 'behind-access', version: 2 });
    expect(server.refreshCalls).toBe(1);
    const row = grant();
    expect(row.version).toBe(2);
    expect(open(row.access_enc, tokenKey)).toBe('behind-access');
    expect(open(row.refresh_enc, tokenKey)).toBe('behind-refresh');
  });

  it('logs a token_refreshed activity row with the grant ID', async () => {
    const owner = createTokenOwner(deps());
    now = new Date(firstExpiry.getTime() - minutes(4));

    await owner.getAccessToken(grantId);

    const rows = listActivity(db, userId, 10).filter((r) => r.kind === 'token_refreshed');
    expect(rows).toHaveLength(1);
    expect(rows[0]!.refs).toMatchObject({ grantId });
  });

  it('after 3 refreshes no row in any table holds a plaintext token', async () => {
    const owner = createTokenOwner(deps());
    for (let i = 0; i < 3; i++) {
      now = new Date(new Date(grant().expires_at).getTime() - minutes(4));
      await owner.getAccessToken(grantId);
    }
    expect(server.refreshCalls).toBe(3);
    expect(grant().version).toBe(4);

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[];
    for (const { name } of tables) {
      const dump = JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all());
      expect(dump).not.toContain(MOCK_ACCESS_PREFIX);
      expect(dump).not.toContain(MOCK_REFRESH_PREFIX);
    }
  });
});

describe('console output for this file', () => {
  it('never contains a token, an authorization header or a token field name', () => {
    for (const line of captured) {
      expect(line).not.toContain(MOCK_ACCESS_PREFIX);
      expect(line).not.toContain(MOCK_REFRESH_PREFIX);
      expect(line.toLowerCase()).not.toContain('authorization');
      expect(line).not.toContain('access_token');
      expect(line).not.toContain('refresh_token');
    }
  });
});
