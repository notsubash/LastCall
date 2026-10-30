import { describe, expect, it } from 'vitest';
import { createFetcher } from './fetcher';

const UA = 'Lastcall/1.0 (+https://lastcall.example/about-checker)';
const CAP = 2_097_152;

function setup(respond: (url: string, init: RequestInit) => Promise<Response> = async () => new Response('ok')) {
  const calls: { url: string; init: RequestInit }[] = [];
  const sleeps: number[] = [];
  let clock = new Date('2026-10-30T12:00:00Z');
  const fetchPage = createFetcher({
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init: init ?? {} });
      return respond(String(input), init ?? {});
    }) as typeof fetch,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock = new Date(clock.getTime() + ms);
    },
    userAgent: UA,
  });
  return { fetchPage, calls, sleeps, advance: (ms: number) => (clock = new Date(clock.getTime() + ms)) };
}

describe('createFetcher', () => {
  it('sends the Lastcall User-Agent, follows redirects, sets a timeout and sends no cookie', async () => {
    const { fetchPage, calls } = setup(async () => new Response('{"available":true}', { status: 200 }));
    const result = await fetchPage('https://shop.example/products/tee.js');

    expect(result).toEqual({
      ok: true,
      status: 200,
      finalUrl: 'https://shop.example/products/tee.js',
      body: '{"available":true}',
    });
    const headers = new Headers(calls[0]!.init.headers);
    expect(headers.get('user-agent')).toBe(UA);
    expect(headers.has('cookie')).toBe(false);
    expect(calls[0]!.init.redirect).toBe('follow');
    expect(calls[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('returns a non-2xx status as a result, not an error', async () => {
    const { fetchPage } = setup(async () => new Response('nope', { status: 429 }));
    expect(await fetchPage('https://shop.example/a')).toMatchObject({ ok: true, status: 429, body: 'nope' });
  });

  it('waits 5 s before a second request to the same host, but not for a different host', async () => {
    const { fetchPage, sleeps, calls } = setup();
    await fetchPage('https://shop.example/a');
    expect(sleeps).toEqual([]);

    await fetchPage('https://other.example/a');
    expect(sleeps).toEqual([]);

    await fetchPage('https://shop.example/b');
    expect(sleeps).toEqual([5000]);
    expect(calls.map((c) => c.url)).toEqual(['https://shop.example/a', 'https://other.example/a', 'https://shop.example/b']);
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

  it('spaces concurrent requests to the same host', async () => {
    const { fetchPage, sleeps } = setup();
    await Promise.all([fetchPage('https://shop.example/a'), fetchPage('https://shop.example/b'), fetchPage('https://shop.example/c')]);
    // The fake sleep moves the clock as it is called, so the third call starts 5 s in and still waits 5 s more.
    expect(sleeps).toEqual([5000, 5000]);
  });

  it('abandons a body past 2 MB as oversized', async () => {
    const { fetchPage } = setup(async () => new Response(new Uint8Array(3 * 1024 * 1024)));
    expect(await fetchPage('https://shop.example/big')).toEqual({ ok: false, error: 'oversized' });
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
    expect(await fetchPage('https://shop.example/endless')).toEqual({ ok: false, error: 'oversized' });
    expect(pulled).toBeLessThan(CAP + 4 * 65_536);
  });

  it('accepts a body of exactly 2 MB', async () => {
    const { fetchPage } = setup(async () => new Response(new Uint8Array(CAP)));
    expect(await fetchPage('https://shop.example/edge')).toMatchObject({ ok: true, status: 200 });
  });

  it('maps a timed-out request to timeout', async () => {
    const { fetchPage } = setup(async () => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    expect(await fetchPage('https://shop.example/slow')).toEqual({ ok: false, error: 'timeout' });
  });

  it('maps an aborted request to timeout', async () => {
    const { fetchPage } = setup(async () => {
      throw new DOMException('This operation was aborted', 'AbortError');
    });
    expect(await fetchPage('https://shop.example/slow')).toEqual({ ok: false, error: 'timeout' });
  });

  it('maps any other failure to network', async () => {
    const { fetchPage } = setup(async () => {
      throw new TypeError('fetch failed');
    });
    expect(await fetchPage('https://shop.example/down')).toEqual({ ok: false, error: 'network' });
  });
});
