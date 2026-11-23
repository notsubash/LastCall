import { lookup as dnsLookupCallback, type LookupAddress, type LookupOptions } from 'node:dns';
import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIPv6 } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import { isChallenge } from '../core/parse/challenge';

// The polite fetcher (FR-D2, FR-D3, non-negotiable 9): Lastcall User-Agent, one request per host per 5 s (every
// redirect hop included), 10 s timeout, 2 MB cap, at most 5 redirects, 429 and Retry-After honoured (a 429 without it backs the
// host off for 15 minutes), a 5-minute cache (except for the demo shop).
// No cookies or auth, and a bot wall is `blocked`, never retried. Links come from users' posts, so every hop must
// resolve to a public address: private, loopback, link-local and metadata addresses are refused (SSRF).
// shortcut: the cache and backoff live in this process's memory, fine with one app container; move them to SQLite
// if a second container ever runs.
// The address is checked twice: before the request, for a clear `private_address`, and again as the connection opens
// (publicOnlyFetch), on the very lookup the socket uses, so a DNS answer that changes in between (rebinding) is refused.

export type FetchResult =
  | { ok: true; status: number; url: string; finalUrl: string; redirects: string[]; contentType: string; body: string }
  | {
      ok: false;
      error: 'timeout' | 'network' | 'oversized' | 'blocked' | 'too_many_redirects' | 'rate_limited' | 'private_address';
      redirects: string[];
      status?: number;
      /** oversized only: where the redirects ended. The status and this are known before the body, which is dropped. */
      finalUrl?: string;
      /** rate_limited only: when the site may be asked again. */
      retryAt?: Date;
    };

const HOST_SPACING_MS = 5000;
const TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 2_097_152;
const MAX_REDIRECTS = 5;
const CACHE_MS = 5 * 60_000;
/** A 429 that doesn't say how long to wait: one check cycle (CHECK_EVERY_MINUTES). */
const DEFAULT_BACKOFF_MS = 15 * 60_000;
/** The longest any site's Retry-After is honoured: a link is checked at least daily, and a huge value can't overflow a Date. */
const MAX_BACKOFF_MS = 24 * 60 * 60_000;
const REDIRECT_STATUSES = [301, 302, 303, 307, 308];
/** Outcomes that a retry within minutes would only repeat. Timeouts and network errors are retried. */
const CACHED_ERRORS = ['oversized', 'blocked', 'too_many_redirects', 'private_address'];

