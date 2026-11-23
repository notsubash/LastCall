import { describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { checkerUserAgent, createFetcher, publicOnlyFetch, withLocalShop } from './fetcher';

const UA = 'Lastcall/1.0 (+https://app.test/about-checker)';
const CAP = 2_097_152;
const MINUTE = 60_000;

type Respond = (url: string, init: RequestInit) => Promise<Response>;

const PUBLIC_IP = '93.184.216.34';

function setup(
  respond: Respond = async () => new Response('ok', { headers: { 'content-type': 'text/html' } }),
  addresses: Record<string, string[]> = {},
  uncachedHost?: string,
) {
  const calls: { url: string; init: RequestInit; at: number }[] = [];
  const sleeps: number[] = [];
  let clock = new Date('2026-10-30T12:00:00Z');
  const fetchPage = createFetcher({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {}, at: clock.getTime() });
      return respond(String(input), init ?? {});
    }) as typeof fetch,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock = new Date(clock.getTime() + ms);
    },
    userAgent: UA,
    lookup: async (host) => addresses[host] ?? [PUBLIC_IP],
    ...(uncachedHost && { uncachedHost }),
  });
  return { fetchPage, calls, sleeps, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)), now: () => clock };
}

const redirect = (location: string, headers: Record<string, string> = {}) =>
  new Response(null, { status: 301, headers: { location, ...headers } });

