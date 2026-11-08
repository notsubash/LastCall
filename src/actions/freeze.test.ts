import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Config } from '../config';
import { createTokenOwner } from '../auth/tokenOwner';
import { attachGrant, deleteUserData, insertPendingGrant } from '../db/accounts';
import { listActivity } from '../db/activity';
import { openDb } from '../db/db';
import { restoreCandidates } from '../db/holds';
import { saveOrganizations, upsertChannels } from '../db/queue';
import { syncUser } from '../sync/sync';
import { createMockBuffer, type MockChannel, type MockPost } from '../../test/support/mockBuffer';
import { createMockTokenServer } from '../../test/support/mockTokenServer';
import { cancelRun, currentRun, endRun, startFreeze, startUnfreeze } from './freeze';
import { hold, reconcile, type HoldDeps } from './holdEngine';

const tokenKey = Buffer.alloc(32, 9);
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ORG = 'org_fake_0001';
const OTHER_ORG = 'org_fake_0002';
const URL_A = 'https://shop.example.com/products/tee';
const USER_TAG = { id: 'tag_user_1', name: 'promo' };
const ALL_WEEK = (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => ({ day, paused: false, times: ['09:00', '12:00', '15:00'] }));
const channel: MockChannel = { id: 'chan_1', orgId: ORG, name: 'fake.bsky.social', service: 'bluesky', timezone: 'UTC', isDisconnected: false, postingSchedule: ALL_WEEK };
const otherChannel: MockChannel = { ...channel, id: 'chan_2', orgId: OTHER_ORG };

