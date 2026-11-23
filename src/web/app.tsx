import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Database } from 'better-sqlite3';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie, setSignedCookie } from 'hono/cookie';
import type { Config } from '../config';
import { authorizeUrl, exchangeCode, OAuthError } from '../auth/oauth';
import { challengeFor, createState, createVerifier } from '../auth/pkce';
import { open, seal } from '../auth/seal';
import type { TokenOwner } from '../auth/tokenOwner';
import { runAutoActions, samplesPausedUntil } from '../actions/autoActions';
import { matchKey } from '../core/url/links';
import { cancelRun, currentRun, endRun, startFreeze, startUnfreeze } from '../actions/freeze';
import { hold, NOT_HELD, restore, swapLink, type HoldDeps, type SwapRefusal } from '../actions/holdEngine';
import { createSample, deleteSamples, MAX_SAMPLES, type SampleOutcome } from '../actions/samples';
import { withUserLock } from '../actions/userLock';
import { ACCOUNT } from '../buffer/documents';
import { BufferError, RateLimitedError, request, SignInAgainError } from '../buffer/gateway';
import { syncIntervalFor } from '../core/budget/budget';
import { isKnownTimeZone } from '../core/schedule/slots';
import { attachGrant, deleteGrant, deleteUserData, endSessions, getUser, insertPendingGrant, type TokenPair } from '../db/accounts';
import { linkHistory, listActivity, listIgnoredLinks } from '../db/activity';
import { digestTimeZone, emailOff, listRules, listWebhooks, setDigestTimeZone, setEmailOff, setRule, setTimeZone, setWebhook, timeZone, type TeamKind } from '../db/rules';
import { maskWebhook, postWebhook, webhookKind } from '../notify/webhook';
import { enqueueWelcome } from '../notify/outbox';
import { countView, pageOf } from '../db/usage';
import { makeShopLinksDue, nextCheckAt, queuedPostsWithLink, userLinkKeys } from '../db/checks';
import { holdStats } from '../db/insights';
import { freezablePostIds, frozenHoldIds, getHold } from '../db/holds';
import { ignoreLink, ignoreLinks, listOrganizations, listTimeline, liveSampleIds, postSummary, saveOrganizations, watchLink, watchLinks, type TimelineRow } from '../db/queue';
import { createShopApp } from '../demo/shop';
import { copyCode, demoPath } from '../demo/toggles';
import { checkerUserAgent, type FetchResult } from '../fetcher/fetcher';
import { checkLinksNow } from '../scheduler/checkJob';
import { appOpenSyncWaitMs, currentBudget, maybeAppOpenSync } from '../scheduler/tick';
import { isSyncing, syncUser } from '../sync/sync';
import { ActivityPage, windowStart } from './activity';
import { DOC_SLUGS, DocsPage } from './docs';
import { AboutPage, AiPage, CookiesPage, TermsPage } from './policies';
import { coverageReport, healthDays, InsightsPage, linkHealth, queueInsights, type InsightsFilter, type Period } from './coverage';
import { LIVE_SCRIPT } from './live';
import { createOperatorApp } from './operator';
import {
  AboutCheckerPage,
  BufferUnavailablePage,
  RateLimitedPage,
  ConfirmPage,
  DeleteAccountPage,
  DeletedPage,
  NotFoundPage,
  PrivacyPage,
  ServerErrorPage,
  setSiteUrl,
  UI_SCRIPT,
  SignInAgainPage,
  SignInProblemPage,
  RAIL_COOKIE,
  type NavKey,
  type Shell,
  VIEW_COOKIE,
  THEME_COOKIE,
  waitMinutes,
} from './pages';
import { DEMO_CSS, DEMO_JS, DEMO_KIT_CSS } from './demo';
import { SignedOutPage } from './home';
import { ProofPage } from './proof';
import { ICON_SPRITE } from './icons';
import { csrfToken, readSession, SESSION_COOKIE, verifyCsrf } from './session';
import { HUSH_HOURS, REASONS, ruleField, SettingsPage, type WebhookView } from './settings';
import { BADGES, badgeFor, checkWaitMs, demoShopDown, groupByDay, TimelinePage, type Badge, type NoticeCode } from './timeline';
import { TryPage, type TryPart } from './try';

export type AppDeps = {
  config: Config;
  db: Database;
  fetch: typeof fetch;
  now: () => Date;
  tokens: TokenOwner;
  sleep: (ms: number) => Promise<void>;
  /** The polite fetcher, for the operator's "Check now". */
  fetchPage: (url: string) => Promise<FetchResult>;
  /** Spec §13.4: whether the accuracy gate lets users turn automatic holds on. Closed when not given. */
  autoHoldAllowed?: () => boolean;
  /** Tests only: receives each demo toggle's check, to await it. */
  onDemoChecked?: (job: Promise<void>) => void;
  /** Tests only: receives each freeze or unfreeze run, to await it. */
  onFreezeRun?: (job: Promise<void>) => void;
};

const fontFile = (name: string) => readFileSync(new URL(`./fonts/${name}`, import.meta.url));
const FONTS = new Map(['sofia-sans.woff2'].map((name) => [name, fontFile(name)]));
const BRAND_IMAGES = new Map(
  ['lastcall-mark-dark-64.png', 'apple-touch-icon.png', 'lastcall-avatar-1024.png'].map((name) => [name, readFileSync(new URL(`./static/brand/${name}`, import.meta.url))]),
);

const OAUTH_COOKIE = 'lc_oauth';
const OAUTH_COOKIE_OPTS = { httpOnly: true, secure: true, sameSite: 'Lax', path: '/auth' } as const;
const SESSION_MAX_AGE = 2_592_000; // 30 days
const MAX_BODY_BYTES = 64 * 1024;
const ACTIVITY_PAGE_ROWS = 100;

const SIGN_IN_EXPIRED = () => <SignInProblemPage heading="Sign-in expired, try again" detail="The sign-in link is good for 10 minutes, and once." />;
const SIGN_IN_CANCELLED = () => <SignInProblemPage heading="Sign-in cancelled" detail="You didn’t give Lastcall access to Buffer, so you’re not signed in." />;
const SIGN_IN_FAILED = () => <SignInProblemPage heading="Sign-in failed, try again" detail="Buffer didn’t finish signing you in." />;

/** Opens the sealed `{state, verifier}`; undefined if missing, tampered or malformed. */
function readOAuthCookie(raw: string | undefined, key: Buffer): { state: string; verifier: string } | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(open(raw, key)) as unknown;
    if (typeof value !== 'object' || value === null) return undefined;
    const { state, verifier } = value as Record<string, unknown>;
    if (typeof state !== 'string' || typeof verifier !== 'string' || !state || !verifier) return undefined;
    return { state, verifier };
  } catch {
    return undefined;
  }
}

