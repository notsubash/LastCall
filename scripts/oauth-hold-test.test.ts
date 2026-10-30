import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { openDb } from '../src/db/db';
import { attachGrant, insertPendingGrant } from '../src/db/accounts';
import type { Config } from '../src/config';
import { createTokenOwner } from '../src/auth/tokenOwner';
import { main } from './oauth-hold-test';

const tokenKey = Buffer.alloc(32, 5);
const now = new Date('2026-10-29T12:00:30.000Z');
const TEN_YEARS_S = 10 * 365 * 24 * 3600;
const CHANNEL = 'chan_bsky_test';
const config = { clientId: 'client-test-id', clientSecret: 'client-secret-test' } as Config;
const sleep = async () => {};

type Sent = { operation: string; variables: Record<string, any> };
type Options = {
  /** Replaces the text returned by the n-th post read (1-based). */
  tamperRead?: { n: number; text: string };
  /** __typename returned by the hold editPost. */
  holdTypename?: string;
};

/** Replays recorded-shape Buffer responses from a tiny in-memory post, keyed by the operation name. */
function fakeBuffer(options: Options = {}) {
  const sent: Sent[] = [];
  let post: { id: string; status: string; dueAt: string; text: string; shareMode: string } | undefined;
  let reads = 0;
  let edits = 0;
  const reply = (data: unknown) =>
    new Response(JSON.stringify({ data }), { status: 200, headers: { 'content-type': 'application/json' } });

  const fn = (async (_url: string | URL | Request, init?: RequestInit) => {
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, any> };
    const operation = /^(?:query|mutation) (\w+)/.exec(query)?.[1] ?? 'unknown';
    sent.push({ operation, variables });
    switch (operation) {
      case 'CreatePost': {
        const { text, dueAt, mode } = variables.input;
        post = { id: 'post_1', status: 'scheduled', dueAt, text, shareMode: mode };
        return reply({ createPost: { __typename: 'PostActionSuccess', post: { ...post } } });
      }
      case 'ReadPost': {
        reads += 1;
        const read = { ...post! };
        if (options.tamperRead?.n === reads) read.text = options.tamperRead.text;
        return reply({ post: read });
      }
      case 'EditPost': {
        edits += 1;
        if (edits === 1 && options.holdTypename && options.holdTypename !== 'PostActionSuccess') {
          return reply({ editPost: { __typename: options.holdTypename, message: 'Invalid post' } });
        }
        const input = variables.input;
        post = input.saveToDraft
          ? { ...post!, status: 'draft' }
          : { ...post!, status: 'scheduled', dueAt: input.dueAt, shareMode: input.mode };
        return reply({ editPost: { __typename: 'PostActionSuccess', post: { ...post } } });
      }
      case 'DeletePost':
        return reply({ deletePost: { __typename: 'DeletePostSuccess', id: variables.id } });
      default:
        throw new Error(`unexpected operation ${operation}`);
    }
  }) as typeof fetch;
  return { fn, sent };
}