describe('createFetcher', () => {
  it('sends the Lastcall UA, handles redirects itself and sets a timeout', async () => {
    const { fetchPage, calls } = setup(async () => new Response('{"available":true}', { headers: { 'content-type': 'application/json' } }));
    const result = await fetchPage('https://shop.example/products/tee.js');

    expect(result).toEqual({
      ok: true,
      status: 200,
      url: 'https://shop.example/products/tee.js',
      finalUrl: 'https://shop.example/products/tee.js',
      redirects: [],
      contentType: 'application/json',
      body: '{"available":true}',
    });
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get('user-agent')).toBe(UA);
    expect(headers.has('cookie')).toBe(false);
    expect(calls[0]!.init.redirect).toBe('manual');
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('times each request out at 10 seconds', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { fetchPage } = setup();
    await fetchPage('https://shop.example/a');
    expect(timeout).toHaveBeenCalledWith(10_000);
    timeout.mockRestore();
  });

  it('the production User-Agent names Lastcall and links the about-checker page', () => {
    expect(checkerUserAgent('https://lastcall.subash-pandey.com')).toBe('Lastcall/1.0 (+https://lastcall.subash-pandey.com/about-checker)');
  });

  it('returns a non-2xx status as a result, not an error', async () => {
    const { fetchPage } = setup(async () => new Response('nope', { status: 500 }));
    expect(await fetchPage('https://shop.example/a')).toMatchObject({ ok: true, status: 500, body: 'nope' });
  });

  it('waits 5 s before a second request to the same host, but not for a different host', async () => {
    const { fetchPage, sleeps, calls } = setup();
    await fetchPage('https://shop.example/a');
    await fetchPage('https://other.example/a');
    expect(sleeps).toEqual([]);
    await fetchPage('https://shop.example/b');
    expect(sleeps).toEqual([5000]);
    expect(calls.map((c) => c.url)).toEqual(['https://shop.example/a', 'https://other.example/a', 'https://shop.example/b']);
  });

  it('spaces an apex host and its www host as one site', async () => {
    const { fetchPage, sleeps } = setup();
    await fetchPage('https://shop.example/a');
    await fetchPage('https://www.shop.example/b');
    expect(sleeps).toEqual([5000]);
  });

  it('waits only the rest of the 5 s when some of it has passed', async () => {
    const { fetchPage, sleeps, advance } = setup();
    await fetchPage('https://shop.example/a');
    advance(3000);
    await fetchPage('https://shop.example/b');
    advance(6000);
    await fetchPage('https://shop.example/c');
    expect(sleeps).toEqual([2000]);
  });

  it('spaces three URLs on one host at least 5 s apart', async () => {
    const { fetchPage, calls } = setup();
    for (const p of ['a', 'b', 'c']) await fetchPage(`https://shop.example/${p}`);
    const [a, b, c] = calls.map((call) => call.at);
    expect(b! - a!).toBeGreaterThanOrEqual(5000);
    expect(c! - b!).toBeGreaterThanOrEqual(5000);
  });

  it('spaces concurrent requests to the same host', async () => {
    const { fetchPage, sleeps } = setup();
    await Promise.all([fetchPage('https://shop.example/a'), fetchPage('https://shop.example/b'), fetchPage('https://shop.example/c')]);
    // The fake sleep moves the clock as it is called, so the third call starts 5 s in and still waits 5 s more.
    expect(sleeps).toEqual([5000, 5000]);
  });

  it('abandons a body past 2 MB as oversized', async () => {
    const { fetchPage } = setup(async () => new Response(new Uint8Array(3 * 1024 * 1024)));
    expect(await fetchPage('https://shop.example/big')).toEqual({ ok: false, error: 'oversized', redirects: [], status: 200, finalUrl: 'https://shop.example/big' });
  });

  it('an oversized page still says where its redirects ended and its status, never its body', async () => {
    const hops: Record<string, Response> = { 'https://shop.example/products/tee': redirect('/collections/mens') };
    const { fetchPage } = setup(async (url) => hops[url] ?? new Response(new Uint8Array(3 * 1024 * 1024)));
    expect(await fetchPage('https://shop.example/products/tee')).toEqual({
      ok: false,
      error: 'oversized',
      status: 200,
      finalUrl: 'https://shop.example/collections/mens',
      redirects: ['https://shop.example/collections/mens'],
    });
  });

  it('stops reading an endless body once it passes 2 MB', async () => {
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 65_536;
        controller.enqueue(new Uint8Array(65_536));
      },
    });
    const { fetchPage } = setup(async () => new Response(endless));
    expect(await fetchPage('https://shop.example/endless')).toMatchObject({ ok: false, error: 'oversized' });
    expect(pulled).toBeLessThan(CAP + 4 * 65_536);
  });

  it('accepts a body of exactly 2 MB', async () => {
    const { fetchPage } = setup(async () => new Response(new Uint8Array(CAP)));
    expect(await fetchPage('https://shop.example/edge')).toMatchObject({ ok: true, status: 200 });
  });

  it.each([
    ['timed-out', new DOMException('The operation timed out.', 'TimeoutError'), 'timeout'],
    ['aborted', new DOMException('This operation was aborted', 'AbortError'), 'timeout'],
    ['failed', new TypeError('fetch failed'), 'network'],
  ])('maps a %s request to an error result', async (_name, err, error) => {
    const { fetchPage } = setup(async () => {
      throw err;
    });
    expect(await fetchPage('https://shop.example/slow')).toEqual({ ok: false, error, redirects: [] });
  });

  it('records the redirect chain and spaces each hop by its own host', async () => {
    const hops: Record<string, Response> = {
      'https://bit.ly/x': redirect('https://shop.example/products/tee'),
      'https://shop.example/products/tee': redirect('/en-gb/products/tee'),
    };
    const { fetchPage } = setup(async (url) => hops[url] ?? new Response('page'));
    expect(await fetchPage('https://bit.ly/x')).toMatchObject({
      ok: true,
      url: 'https://bit.ly/x',
      finalUrl: 'https://shop.example/en-gb/products/tee',
      redirects: ['https://shop.example/products/tee', 'https://shop.example/en-gb/products/tee'],
    });
  });

  it('a 6-hop loop is too_many_redirects', async () => {
    let n = 0;
    const { fetchPage, calls } = setup(async () => redirect(`https://loop.example/${++n}`));
    expect(await fetchPage('https://loop.example/0')).toMatchObject({ ok: false, error: 'too_many_redirects' });
    expect(calls).toHaveLength(6);
  });

  it('sends no cookies, even when a hop sets one', async () => {
    const { fetchPage, calls } = setup(async (url) =>
      url.endsWith('/a') ? redirect('https://shop.example/b', { 'set-cookie': 'session=1' }) : new Response('ok'),
    );
    await fetchPage('https://shop.example/a');
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(new Headers(call.init.headers).has('cookie')).toBe(false);
  });

  it('honours Retry-After seconds: the host is backed off until then', async () => {
    const { fetchPage, calls, advance } = setup(async (url) =>
      url.endsWith('/a') ? new Response('slow down', { status: 429, headers: { 'retry-after': '120' } }) : new Response('ok'),
    );
    expect(await fetchPage('https://shop.example/a')).toMatchObject({ ok: false, error: 'rate_limited', status: 429 });
    advance(60_000);
    expect(await fetchPage('https://shop.example/b')).toMatchObject({ ok: false, error: 'rate_limited' });
    expect(calls).toHaveLength(1);
    advance(61_000);
    expect(await fetchPage('https://shop.example/b')).toMatchObject({ ok: true });
    expect(calls).toHaveLength(2);
  });

  it('says when the host may be asked again, on the 429 and on every request it holds back', async () => {
    const { fetchPage } = setup(async () => new Response('slow down', { status: 429, headers: { 'retry-after': '120' } }));
    const until = new Date(Date.parse('2026-10-30T12:00:00Z') + 120_000);
    expect(await fetchPage('https://shop.example/a')).toMatchObject({ error: 'rate_limited', retryAt: until });
    expect(await fetchPage('https://shop.example/b')).toMatchObject({ error: 'rate_limited', retryAt: until });
  });

  it('a 429 without Retry-After still backs the host off, for 15 minutes, and the next page is never asked', async () => {
    const { fetchPage, calls, advance } = setup(async (url) => (url.endsWith('.js') ? new Response('', { status: 429 }) : new Response('ok')));
    expect(await fetchPage('https://www.shop.example/products/tee.js')).toMatchObject({
      ok: false,
      error: 'rate_limited',
      status: 429,
      retryAt: new Date(Date.parse('2026-10-30T12:00:00Z') + 15 * MINUTE),
    });
    expect(await fetchPage('https://www.shop.example/products/tee')).toMatchObject({ error: 'rate_limited' });
    expect(calls).toHaveLength(1);
    advance(15 * MINUTE);
    expect(await fetchPage('https://www.shop.example/products/tee')).toMatchObject({ ok: true });
  });

  it.each([
    ['a huge number of seconds', '9'.repeat(400)],
    ['a date years away', 'Fri, 31 Dec 9999 23:59:59 GMT'],
  ])('a Retry-After of %s waits a day at most, so one site can never stall its links or the scheduler', async (_, header) => {
    const { fetchPage } = setup(async () => new Response('', { status: 429, headers: { 'retry-after': header } }));
    expect(await fetchPage('https://shop.example/a')).toMatchObject({ error: 'rate_limited', retryAt: new Date(Date.parse('2026-10-30T12:00:00Z') + 24 * 60 * MINUTE) });
  });

  it('honours Retry-After as an HTTP date', async () => {
    const until = new Date(Date.parse('2026-10-30T12:00:00Z') + 10 * MINUTE).toUTCString();
    const limited = setup(async (url) =>
      url.endsWith('/a') ? new Response('', { status: 503, headers: { 'retry-after': until } }) : new Response('ok'),
    );
    expect(await limited.fetchPage('https://shop.example/a')).toMatchObject({ ok: false, error: 'rate_limited', status: 503 });
    limited.advance(9 * MINUTE);
    expect(await limited.fetchPage('https://shop.example/b')).toMatchObject({ error: 'rate_limited' });
    limited.advance(2 * MINUTE);
    expect(await limited.fetchPage('https://shop.example/b')).toMatchObject({ ok: true });
  });

  it('a 503 without Retry-After is a plain result', async () => {
    const { fetchPage } = setup(async () => new Response('down', { status: 503 }));
    expect(await fetchPage('https://shop.example/a')).toMatchObject({ ok: true, status: 503 });
  });

  it('serves a cached result within 5 minutes, and fetches again after', async () => {
    const { fetchPage, calls, advance } = setup();
    await fetchPage('https://shop.example/a');
    advance(4 * MINUTE + 59_000);
    await fetchPage('https://shop.example/a');
    expect(calls).toHaveLength(1);
    advance(2000);
    await fetchPage('https://shop.example/a');
    expect(calls).toHaveLength(2);
  });

  it('never caches the uncached host (the demo shop, www. included), but keeps its 5 s spacing', async () => {
    const { fetchPage, calls, sleeps, advance } = setup(undefined, {}, 'shop.example');
    await fetchPage('https://shop.example/a');
    advance(MINUTE);
    await fetchPage('https://www.shop.example/a');
    await fetchPage('https://shop.example/a');
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([5000]);
    await fetchPage('https://other.example/a');
    await fetchPage('https://other.example/a');
    expect(calls).toHaveLength(4);
  });

  it('does not cache a timeout', async () => {
    let first = true;
    const { fetchPage, calls } = setup(async () => {
      if (first) {
        first = false;
        throw new DOMException('timed out', 'TimeoutError');
      }
      return new Response('ok');
    });
    await fetchPage('https://shop.example/a');
    expect(await fetchPage('https://shop.example/a')).toMatchObject({ ok: true });
    expect(calls).toHaveLength(2);
  });

  it('a challenge page is blocked', async () => {
    const { fetchPage } = setup(async () => new Response('<html>Please enable JS</html>', { status: 403, headers: { 'content-type': 'text/html' } }));
    expect(await fetchPage('https://www.etsy.example/listing/1')).toEqual({ ok: false, error: 'blocked', status: 403, redirects: [] });
  });

  describe('private addresses (SSRF)', () => {
    it.each([
      ['a metadata address', 'http://169.254.169.254/latest/meta-data'],
      ['loopback', 'http://127.0.0.1:3000/'],
      ['a private network', 'http://10.0.0.5/'],
      ['IPv6 loopback', 'http://[::1]/'],
      ['IPv6 unique local', 'http://[fd00::1]/'],
      ['an IPv4-mapped private address', 'http://[::ffff:10.0.0.5]/'],
      ['a NAT64 address of a private one', 'http://[64:ff9b::a00:5]/'],
      ['a 6to4 address of a private one', 'http://[2002:a00:5::1]/'],
      ['a local-use NAT64 address', 'http://[64:ff9b:1::a00:5]/'],
      ['an IPv4-compatible address', 'http://[::a00:5]/'],
      ['a Teredo address', 'http://[2001:0:a00:5::1]/'],
    ])('refuses %s without a request', async (_name, url) => {
      const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
      const { fetchPage, calls } = setup(undefined, { [host]: [host] });
      expect(await fetchPage(url)).toMatchObject({ ok: false, error: 'private_address' });
      expect(calls).toEqual([]);
    });

    it('refuses a public name that resolves to a private address', async () => {
      const { fetchPage, calls } = setup(undefined, { 'internal.example': ['192.168.1.10'] });
      expect(await fetchPage('https://internal.example/x')).toMatchObject({ ok: false, error: 'private_address' });
      expect(calls).toEqual([]);
    });

    it('refuses a redirect hop to a private address', async () => {
      const { fetchPage, calls } = setup(async () => redirect('http://127.0.0.1/admin'), { '127.0.0.1': ['127.0.0.1'] });
      expect(await fetchPage('https://shop.example/a')).toMatchObject({ ok: false, error: 'private_address', redirects: ['http://127.0.0.1/admin'] });
      expect(calls).toHaveLength(1);
    });

    it('a name that does not resolve is a network error', async () => {
      const { fetchPage, calls } = createWithLookup(async () => {
        throw new Error('ENOTFOUND');
      });
      expect(await fetchPage('https://nowhere.example/')).toMatchObject({ ok: false, error: 'network' });
      expect(calls).toEqual([]);
    });

    it('allowPrivate lets tests reach a local server', async () => {
      const calls: string[] = [];
      const fetchPage = createFetcher({
        fetch: (async (input: string | URL | Request) => {
          calls.push(String(input));
          return new Response('ok');
        }) as typeof fetch,
        now: () => new Date('2026-10-30T12:00:00Z'),
        sleep: async () => {},
        userAgent: UA,
        lookup: async (host) => [host],
        allowPrivate: true,
      });
      expect(await fetchPage('http://127.0.0.1:4000/x')).toMatchObject({ ok: true });
      expect(calls).toEqual(['http://127.0.0.1:4000/x']);
    });
  });

  describe('peek: headers only, for media', () => {
    it('an image far over the cap still answers, and its body is never read', async () => {
      const big = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(CAP)) });
      const { fetchPage } = setup(async () => new Response(big, { headers: { 'content-type': 'image/png' } }));
      expect(await fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: true, status: 200, contentType: 'image/png', body: '' });
    });

    it('keeps the redirects it followed', async () => {
      const { fetchPage } = setup(async (url) => (url.endsWith('/a.png') ? redirect('https://cdn.test/b.png') : new Response('', { headers: { 'content-type': 'image/png' } })));
      expect(await fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: true, redirects: ['https://cdn.test/b.png'] });
    });

    it('a 200 HTML challenge page is a block, so a bot wall is never reported as a broken image', async () => {
      const wall = setup(async () => new Response('<title>Just a moment...</title>', { status: 200, headers: { 'content-type': 'text/html' } }));
      expect(await wall.fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: false, error: 'blocked' });
      const page = setup(async () => new Response('<p>a page</p>', { status: 200, headers: { 'content-type': 'text/html' } }));
      expect(await page.fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: true, status: 200 });
    });

    it('a 403 HTML page is a block, as on a full fetch; a storage 403 stays an answer', async () => {
      const html = setup(async () => new Response('no', { status: 403, headers: { 'content-type': 'text/html' } }));
      expect(await html.fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: false, error: 'blocked' });
      const xml = setup(async () => new Response('<Error/>', { status: 403, headers: { 'content-type': 'application/xml' } }));
      expect(await xml.fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: true, status: 403 });
    });

    it('obeys Retry-After', async () => {
      const { fetchPage } = setup(async () => new Response('', { status: 429, headers: { 'retry-after': '60' } }));
      expect(await fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: false, error: 'rate_limited' });
    });

    it('refuses a redirect to a private address', async () => {
      const { fetchPage } = setup(async () => redirect('https://internal.test/a.png'), { 'internal.test': ['10.0.0.1'] });
      expect(await fetchPage('https://cdn.test/a.png', { peek: true })).toMatchObject({ ok: false, error: 'private_address' });
    });

    it('a peek and a full fetch never share a cache entry', async () => {
      const { fetchPage, calls } = setup();
      await fetchPage('https://cdn.test/a.png', { peek: true });
      expect(await fetchPage('https://cdn.test/a.png')).toMatchObject({ body: 'ok' });
      expect(calls).toHaveLength(2);
    });
  });

  describe('follow: stop at a hop the caller does not want fetched', () => {
    it('returns the redirect target without fetching it, and caches that separately', async () => {
      const { fetchPage, calls } = setup(async (url) =>
        url === 'https://bit.ly/x' ? redirect('https://www.etsy.com/listing/1') : new Response('page'),
      );
      const stop = (next: string) => !next.includes('etsy.com');
      expect(await fetchPage('https://bit.ly/x', { follow: stop })).toMatchObject({
        ok: true,
        status: 301,
        url: 'https://bit.ly/x',
        finalUrl: 'https://www.etsy.com/listing/1',
        redirects: ['https://www.etsy.com/listing/1'],
        body: '',
      });
      expect(calls.map((c) => c.url)).toEqual(['https://bit.ly/x']);
      await fetchPage('https://bit.ly/x');
      expect(calls.map((c) => c.url)).toEqual(['https://bit.ly/x', 'https://bit.ly/x', 'https://www.etsy.com/listing/1']);
    });
  });
});