function sameString(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Search engines may read the public pages; nothing behind sign-in, and no action or confirmation page. */
const ROBOTS = ['User-agent: *', ...['/auth/', '/try', '/settings', '/account/', '/confirm', '/activity', '/insights', '/operator', '/freeze'].map((path) => `Disallow: ${path}`), ''].join('\n');

const sha256 = (script: string) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
/**
 * The app's Content Security Policy. Scripts: this site's files and the two inline scripts every page may carry, by
 * exact hash (no 'unsafe-inline'). Styles stay inline (one stylesheet per page, and style attributes). Forms post here,
 * or to Buffer's sign-in. Nothing frames the app: its forms act on Buffer posts.
 */
const APP_CSP = [
  "default-src 'self'",
  `script-src 'self' ${sha256(UI_SCRIPT)} ${sha256(LIVE_SCRIPT)}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self' https://auth.buffer.com",
  "frame-ancestors 'none'",
].join('; ');
/** The demo shop runs no script at all: inline styles, its own images, forms back to itself. */
const SHOP_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  setSiteUrl(deps.config.appBaseUrl);
  const gateway = { db: deps.db, fetch: deps.fetch, now: deps.now, tokens: deps.tokens, sleep: deps.sleep };
  const holdDeps: HoldDeps = { db: deps.db, gateway, now: deps.now };
  const gateOpen = () => deps.autoHoldAllowed?.() ?? false;

  // FR-I4: a toggle makes the item's links due at once (so a tick sees it even if this check fails), then checks
  // them and runs the automatic actions for their posts. One demo check at a time, in toggle order.
  // A toggle of an item that already has a check waiting adds nothing: that check will see the latest state.
  let demoChecks = Promise.resolve();
  const queuedItems = new Set<string>();
  const onDemoChange = (id: string) => {
    const { db, now } = deps;
    const keys = makeShopLinksDue(db, deps.config.shopHost, demoPath(id), now());
    if (queuedItems.has(id)) return;
    queuedItems.add(id);
    const job = demoChecks.then(async () => {
      queuedItems.delete(id);
      const postIds = await checkLinksNow({ db, fetchPage: deps.fetchPage, now }, keys);
      if (postIds.length > 0) await runAutoActions({ ...holdDeps, autoHoldAllowed: gateOpen }, new Set(postIds));
    });
    demoChecks = job.catch((err: unknown) => console.error(`Demo check failed: ${errorLabel(err)}`));
    deps.onDemoChecked?.(demoChecks);
  };

  // "Check links now": when each user last asked, in memory. A restart forgets it, which costs at most one early check.
  const checkedNowAt = new Map<number, number>();
  const swappedAt = new Map<number, number>();
  /** When each user last sent a chat webhook a test message (ADR-0012). */
  const testedAt = new Map<number, number>();

  // The demo shop answers on its own host, and only there; nothing else is served on it.
  const shop = createShopApp({ db: deps.db, now: deps.now, onDemoChange });
  // Every form here is a few fields, and some take no sign-in (theme, rail, the shop's toggles): a body over 64 KB is
  // refused before it's read, so nobody can make the server hold a huge one in memory.
  app.use('*', bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.text('Request too large', 413) }));
  /**
   * A signed-out view of a page that exists, counted by page and day only (Privacy: no cookies, no trackers).
   * Best effort: a count that can't be written never costs the visitor their page.
   */
  const countPublicView = (c: Context, res: Response, onShop: boolean) => {
    if (c.req.method !== 'GET' || res.status !== 200 || !res.headers.get('content-type')?.startsWith('text/html')) return;
    if (getCookie(c, SESSION_COOKIE) !== undefined) return;
    try {
      countView(deps.db, pageOf(new URL(c.req.url).pathname, onShop), deps.now());
    } catch {}
  };
  app.use('*', async (c, next) => {
    const host = c.req.header('host')?.replace(/:\d+$/, '').toLowerCase();
    if (host !== undefined && host === deps.config.shopHost) {
      const res = await shop.fetch(c.req.raw);
      res.headers.set('content-security-policy', SHOP_CSP);
      countPublicView(c, res, true);
      return res;
    }
    await next();
    c.res.headers.set('content-security-policy', APP_CSP);
    countPublicView(c, c.res, false);
  });
  app.notFound((c) => c.html(<NotFoundPage />, 404));
  app.onError((err, c) => {
    console.error(`Request failed: ${errorLabel(err)}`);
    return c.html(<ServerErrorPage />, 500);
  });
  // Dark is the default; a visitor who picks light gets it stamped on <html> of every page, and a folded rail likewise.
  app.use('*', async (c, next) => {
    await next();
    const light = getCookie(c, THEME_COOKIE) === 'light';
    const folded = getCookie(c, RAIL_COOKIE) === 'collapsed';
    if ((!light && !folded) || !c.res.headers.get('content-type')?.startsWith('text/html')) return;
    const attrs = `${light ? ' data-theme="light"' : ''}${folded ? ' data-rail="collapsed"' : ''}`;
    const html = (await c.res.text()).replace('<html lang="en">', `<html lang="en"${attrs}>`);
    c.res = new Response(html, c.res);
  });
  /**
   * Where a theme or rail switch without script sends you back: the very page you were on (its Referer on this host,
   * query and all, so the calendar stays the calendar), else the form's `back`, else the timeline. A path on this site
   * only: one leading slash, then visible ASCII. Browsers drop tabs and newlines from URLs, so "/\t/evil.example"
   * would otherwise reach //evil.example.
   */
  const wayBack = async (c: Context): Promise<string> => {
    const local = (path: unknown): path is string => typeof path === 'string' && /^\/(?![/\\])[\x21-\x7e]*$/.test(path);
    try {
      const from = new URL(c.req.header('referer') ?? '');
      if (from.host === c.req.header('host') && local(from.pathname + from.search)) return from.pathname + from.search;
    } catch {}
    const back = (await c.req.parseBody())['back'];
    return local(back) ? back : '/';
  };
  // Without script, the rail's button posts here; with it, the page folds the rail itself and sets the same cookie.
  app.post('/rail', async (c) => {
    const back = await wayBack(c);
    if (getCookie(c, RAIL_COOKIE) === 'collapsed') deleteCookie(c, RAIL_COOKIE, { path: '/' });
    else setCookie(c, RAIL_COOKIE, 'collapsed', { path: '/', sameSite: 'Lax', secure: true, maxAge: 31_536_000 });
    return c.redirect(back, 303);
  });
  app.post('/theme', async (c) => {
    const back = await wayBack(c);
    const theme = (await c.req.parseBody())['theme'];
    if (theme === 'light') setCookie(c, THEME_COOKIE, theme, { path: '/', sameSite: 'Lax', secure: true, maxAge: 31_536_000 });
    else deleteCookie(c, THEME_COOKIE, { path: '/' });
    return c.redirect(back, 303);
  });
  app.get('/icons.svg', (c) =>
    c.body(new Uint8Array(ICON_SPRITE), 200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=31536000, immutable' }),
  );
  app.get('/demo.js', (c) => c.body(new Uint8Array(DEMO_JS), 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' }));
  app.get('/demo.css', (c) => c.body(new Uint8Array(DEMO_CSS), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' }));
  app.get('/kit/stageshow.css', (c) => c.body(new Uint8Array(DEMO_KIT_CSS), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' }));
  app.get('/health', (c) => c.json({ ok: true }));
  app.get('/robots.txt', (c) => c.text(ROBOTS));
  // The brand images the emails and home screens use (src/web/static/brand), cached for a day.
  app.get('/brand/:file{[a-z0-9-]+\.png}', (c) => {
    const image = BRAND_IMAGES.get(c.req.param('file'));
    if (!image) return c.notFound();
    return c.body(new Uint8Array(image), 200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' });
  });
  app.get('/fonts/:file', (c) => {
    const font = FONTS.get(c.req.param('file'));
    if (!font) return c.notFound();
    return c.body(new Uint8Array(font), 200, { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' });
  });
  /** A public page's frame: inside the app's rail when signed in, so a help page never swaps the whole screen. */
  const shellFor = async (c: Context, nav: NavKey): Promise<Shell | undefined> => {
    const session = await readSession(c, deps);
    return session ? { nav, email: session.user.email } : undefined;
  };
  const optional = (shell: Shell | undefined) => (shell ? { shell } : {});
  app.get('/privacy', async (c) => c.html(<PrivacyPage {...optional(await shellFor(c, 'info'))} />));
  app.get('/about-checker', async (c) => c.html(<AboutCheckerPage userAgent={checkerUserAgent(deps.config.appBaseUrl)} {...optional(await shellFor(c, 'info'))} />));
  app.get('/about', async (c) => c.html(<AboutPage {...optional(await shellFor(c, 'info'))} />));
  app.get('/proof', async (c) => c.html(<ProofPage {...optional(await shellFor(c, 'info'))} />));
  app.get('/terms', async (c) => c.html(<TermsPage {...optional(await shellFor(c, 'info'))} />));
  app.get('/cookies', async (c) => c.html(<CookiesPage {...optional(await shellFor(c, 'info'))} />));
  app.get('/ai-transparency', async (c) => c.html(<AiPage {...optional(await shellFor(c, 'info'))} />));
  app.get('/docs', (c) => c.redirect(`/docs/${DOC_SLUGS[0]}`, 302));
  app.get('/docs/:slug', async (c) =>
    DOC_SLUGS.includes(c.req.param('slug')) ? c.html(<DocsPage slug={c.req.param('slug')} userAgent={checkerUserAgent(deps.config.appBaseUrl)} {...optional(await shellFor(c, 'docs'))} />) : c.notFound(),
  );

  app.get('/', async (c) => {
    const { db, now } = deps;
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage signedOut={c.req.query('signed_out') === '1'} />);
    const { user, grant } = session;
    if (grant.status === 'needs_reconnect') return c.html(<SignInAgainPage />);

    // An app open syncs at most every 5 minutes; a failure still shows the cached timeline. A live reload (the page
    // refreshing itself) never syncs: it costs 0 Buffer requests however long the tab stays open.
    let syncFailed = false;
    let rateLimitedMinutes: number | undefined;
    if (c.req.query('live') !== '1') {
      try {
        await maybeAppOpenSync({ db, gateway, now }, user.id);
      } catch (err) {
        if (err instanceof SignInAgainError) return c.html(<SignInAgainPage />);
        console.error(`App-open sync failed: ${errorLabel(err)}`);
        if (err instanceof RateLimitedError) rateLimitedMinutes = waitMinutes(err.retryAfterSec);
        else syncFailed = true;
      }
    }

    // The view you picked is remembered, so the rail's Timeline (and every redirect to /) opens it again
    const asked = c.req.query('view');
    // Only a page you open remembers its view: the live refresh and the calendar's month swaps (live=1) only read it,
    // or one landing after you switched would switch you back
    const live = c.req.query('live') === '1';
    if (asked === 'calendar' && !live) setCookie(c, VIEW_COOKIE, 'calendar', { path: '/', sameSite: 'Lax', secure: true, maxAge: 31_536_000 });
    if (asked === 'list' && !live) deleteCookie(c, VIEW_COOKIE, { path: '/' });
    // A post's evidence lives in the list: "Show evidence" from a calendar card opens it there, and keeps the calendar remembered
    const evidence = c.req.query('evidence');
    const view = !evidence && (asked === 'calendar' || (asked !== 'list' && getCookie(c, VIEW_COOKIE) === 'calendar')) ? 'calendar' : 'list';
    const month = c.req.query('month');
    const rows = withRestoreWait(db, user.id, listTimeline(db, user.id), now());
    const counts = Object.fromEntries(BADGES.map((b) => [b, 0])) as Record<Badge, number>;
    for (const row of rows) counts[badgeFor(row)] += 1;
    const sync = syncTimes(db, user.id, now());
    return c.html(
      <TimelinePage
        email={user.email}
        groups={groupByDay(rows)}
        summary={{
          counts,
          ...sync,
          nextCheckAt: nextCheckAt(db, user.id),
          lastSyncFailed: syncFailed || sync.lastSyncFailed,
          ...(rateLimitedMinutes !== undefined && { rateLimitedMinutes }),
          syncing: isSyncing(user.id),
        }}
        now={now()}
        shopHost={deps.config.shopHost}
        csrf={csrfToken(deps.config.sessionSecret, user.id, user.sessionEpoch)}
        notice={c.req.query('notice')}
        {...(/^\d{1,5}$/.test(c.req.query('n') ?? '') && { noticeCount: Number(c.req.query('n')) })}
        view={view}
        {...(month && { month })}
        {...(c.req.query('evidence') && { openEvidence: c.req.query('evidence') })}
        checkWait={checkWaitMs(checkedNowAt.get(user.id), now())}
        timeZone={timeZone(db, user.id)}
      />,
    );
  });

  app.get('/activity', async (c) => {
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage />);
    const userId = session.user.id;
    const now = deps.now();
    return c.html(
      <ActivityPage
        // A day early: in a zone ahead of UTC, the oldest bar's day starts before UTC's
        links={linkHistory(deps.db, userId, new Date(windowStart(now).getTime() - 86_400_000))}
        ignored={listIgnoredLinks(deps.db, userId)}
        rows={listActivity(deps.db, userId, ACTIVITY_PAGE_ROWS)}
        now={now}
        showAll={c.req.query('show') === 'all'}
        csrf={csrfToken(deps.config.sessionSecret, session.user.id, session.user.sessionEpoch)}
        notice={c.req.query('notice')}
        zone={timeZone(deps.db, userId)}
      />,
    );
  });

  app.get('/insights', async (c) => {
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage />);
    const userId = session.user.id;
    const now = deps.now();
    // Filters: one channel or all, the next and last 7 or 30 days. An unknown channel or period is the default.
    const channels = (deps.db.prepare('SELECT id, name, service FROM channels WHERE user_id = ? ORDER BY name, id').all(userId) as InsightsFilter['channels']);
    const channel = channels.find((ch) => ch.id === c.req.query('channel'))?.id;
    const days: Period = c.req.query('days') === '7' ? 7 : 30;
    const since = windowStart(now, days);
    const rows = listTimeline(deps.db, userId, channel);
    const watched = linkHistory(deps.db, userId, since, channel);
    return c.html(
      <InsightsPage
        report={coverageReport(rows)}
        queue={queueInsights(rows, now, days)}
        stats={holdStats(deps.db, userId, since, channel)}
        health={linkHealth(watched)}
        healthDays={healthDays(watched, now, days)}
        checks={watched.reduce((n, l) => n + l.checks.length, 0)}
        rows={rows}
        loading={rows.length === 0 && isSyncing(userId) && channel === undefined}
        now={now}
        filter={{ channels, ...(channel && { channel }), days }}
      />,
    );
  });
  app.get('/coverage', (c) => c.redirect('/insights', 301));

  /** The session behind a form with a valid CSRF token, or the 403 to send. */
  const formSession = async (c: Context) => {
    const session = await readSession(c, deps);
    if (!session) return c.text('Forbidden', 403);
    const form = await c.req.parseBody();
    const csrf = typeof form.csrf === 'string' ? form.csrf : undefined;
    const { id, sessionEpoch } = session.user;
    if (!verifyCsrf(deps.config.sessionSecret, id, sessionEpoch, csrf)) return c.text('Forbidden', 403);
    return session;
  };

  /** Runs a Buffer action; a lost grant or an unavailable Buffer becomes the page to show instead. */
  const bufferAction = async <T,>(c: Context, run: () => Promise<T>): Promise<T | Response> => {
    try {
      return await run();
    } catch (err) {
      if (err instanceof SignInAgainError) return c.html(<SignInAgainPage />);
      if (err instanceof RateLimitedError) return c.html(<RateLimitedPage retryAfterSec={err.retryAfterSec} />, 503);
      if (err instanceof BufferError) {
        console.error(`Buffer action failed: ${errorLabel(err)}`);
        return c.html(<BufferUnavailablePage />, 502);
      }
      throw err;
    }
  };

  /** A timeline form sent from the calendar says so, and its answer comes back to the calendar. */
  /** Back to the view a form came from: the calendar, on the month it showed. */
  const viewQuery = async (c: Context) => {
    const form = await c.req.parseBody();
    if (form['view'] !== 'calendar') return '';
    const month = typeof form['month'] === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(form['month']) ? `month=${form['month']}&` : '';
    return `view=calendar&${month}`;
  };

  /** Runs a hold or restore and redirects with its notice to the post it acted on; an unknown post or hold is a 404. */
  const act = async (c: Context, run: (userId: number) => Promise<NoticeCode | 'not_found'>, postId: (userId: number) => string | undefined) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const notice = await bufferAction(c, () => run(session.user.id));
    if (notice instanceof Response) return notice;
    if (notice === 'not_found') return c.notFound();
    const post = postId(session.user.id);
    return c.redirect(`/?${await viewQuery(c)}notice=${notice}${post ? `#live-post-${post}` : ''}`, 303);
  };

  // Checks the user's own links now instead of at their next due time, at most once every 5 minutes per user. The
  // check itself makes no Buffer request (the fetcher's per-domain politeness still applies); the automatic actions
  // then run for this user's posts only, as after the demo toggle.
  // Sync with Buffer: an app-open sync on request, sharing its 5-minute pause and the budget's say (FR-B3, ADR-0007),
  // so it never adds to a user's daily requests beyond what reloading would. 1 request per organization and page.
  app.post('/sync', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const view = await viewQuery(c);
    const outcome = await bufferAction(c, () => maybeAppOpenSync({ db: deps.db, gateway, now: deps.now }, session.user.id, { trigger: 'manual' }));
    if (outcome instanceof Response) return outcome;
    const notice = { synced: 'synced', recent: 'sync_wait', paused: 'sync_paused' } as const;
    return c.redirect(`/?${view}notice=${notice[outcome]}`, 303);
  });

  app.post('/check', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const { db, now } = deps;
    const userId = session.user.id;
    const view = await viewQuery(c);
    if (checkWaitMs(checkedNowAt.get(userId), now()) > 0) return c.redirect(`/?${view}notice=check_wait`, 303);
    checkedNowAt.set(userId, now().getTime());
    const keys = userLinkKeys(db, userId);
    await checkLinksNow({ db, fetchPage: deps.fetchPage, now }, keys, userId);
    const mine = new Set(keys.flatMap((key) => queuedPostsWithLink(db, key).filter((p) => p.userId === userId).map((p) => p.postId)));
    if (mine.size > 0) await runAutoActions({ ...holdDeps, autoHoldAllowed: gateOpen }, mine, userId);
    return c.redirect(`/?${view}notice=checked&n=${keys.length}`, 303);
  });

  app.post('/posts/:id/hold', (c) =>
    act(c, async (userId) => {
      const [outcome] = await hold(holdDeps, userId, [c.req.param('id')], 'manual');
      if (outcome!.kind === 'held') return 'held';
      if (outcome!.kind !== 'skipped') return 'failed';
      return outcome!.why === 'not found' ? 'not_found' : HOLD_SKIPPED[outcome!.why];
    }, () => c.req.param('id')),
  );

  app.post('/holds/:id{[0-9]+}/restore', (c) =>
    act(c, async (userId) => {
      const [outcome] = await restore(holdDeps, userId, [Number(c.req.param('id'))], 'manual');
      if (outcome!.kind === 'failed') return outcome!.message === NOT_HELD ? 'not_held' : 'failed';
      if (outcome!.kind === 'restored') return outcome!.slot ? 'restored_slot' : 'restored';
      return outcome!.kind === 'uncertain' ? 'failed' : outcome!.kind;
    }, (userId) => getHold(deps.db, userId, Number(c.req.param('id')))?.postId),
  );

  // Quick Swap (ADR-0009): the user gives a held post a new link; Lastcall checks it, then swaps it in and restores.
  app.post('/holds/:id{[0-9]+}/swap', (c) =>
    act(c, async (userId) => {
      // Each try can cost a Buffer read and fetches a page the user chose: one every 30 seconds per user
      if (deps.now().getTime() - (swappedAt.get(userId) ?? 0) < SWAP_EVERY_MS) return 'swap_wait';
      swappedAt.set(userId, deps.now().getTime());
      const form = await c.req.parseBody();
      const field = (name: string) => (typeof form[name] === 'string' ? (form[name] as string) : '');
      const outcome = await swapLink({ ...holdDeps, fetchPage: deps.fetchPage }, userId, Number(c.req.param('id')), field('oldUrl'), field('newUrl'));
      if (outcome.kind === 'swapped') return outcome.slot ? 'swapped_slot' : 'swapped';
      if (outcome.kind === 'refused') return SWAP_REFUSED[outcome.why];
      return outcome.kind === 'released' ? 'released' : 'failed';
    }, (userId) => getHold(deps.db, userId, Number(c.req.param('id')))?.postId),
  );

  /** The try page for this user, with an optional error line. */
  const tryPage = (userId: number, sessionEpoch: number, error?: string, part?: TryPart) => {
    const channels = deps.db
      .prepare('SELECT id, name, service, is_disconnected FROM channels WHERE user_id = ? ORDER BY name, id')
      .all(userId) as { id: string; name: string; service: string; is_disconnected: number }[];
    const rows = listTimeline(deps.db, userId);
    return (
      <TryPage
        channels={channels.map((ch) => ({ id: ch.id, name: ch.name, service: ch.service, disconnected: ch.is_disconnected === 1 }))}
        samples={liveSampleIds(deps.db, userId).length}
        sampleRows={rows.filter((r) => r.sample)}
        shopHost={deps.config.shopHost}
        copy={copyCode(deps.config.sessionSecret, userId)}
        demoDown={demoShopDown(rows, deps.config.shopHost)}
        csrf={csrfToken(deps.config.sessionSecret, userId, sessionEpoch)}
        {...(error && { error })}
        {...(part && { part })}
      />
    );
  };
  const sampleDeps = { ...holdDeps, shopHost: deps.config.shopHost };

  const resolveTryPart = (c: Context): TryPart | undefined => {
    const raw = (c.req.param('part') || c.req.query('part'))?.toLowerCase();
    if (raw === 'practice' || raw === 'real') return raw;
    return undefined;
  };

  app.get('/try', async (c) => {
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage />);
    const part = resolveTryPart(c);
    return c.html(tryPage(session.user.id, session.user.sessionEpoch, undefined, part));
  });

  app.get('/try/:part{[a-z]+}', async (c) => {
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage />);
    const part = resolveTryPart(c);
    if (!part) return c.redirect('/try', 302);
    return c.html(tryPage(session.user.id, session.user.sessionEpoch, undefined, part));
  });

  app.post('/samples', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const { id, sessionEpoch } = session.user;
    const form = await c.req.parseBody();
    const text = (key: string) => (typeof form[key] === 'string' ? (form[key] as string) : '');
    const outcome = await bufferAction(c, () => createSample(sampleDeps, id, { channelId: text('channelId'), item: text('item'), autoHold: text('autoHold') === '1', copy: copyCode(deps.config.sessionSecret, id) }));
    if (outcome instanceof Response) return outcome;
    if (outcome.kind === 'refused') return c.html(tryPage(id, sessionEpoch, SAMPLE_REFUSED[outcome.why], 'real'), 400);
    if (outcome.kind === 'failed') return c.html(tryPage(id, sessionEpoch, `Buffer didn't create the post: ${outcome.message}`, 'real'), 502);
    return c.redirect(`/?notice=sample_created#live-post-${outcome.postId}`, 303);
  });

  app.post('/samples/delete', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const outcome = await bufferAction(c, () => deleteSamples(sampleDeps, session.user.id));
    if (outcome instanceof Response) return outcome;
    return c.redirect('/?notice=samples_deleted', 303);
  });

  // Freeze (Hush on screen) is a section of settings now; an old link or bookmark still lands on it.
  const FREEZE_SECTION = '/settings#freeze';
  app.get('/freeze', (c) => c.redirect(FREEZE_SECTION, 301));

  /** Starts a freeze or an unfreeze of one of the user's organizations; a second run while one is active does nothing. */
  const startRun = async (c: Context, begin: typeof startFreeze) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const { org, window } = await c.req.parseBody();
    if (!listOrganizations(deps.db, session.user.id).some((o) => o.id === org)) return c.notFound();
    // A hush of the next 24 or 72 hours (ADR-0010); anything else is the whole sync window.
    const hours = HUSH_HOURS.find((h) => String(h) === window);
    const started = begin(holdDeps, session.user.id, org as string, hours);
    if (started) deps.onFreezeRun?.(started.job);
    return c.redirect(FREEZE_SECTION, 303);
  };

  app.post('/freeze', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    // A run holds the user's lock, so a sync would wait behind it: a second press just shows the run.
    if (currentRun(deps.db, session.user.id)?.finished === false) return c.redirect(FREEZE_SECTION, 303);
    // A post added since the last sync must not slip through, so this skips the debounce: 1 request per organization.
    const synced = await bufferAction(c, () => maybeAppOpenSync({ db: deps.db, gateway, now: deps.now }, session.user.id, { force: true }));
    if (synced instanceof Response) return synced;
    return startRun(c, startFreeze);
  });
  app.post('/unfreeze', (c) => startRun(c, startUnfreeze));

  app.post('/freeze/cancel', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    cancelRun(deps.db, session.user.id);
    return c.redirect(FREEZE_SECTION, 303);
  });

  /**
   * The settings page for this user: `saved` names the form just saved, `alerts` and `to` what a team-alert form did
   * and for which service, `chatError` why a webhook wasn't connected.
   */
  const settingsPage = (
    user: { id: number; email: string; sessionEpoch: number },
    { saved, alerts, to, chatError }: { saved?: string | undefined; alerts?: string | undefined; to?: string | undefined; chatError?: { kind: TeamKind; why: string } } = {},
  ) => {
    const { db, now } = deps;
    const digest = digestTimeZone(db, user.id);
    // The Hush section: each organization with what a hush of each window would hold, and the run if there is one. No Buffer requests.
    const within = (orgId: string, hours: number) => freezablePostIds(db, user.id, orgId, now(), new Date(now().getTime() + hours * 3_600_000)).length;
    const orgs = listOrganizations(db, user.id).map((org) => ({
      ...org,
      upcoming: freezablePostIds(db, user.id, org.id, now()).length,
      within: { 24: within(org.id, 24), 72: within(org.id, 72) },
      frozen: frozenHoldIds(db, user.id, org.id).length,
    }));
    const run = currentRun(db, user.id);
    const webhooks = Object.fromEntries(listWebhooks(db, user.id).map((w) => [w.kind, readableWebhook(w.sealed)]));
    return (
      <SettingsPage
        rules={listRules(deps.db, user.id)}
        gateOpen={gateOpen()}
        timeZone={timeZone(db, user.id)}
        {...(digest && { digestTimeZone: digest })}
        emailOff={emailOff(db, user.id)}
        csrf={csrfToken(deps.config.sessionSecret, user.id, user.sessionEpoch)}
        {...((saved === 'holds' || saved === 'emails' || saved === 'prefs') && { saved })}
        {...((alerts === 'connected' || alerts === 'tested' || alerts === 'removed') && isTeamKind(to) && { alertsSaved: { said: alerts, kind: to } })}
        orgs={orgs}
        {...(run && { run })}
        email={user.email}
        webhooks={webhooks}
        {...(chatError && { chatError })}
      />
    );
  };

  app.get('/settings', async (c) => {
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage />);
    return c.html(settingsPage(session.user, { saved: c.req.query('saved'), alerts: c.req.query('alerts'), to: c.req.query('to') }));
  });

  app.post('/settings', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    // P3-13: while the gate is closed, no rule can be turned on.
    if (!gateOpen()) return c.text('Automatic holds are off until the accuracy check passes', 409);
    const form = await c.req.parseBody();
    deps.db.transaction(() => {
      // "Every reason" holds them all, whatever the single boxes say (they follow it in the browser too)
      for (const [reason] of REASONS) setRule(deps.db, session.user.id, reason, form.holdAll === '1' || form[ruleField(reason)] === '1' ? 'hold' : 'notify');
    })();
    return c.redirect('/settings?saved=holds#holds', 303);
  });

  /** A saved webhook as Settings shows it. One that can't be decrypted (a rotated key) still shows, so it can be removed. */
  const readableWebhook = (sealed: string): WebhookView => {
    try {
      return { label: maskWebhook(open(sealed, deps.config.tokenKey)), readable: true };
    } catch {
      return { label: 'Lastcall can’t read this webhook any more. Disconnect it, then connect it again.', readable: false };
    }
  };
  const isTeamKind = (kind: unknown): kind is TeamKind => kind === 'discord' || kind === 'slack';
  const SERVICE_NAME: Record<TeamKind, string> = { discord: 'Discord', slack: 'Slack' };

  /**
   * ADR-0012: sends one test message, at most one per user every 30 seconds, so the form can't be used to flood
   * someone's channel. Undefined when it arrived, else why not. The address is never logged.
   */
  const testWebhook = async (userId: number, url: string): Promise<{ why: string; status: 400 | 429 } | undefined> => {
    if (deps.now().getTime() - (testedAt.get(userId) ?? 0) < SWAP_EVERY_MS) return { why: 'Lastcall just sent a test. Try again in 30 seconds.', status: 429 };
    testedAt.set(userId, deps.now().getTime());
    try {
      await postWebhook(deps.fetch, url, {
        title: 'Lastcall is connected',
        lines: ['Lastcall will post here when a scheduled post’s link goes Stale, and when a post is held or restored.'],
        action: { label: 'Open your Timeline', url: `${deps.config.appBaseUrl}/` },
      });
      return undefined;
    } catch (err) {
      console.error(`Team alert test failed: ${err instanceof Error ? err.message : 'unknown error'}`);
      return { why: `${SERVICE_NAME[webhookKind(url) ?? 'discord']} didn’t take the test message. Check the URL and that the webhook still exists.`, status: 400 };
    }
  };

  /** The service a team-alert form is about, or a 400 for anything else. */
  const formKind = async (c: Context): Promise<TeamKind | Response> => {
    const kind = (await c.req.parseBody())['kind'];
    return isTeamKind(kind) ? kind : c.text('Unknown service', 400);
  };

  // A team-alert webhook is connected per service, and kept only after a test message reaches it; then only its masked
  // name is ever shown. A Slack address pasted under Discord (or the other way) is pointed to the right row.
  app.post('/settings/webhook', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const kind = await formKind(c);
    if (kind instanceof Response) return kind;
    const { user } = session;
    const form = await c.req.parseBody();
    const url = typeof form.url === 'string' ? form.url.trim() : '';
    const found = webhookKind(url);
    const refuse = (why: string, status: 400 | 429) => c.html(settingsPage(user, { chatError: { kind, why } }), status);
    if (!found) return refuse(`Paste your ${SERVICE_NAME[kind]} webhook URL. It starts with ${kind === 'discord' ? 'https://discord.com/api/webhooks/' : 'https://hooks.slack.com/services/'}`, 400);
    if (found !== kind) return refuse(`That’s a ${SERVICE_NAME[found]} webhook URL. Paste it under ${SERVICE_NAME[found]} instead.`, 400);
    const failed = await testWebhook(user.id, url);
    if (failed) return refuse(failed.why, failed.status);
    setWebhook(deps.db, user.id, kind, seal(url, deps.config.tokenKey), deps.now());
    return c.redirect(`/settings?alerts=connected&to=${kind}#alerts-${kind}`, 303);
  });

  app.post('/settings/webhook/test', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const kind = await formKind(c);
    if (kind instanceof Response) return kind;
    const { user } = session;
    const sealed = listWebhooks(deps.db, user.id).find((w) => w.kind === kind)?.sealed;
    let url: string | undefined;
    try {
      url = sealed ? open(sealed, deps.config.tokenKey) : undefined;
    } catch {
      url = undefined;
    }
    if (!url) return c.redirect(`/settings#alerts-${kind}`, 303);
    const failed = await testWebhook(user.id, url);
    if (failed) return c.html(settingsPage(user, { chatError: { kind, why: failed.why } }), failed.status);
    return c.redirect(`/settings?alerts=tested&to=${kind}#alerts-${kind}`, 303);
  });

  app.post('/settings/webhook/remove', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const kind = await formKind(c);
    if (kind instanceof Response) return kind;
    setWebhook(deps.db, session.user.id, kind, null, deps.now());
    return c.redirect(`/settings?alerts=removed&to=${kind}#alerts-${kind}`, 303);
  });

  // Its own route: email preferences don't depend on the accuracy gate that closes the rules form.
  app.post('/settings/email', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const form = await c.req.parseBody();
    const zone = typeof form.timezone === 'string' ? form.timezone : '';
    if (form.digest === '1' && !isKnownTimeZone(zone)) return c.text('Unknown time zone', 400);
    // Never trust the disabled box: email goes off only while a chat webhook is there to take its place.
    if (!setEmailOff(deps.db, session.user.id, form.off === '1')) return c.text('Connect Discord or Slack first, so changes still reach you.', 400);
    // Email off, the email choices are disabled and send nothing: the saved one stays for when email comes back on
    if (form.off !== '1') setDigestTimeZone(deps.db, session.user.id, form.digest === '1' ? zone : null);
    return c.redirect('/settings?saved=emails#emails', 303);
  });

  // Preferences: the zone the app shows your times in. Like email, not behind the accuracy gate.
  app.post('/settings/prefs', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const zone = (await c.req.parseBody()).timezone;
    if (typeof zone !== 'string' || !isKnownTimeZone(zone)) return c.text('Unknown time zone', 400);
    setTimeZone(deps.db, session.user.id, zone);
    return c.redirect('/settings?saved=prefs#prefs', 303);
  });

  // Email action links land here. GET only shows a form; the POST to the action's own route does the work.
  app.get('/confirm', async (c) => {
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage />);
    const { user } = session;
    const csrf = csrfToken(deps.config.sessionSecret, user.id, user.sessionEpoch);
    const action = c.req.query('action');
    if (action === 'restore') {
      const found = getHold(deps.db, user.id, Number(c.req.query('hold')));
      const post = found && postSummary(deps.db, user.id, found.postId);
      if (!found || !post) return c.notFound();
      return c.html(
        <ConfirmPage question="Restore this post?" {...post} consequence={CONSEQUENCE.restore} action={`/holds/${found.id}/restore`} fields={{}} csrf={csrf} button="Restore this post" />,
      );
    }
    const postId = c.req.query('post') ?? '';
    const post = postSummary(deps.db, user.id, postId);
    if (!post) return c.notFound();
    const path = `/posts/${encodeURIComponent(postId)}`;
    if (action === 'hold') {
      return c.html(<ConfirmPage question="Hold this post?" {...post} consequence={CONSEQUENCE.hold} action={`${path}/hold`} fields={{}} csrf={csrf} button="Hold this post" />);
    }
    const link = c.req.query('link') ?? '';
    if (action === 'ignore' && post.matchKeys.includes(link)) {
      return c.html(
        <ConfirmPage question={`Ignore ${link} on this post?`} {...post} consequence={CONSEQUENCE.ignore} action={`${path}/ignore`} fields={{ matchKey: link }} csrf={csrf} button="Ignore this link" />,
      );
    }
    return c.notFound();
  });

  app.post('/posts/:id/ignore', (c) =>
    act(c, async (userId) => {
      const form = await c.req.parseBody();
      const key = typeof form.matchKey === 'string' ? form.matchKey : '';
      return ignoreLink(deps.db, userId, c.req.param('id'), key, deps.now()) ? 'ignored' : 'not_found';
    }, () => c.req.param('id')),
  );

  app.post('/posts/:id/watch', (c) =>
    act(c, async (userId) => {
      const form = await c.req.parseBody();
      const key = typeof form.matchKey === 'string' ? form.matchKey : '';
      return watchLink(deps.db, userId, c.req.param('id'), key, deps.now()) ? 'watching' : 'not_found';
    }, () => c.req.param('id')),
  );

  // Activity acts on the link itself: every queued post that carries it.
  const watchFromActivity = (c: Context, watch: boolean) =>
    (async () => {
      const session = await formSession(c);
      if (session instanceof Response) return session;
      const form = await c.req.parseBody();
      const key = typeof form.matchKey === 'string' ? form.matchKey : '';
      const run = watch ? watchLinks : ignoreLinks;
      if (!run(deps.db, session.user.id, key, deps.now())) return c.notFound();
      return c.redirect(`/activity?notice=${watch ? 'watching' : 'ignored'}`, 303);
    })();

  app.post('/links/ignore', (c) => watchFromActivity(c, false));
  app.post('/links/watch', (c) => watchFromActivity(c, true));

  /** The user's held posts, for the delete pages. */
  const heldPosts = (userId: number) =>
    listTimeline(deps.db, userId)
      .filter((row) => row.hold?.state === 'held')
      .map((row) => ({ holdId: row.hold!.id, excerpt: row.excerpt, channelName: row.channelName, sample: row.sample === true }));

  app.get('/account/delete', async (c) => {
    const session = await readSession(c, deps);
    if (!session) return c.html(<SignedOutPage />);
    const { user } = session;
    return c.html(<DeleteAccountPage held={heldPosts(user.id)} csrf={csrfToken(deps.config.sessionSecret, user.id, user.sessionEpoch)} />);
  });

  app.post('/account/delete', async (c) => {
    const session = await formSession(c);
    if (session instanceof Response) return session;
    const userId = session.user.id;
    const form = await c.req.parseBody();
    // A run still going would hold more posts behind this page, then write to a deleted user.
    await endRun(deps.db, userId);
    const held = heldPosts(userId);
    let restored = new Set<number>();
    // A sample is deleted below, so restoring it first would spend 2 requests on nothing.
    const toRestore = held.filter((h) => !h.sample);
    if (form.restoreFirst === '1' && toRestore.length > 0) {
      // A restore that fails doesn't block the deletion: the page lists what's left in Drafts.
      try {
        const outcomes = await restore(holdDeps, userId, toRestore.map((h) => h.holdId), 'manual');
        restored = new Set(outcomes.filter((o) => o.kind === 'restored' || o.kind === 'released').map((o) => o.holdId));
      } catch (err) {
        console.error(`Restore before delete failed: ${errorLabel(err)}`);
      }
    }
    // Sample posts sit 6 months out: once the data is gone, nothing could ever delete them (1 request).
    try {
      await deleteSamples(sampleDeps, userId);
    } catch (err) {
      console.error(`Deleting samples before delete failed: ${errorLabel(err)}`);
    }
    // Listed again inside the lock, just before the delete: an automatic hold may have landed since the restore.
    const { leftInDrafts, samplesLeft } = await withUserLock(userId, async () => {
      const left = { leftInDrafts: heldPosts(userId).filter((h) => !restored.has(h.holdId)), samplesLeft: liveSampleIds(deps.db, userId).length };
      deleteUserData(deps.db, userId);
      return left;
    });
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.html(<DeletedPage leftInDrafts={leftInDrafts} samplesLeft={samplesLeft} />);
  });

  // Sign out: drop the session cookie, end the session on the server (a copy of the cookie stops working, on every
  // device) and show the signed-out page. No CSRF token in the form: the cookie is SameSite=Lax, so another site's
  // form can't send it. A host on the same site (the demo shop) could, so the session is ended only when the request
  // comes from the app's own origin; a browser always says where a form came from.
  app.post('/auth/logout', async (c) => {
    const origin = c.req.header('origin');
    const session = await readSession(c, deps);
    if (session && (origin === undefined || origin === new URL(deps.config.appBaseUrl).origin)) endSessions(deps.db, session.user.id);
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.redirect('/?signed_out=1', 303);
  });

  app.route('/operator', createOperatorApp(deps));

  app.get('/auth/login', (c) => {
    const { config } = deps;
    // The state cookie must be set on the host Buffer redirects back to.
    const home = new URL(config.redirectUri);
    if (new URL(c.req.url).host !== home.host) return c.redirect(`${home.origin}${c.req.path}`, 302);
    const state = createState();
    const verifier = createVerifier();
    setCookie(c, OAUTH_COOKIE, seal(JSON.stringify({ state, verifier }), config.tokenKey), {
      ...OAUTH_COOKIE_OPTS,
      maxAge: 600,
    });
    return c.redirect(authorizeUrl(config, state, challengeFor(verifier)), 302);
  });

  app.get('/auth/callback', async (c) => {
    const { config, db, now } = deps;

    // 1. Read, open and clear the state cookie: it is good for one callback, whatever happens next.
    const oauth = readOAuthCookie(getCookie(c, OAUTH_COOKIE), config.tokenKey);
    deleteCookie(c, OAUTH_COOKIE, OAUTH_COOKIE_OPTS);

    // 2. No cookie, a bad cookie or a state mismatch.
    const state = c.req.query('state');
    if (!oauth || !state || !sameString(state, oauth.state)) return c.html(SIGN_IN_EXPIRED(), 400);

    // 3. The user declined at Buffer.
    if (c.req.query('error') !== undefined) return c.html(SIGN_IN_CANCELLED(), 400);
    const code = c.req.query('code');
    if (!code) return c.html(SIGN_IN_EXPIRED(), 400);

    // 4. Code exchange. Nothing is stored if it fails.
    let pair: TokenPair;
    try {
      pair = await exchangeCode(config, deps.fetch, code, oauth.verifier);
    } catch (err) {
      console.error(`Sign-in failed at code exchange: ${errorLabel(err)}`);
      return c.html(SIGN_IN_FAILED(), 502);
    }

    // 5. Commit the sealed pair before first use.
    const grantId = insertPendingGrant(db, pair, config.tokenKey, now());

    // 6–7. Read the account through the gateway, then attach the grant. Any failure drops the pending grant.
    let userId: number;
    try {
      const data = await request<{ account?: { id?: unknown; email?: unknown; organizations?: unknown } }>(
        gateway,
        grantId,
        ACCOUNT,
        {},
        'sign-in',
      );
      const id = data?.account?.id;
      const email = data?.account?.email;
      const orgs = data?.account?.organizations;
      if (typeof id !== 'string' || !id || typeof email !== 'string' || !Array.isArray(orgs)) {
        throw new Error('account response is malformed');
      }
      userId = attachGrant(db, grantId, { id, email }, now());
      // The same read stamps orgs_synced_at, so the first sync does not read the account again.
      saveOrganizations(db, userId, orgs as { id: string; name: string }[], now());
    } catch (err) {
      deleteGrant(db, grantId);
      console.error(`Sign-in failed at account read: ${errorLabel(err)}`);
      return c.html(SIGN_IN_FAILED(), 502);
    }

    // The welcome email: keyed per user, so only the first sign-in ever queues it.
    enqueueWelcome(db, userId, now());

    // 8. Signed session cookie.
    const user = getUser(db, userId)!;
    await setSignedCookie(c, SESSION_COOKIE, `${user.id}.${user.sessionEpoch}`, config.sessionSecret, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: SESSION_MAX_AGE,
    });

    // 9. First sync. A failure still lands on `/`: the timeline shows it.
    try {
      await syncUser({ db, gateway, now }, userId, 'sign-in');
    } catch (err) {
      console.error(`First sync failed: ${errorLabel(err)}`);
    }

    // 10.
    return c.redirect('/', 302);
  });

  return app;
}

