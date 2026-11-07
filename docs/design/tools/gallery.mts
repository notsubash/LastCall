// Renders every app state with fictional data, so each can be screenshotted and audited. Not product code.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const R = new URL('../../../src/', import.meta.url).pathname;
const pages = await import(R + 'web/pages.tsx');
const tl = await import(R + 'web/timeline.tsx');
const { SettingsPage } = await import(R + 'web/settings.tsx');
const { FreezePage } = await import(R + 'web/freeze.tsx');
const { TryPage } = await import(R + 'web/try.tsx');
const { CoveragePage } = await import(R + 'web/coverage.tsx');

const now = new Date('2026-11-05T12:00:00Z');
const base = { channelName: 'tidewater.bsky.social', service: 'bluesky', timezone: 'Europe/London', channelDisconnected: false };
const ev = (tier: number, source: string, says: string, detail: string, raw: string) => ({ tier, source, says, detail, rawExcerpt: raw, fetchedAt: new Date('2026-11-05T11:58:00Z') });
const link = (url: string, verdict: string, evidence: unknown[], extra = {}) => ({
  displayUrl: url, ignored: false, evidence,
  verdict: { verdict, decidedAt: new Date('2026-11-05T11:59:00Z'), conflicts: [], tierUsed: 1, reason: null, ...extra },
});
const shop = 'https://lastcall-shop.subash-pandey.com/products/tidewater-cap';
const rows = [
  { ...base, postId: 'a', dueAt: '2026-11-06T09:00:00Z', excerpt: 'New this week: the Harbour Tee, back in every size. Soft, heavy cotton, made to last.', hosts: ['lastcall-shop.subash-pandey.com'], linkVerdicts: ['fresh'],
    links: [link('https://lastcall-shop.subash-pandey.com/products/harbour-tee', 'fresh', [ev(1, 'shopify-feed', 'available', 'in stock', 'available=true variants=1')])] },
  { ...base, postId: 'b', dueAt: '2026-11-06T12:30:00Z', excerpt: 'Last few Tidewater Caps. Get yours before the weekend.', hosts: ['lastcall-shop.subash-pandey.com'], linkVerdicts: ['stale'], staleReason: 'sold out',
    links: [link(shop, 'stale', [ev(1, 'shopify-feed', 'unavailable', 'all 1 variants sold out', 'available=false variants=1'), ev(2, 'jsonld', 'unavailable', 'availability: OutOfStock', '"availability":"https://schema.org/OutOfStock"')])] },
  { ...base, postId: 'c', channelName: 'tidewater.social', service: 'mastodon', dueAt: '2026-11-06T17:45:00Z', excerpt: "We're hiring a barista. Come and work by the water.", hosts: ['lastcall-shop.subash-pandey.com'], linkVerdicts: ['stale'], staleReason: 'job closed',
    hold: { id: 7, state: 'held', reason: 'job closed', originalDueAt: '2026-11-06T17:45:00Z', tagless: false, updatedAt: '2026-11-05T10:00:00Z' } },
  { ...base, postId: 'd', dueAt: '2026-11-07T08:15:00Z', excerpt: 'Our spring lookbook is up. Have a read.', hosts: ['www.instagram.com'], linkVerdicts: ['cant_check'] },
  { ...base, postId: 'e', dueAt: '2026-11-07T11:00:00Z', excerpt: 'Harbour Gig tickets are moving fast.', hosts: ['lastcall-shop.subash-pandey.com'], linkVerdicts: ['checking'] },
  { ...base, postId: 'f', dueAt: '2026-11-07T15:20:00Z', excerpt: 'Good morning from the shop. No link today, just the view.', hosts: [], linkVerdicts: [] },
  { ...base, postId: 'g', dueAt: '2026-11-08T10:00:00Z', excerpt: 'A very long link-heavy post about our autumn restock across every store with a lot of detail that wraps over several lines on a phone-width screen, so we can see what happens.', hosts: ['lastcall-shop.subash-pandey.com', 'a-really-long-subdomain.of-some-store.example.com'], linkVerdicts: [undefined], sample: true, mediaProblems: ['the image answered "not found"'] },
];
const zero = { Stale: 0, Held: 0, "Can't check": 0, Checking: 0, 'Not checked yet': 0, Fresh: 0, 'No link': 0 };
const full = { ...zero, Stale: 1, Held: 1, "Can't check": 1, Checking: 1, 'Not checked yet': 1, Fresh: 1, 'No link': 1 };
const sync = { lastSyncAt: new Date('2026-11-05T11:55:00Z'), nextSyncAt: new Date('2026-11-05T12:55:00Z'), nextCheckAt: new Date('2026-11-05T12:10:00Z'), lastSyncFailed: false };
const TL = (o: object) => tl.TimelinePage({ email: 'owner@tidewater.example', groups: tl.groupByDay(rows), summary: { counts: full, ...sync }, csrf: 'x', shopHost: 'lastcall-shop.subash-pandey.com', now, ...o });
const fresh = rows.slice(0, 1);
const coverage = { total: 9, readable: 7, hosts: [
  { host: 'www.instagram.com', links: 2, reads: "Can't check", cantCheckShare: 1, explanation: "instagram.com blocks automated checks, so we can't read these 2 links." },
  { host: 'lastcall-shop.subash-pandey.com', links: 6, reads: 'Platform feed', cantCheckShare: 0, explanation: "Lastcall reads stock or status from the platform's own feed." },
  { host: 'www.example.org', links: 1, reads: 'Page status only', cantCheckShare: 0, explanation: 'Lastcall can tell whether the page loads, but not its stock or status.' },
] };
const orgs = [{ id: 'o1', name: 'Tidewater Tees', upcoming: 35, frozen: 0 }, { id: 'o2', name: 'Harbour Events', upcoming: 4, frozen: 4 }];
const rules = [{ reason: 'sold out', action: 'hold', scopeHost: '' }];
const channels = [{ id: 'c1', name: 'tidewater.bsky.social', service: 'bluesky', disconnected: false }, { id: 'c2', name: 'tidewater.social', service: 'mastodon', disconnected: true }];
const activity = [{ at: '2026-11-05T10:00:00Z', message: 'Held "We\'re hiring a barista": job closed' }, { at: '2026-11-05T09:12:00Z', message: 'Restored "Harbour Tee" to its original time' }];