function createWithLookup(lookup: (host: string) => Promise<string[]>) {
  const calls: string[] = [];
  const fetchPage = createFetcher({
    fetch: (async (input: string | URL | Request) => {
      calls.push(String(input));
      return new Response('ok');
    }) as typeof fetch,
    now: () => new Date('2026-10-30T12:00:00Z'),
    sleep: async () => {},
    userAgent: UA,
    lookup,
  });
  return { fetchPage, calls };
}

describe('withLocalShop', () => {
  const answer = async (url: string) => new Response(`shop page for ${new URL(url).pathname}`, { status: 200, headers: { 'content-type': 'text/html' } });
  const network = vi.fn(async (url: string) => ({ ok: true as const, status: 200, url, finalUrl: url, redirects: [], contentType: 'text/html', body: 'from the network' }));

  it('a .localhost demo shop is answered in process, since the fetcher refuses private addresses', async () => {
    const fetchPage = withLocalShop(network, 'lastcall-shop.localhost', answer);
    expect(await fetchPage('https://lastcall-shop.localhost/products/lastcall-tee')).toMatchObject({ ok: true, status: 200, body: 'shop page for /products/lastcall-tee' });
    expect(network).not.toHaveBeenCalled();
    expect(await fetchPage('https://example.com/a')).toMatchObject({ body: 'from the network' });
  });

  it('a public shop host goes through the network like any site', async () => {
    expect(withLocalShop(network, 'lastcall-shop.example.com', answer)).toBe(network);
  });
});

// DNS rebinding: the address check and the connection must use one lookup. publicOnlyFetch checks the address as the
// connection opens, so a name that passed the earlier check and now points inside is refused before any byte is sent.
describe('publicOnlyFetch', () => {
  async function localServer() {
    let hits = 0;
    const server = createServer((_req, res) => {
      hits++;
      res.end('internal');
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return { port, hits: () => hits, close: () => new Promise((done) => server.close(done)) };
  }

  it('refuses to connect when the name resolves to a private address, even after the check said public', async () => {
    const server = await localServer();
    try {
      // The pre-check is told the name is public (the first DNS answer); the connection then finds it is loopback
      const fetchPage = createFetcher({ fetch: publicOnlyFetch(), now: () => new Date(), sleep: async () => {}, userAgent: UA, lookup: async () => [PUBLIC_IP] });

      const result = await fetchPage(`http://localhost:${server.port}/`);

      expect(result).toMatchObject({ ok: false, error: 'network' });
      expect(server.hits()).toBe(0);
    } finally {
      await server.close();
    }
  });
});