const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const) {
  PRIVATE.addSubnet(net, prefix, 'ipv4');
}
// IPv4-mapped IPv6 addresses (::ffff:10.0.0.5) are matched by the IPv4 rules above.
for (const [net, prefix] of [
  ['::', 127],
  // These carry an IPv4 address inside, which may be a private one: IPv4-compatible, NAT64 (global and local-use),
  // Teredo and 6to4
  ['::', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['2001::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  PRIVATE.addSubnet(net, prefix, 'ipv6');
}

/** The checker's User-Agent (FR-D2): names Lastcall and links the page that explains the checker. */
export function checkerUserAgent(appBaseUrl: string): string {
  return `Lastcall/1.0 (+${appBaseUrl}/about-checker)`;
}

const isPrivate = (address: string) => PRIVATE.check(address, isIPv6(address) ? 'ipv6' : 'ipv4');

/**
 * `fetch` for link checks in production: every connection resolves its host through a lookup that refuses a private
 * address, so the address checked is the address connected to. undici is the library Node's own fetch is built on,
 * pinned to the version Node 22 bundles, so requests behave as before. A refused connection fails like any network error.
 */
export function publicOnlyFetch(): typeof fetch {
  const dispatcher = new Agent({
    connect: {
      lookup: (hostname: string, options: LookupOptions, done: (err: Error | null, address: string | LookupAddress[], family?: number) => void) => {
        // The family the socket asked for, if any: an IPv4-only route must get an IPv4 address
        const family = options.family === 4 || options.family === 'IPv4' ? 4 : options.family === 6 || options.family === 'IPv6' ? 6 : 0;
        dnsLookupCallback(hostname, { all: true, family }, (err, addresses) => {
          if (err) return done(err, []);
          if (addresses.length === 0 || addresses.some((a) => isPrivate(a.address))) {
            return done(Object.assign(new Error(`${hostname} resolves to a private address`), { code: 'EPRIVATE' }), []);
          }
          if (options.all) done(null, addresses);
          else done(null, addresses[0]!.address, addresses[0]!.family);
        });
      },
    },
  });
  return ((input: string | URL, init?: RequestInit) => undiciFetch(input, { ...(init as object), dispatcher })) as unknown as typeof fetch;
}

/** Every address the name resolves to. */
async function resolveAll(hostname: string): Promise<string[]> {
  return (await dnsLookup(hostname, { all: true })).map((entry) => entry.address);
}

/**
 * `follow` returns false for a redirect target the caller wants named, not fetched (shortener resolution). `peek`
 * reads the status and headers and drops the body: a real image or video can be far over the 2 MB cap.
 */
export type FetchOptions = { follow?: (next: string) => boolean; peek?: boolean };

export function createFetcher(deps: {
  fetch: typeof fetch;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  userAgent: string;
  /** DNS, injectable for tests. */
  lookup?: (hostname: string) => Promise<string[]>;
  /** Tests only: allow loopback so a local server can stand in for a site. */
  allowPrivate?: boolean;
  /** A host whose results are never cached: the demo shop, so a toggle is seen at once (FR-I4). Spacing still applies. */
  uncachedHost?: string;
}): (url: string, options?: FetchOptions) => Promise<FetchResult> {
  const lookup = deps.lookup ?? resolveAll;
  const nextAllowed = new Map<string, number>();
  const backedOffUntil = new Map<string, number>();
  const cache = new Map<string, { at: number; result: FetchResult }>();

  /** True when every address of the URL's host is public. A name that doesn't resolve throws (a network error). */
  async function isPublic(url: string): Promise<boolean> {
    if (deps.allowPrivate) return true;
    const addresses = await lookup(new URL(url).hostname.replace(/^\[|\]$/g, ''));
    return addresses.length > 0 && !addresses.some(isPrivate);
  }

  /** One request, after this host's 5 s slot; `undefined` when the host is backed off. */
  async function politeGet(url: string): Promise<Response | undefined> {
    const host = hostOf(url);
    const nowMs = deps.now().getTime();
    if ((backedOffUntil.get(host) ?? 0) > nowMs) return undefined;
    // The slot is taken before waiting, so concurrent calls to one host queue up 5 s apart.
    const start = Math.max(nowMs, nextAllowed.get(host) ?? nowMs);
    nextAllowed.set(host, start + HOST_SPACING_MS);
    if (start > nowMs) await deps.sleep(start - nowMs);
    const res = await deps.fetch(url, {
      headers: { 'user-agent': deps.userAgent },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const until = retryAfter(res, deps.now());
    if (until !== undefined) backedOffUntil.set(host, until);
    return res;
  }

  async function get(url: string, options: FetchOptions): Promise<FetchResult> {
    const redirects: string[] = [];
    let current = url;
    try {
      for (;;) {
        if (!(await isPublic(current))) return { ok: false, error: 'private_address', redirects };
        const res = await politeGet(current);
        if (!res) return { ok: false, error: 'rate_limited', redirects, retryAt: new Date(backedOffUntil.get(hostOf(current))!) };
        const location = res.headers.get('location');
        if (REDIRECT_STATUSES.includes(res.status) && location) {
          await res.body?.cancel();
          if (redirects.length === MAX_REDIRECTS) return { ok: false, error: 'too_many_redirects', redirects };
          current = new URL(location, current).href;
          redirects.push(current);
          if (options.follow && !options.follow(current)) {
            return { ok: true, status: res.status, url, finalUrl: current, redirects, contentType: '', body: '' };
          }
          continue;
        }
        const until = retryAfter(res, deps.now());
        if (until !== undefined) {
          await res.body?.cancel();
          return { ok: false, error: 'rate_limited', status: res.status, redirects, retryAt: new Date(until) };
        }
        const contentType = res.headers.get('content-type') ?? '';
        // An HTML answer is read even on a peek: only its body can show a 200 challenge page.
        if (options.peek && !contentType.includes('text/html')) {
          await res.body?.cancel();
          if (isChallenge(res.status, contentType, '')) return { ok: false, error: 'blocked', status: res.status, redirects };
          return { ok: true, status: res.status, url, finalUrl: current, redirects, contentType, body: '' };
        }
        const body = await readCapped(res);
        if (body === null) return { ok: false, error: 'oversized', redirects, status: res.status, finalUrl: current };
        if (isChallenge(res.status, contentType, body)) return { ok: false, error: 'blocked', status: res.status, redirects };
        return { ok: true, status: res.status, url, finalUrl: current, redirects, contentType, body };
      }
    } catch (err) {
      const timedOut = err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return { ok: false, error: timedOut ? 'timeout' : 'network', redirects };
    }
  }

  return async (url, options = {}) => {
    const nowMs = deps.now().getTime();
    // Expired entries go on every call, so a long-running process holds at most 5 minutes of results.
    for (const [key, entry] of cache) if (nowMs - entry.at >= CACHE_MS) cache.delete(key);
    for (const [host, until] of backedOffUntil) if (until <= nowMs) backedOffUntil.delete(host);
    for (const [host, next] of nextAllowed) if (next <= nowMs) nextAllowed.delete(host);

    if (deps.uncachedHost !== undefined && hostOf(url) === deps.uncachedHost) return get(url, options);
    const key = options.follow ? `${url} (resolve)` : options.peek ? `${url} (peek)` : url;
    const hit = cache.get(key);
    if (hit) return hit.result;
    const result = await get(url, options);
    if (result.ok || CACHED_ERRORS.includes(result.error)) cache.set(key, { at: deps.now().getTime(), result });
    return result;
  };
}

/** `shop.com` and `www.shop.com` are one site for spacing and backoff. */
const hostOf = (url: string) => new URL(url).host.replace(/^www\./, '');

/**
 * When the host may be asked again: a 429 or 503 carrying `Retry-After` (seconds or an HTTP date), or any 429, which
 * says "too many requests" whether or not it says for how long. A 503 without it is the site's own trouble. Never
 * more than a day ahead.
 */
function retryAfter(res: Response, now: Date): number | undefined {
  if (res.status !== 429 && res.status !== 503) return undefined;
  const header = res.headers.get('retry-after');
  const ms = header === null ? NaN : /^\d+$/.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - now.getTime();
  if (!Number.isNaN(ms)) return now.getTime() + Math.min(Math.max(ms, 0), MAX_BACKOFF_MS);
  return res.status === 429 ? now.getTime() + DEFAULT_BACKOFF_MS : undefined;
}

/** The body as text, or null once it passes the cap (the rest is never read). */
async function readCapped(res: Response): Promise<string | null> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * Local development: the demo shop runs in this process on a `.localhost` name, which resolves to 127.0.0.1, and the
 * fetcher refuses private addresses (correctly, for any other site). So a local shop is asked in process. A public
 * shop host (production) is fetched over the network like any site, and the fetcher comes back unchanged.
 */
export function withLocalShop(
  fetchPage: (url: string, options?: FetchOptions) => Promise<FetchResult>,
  shopHost: string,
  answer: (url: string) => Response | Promise<Response>,
): (url: string, options?: FetchOptions) => Promise<FetchResult> {
  if (!/(^|\.)localhost$/.test(shopHost)) return fetchPage;
  return async (url, options) => {
    if (URL.parse(url)?.hostname !== shopHost) return fetchPage(url, options);
    const res = await answer(url);
    return { ok: true, status: res.status, url, finalUrl: url, redirects: [], contentType: res.headers.get('content-type') ?? '', body: await res.text() };
  };
}
