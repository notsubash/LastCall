// The browser end-to-end world: the real app (routes, scheduler tick, hold engine, demo shop, outbox) against the mock
// Buffer API and mock token server, in one process. Nothing leaves the machine: linked pages are the in-process demo
// shop or a small fake web, chat webhooks and emails are captured. Test-only controls live under /__e2e/.
//
//   npx tsx e2e/server.ts <port>
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { runAutoActions } from '../src/actions/autoActions';
import { reconcile } from '../src/actions/holdEngine';
import { createTokenOwner } from '../src/auth/tokenOwner';
import type { Config } from '../src/config';
import { openDb } from '../src/db/db';
import type { FetchResult } from '../src/fetcher/fetcher';
import { sendChat, sendPending } from '../src/notify/outbox';
import { checkDueLinks } from '../src/scheduler/checkJob';
import { tick } from '../src/scheduler/tick';
import { createApp } from '../src/web/app';
import { createMemoryMailer } from '../test/support/memoryMailer';
import { createMockBuffer, type MockPost } from '../test/support/mockBuffer';
import { createMockTokenServer } from '../test/support/mockTokenServer';

const PORT = Number(process.argv[2] ?? 4400);
const BASE = `http://localhost:${PORT}`;
const SHOP_HOST = 'shop.localhost';
const DAY_MS = 86_400_000;

const config: Config = {
  clientId: 'e2e-client',
  clientSecret: 'e2e-client-secret',
  redirectUri: `${BASE}/auth/callback`,
  appBaseUrl: BASE,
  port: PORT,
  sessionSecret: 'e2e-session-secret-0123456789abcdef0123456789',
  tokenKey: Buffer.alloc(32, 9),
  databasePath: ':memory:',
  shopHost: SHOP_HOST,
  operatorAccountId: 'acct_fake_0001',
  resendApiKey: undefined,
  emailFrom: undefined,
};

/** The test clock: real time plus whatever /__e2e/advance has added. */
let offsetMs = 0;
const now = () => new Date(Date.now() + offsetMs);
const sleep = async () => {};

const db = openDb(':memory:');
const tokens = createMockTokenServer();
const buffer = createMockBuffer(tokens);
const mailer = createMemoryMailer();
const chat: { url: string; body: unknown }[] = [];

// The account: two organizations' worth of channels on one, a posting schedule, and a queue across 7 weeks.
const ORG = 'org_fake_0001';
const schedule = (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => ({ day, paused: false, times: ['09:00', '13:00', '18:30'] }));
buffer.state.organizations = [{ id: ORG, name: 'Harbour Studio' }];
buffer.state.channels = [
  { id: 'chan_bsky', orgId: ORG, name: 'harbour.bsky.social', service: 'bluesky', timezone: 'Europe/London', isDisconnected: false, postingSchedule: schedule },
  { id: 'chan_masto', orgId: ORG, name: '@harbour@mastodon.social', service: 'mastodon', timezone: 'Europe/London', isDisconnected: false, postingSchedule: schedule },
];
const shop = (path: string) => `https://${SHOP_HOST}${path}`;
const seed: [days: number, hour: number, channel: string, text: string][] = [
  [0.2, 0, 'chan_bsky', `Last few tees in the window ${shop('/products/lastcall-tee')}`],
  [0.5, 0, 'chan_masto', `Doors open tonight https://example.com/tonight`],
  [1, 9, 'chan_masto', `New hoodie colours are in ${shop('/products/two-tone-hoodie')}`],
  [2, 13, 'chan_bsky', `Gig night, grab a ticket ${shop('/events/lastcall-live')}`],
  [3, 18, 'chan_bsky', `We're hiring a barista ${shop('/jobs/barista')}`],
  [5, 9, 'chan_masto', `Read our story https://example.com/about`],
  [8, 13, 'chan_bsky', `Old page we moved https://example.com/gone`],
  [12, 9, 'chan_masto', `No link in this one, just a hello`],
  [18, 18, 'chan_bsky', `Cap season ${shop('/products/lastcall-cap')}`],
  [26, 13, 'chan_masto', `Night shift tee, back again ${shop('/products/night-shift-tee')}`],
  [29, 9, 'chan_bsky', `End of month roundup https://example.com/blog/roundup`],
  [9, 18, 'chan_masto', `Tees are back in the window ${shop('/products/lastcall-tee')}`],
  [15, 13, 'chan_bsky', `Last call for tees ${shop('/products/lastcall-tee')}`],
  [21, 9, 'chan_masto', `Hoodie weather ${shop('/products/two-tone-hoodie')}`],
];
buffer.state.posts = seed.map(([days, hour, channelId, text], i): MockPost => {
  const at = new Date(Date.now() + days * DAY_MS);
  if (days >= 1) at.setUTCHours(hour, 0, 0, 0);
  return {
    id: `post_seed_${i + 1}`,
    orgId: ORG,
    channelId,
    status: 'scheduled',
    dueAt: at.toISOString(),
    shareMode: 'customScheduled',
    text,
    tags: [],
    metadata: null,
    assets: [],
    updatedAt: new Date().toISOString(),
  };
});