const G: Record<string, () => unknown> = {
  'signed-out': () => pages.SignedOutPage(),
  timeline: () => TL({}),
  'timeline-drawers': () => TL({}),
  'timeline-notice': () => TL({ notice: 'held' }),
  'timeline-calm': () => tl.TimelinePage({ email: 'owner@tidewater.example', groups: tl.groupByDay(fresh), summary: { counts: { ...zero, Fresh: 1 }, ...sync }, csrf: 'x', now }),
  'timeline-empty': () => tl.TimelinePage({ email: 'owner@tidewater.example', groups: [], summary: { counts: zero, ...sync }, csrf: 'x', now }),
  'timeline-loading': () => tl.TimelinePage({ email: 'owner@tidewater.example', groups: [], summary: { counts: zero, lastSyncFailed: false, syncing: true }, csrf: 'x', now }),
  'timeline-failed': () => tl.TimelinePage({ email: 'owner@tidewater.example', groups: tl.groupByDay(fresh), summary: { counts: { ...zero, Fresh: 1 }, ...sync, lastSyncFailed: true, rateLimitedMinutes: 4 }, csrf: 'x', now }),
  settings: () => SettingsPage({ rules, gateOpen: true, csrf: 'x', saved: true, defaultTimeZone: 'Europe/London' }),
  'settings-closed': () => SettingsPage({ rules: [], gateOpen: false, csrf: 'x', saved: false, digestTimeZone: 'Europe/London', defaultTimeZone: 'Europe/London' }),
  freeze: () => FreezePage({ orgs, csrf: 'x' }),
  'freeze-running': () => FreezePage({ orgs, csrf: 'x', run: { kind: 'freeze', done: 30, total: 35, skipped: 0, finished: false, cancelled: false } }),
  'freeze-empty': () => FreezePage({ orgs: [], csrf: 'x' }),
  try: () => TryPage({ channels, samples: 1, shopHost: 'lastcall-shop.subash-pandey.com', csrf: 'x', demoDown: false }),
  'try-none': () => TryPage({ channels: [], samples: 0, shopHost: 'lastcall-shop.subash-pandey.com', csrf: 'x', demoDown: true, error: 'Choose a channel first.' }),
  coverage: () => CoveragePage({ report: coverage }),
  'coverage-empty': () => CoveragePage({ report: { total: 0, readable: 0, hosts: [] } }),
  activity: () => pages.ActivityPage({ rows: activity }),
  'activity-empty': () => pages.ActivityPage({ rows: [] }),
  confirm: () => pages.ConfirmPage({ question: 'Hold this post?', excerpt: 'Last few Tidewater Caps. Get yours before the weekend.', channelName: 'tidewater.bsky.social', action: '/x', fields: {}, csrf: 'x', button: 'Hold this post' }),
  delete: () => pages.DeleteAccountPage({ held: [{ excerpt: "We're hiring a barista.", channelName: 'tidewater.social' }], csrf: 'x' }),
  deleted: () => pages.DeletedPage({ leftInDrafts: [{ excerpt: "We're hiring a barista.", channelName: 'tidewater.social' }], samplesLeft: 1 }),
  'sign-in-again': () => pages.SignInAgainPage(),
  unavailable: () => pages.BufferUnavailablePage(),
  'rate-limited': () => pages.RateLimitedPage({ retryAfterSec: 240 }),
  'not-found': () => pages.NotFoundPage(),
  error: () => pages.ServerErrorPage(),
  privacy: () => pages.PrivacyPage(),
  about: () => pages.AboutCheckerPage(),
};