/** What each confirm page's button does. */
const CONSEQUENCE = {
  hold: 'Lastcall moves this post to your Buffer drafts with a held tag, so it won’t publish, and remembers its original time.',
  restore: 'Lastcall puts this post back in your queue at its original time, or at the next free slot if that time is too close or has passed. Restoring never publishes.',
  ignore: 'The post’s badge stops counting this link. Nothing changes in Buffer.',
};

const SAMPLE_REFUSED: Record<Extract<SampleOutcome, { kind: 'refused' }>['why'], string> = {
  'unknown item': 'Pick one of the demo items.',
  'unknown channel': 'Pick one of your channels.',
  disconnected: 'That channel is disconnected. Reconnect it in Buffer first.',
  limit: `You have ${MAX_SAMPLES} sample posts. Delete them to make another.`,
};

const HOLD_SKIPPED = { 'not stale': 'not_stale', 'already held': 'already_held', changed: 'changed' } as const;
/**
 * Says why each held post is still waiting, when the wait is Lastcall's: its counted links are Fresh again and the
 * last of their next checks confirms them, or the user's sample posts have used today's automatic actions.
 */
function withRestoreWait(db: Database, userId: number, rows: TimelineRow[], now: Date): TimelineRow[] {
  const paused = samplesPausedUntil(db, userId, now);
  const nextCheck = db.prepare('SELECT next_check_at FROM links WHERE match_key = ?');
  for (const row of rows) {
    if (row.hold?.state !== 'held' || row.hold.reason === 'frozen') continue;
    const counted = (row.links ?? []).filter((l) => !l.ignored);
    const allFresh = counted.length > 0 && counted.every((l) => l.verdict?.verdict === 'fresh');
    if (row.sample && paused) row.restoreWait = { kind: 'paused', at: paused.toISOString() };
    else if (allFresh) {
      const at = counted
        .map((l) => (nextCheck.get(matchKey(l.displayUrl)) as { next_check_at: string } | undefined)?.next_check_at)
        .filter((t): t is string => t !== undefined)
        .sort()
        .at(-1);
      if (at && Date.parse(at) > now.getTime()) row.restoreWait = { kind: 'confirming', at };
    }
  }
  return rows;
}