/** Webhooks are captured; everything else is Buffer (API and token endpoint). */
const appFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (/^https:\/\/((ptb|canary)\.)?discord(app)?\.com\/api\/webhooks\/|^https:\/\/hooks\.slack\.com\//.test(url)) {
    chat.push({ url, body: JSON.parse(String(init?.body ?? 'null')) });
    return new Response(null, { status: 204 });
  }
  return buffer.fetch(input, init);
};

/** Linked pages: the demo shop in process; example.com answers 200, except /gone (404). */
let app: ReturnType<typeof createApp>;
const fetchPage = async (url: string): Promise<FetchResult> => {
  const host = URL.parse(url)?.hostname;
  if (host === SHOP_HOST) {
    const res = await app.request(url, { headers: { host: SHOP_HOST } });
    return { ok: true, status: res.status, url, finalUrl: url, redirects: [], contentType: res.headers.get('content-type') ?? '', body: await res.text() };
  }
  const gone = new URL(url).pathname === '/gone';
  const body = gone ? '<!doctype html><title>Not found</title>' : '<!doctype html><title>Example</title><p>Hello</p>';
  return { ok: true, status: gone ? 404 : 200, url, finalUrl: url, redirects: [], contentType: 'text/html', body };
};

const owner = createTokenOwner({ db, fetch: appFetch, now, tokenKey: config.tokenKey, config, sleep, ownerId: 'e2e' });
const holdDeps = { db, gateway: { db, fetch: appFetch, now, tokens: owner, sleep }, now };
let demoChecks: Promise<void>[] = [];
app = createApp({
  config,
  db,
  fetch: appFetch,
  now,
  tokens: owner,
  sleep,
  fetchPage,
  autoHoldAllowed: () => true,
  onDemoChecked: (job) => void demoChecks.push(job),
});

const runTick = () =>
  tick({
    ...holdDeps,
    checkDueLinks: async () => {
      await checkDueLinks({ db, fetchPage, now });
    },
    autoActions: () => runAutoActions({ ...holdDeps, autoHoldAllowed: () => true }),
    reconcile: async () => {
      await reconcile(holdDeps, { olderThanMs: 60_000 });
    },
    sendEmails: async () => {
      await sendPending({ db, mailer, appBaseUrl: BASE, now });
      await sendChat({ db, fetch: appFetch, tokenKey: config.tokenKey, appBaseUrl: BASE, now });
    },
  });

const controls = new Hono();
// Buffer's consent screen: approve at once, as a user clicking Approve would.
controls.get('/__e2e/authorize', (c) => {
  const q = new URL(c.req.url).searchParams;
  const code = tokens.issueCode(q.get('code_challenge') ?? '');
  return c.redirect(`${q.get('redirect_uri')}?${new URLSearchParams({ code, state: q.get('state') ?? '' })}`, 302);
});
controls.post('/__e2e/tick', async (c) => {
  await runTick();
  await Promise.all(demoChecks);
  demoChecks = [];
  return c.json({ ok: true });
});
controls.post('/__e2e/settle', async (c) => {
  await Promise.all(demoChecks);
  demoChecks = [];
  return c.json({ ok: true });
});
controls.post('/__e2e/advance', (c) => {
  offsetMs += Number(new URL(c.req.url).searchParams.get('minutes') ?? 0) * 60_000;
  return c.json({ now: now().toISOString() });
});
// The user changes a post in Buffer itself: its words, its state (scheduling a draft by hand) or its time.
controls.post('/__e2e/edit', async (c) => {
  const { id, text, status, dueAt } = (await c.req.json()) as { id: string; text?: string; status?: 'scheduled' | 'draft'; dueAt?: string };
  const post = buffer.state.posts.find((p) => p.id === id);
  if (!post) return c.json({ error: 'no such post' }, 404);
  if (text !== undefined) post.text = text;
  if (status) post.status = status;
  if (dueAt) post.dueAt = dueAt;
  post.updatedAt = now().toISOString();
  return c.json({ ok: true });
});
controls.get('/__e2e/state', (c) =>
  c.json({
    now: now().toISOString(),
    posts: buffer.state.posts,
    requests: buffer.requests.map((r) => r.operation),
    ledger: (db.prepare('SELECT count(*) AS n FROM buffer_requests').get() as { n: number }).n,
    chat,
    emails: mailer.sent.map((e) => ({ to: e.to, subject: e.subject })),
  }),
);
controls.all('*', (c) => app.fetch(c.req.raw));

serve({ fetch: controls.fetch, port: PORT }, () => console.log(`e2e world on ${BASE}`));
