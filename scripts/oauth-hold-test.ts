// W0.6 (P0-05): proves an OAuth app token can create, hold, restore and delete a post with the text unchanged,
// in exactly 7 Buffer requests through the gateway. Real API: run only with the user's go-ahead.
//
//   npx tsx --env-file=.env scripts/oauth-hold-test.ts      (needs CHANNEL_ID = the throwaway Bluesky channel)
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createTokenOwner } from '../src/auth/tokenOwner';
import { loadConfig } from '../src/config';
import { getGrantForUser } from '../src/db/accounts';
import { openDb } from '../src/db/db';
import { CREATE_POST, DELETE_POST, EDIT_POST, READ_POST } from '../src/buffer/documents';
import { request, type GatewayDeps } from '../src/buffer/gateway';

const PURPOSE = 'oauth-hold-test';
const DAY_MS = 86_400_000;
const MIN_RESTORE_LEAD_MS = 10 * 60_000;

type Post = { id: string; status: string; dueAt: string; text: string; shareMode: string };
type PostAction = { __typename: string; post?: Post; message?: string };
type DeleteResult = { __typename: string; id?: string; message?: string };

type HoldTestDeps = GatewayDeps & { channelId: string; log: (line: string) => void };

/** A step's assertion failed; the remaining steps are skipped and the post is deleted. */
class StepFailed extends Error {}

export async function main(deps: HoldTestDeps): Promise<boolean> {
  const { db, log } = deps;
  const users = db.prepare('SELECT id FROM users').all() as { id: number }[];
  if (users.length !== 1) {
    log(`Expected exactly 1 signed-in user, found ${users.length} users. Sign in once at /, then rerun.`);
    return false;
  }
  const grant = getGrantForUser(db, users[0]!.id);
  if (!grant) {
    log('The signed-in user has no grant. Sign in again, then rerun.');
    return false;
  }

  const lastLedgerId = (db.prepare('SELECT coalesce(max(id), 0) AS id FROM buffer_requests').get() as { id: number }).id;
  const call = <T>(document: string, variables: Record<string, unknown>) =>
    request<T>(deps, grant.id, document, variables, PURPOSE);

  let allPassed = true;
  const check = (name: string, pass: boolean, detail: string) => {
    log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
    if (!pass) {
      allPassed = false;
      throw new StepFailed(name);
    }
  };
  /** Checks __typename before any post field is read. */
  const succeeded = (name: string, result: PostAction): Post => {
    const ok = result.__typename === 'PostActionSuccess' && result.post !== undefined;
    check(name, ok, ok ? `status=${result.post!.status}` : `${result.__typename}: ${result.message ?? ''}`);
    return result.post!;
  };
  const readPost = async (id: string) => (await call<{ post: Post }>(READ_POST, { id })).post;

  const now = deps.now();
  const dueAt = new Date(Math.floor((now.getTime() + 200 * DAY_MS) / 60_000) * 60_000).toISOString();
  let postId: string | undefined;

  try {
    // 1. Create a far-future scheduled post.
    const created = await call<{ createPost: PostAction }>(CREATE_POST, {
      input: {
        channelId: deps.channelId,
        text: `Lastcall OAuth hold test ${now.toISOString()}`,
        mode: 'customScheduled',
        schedulingType: 'automatic',
        dueAt,
      },
    });
    postId = succeeded('1. createPost', created.createPost).id;
    // Lets the guard allow the final deletePost: this run created the post, so it is a sample.
    db.prepare('INSERT INTO sample_posts (user_id, post_id, created_at) VALUES (?, ?, ?)').run(
      users[0]!.id,
      postId,
      deps.now().toISOString(),
    );

    // 2. Read it back: text0 and dueAt0 are what every later step must preserve.
    const read0 = await readPost(postId);
    check('2. read after create', read0.status === 'scheduled', `status=${read0.status} dueAt=${read0.dueAt}`);
    const { text: text0, dueAt: dueAt0 } = read0;

    // 3. Hold: draft, resending the text just read.
    const held = await call<{ editPost: PostAction }>(EDIT_POST, { input: { id: postId, text: text0, saveToDraft: true } });
    succeeded('3. hold (editPost saveToDraft: true)', held.editPost);

    // 4. Read: confirms the hold, and is the re-read before restore.
    const read1 = await readPost(postId);
    check(
      '4. read after hold',
      read1.status === 'draft' && read1.text === text0 && read1.dueAt === dueAt0,
      `status=${read1.status} textSame=${read1.text === text0} dueAt=${read1.dueAt}`,
    );

    // 5. Restore at the original time, resending the text from step 4. Never within 10 minutes of now.
    if (Date.parse(dueAt0) - deps.now().getTime() < MIN_RESTORE_LEAD_MS) {
      check('5. restore', false, `refused: dueAt ${dueAt0} is past or within 10 minutes`);
    }
    const restored = await call<{ editPost: PostAction }>(EDIT_POST, {
      input: { id: postId, text: read1.text, saveToDraft: false, mode: 'customScheduled', dueAt: dueAt0 },
    });
    succeeded('5. restore (editPost saveToDraft: false)', restored.editPost);

    // 6. Read: scheduled again, same text, same time.
    const read2 = await readPost(postId);
    check(
      '6. read after restore',
      read2.status === 'scheduled' && read2.text === text0 && read2.dueAt === dueAt0 && read2.shareMode === 'customScheduled',
      `status=${read2.status} textSame=${read2.text === text0} dueAt=${read2.dueAt} shareMode=${read2.shareMode}`,
    );
  } catch (error) {
    if (!(error instanceof StepFailed)) {
      allPassed = false;
      // No post ID yet: Buffer may still have created the post before the transport or GraphQL failure.
      const stray = postId === undefined ? '; check the test channel for a stray post' : '';
      log(`FAIL  run stopped  (${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}${stray})`);
    }
  } finally {
    // 7. Always delete the test post once it exists.
    if (postId !== undefined) {
      try {
        const deleted = await call<{ deletePost: DeleteResult }>(DELETE_POST, { id: postId });
        const ok = deleted.deletePost.__typename === 'DeletePostSuccess';
        if (!ok) allPassed = false;
        log(`${ok ? 'PASS' : 'FAIL'}  7. deletePost  (${ok ? `id=${postId}` : `${deleted.deletePost.__typename}: ${deleted.deletePost.message ?? ''}; delete ${postId} by hand`})`);
      } catch (error) {
        allPassed = false;
        log(`FAIL  7. deletePost  (${error instanceof Error ? error.message : String(error)}; delete ${postId} by hand)`);
      }
    }
    const rows = db
      .prepare('SELECT count(*) AS n FROM buffer_requests WHERE purpose = ? AND id > ?')
      .get(PURPOSE, lastLedgerId) as { n: number };
    log(`ledger rows for this run: ${rows.n}`);
  }
  return allPassed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const channelId = process.env.CHANNEL_ID;
  if (!channelId) {
    console.error('Set CHANNEL_ID in .env to the throwaway Bluesky channel ID.');
    process.exit(1);
  }
  const config = loadConfig(process.env);
  const db = openDb(config.databasePath);
  const now = () => new Date();
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  // Its own token owner: the grant's refresh lease keeps it from racing a running server.
  const tokens = createTokenOwner({ db, fetch, now, tokenKey: config.tokenKey, config, sleep, ownerId: randomUUID() });
  const ok = await main({ db, fetch, now, tokens, sleep, channelId, log: console.log });
  db.close();
  process.exitCode = ok ? 0 : 1;
}
