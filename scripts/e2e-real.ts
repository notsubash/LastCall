// W3.9 (P3-12, P3-04): the real end-to-end run. Three test posts on the throwaway channel, 190 days ahead, linking
// to the public demo shop; Lastcall's own checks are routed to an in-process copy of the shop whose state this script
// sets. Scan → no action; sold out + job closed → exactly those posts held, content identical; back in stock →
// restored at their original times. Always deletes the posts. Real API: run only with the user's go-ahead.
//
//   npx tsx --env-file=.env scripts/e2e-real.ts      (CHANNEL_ID = the throwaway Bluesky channel; 9–11 requests)
import { randomUUID } from 'node:crypto';
import { connect, type AddressInfo } from 'node:net';
import { pathToFileURL } from 'node:url';
import { serve } from '@hono/node-server';
import { runAutoActions } from '../src/actions/autoActions';
import { createTokenOwner } from '../src/auth/tokenOwner';
import { createPosts, deletePosts } from '../src/buffer/client';
import { request, type GatewayDeps } from '../src/buffer/gateway';
import { loadConfig } from '../src/config';
import { route } from '../src/core/url/links';
import { getGrantForUser } from '../src/db/accounts';
import { openDb } from '../src/db/db';
import { heldTagFor } from '../src/db/holds';
import { upsertPosts } from '../src/db/queue';
import { createShopApp } from '../src/demo/shop';
import { checkerUserAgent, createFetcher } from '../src/fetcher/fetcher';
import { checkLink } from '../src/scheduler/checkJob';
import { toQueuePost } from '../src/sync/sync';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const MAX_REQUESTS = 30;
const DEFAULT_SHOP = 'https://lastcall-shop.subash-pandey.com';
const DEFAULT_IMAGE = 'https://raw.githubusercontent.com/github/explore/main/topics/javascript/javascript.png';

type Read = {
  id: string;
  status: string;
  dueAt: string;
  text: string;
  shareMode: string;
  tags: { id: string }[];
  assets: unknown;
  metadata: unknown;
};

/** The full read for comparing content before and after, aliased r0…: never used by the product. */
const e2eRead = (n: number) => {
  const aliases = Array.from({ length: n }, (_, i) => `r${i}`);
  const fields = aliases.map(
    (a) =>
      `  ${a}: post(input: { id: $${a} }) { id status dueAt text shareMode tags { id } ` +
      'assets { source mimeType ... on ImageAsset { image { altText } } } ' +
      'metadata { __typename ... on BlueskyPostMetadata { linkAttachment { url } } } }',
  );
  return `query E2ERead(${aliases.map((a) => `$${a}: PostId!`).join(', ')}) {\n${fields.join('\n')}\n}`;
};

export type E2EDeps = GatewayDeps & { channelId: string; shopOrigin: string; imageUrl: string; appBaseUrl: string; log: (line: string) => void };

/** A step's assertion failed; the remaining steps are skipped and the posts are deleted. */
class StepFailed extends Error {}