describe('oauth-hold-test main', () => {
  let db: Database;
  let lines: string[];
  beforeEach(() => {
    db = openDb(':memory:');
    lines = [];
  });
  afterEach(() => db.close());

  const signIn = () => {
    const grantId = insertPendingGrant(
      db,
      { access_token: 'AT-plain', refresh_token: 'RT-plain', expires_in: TEN_YEARS_S },
      tokenKey,
      now,
    );
    attachGrant(db, grantId, { id: 'acct_1', email: 'user@example.com' }, now);
  };
  // The grant lasts ten years, so the token owner never refreshes and `fetch` only ever sees Buffer API calls.
  const run = (fetch: typeof globalThis.fetch) => {
    const tokens = createTokenOwner({ db, fetch, now: () => now, tokenKey, config, sleep, ownerId: 'test-owner' });
    return main({ db, fetch, now: () => now, tokens, sleep, channelId: CHANNEL, log: (l) => lines.push(l) });
  };
  const ledgerRows = () =>
    (db.prepare("SELECT count(*) AS n FROM buffer_requests WHERE purpose = 'oauth-hold-test'").get() as { n: number }).n;

  it('creates, holds, restores and deletes in exactly 7 requests with the text unchanged', async () => {
    signIn();
    const buffer = fakeBuffer();

    expect(await run(buffer.fn)).toBe(true);

    expect(buffer.sent.map((s) => s.operation)).toEqual([
      'CreatePost',
      'ReadPost',
      'EditPost',
      'ReadPost',
      'EditPost',
      'ReadPost',
      'DeletePost',
    ]);
    expect(ledgerRows()).toBe(7);
    expect(db.prepare('SELECT post_id FROM sample_posts').all()).toEqual([{ post_id: 'post_1' }]);
    expect(lines.filter((l) => l.startsWith('PASS'))).toHaveLength(7);
    expect(lines.some((l) => l.startsWith('FAIL'))).toBe(false);
    expect(lines.at(-1)).toBe('ledger rows for this run: 7');

    const [create, , hold, , restore] = buffer.sent;
    const text = create!.variables.input.text as string;
    expect(text).toBe(`Lastcall OAuth hold test ${now.toISOString()}`);
    expect(create!.variables.input).toMatchObject({
      channelId: CHANNEL,
      mode: 'customScheduled',
      schedulingType: 'automatic',
    });
    const dueAt = create!.variables.input.dueAt as string;
    expect(Date.parse(dueAt) - now.getTime()).toBeGreaterThan(199 * 86_400_000);
    expect(hold!.variables.input).toEqual({ id: 'post_1', text, saveToDraft: true });
    expect(restore!.variables.input).toEqual({
      id: 'post_1',
      text,
      saveToDraft: false,
      mode: 'customScheduled',
      dueAt,
    });
    expect(buffer.sent.at(-1)!.variables).toEqual({ id: 'post_1' });
  });

  it('fails when the post read before restore has different text, never restores, and still deletes', async () => {
    signIn();
    const buffer = fakeBuffer({ tamperRead: { n: 2, text: 'changed' } });

    expect(await run(buffer.fn)).toBe(false);

    expect(buffer.sent.map((s) => s.operation)).toEqual(['CreatePost', 'ReadPost', 'EditPost', 'ReadPost', 'DeletePost']);
    expect(lines.some((l) => l.startsWith('FAIL'))).toBe(true);
    expect(lines.at(-1)).toBe('ledger rows for this run: 5');
  });

  it('fails on a hold whose __typename is not PostActionSuccess, and still deletes', async () => {
    signIn();
    const buffer = fakeBuffer({ holdTypename: 'InvalidInputError' });

    expect(await run(buffer.fn)).toBe(false);

    expect(buffer.sent.map((s) => s.operation)).toEqual(['CreatePost', 'ReadPost', 'EditPost', 'DeletePost']);
    expect(lines.some((l) => l.startsWith('FAIL') && l.includes('InvalidInputError'))).toBe(true);
    expect(lines.at(-1)).toBe('ledger rows for this run: 4');
  });

  it('createPost failing at the transport level → stop message says to check for a stray post, nothing deleted', async () => {
    signIn();
    const sent: string[] = [];
    const offline = (async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(String(init?.body));
      throw new TypeError('fetch failed');
    }) as typeof fetch;

    expect(await run(offline)).toBe(false);

    expect(sent).toHaveLength(1);
    expect(lines.some((l) => l.startsWith('FAIL  run stopped') && l.includes('check the test channel for a stray post'))).toBe(
      true,
    );
    expect(lines.at(-1)).toBe('ledger rows for this run: 1');
  });

  it('createPost failing with GraphQL errors → stop message says to check for a stray post', async () => {
    signIn();
    const errors = (async () =>
      new Response(JSON.stringify({ errors: [{ message: 'boom' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    expect(await run(errors)).toBe(false);

    expect(lines.some((l) => l.startsWith('FAIL  run stopped') && l.includes('check the test channel for a stray post'))).toBe(
      true,
    );
  });

  it('sends nothing when there is no signed-in user', async () => {
    const buffer = fakeBuffer();

    expect(await run(buffer.fn)).toBe(false);

    expect(buffer.sent).toHaveLength(0);
    expect(ledgerRows()).toBe(0);
    expect(lines.join('\n')).toMatch(/0 users/);
  });
});