describe('freeze and unfreeze (FR-F6)', () => {
  let db: Database;
  let clock: Date;
  let buffer: ReturnType<typeof createMockBuffer>;
  let deps: HoldDeps;
  let userId: number;

  const post = (id: string, over: Partial<MockPost> = {}): MockPost => ({
    id,
    orgId: ORG,
    channelId: channel.id,
    status: 'scheduled',
    dueAt: new Date(clock.getTime() + DAY).toISOString(),
    shareMode: 'customScheduled',
    text: `Hello ${URL_A} (post ${id})`,
    tags: [{ ...USER_TAG }],
    metadata: null,
    assets: [],
    updatedAt: clock.toISOString(),
    ...over,
  });
  const posts = (n: number, over: (i: number) => Partial<MockPost> = () => ({})) =>
    Array.from({ length: n }, (_, i) => post(`post_${String(i).padStart(2, '0')}`, { dueAt: new Date(clock.getTime() + (i + 1) * HOUR).toISOString(), ...over(i) }));
  const mockPost = (id: string) => buffer.state.posts.find((p) => p.id === id)!;
  const edits = () => buffer.requests.filter((r) => r.operation === 'EditPosts');
  const ledger = () => (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n;
  const holds = () => db.prepare('SELECT post_id, state, reason FROM holds ORDER BY post_id').all() as { post_id: string; state: string; reason: string }[];
  const forget = () => {
    buffer.requests.length = 0;
    db.prepare('DELETE FROM buffer_requests').run();
  };
  const sync = async (...added: MockPost[]) => {
    buffer.state.posts.push(...added);
    await syncUser(deps, userId, 'scheduled');
    forget();
  };
  const freeze = async () => {
    const started = startFreeze(deps, userId, ORG);
    if (!started) throw new Error('setup: a run is active');
    await started.job;
    return started.run;
  };
  const unfreeze = async () => {
    const started = startUnfreeze(deps, userId, ORG);
    if (!started) throw new Error('setup: a run is active');
    await started.job;
    return started.run;
  };

  beforeEach(() => {
    db = openDb(':memory:');
    clock = new Date('2026-11-02T08:00:00Z');
    const now = () => clock;
    const server = createMockTokenServer();
    buffer = createMockBuffer(server);
    const tokens = createTokenOwner({ db, fetch: buffer.fetch, now, tokenKey, config, sleep: async () => {}, ownerId: 'test' });
    const grantId = insertPendingGrant(db, server.seedGrant(), tokenKey, clock);
    userId = attachGrant(db, grantId, buffer.state.account, clock);
    deps = { db, gateway: { db, fetch: buffer.fetch, now, tokens, sleep: async () => {} }, now };
    buffer.state.organizations = [
      { id: ORG, name: 'Fake Org One' },
      { id: OTHER_ORG, name: 'Fake Org Two' },
    ];
    buffer.state.channels = [{ ...channel }, { ...otherChannel }];
    buffer.state.tags = [{ ...USER_TAG, orgId: ORG }];
    saveOrganizations(db, userId, buffer.state.organizations, clock);
    upsertChannels(db, userId, ORG, [channel], clock);
    upsertChannels(db, userId, OTHER_ORG, [otherChannel], clock);
  });
  afterEach(() => db.close());

  describe('freeze', () => {
    it('a hush of 24 hours holds only the posts due within 24 hours; the rest stay scheduled, and the run says so', async () => {
      // Posts due in 1, 23, 25 and 71 hours.
      await sync(...[1, 23, 25, 71].map((h, i) => post(`post_${i}`, { dueAt: new Date(clock.getTime() + h * HOUR).toISOString() })));

      const started = startFreeze(deps, userId, ORG, 24)!;
      await started.job;

      expect(started.run).toMatchObject({ total: 2, done: 2, hours: 24 });
      expect(['post_0', 'post_1', 'post_2', 'post_3'].map((id) => mockPost(id).status)).toEqual(['draft', 'draft', 'scheduled', 'scheduled']);
      expect(listActivity(db, userId, 5).find((a) => a.kind === 'freeze')?.message).toBe('Hushed 2 of 2 posts due in the next 24 hours');
    });

    it('P5-03 35 posts go in 2 batches, 30 then 5, each with its re-read, all tagged held: frozen', async () => {
      await sync(...posts(35));

      const run = await freeze();

      expect(edits().map((r) => Object.keys(r.variables).length)).toEqual([30, 5]);
      expect(buffer.requests.map((r) => r.operation)).toEqual(['ReadPosts', 'CreateTag', 'EditPosts', 'ReadPosts', 'EditPosts']);
      expect(ledger()).toBe(5);
      expect(buffer.state.posts.every((p) => p.status === 'draft' && p.tags.some((t) => t.name === 'held: frozen'))).toBe(true);
      expect(holds().every((h) => h.state === 'held' && h.reason === 'frozen')).toBe(true);
      expect(run).toMatchObject({ kind: 'freeze', total: 35, done: 35, skipped: 0, finished: true });
    });

    it('invariant 3: a freeze changes only draft state and tags, and resends the text it just read', async () => {
      await sync(post('post_1'));
      const before = structuredClone(mockPost('post_1'));

      await freeze();

      const input = edits()[0]!.variables.e0 as Record<string, unknown>;
      expect(Object.keys(input).sort()).toEqual(['id', 'saveToDraft', 'tagIds', 'text']);
      expect(input.text).toBe(before.text);
      expect(mockPost('post_1')).toMatchObject({ text: before.text, dueAt: before.dueAt });
    });

    it('freezes posts whatever their verdict: the user asked for this by hand', async () => {
      await sync(post('post_1'));
      expect(db.prepare('SELECT count(*) AS n FROM verdicts').get()).toEqual({ n: 0 });

      await freeze();

      expect(mockPost('post_1').status).toBe('draft');
    });

    it('shows progress after each batch', async () => {
      await sync(...posts(35));
      const seen: number[] = [];
      buffer.onRequest((operation) => {
        if (operation === 'ReadPosts') seen.push(currentRun(db, userId)!.done);
      });

      await freeze();

      expect(seen).toEqual([0, 30]);
    });

    it('cancel stops between batches: the first batch stays held, the rest stay scheduled', async () => {
      await sync(...posts(35));
      buffer.onRequest((operation) => {
        if (operation === 'EditPosts') cancelRun(db, userId);
      });

      const run = await freeze();

      expect(edits()).toHaveLength(1);
      expect(buffer.state.posts.filter((p) => p.status === 'draft')).toHaveLength(30);
      expect(buffer.state.posts.filter((p) => p.status === 'scheduled')).toHaveLength(5);
      expect(run).toMatchObject({ done: 30, total: 35, cancelled: true, finished: true });
    });

    it('a post already held keeps its reason and its hold', async () => {
      await sync(post('post_1'), post('post_2'));
      for (const row of db.prepare("SELECT match_key FROM post_links WHERE post_id = 'post_1'").all() as { match_key: string }[]) {
        db.prepare("INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'stale', 'sold out', 1, '[]', ?)").run(row.match_key, clock.toISOString());
      }
      await hold(deps, userId, ['post_1'], 'manual');
      forget();

      const run = await freeze();

      expect(holds()).toEqual([
        { post_id: 'post_1', state: 'held', reason: 'sold out' },
        { post_id: 'post_2', state: 'held', reason: 'frozen' },
      ]);
      expect(run.total).toBe(1);
    });

    it("leaves another organization's posts alone", async () => {
      await sync(post('post_1'), post('post_2', { orgId: OTHER_ORG, channelId: otherChannel.id }));

      await freeze();

      expect(mockPost('post_1').status).toBe('draft');
      expect(mockPost('post_2').status).toBe('scheduled');
    });

    it('FR-F6 holds a post edited in Buffer since the last sync: only Unfreeze skips changed posts', async () => {
      await sync(post('post_1'), post('post_2'));
      mockPost('post_1').text = 'Edited by hand';
      mockPost('post_2').dueAt = '2027-06-01T09:00:00.000Z';

      const run = await freeze();

      expect(mockPost('post_1').status).toBe('draft');
      expect(mockPost('post_1').text).toBe('Edited by hand');
      expect(mockPost('post_2').status).toBe('draft');
      expect(run).toMatchObject({ done: 2, skipped: 0 });
    });

    it('skips a post that is no longer scheduled, and counts it', async () => {
      await sync(post('post_1'), post('post_2'));
      mockPost('post_1').status = 'sent';

      const run = await freeze();

      expect(mockPost('post_1').status).toBe('sent');
      expect(run).toMatchObject({ done: 1, skipped: 1 });
    });

    it('a post held for another reason stays held while its organization is frozen, then can restore', async () => {
      await sync(post('post_1'), post('post_2'), post('post_3', { orgId: OTHER_ORG, channelId: otherChannel.id }));
      const insert = (postId: string, orgId: string, channelId: string, reason: string) =>
        db
          .prepare(
            `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, original_share_mode, tag_ids_before, reason, tagless, state, held_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'customScheduled', '[]', ?, 0, 'held', ?, ?)`,
          )
          .run(userId, postId, orgId, channelId, clock.toISOString(), reason, clock.toISOString(), clock.toISOString());
      insert('post_1', ORG, channel.id, 'sold out');
      insert('post_3', OTHER_ORG, otherChannel.id, 'sold out');
      insert('post_2', ORG, channel.id, 'frozen');
      const candidates = () => restoreCandidates(db).map((c) => c.postId);

      expect(candidates()).toEqual(['post_3']);

      db.prepare("UPDATE holds SET state = 'restored' WHERE reason = 'frozen'").run();
      expect(candidates()).toEqual(['post_1', 'post_3']);
    });

    describe('the pause on automatic restores', () => {
      const soldOutHold = (postId: string) =>
        db
          .prepare(
            `INSERT INTO holds (user_id, post_id, org_id, channel_id, original_due_at, original_share_mode, tag_ids_before, reason, tagless, state, held_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'customScheduled', '[]', 'sold out', 0, 'held', ?, ?)`,
          )
          .run(userId, postId, ORG, channel.id, clock.toISOString(), clock.toISOString(), clock.toISOString());
      const candidates = () => restoreCandidates(db).filter((c) => !c.frozen).map((c) => c.postId);

      it('ends with a real Unfreeze', async () => {
        await sync(post('post_1'), post('post_2'));
        soldOutHold('post_2');
        await freeze();
        expect(candidates()).toEqual([]);

        await unfreeze();

        expect(candidates()).toEqual(['post_2']);
      });

      it('ends even if a frozen post has no slot: pressing Unfreeze ended the freeze, so nothing strands the organization', async () => {
        await sync(post('post_1'), post('post_2'));
        soldOutHold('post_2');
        await freeze();
        clock = new Date(clock.getTime() + 2 * DAY);
        db.prepare('UPDATE channels SET posting_schedule = ?').run('[]');

        const run = await unfreeze();

        expect(run.done).toBe(0);
        expect(holds().find((h) => h.post_id === 'post_1')).toMatchObject({ state: 'held', reason: 'frozen' });
        expect(candidates()).toEqual(['post_2']);
      });

      it('a frozen post the user scheduled by hand is released by Unfreeze, even with no slot', async () => {
        await sync(post('post_1'));
        await freeze();
        clock = new Date(clock.getTime() + 2 * DAY);
        db.prepare('UPDATE channels SET posting_schedule = ?').run('[]');
        mockPost('post_1').status = 'scheduled';

        await unfreeze();

        expect(holds()).toMatchObject([{ post_id: 'post_1', state: 'released' }]);
      });
    });

    it('a run that stops partway still leaves its count in the activity log', async () => {
      await sync(...posts(35));
      let reads = 0;
      buffer.onRequest((operation) => {
        if (operation === 'ReadPosts' && ++reads === 2) buffer.rateLimitNext(120);
      });

      await freeze();

      expect(listActivity(db, userId, 50).map((r) => r.message)).toContain('Hushed 30 of 35 posts, then stopped');
    });

    it('a 429 on the next re-read stops the run with a reason; the finished batch stays held', async () => {
      await sync(...posts(35));
      let reads = 0;
      buffer.onRequest((operation) => {
        if (operation === 'ReadPosts' && ++reads === 2) buffer.rateLimitNext(120);
      });

      const run = await freeze();

      expect(buffer.state.posts.filter((p) => p.status === 'draft')).toHaveLength(30);
      expect(run).toMatchObject({ done: 30, finished: true });
      expect(run.error).toContain('Buffer is busy');
    });

    it('invariant 8: a 429 on an edit stops the run, so the next batch never ignores Retry-After', async () => {
      await sync(...posts(35));
      buffer.onRequest((operation) => {
        if (operation === 'EditPosts') buffer.rateLimitNext(120);
      });

      const run = await freeze();

      expect(buffer.requests.filter((r) => r.operation === 'EditPosts')).toHaveLength(1);
      expect(buffer.state.posts.every((p) => p.status === 'scheduled')).toBe(true);
      expect(run).toMatchObject({ done: 0, finished: true });
      expect(run.error).toContain('Buffer is busy');
    });

    it('a refused run can be frozen again: a failed hold is not a live one', async () => {
      await sync(post('post_1'));
      buffer.onRequest((operation) => {
        if (operation === 'EditPosts') buffer.rateLimitNext(120);
      });
      await freeze();
      buffer.onRequest(() => {});

      const run = await freeze();

      expect(run).toMatchObject({ done: 1, total: 1 });
      expect(mockPost('post_1').status).toBe('draft');
    });

    it('one run at a time per user', async () => {
      await sync(post('post_1'));
      const first = startFreeze(deps, userId, ORG)!;
      expect(startFreeze(deps, userId, ORG)).toBeUndefined();
      expect(startUnfreeze(deps, userId, ORG)).toBeUndefined();
      await first.job;
      await startUnfreeze(deps, userId, ORG)!.job;
    });

    it('a user deleted during a run never rejects the job: nothing awaits it, and a rejection would end the process', async () => {
      await sync(...posts(35));
      buffer.onRequest((operation) => {
        if (operation === 'EditPosts') deleteUserData(db, userId);
      });

      const started = startFreeze(deps, userId, ORG)!;

      await expect(started.job).resolves.toBeUndefined();
      expect(started.run.finished).toBe(true);
    });

    it('endRun stops a run after the batch in flight and waits for it', async () => {
      await sync(...posts(35));
      const started = startFreeze(deps, userId, ORG)!;

      await endRun(db, userId);

      expect(started.run.finished).toBe(true);
      expect(edits()).toHaveLength(1);
      expect(currentRun(db, userId)).toBeUndefined();
    });

    it('endRun with no run is a no-op', async () => {
      await expect(endRun(db, userId)).resolves.toBeUndefined();
    });

    it.each([
      ['held', 'draft'],
      ['failed', 'scheduled'],
    ] as const)('a reconciled frozen hold that comes to %s sends no email', async (state, status) => {
      await sync(post('post_1'));
      await freeze();
      db.prepare("UPDATE holds SET state = 'holding'").run();
      db.prepare("UPDATE buffer_writes SET result = NULL, reconciled_at = NULL WHERE kind = 'hold'").run();
      mockPost('post_1').status = status;

      await reconcile(deps, { olderThanMs: 0 });

      expect(holds()[0]!.state).toBe(state);
      expect(db.prepare('SELECT count(*) AS n FROM notifications').get()).toEqual({ n: 0 });
    });

    it('sends no email: manual holds never do, and a freeze of 35 must not send 35', async () => {
      await sync(...posts(35));
      await freeze();
      expect(db.prepare('SELECT count(*) AS n FROM notifications').get()).toEqual({ n: 0 });
    });
  });

  describe('unfreeze', () => {
    it('P5-03 restores in dueAt order, at the original times, without the held tag', async () => {
      const queue = posts(3).reverse();
      await sync(...queue);
      const times = new Map(queue.map((p) => [p.id, p.dueAt]));
      await freeze();
      forget();

      const run = await unfreeze();

      const edit = edits()[0]!.variables as Record<string, { id: string; dueAt: string; saveToDraft: boolean; tagIds: string[] }>;
      expect([edit.e0!.id, edit.e1!.id, edit.e2!.id]).toEqual(['post_00', 'post_01', 'post_02']);
      for (const e of Object.values(edit)) {
        expect(e.saveToDraft).toBe(false);
        expect(Date.parse(e.dueAt)).toBe(Date.parse(times.get(e.id)!));
        expect(e.tagIds).toEqual([USER_TAG.id]);
      }
      expect(run).toMatchObject({ kind: 'unfreeze', total: 3, done: 3, finished: true });
    });

    it('P5-03 35 posts restore in 2 batches', async () => {
      await sync(...posts(35));
      await freeze();
      forget();

      await unfreeze();

      expect(edits().map((r) => Object.keys(r.variables).length)).toEqual([30, 5]);
      expect(buffer.state.posts.every((p) => p.status === 'scheduled')).toBe(true);
    });

    it('P5-03 a post changed by hand is released, not restored, and logged', async () => {
      await sync(post('post_1'), post('post_2'));
      await freeze();
      forget();
      mockPost('post_1').tags = [{ ...USER_TAG }];

      const run = await unfreeze();

      expect(mockPost('post_1').status).toBe('draft');
      expect(mockPost('post_2').status).toBe('scheduled');
      expect(run).toMatchObject({ done: 1, skipped: 1 });
      expect(listActivity(db, userId, 50).map((r) => r.message)).toContain('Released: changed by you in Buffer');
    });

    it('a post held for another reason stays held', async () => {
      await sync(post('post_1'), post('post_2'));
      for (const row of db.prepare("SELECT match_key FROM post_links WHERE post_id = 'post_1'").all() as { match_key: string }[]) {
        db.prepare("INSERT INTO verdicts (match_key, verdict, reason, tier_used, evidence_ids, decided_at) VALUES (?, 'stale', 'sold out', 1, '[]', ?)").run(row.match_key, clock.toISOString());
      }
      await hold(deps, userId, ['post_1'], 'manual');
      await freeze();
      forget();

      await unfreeze();

      expect(mockPost('post_1').status).toBe('draft');
      expect(mockPost('post_2').status).toBe('scheduled');
    });

    it('P5-03 past-time posts get distinct free slots, never within 10 minutes of now', async () => {
      await sync(post('post_1', { dueAt: '2026-11-02T08:30:00Z' }), post('post_2', { dueAt: '2026-11-02T08:40:00Z' }), post('post_3', { dueAt: '2026-11-02T08:50:00Z' }));
      await freeze();
      forget();
      clock = new Date('2026-11-02T10:00:00Z');

      await unfreeze();

      const times = ['post_1', 'post_2', 'post_3'].map((id) => mockPost(id).dueAt);
      expect(new Set(times).size).toBe(3);
      expect(times.map((t) => new Date(t).toISOString())).toEqual(['2026-11-02T12:00:00.000Z', '2026-11-02T15:00:00.000Z', '2026-11-03T09:00:00.000Z']);
    });

    it('a past-time post never takes a slot another frozen post is coming back to', async () => {
      await sync(post('post_1', { dueAt: '2026-11-02T08:30:00Z' }), post('post_2', { dueAt: '2026-11-02T12:00:00Z' }));
      await freeze();
      forget();
      clock = new Date('2026-11-02T10:00:00Z');

      await unfreeze();

      expect(new Date(mockPost('post_2').dueAt).toISOString()).toBe('2026-11-02T12:00:00.000Z');
      expect(new Date(mockPost('post_1').dueAt).toISOString()).toBe('2026-11-02T15:00:00.000Z');
    });

    it('past-time posts stay distinct across batches', async () => {
      const queue = posts(35, (i) => ({ dueAt: new Date(clock.getTime() + (i + 1) * MINUTE).toISOString() }));
      await sync(...queue);
      await freeze();
      forget();
      clock = new Date(clock.getTime() + 2 * HOUR);

      await unfreeze();

      expect(new Set(buffer.state.posts.map((p) => Date.parse(p.dueAt))).size).toBe(35);
    });

    it('invariant 8: a 429 on a restore stops the run; unrestored posts stay held for another try', async () => {
      await sync(...posts(35));
      await freeze();
      forget();
      buffer.onRequest((operation) => {
        if (operation === 'EditPosts') buffer.rateLimitNext(120);
      });

      const run = await unfreeze();

      expect(edits()).toHaveLength(1);
      expect(run.error).toContain('Buffer is busy');
      expect(buffer.state.posts.every((p) => p.status === 'draft')).toBe(true);
      expect(holds().every((h) => h.state === 'held')).toBe(true);
    });

    it('invariant 8: a 429 on a re-read stops the run after one read, and says Buffer is busy', async () => {
      await sync(...posts(35));
      await freeze();
      forget();
      buffer.onRequest((operation) => {
        if (operation === 'ReadPosts') buffer.rateLimitNext(120);
      });

      const run = await unfreeze();

      expect(buffer.requests.filter((r) => r.operation === 'ReadPosts')).toHaveLength(1);
      expect(run.error).toContain('Buffer is busy');
      expect(holds().every((h) => h.state === 'held')).toBe(true);
    });

    it('a post close to the 10-minute line takes a slot, so it can never trip the guard during the re-read', async () => {
      await sync(post('post_1', { dueAt: new Date(clock.getTime() + 11 * MINUTE).toISOString() }));
      await freeze();
      forget();

      const run = await unfreeze();

      expect(run).toMatchObject({ done: 1, skipped: 0 });
      expect(new Date(mockPost('post_1').dueAt).toISOString()).toBe('2026-11-02T09:00:00.000Z');
    });

    it('invariant 1: never sends shareNow or shareNext', async () => {
      await sync(...posts(3));
      await freeze();
      await unfreeze();
      expect(buffer.requests.some((r) => /shareNow|shareNext/.test(JSON.stringify(r.variables)))).toBe(false);
    });
  });
});