export async function main(deps: E2EDeps): Promise<boolean> {
  const { db, log } = deps;
  const users = db.prepare('SELECT id FROM users').all() as { id: number }[];
  if (users.length !== 1) {
    log(`Expected exactly 1 signed-in user, found ${users.length}. Sign in once at /, then rerun.`);
    return false;
  }
  const userId = users[0]!.id;
  const grant = getGrantForUser(db, userId);
  const channel = db.prepare('SELECT org_id FROM channels WHERE user_id = ? AND id = ?').get(userId, deps.channelId) as { org_id: string } | undefined;
  if (!grant || !channel) {
    log(grant ? 'CHANNEL_ID is not in the local cache. Open the app once so it syncs, then rerun.' : 'No grant. Sign in again, then rerun.');
    return false;
  }
  const orgId = channel.org_id;
  const shopHost = new URL(deps.shopOrigin).hostname;
  // The scoped hold rules below would also act on other cached posts linking the shop: refuse rather than touch them.
  const others = db
    .prepare("SELECT count(*) AS n FROM post_links pl JOIN posts p ON p.user_id = pl.user_id AND p.id = pl.post_id WHERE pl.user_id = ? AND p.left_queue_at IS NULL AND pl.match_key LIKE ?")
    .get(userId, `%://${shopHost}/%`) as { n: number };
  if (others.n > 0) {
    log(`${others.n} cached posts already link ${shopHost}. Delete them in Buffer and sync, then rerun.`);
    return false;
  }

  const ledgerMark = (db.prepare('SELECT coalesce(max(id), 0) AS id FROM buffer_requests').get() as { id: number }).id;
  const requestsSince = (mark: number) => (db.prepare('SELECT count(*) AS n FROM buffer_requests WHERE id > ?').get(mark) as { n: number }).n;

  // Lastcall's clock for checks and verdicts runs ahead of real time, so §8.4's 5-minute spacing costs no waiting.
  // Buffer calls keep the real clock (token expiry, ledger, the dueAt guard).
  let offset = 0;
  const lcNow = () => new Date(deps.now().getTime() + offset);
  const shop = createShopApp({ db, now: lcNow });
  let server!: ReturnType<typeof serve>;
  await new Promise<void>((resolve) => {
    server = serve({ fetch: shop.fetch, port: 0, hostname: '127.0.0.1' }, () => resolve());
  });
  const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const routed = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return fetch(url.hostname === shopHost ? `${local}${url.pathname}${url.search}` : url, init);
  }) as typeof fetch;
  const fetchPage = createFetcher({
    fetch: routed,
    now: lcNow,
    sleep: async (ms) => void (offset += ms),
    userAgent: checkerUserAgent(deps.appBaseUrl),
    allowPrivate: true,
  });
  const holdDeps = { db, gateway: deps, now: lcNow, autoHoldAllowed: () => true };
  const setDemo = (id: string, state: string) => db.prepare('UPDATE demo_items SET state = ? WHERE id = ?').run(state, id);
  const rules = db.prepare("SELECT reason, scope_host, action FROM rules WHERE user_id = ? AND scope_host = ?").all(userId, shopHost);
  for (const reason of ['sold out', 'job closed']) {
    db.prepare("INSERT OR REPLACE INTO rules (user_id, reason, scope_host, action) VALUES (?, ?, ?, 'hold')").run(userId, reason, shopHost);
  }
  setDemo('lastcall-tee', 'in_stock');
  setDemo('barista', 'open');

  let allPassed = true;
  const check = (name: string, pass: boolean, detail: string) => {
    log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (${detail})`);
    if (!pass) {
      allPassed = false;
      throw new StepFailed(name);
    }
  };
  const read = async (ids: string[]): Promise<Read[]> => {
    const data = await request<Record<string, Read>>(deps, grant.id, e2eRead(ids.length), Object.fromEntries(ids.map((id, i) => [`r${i}`, id])), 'e2e read');
    return ids.map((_, i) => data[`r${i}`]!);
  };
  const content = (p: Read) => JSON.stringify({ text: p.text, assets: p.assets, metadata: p.metadata });
  const keys: { matchKey: string; displayUrl: string }[] = [];
  /** One check of the run's links, then one automatic-actions pass limited to the run's own posts. */
  const round = async () => {
    for (const link of keys) await checkLink({ db, fetchPage, now: lcNow }, { ...link, checkerId: route(link.displayUrl) });
    await runAutoActions(holdDeps, new Set(ids));
  };

  const base = Math.floor((deps.now().getTime() + 190 * DAY_MS) / MINUTE_MS) * MINUTE_MS;
  const stamp = deps.now().toISOString();
  const specs = [
    { path: '/products/harbour-tee', image: false, label: 'A control (stays in stock)' },
    { path: '/products/lastcall-tee', image: true, label: 'B image, product goes sold out' },
    { path: '/jobs/barista', image: false, label: 'C job goes closed' },
  ];
  let ids: string[] = [];

  try {
    // 1. Create the three posts in one request.
    const created = await createPosts(
      deps,
      grant.id,
      userId,
      specs.map((s, i) => ({
        channelId: deps.channelId,
        text: `[Lastcall test] ${s.label} ${deps.shopOrigin}${s.path} ${stamp}`,
        schedulingType: 'automatic' as const,
        mode: 'customScheduled' as const,
        dueAt: new Date(base + i * MINUTE_MS).toISOString(),
        ...(s.image && { assets: [{ image: { url: deps.imageUrl, metadata: { altText: 'Lastcall e2e image' } } }] }),
      })),
      'e2e create',
    );
    ids = created.flatMap((r) => (r.ok ? [r.value.id] : []));
    check('1. create 3 posts', ids.length === 3, created.map((r) => (r.ok ? r.value.id : `${r.type}: ${r.message}`)).join(', '));

    // Snapshot, then cache them as a sync would (they're outside the 30-day sync window, D17).
    const before = await read(ids);
    check('1b. read back', before.every((p) => p.status === 'scheduled'), before.map((p) => p.status).join(','));
    const queued = before.map((p) =>
      toQueuePost({ id: p.id, channelId: deps.channelId, status: 'scheduled', dueAt: p.dueAt, shareMode: p.shareMode, text: p.text, tagIds: p.tags.map((t) => t.id), metadata: p.metadata }),
    );
    upsertPosts(db, userId, orgId, queued, `e2e-${randomUUID()}`, lcNow());
    for (const q of queued) q.links.forEach((l, i) => keys.push({ matchKey: q.linkKeys[i]!, displayUrl: l.url }));

    // 2. Scan: everything is fresh, nothing happens.
    const scanMark = (db.prepare('SELECT coalesce(max(id), 0) AS id FROM buffer_requests').get() as { id: number }).id;
    await round();
    check('2. scan makes no Buffer request', requestsSince(scanMark) === 0, `${requestsSince(scanMark)} requests`);

    // 3–4. Sold out and job closed → B and C held with their tags, A untouched, content identical.
    setDemo('lastcall-tee', 'sold_out');
    setDemo('barista', 'closed');
    offset += 6 * MINUTE_MS;
    await round();
    const held = await read(ids);
    const soldOut = heldTagFor(db, userId, orgId, 'held: sold out');
    const jobClosed = heldTagFor(db, userId, orgId, 'held: job closed');
    const tagIds = (p: Read) => p.tags.map((t) => t.id).sort().join(',');
    check('4a. A untouched', held[0]!.status === 'scheduled' && tagIds(held[0]!) === tagIds(before[0]!), `status=${held[0]!.status}`);
    check('4b. B held as sold out', held[1]!.status === 'draft' && soldOut !== undefined && held[1]!.tags.some((t) => t.id === soldOut), `status=${held[1]!.status}`);
    check('4c. C held as job closed', held[2]!.status === 'draft' && jobClosed !== undefined && held[2]!.tags.some((t) => t.id === jobClosed), `status=${held[2]!.status}`);
    check('4d. content identical after hold', held.every((p, i) => content(p) === content(before[i]!) && p.dueAt === before[i]!.dueAt), 'text, assets, metadata, dueAt');

    // 5. Back in stock and open → two Fresh checks 6 minutes apart → restored at the original times.
    setDemo('lastcall-tee', 'in_stock');
    setDemo('barista', 'open');
    offset += 6 * MINUTE_MS;
    await round();
    offset += 6 * MINUTE_MS;
    await round();
    const after = await read(ids);
    check('5a. all scheduled again', after.every((p) => p.status === 'scheduled'), after.map((p) => p.status).join(','));
    check('5b. original times', after.every((p, i) => p.dueAt === before[i]!.dueAt), after.map((p) => p.dueAt).join(','));
    check('5c. tags as before', after.every((p, i) => tagIds(p) === tagIds(before[i]!)), after.map(tagIds).join(' | '));
    check('5d. content identical after restore', after.every((p, i) => content(p) === content(before[i]!)), 'text, assets, metadata');
  } catch (error) {
    if (!(error instanceof StepFailed)) {
      allPassed = false;
      log(`FAIL  run stopped  (${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}; check the channel for stray posts)`);
    }
  } finally {
    // 6. Always delete what was created, and put the local state back.
    if (ids.length > 0) {
      try {
        const deleted = await deletePosts(deps, grant.id, userId, ids, 'e2e delete');
        const ok = deleted.every((r) => r.ok);
        if (!ok) allPassed = false;
        log(`${ok ? 'PASS' : 'FAIL'}  6. delete  (${ok ? ids.join(', ') : `delete ${ids.join(', ')} by hand`})`);
      } catch (error) {
        allPassed = false;
        log(`FAIL  6. delete  (${error instanceof Error ? error.message : String(error)}; delete ${ids.join(', ')} by hand)`);
      }
      // Nothing about the deleted posts stays to be emailed or shown later.
      const list = ids.map(() => '?').join(',');
      for (const table of ['notifications', 'buffer_writes', 'holds', 'post_links']) {
        db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND post_id IN (${list})`).run(userId, ...ids);
      }
      db.prepare(`DELETE FROM posts WHERE user_id = ? AND id IN (${list})`).run(userId, ...ids);
    }
    db.prepare('DELETE FROM rules WHERE user_id = ? AND scope_host = ?').run(userId, shopHost);
    for (const r of rules as { reason: string; scope_host: string; action: string }[]) {
      db.prepare('INSERT INTO rules (user_id, reason, scope_host, action) VALUES (?, ?, ?, ?)').run(userId, r.reason, r.scope_host, r.action);
    }
    setDemo('lastcall-tee', 'in_stock');
    setDemo('barista', 'open');
    await new Promise((resolve) => server.close(resolve));
    const n = requestsSince(ledgerMark);
    log(`Buffer requests this run: ${n}`);
    if (n > MAX_REQUESTS) {
      allPassed = false;
      log(`FAIL  more than ${MAX_REQUESTS} requests`);
    }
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
  // The user lock is per process: a server ticking on the same database could write for the same posts at once.
  const serverUp = await new Promise<boolean>((resolve) => {
    const socket = connect(config.port, '127.0.0.1');
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });
  if (serverUp) {
    console.error(`Something is listening on port ${config.port}. Stop the Lastcall server (npm run dev / npm start) first.`);
    process.exit(1);
  }
  const db = openDb(config.databasePath);
  const now = () => new Date();
  const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  // Its own token owner: the grant's refresh lease keeps it from racing a running server.
  const tokens = createTokenOwner({ db, fetch, now, tokenKey: config.tokenKey, config, sleep, ownerId: randomUUID() });
  const ok = await main({
    db,
    fetch,
    now,
    tokens,
    sleep,
    channelId,
    shopOrigin: process.env.E2E_SHOP_ORIGIN ?? DEFAULT_SHOP,
    imageUrl: process.env.TEST_IMAGE ?? DEFAULT_IMAGE,
    appBaseUrl: config.appBaseUrl,
    log: console.log,
  });
  db.close();
  process.exitCode = ok ? 0 : 1;
}