/** Quick Swap runs at most this often per user (in memory, like Check links now). */
const SWAP_EVERY_MS = 30_000;
const SWAP_REFUSED: Record<SwapRefusal, NoticeCode> = {
  not_held: 'not_held',
  bad_url: 'swap_bad_url',
  same_url: 'swap_same_url',
  not_a_link: 'swap_not_a_link',
  other_stale: 'swap_other_stale',
  in_card: 'swap_in_card',
  not_fresh: 'swap_not_fresh',
  cant_check: 'swap_cant_check',
  not_in_text: 'swap_not_in_text',
  no_slot: 'cant_restore',
};

type SyncTimes = { lastSyncAt?: Date; nextSyncAt?: Date; lastSyncFailed: boolean; syncWait: number; syncPaused: boolean };

/**
 * The last successful sync, whether the latest sync failed, and the next scheduled one: the last attempt plus the
 * governor's current interval (none while syncs are paused). Also how long Sync with Buffer waits, and whether the
 * budget has paused it.
 */
function syncTimes(db: Database, userId: number, now: Date): SyncTimes {
  const row = db
    .prepare(
      `SELECT u.last_sync_at,
         (SELECT max(a.at) FROM activity_log a WHERE a.user_id = u.id AND a.kind = 'sync_started') AS started,
         (SELECT a.kind FROM activity_log a WHERE a.user_id = u.id AND a.kind IN ('sync_finished', 'sync_failed')
          ORDER BY a.at DESC, a.id DESC LIMIT 1) AS outcome
       FROM users u WHERE u.id = ?`,
    )
    .get(userId) as { last_sync_at: string | null; started: string | null; outcome: string | null };
  const { scheduledEveryMs, appOpenAllowed } = syncIntervalFor(currentBudget(db, now));
  const result: SyncTimes = { lastSyncFailed: row.outcome === 'sync_failed', syncWait: appOpenSyncWaitMs(db, userId, now), syncPaused: !appOpenAllowed };
  if (row.last_sync_at !== null) result.lastSyncAt = new Date(row.last_sync_at);
  const attempts = [row.last_sync_at, row.started].filter((at) => at !== null).map((at) => Date.parse(at));
  if (attempts.length > 0 && scheduledEveryMs !== null) result.nextSyncAt = new Date(Math.max(...attempts) + scheduledEveryMs);
  return result;
}

/** Error name plus, for our own error types, their message. Never a token, code or response body. */
function errorLabel(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown error';
  if (err instanceof OAuthError || err instanceof SignInAgainError) return err.message;
  if (err instanceof BufferError) return `${err.name} HTTP ${err.status}`;
  return err.name;
}
