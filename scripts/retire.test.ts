import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../src/config';
import { hold } from '../src/actions/holdEngine';
import { createSample, type SampleDeps } from '../src/actions/samples';
import { createTokenOwner } from '../src/auth/tokenOwner';
import { matchKey } from '../src/core/url/links';
import { attachGrant, insertPendingGrant } from '../src/db/accounts';
import { openDb } from '../src/db/db';
import { logWrite } from '../src/db/holds';
import { saveOrganizations } from '../src/db/queue';
import { syncUser } from '../src/sync/sync';
import { createMockBuffer, type MockChannel, type MockPost } from '../test/support/mockBuffer';
import { createMockTokenServer } from '../test/support/mockTokenServer';
import { retire } from './retire';

const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test', tokenKey: Buffer.alloc(32, 7), shopHost: 'shop.example.com' } as Config;
const ORG = 'org_fake_0001';
const SHOP_URL = 'https://shop.example.com/products/lastcall-tee';
const DUE = '2027-01-10T15:00:00.000Z';
const channel: MockChannel = { id: 'chan_fake_0001', orgId: ORG, name: 'fake.bsky.social', service: 'bluesky', timezone: 'UTC', isDisconnected: false };

const count = (db: Database, table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('retire: every user’s Buffer account cleaned up, then their data deleted', () => {
  let db: Database;
  let server: ReturnType<typeof createMockTokenServer>;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: SampleDeps;
  let userId: number;
  let lines: string[];
  const clock = new Date('2026-12-24T12:00:00.000Z');
  const mockPost = (id: string) => buffer.state.posts.find((p) => p.id === id);
  const isSample = (p: MockPost) => p.text?.startsWith('Lastcall test post') === true;
  const run = (opts: { dryRun?: boolean; force?: boolean } = {}) =>
    retire(deps, { dryRun: opts.dryRun ?? false, force: opts.force ?? false, log: (line) => lines.push(line) });
  const output = () => lines.join('\n');

  const verdict = (value: 'stale' | 'fresh', minutes: number) =>
    db
      .prepare(`INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, ?, ?, 1, '[]', ?)`)
      .run(matchKey(SHOP_URL), value, value === 'stale' ? 'sold out' : 'in stock', new Date(clock.getTime() + minutes * 60_000).toISOString());
  /** The link checks Fresh twice, 10 minutes apart: the app itself would put the post back. */
  const freshAgain = () => {
    verdict('fresh', 5);
    verdict('fresh', 15);
  };

  /** One user with a held post and a sample post. `lostHold`: Buffer applied the hold but its answer never came back. */
  const prepare = async (opts: { lostHold?: boolean } = {}) => {
    await syncUser(deps, userId, 'manual');
    verdict('stale', 0);
    if (opts.lostHold) buffer.failAfterApply('EditPosts');
    const [held] = await hold(deps, userId, ['post_stale'], 'manual');
    expect(held!.kind).toBe(opts.lostHold ? 'uncertain' : 'held');
    expect((await createSample(deps, userId, { channelId: channel.id, item: 'lastcall-tee', autoHold: false })).kind).toBe('created');
    buffer.requests.length = 0;
  };

  beforeEach(() => {
    db = openDb(':memory:');
    server = createMockTokenServer();
    buffer = createMockBuffer(server);
    lines = [];
    const sleep = async () => {};
    const now = () => clock;
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey: config.tokenKey, config, sleep, ownerId: 'retire-test' });
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens, sleep }, now, shopHost: config.shopHost };
    userId = attachGrant(db, insertPendingGrant(db, server.seedGrant(), config.tokenKey, clock), buffer.state.account, clock);
    buffer.state.organizations = [{ id: ORG, name: 'Fake Org One' }];
    buffer.state.channels = [{ ...channel }];
    const post = (id: string, text: string): MockPost => ({
      id,
      orgId: ORG,
      channelId: channel.id,
      status: 'scheduled',
      dueAt: DUE,
      shareMode: 'customScheduled',
      text,
      tags: [],
      metadata: { __typename: 'BlueskyPostMetadata', linkAttachment: null },
      assets: [],
      updatedAt: clock.toISOString(),
    });
    buffer.state.posts = [post('post_stale', `Last few tees left ${SHOP_URL}`), post('post_plain', 'Thanks for coming')];
    saveOrganizations(db, userId, buffer.state.organizations, clock);
  });
  afterEach(() => db.close());

  it('a dry run plans the cleanup, sends nothing and changes nothing', async () => {
    await prepare({ lostHold: true });
    freshAgain();
    const writes = db.prepare('SELECT * FROM buffer_writes ORDER BY id').all();

    const report = await run({ dryRun: true });

    expect(buffer.requests).toEqual([]);
    expect(count(db, 'users')).toBe(1);
    expect(db.prepare('SELECT * FROM buffer_writes ORDER BY id').all()).toEqual(writes);
    expect(report.requests).toBe(0);
    expect(output()).toContain('DRY RUN');
  });

  it('plans a re-read and an edit for a post the app would put back, and one delete for the samples', async () => {
    await prepare();
    freshAgain();

    const report = await run({ dryRun: true });

    expect(report.users).toEqual([{ email: 'user@example.com', grant: 'active', restore: 1, leave: 0, samples: 1, unconfirmed: 0, strays: 0, planned: 3 }]);
    expect(output()).toContain('user@example.com');
  });

  it('restores a post whose link is Fresh again, deletes the sample, then every row of the user', async () => {
    await prepare();
    freshAgain();

    const report = await run();

    expect(mockPost('post_stale')).toMatchObject({ status: 'scheduled', dueAt: DUE });
    expect(buffer.state.posts.some(isSample)).toBe(false);
    for (const table of ['users', 'grants', 'holds', 'sample_posts', 'posts']) expect(count(db, table), table).toBe(0);
    expect(report.users[0]).toMatchObject({ email: 'user@example.com', restored: 1, leftInDrafts: [], notRestored: [], samplesLeft: 0, deleted: true });
    expect(buffer.requests.map((r) => r.operation)).toEqual(['ReadPosts', 'EditPosts', 'DeletePosts']);
    expect(report.requests).toBe(3);
  });

  it('leaves a post that is still Stale in Drafts, lists it for the email and deletes the user', async () => {
    await prepare();

    const report = await run();

    expect(mockPost('post_stale')!.status).toBe('draft');
    expect(buffer.requests.map((r) => r.operation)).toEqual(['DeletePosts']);
    expect(count(db, 'users')).toBe(0);
    expect(report.users[0]).toMatchObject({ restored: 0, deleted: true, notRestored: [{ excerpt: expect.stringContaining('Last few tees left') }] });
    expect(output()).toContain('Last few tees left');
    expect(output()).toMatch(/Email these users.*user@example\.com/);
  });

  it('leaves a paused (Hush) post in Drafts even when its link is Fresh', async () => {
    await prepare();
    freshAgain();
    db.prepare("UPDATE holds SET reason = 'frozen'").run();

    const report = await run();

    expect(mockPost('post_stale')!.status).toBe('draft');
    expect(report.users[0]).toMatchObject({ restored: 0, deleted: true, notRestored: [{ excerpt: expect.stringContaining('Last few tees left') }] });
  });

  it('settles a hold whose answer was lost before deciding, so a Fresh-again post does not stay in Drafts', async () => {
    await prepare({ lostHold: true });
    freshAgain();
    expect(mockPost('post_stale')!.status).toBe('draft');

    const report = await run();

    expect(mockPost('post_stale')).toMatchObject({ status: 'scheduled', dueAt: DUE });
    expect(report.users[0]).toMatchObject({ restored: 1, leftInDrafts: [], unsettled: [], deleted: true });
  });

  it('a user who revoked access: nothing is sent, the data is deleted and what is left is listed', async () => {
    await prepare();
    db.prepare("UPDATE grants SET status = 'needs_reconnect'").run();

    expect((await run({ dryRun: true })).users[0]).toMatchObject({ grant: 'needs_reconnect', planned: 0 });
    lines = [];

    const report = await run();

    expect(buffer.requests).toEqual([]);
    expect(count(db, 'users')).toBe(0);
    expect(report.users[0]).toMatchObject({ deleted: true, samplesLeft: 1 });
    expect(output()).toContain('Last few tees left');
    expect(output()).toContain('sample posts still scheduled: 1');
  });

  it('a 429 keeps the user and stops the run, leaving later users untouched; a second run finishes', async () => {
    await prepare();
    freshAgain();
    const second = attachGrant(db, insertPendingGrant(db, server.seedGrant(), config.tokenKey, clock), { id: 'acct_fake_0002', email: 'two@example.com' }, clock);
    buffer.rateLimitNext(120);

    const stopped = await run();

    expect(stopped.users).toHaveLength(1);
    expect(stopped.users[0]).toMatchObject({ deleted: false, leftInDrafts: [{ excerpt: expect.stringContaining('Last few tees left') }] });
    expect(stopped.stopped).toBe('rate limited');
    expect(db.prepare('SELECT id FROM users ORDER BY id').all()).toEqual([{ id: userId }, { id: second }]);
    expect(output()).toContain('kept');
    expect(output()).toContain('rate-limited');

    const again = await run();

    expect(again.users.map((u) => u.email)).toEqual(['user@example.com', 'two@example.com']);
    expect(again.users[0]).toMatchObject({ deleted: true, restored: 1 });
    expect(mockPost('post_stale')).toMatchObject({ status: 'scheduled', dueAt: DUE });
    expect(count(db, 'users')).toBe(0);
  });

  it('--force deletes a user whose cleanup Buffer refused', async () => {
    await prepare();
    freshAgain();
    buffer.rateLimitNext(120);

    const report = await run({ force: true });

    expect(report.users[0]).toMatchObject({ deleted: true, leftInDrafts: [{ excerpt: expect.stringContaining('Last few tees left') }] });
    expect(count(db, 'users')).toBe(0);
  });

  it('a sample post whose creation Buffer never confirmed is reported, since it may be scheduled', async () => {
    await syncUser(deps, userId, 'manual');
    logWrite(db, userId, 'createPost', { text: 'Lastcall test post' }, clock);

    expect((await run({ dryRun: true })).users[0]).toMatchObject({ strays: 1 });
    lines = [];
    await run();

    expect(output()).toMatch(/may have 1 .Lastcall test post./);
    expect(output()).toMatch(/Email these users.*user@example\.com/);
  });
});