// The demo shop, emails and the operator page, through the real code.
const { openDb } = await import(R + 'db/db.ts');
const { createShopApp } = await import(R + 'demo/shop.tsx');
const { renderEmail, renderDigest } = await import(R + 'notify/emails.tsx');
const { createApp } = await import(R + 'web/app.tsx');
const { attachGrant, insertPendingGrant } = await import(R + 'db/accounts.ts');
const { Hono } = await import(R + '../node_modules/hono/dist/index.js');
const { setSignedCookie } = await import(R + '../node_modules/hono/dist/helper/cookie/index.js');
const db = openDb(':memory:');
const shopApp = createShopApp({ db, now: () => now });
const SECRET = 'gallery-secret-0123456789abcdef-0123456789';
const cfg = { appBaseUrl: 'http://localhost:4177', sessionSecret: SECRET, tokenKey: Buffer.alloc(32, 7), shopHost: 'shop.example.com', operatorAccountId: 'op' };
const userId = attachGrant(db, insertPendingGrant(db, { access_token: 'a', refresh_token: 'r', expires_in: 3600 }, cfg.tokenKey, now), { id: 'op', email: 'op@example.com' }, now);
const signer = new Hono().get('/', async (c: any) => { await setSignedCookie(c, 'lc_session', `${userId}.0`, SECRET); return c.text(''); });
const cookie = (await signer.request('/')).headers.getSetCookie()[0]!.split(';')[0]!;
const appAll = createApp({ config: cfg, db, now: () => now, fetch, sleep: async () => {}, fetchPage: async () => ({ ok: false, error: 'network', redirects: [] }) } as any);
const line = { network: 'bluesky', channelName: 'tidewater.bsky.social', dueAtLocal: '6 Nov, 12:30', excerpt: 'Last few Tidewater Caps. Get yours before the weekend.', link: 'https://lastcall-shop.subash-pandey.com/products/tidewater-cap', reason: 'sold out', evidenceLine: 'shopify-feed: all 1 variants sold out', postId: 'p1', holdId: 7, matchKey: 'k' };
const base2 = 'https://lastcall.subash-pandey.com';
const HTML: Record<string, () => Promise<string> | string> = {
  'email-stale': () => renderEmail('stale', { post: line }, base2).html,
  'email-held': () => renderEmail('held', { post: line }, base2).html,
  'email-restored': () => renderEmail('restored', { post: line }, base2).html,
  'email-reconnect': () => renderEmail('reconnect', { heldPosts: [line] }, base2).html,
  'email-cant-restore': () => renderEmail('cant_restore', { post: line, why: 'No free slot in the next 14 days' }, base2).html,
  'email-heads-up': () => renderEmail('heads_up', { post: line }, base2).html,
  'email-media': () => renderEmail('media', { post: line, why: 'it answers HTTP 403' }, base2).html,
  'email-digest': () => renderDigest([{ event: 'stale', data: { post: line } }, { event: 'held', data: { post: line } }], base2).html,
  'shop-product': async () => (await shopApp.request('/products/lastcall-tee')).text(),
  'shop-hoodie': async () => (await shopApp.request('/products/two-tone-hoodie')).text(),
  'shop-gig': async () => (await shopApp.request('/events/harbour-gig')).text(),
  'shop-job': async () => (await shopApp.request('/jobs/barista')).text(),
  'shop-collection': async () => (await shopApp.request('/collections/summer')).text(),
  'shop-flaky': async () => (await shopApp.request('/flaky')).text(),
  operator: async () => (await appAll.request('/operator', { headers: { cookie } })).text(),
};

// A live page: the Stale sample is held on the third fetch.
let fetches = 0;
const sample = { ...rows[1], sample: true as const };
const liveRows = (held: boolean) => [{ ...rows[0], sample: true as const }, held ? { ...sample, hold: { id: 7, state: 'held', reason: 'sold out', originalDueAt: sample.dueAt, tagless: false, updatedAt: new Date(Date.now() - 500).toISOString() } } : sample];
const live = (held: boolean) => tl.TimelinePage({ email: 'o@t.example', groups: tl.groupByDay(liveRows(held)), summary: { counts: { ...zero, Fresh: 1, [held ? 'Held' : 'Stale']: 1 }, ...sync }, csrf: 'x', now: new Date() });

createServer(async (req, res) => {
  if (req.url === '/live-demo' || req.url === '/?live=1') {
    if (req.url === '/live-demo') fetches = 0; else fetches++;
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(String(await (live(fetches >= 3) as { toString(): unknown }).toString()));
  }
  const path = req.url!.slice(1);
  if (path.startsWith('fonts/')) { res.writeHead(200, { 'content-type': 'font/woff2' }); return res.end(readFileSync(R + 'web/' + path)); }
  if (path === '') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify([...Object.keys(G), ...Object.keys(HTML)])); }
  if (HTML[path]) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(await HTML[path]!()); }
  const page = G[path];
  if (!page) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(String(await (page() as { toString(): unknown }).toString()));
}).listen(4177, () => console.log('gallery on 4177'));
