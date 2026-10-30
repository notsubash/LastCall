// The polite fetcher, v0 (spec §10, non-negotiable 9): Lastcall User-Agent, one request per host per 5 s,
// 10 s timeout, 2 MB cap. No cookies or auth. A non-2xx is returned as is; the parser reads it as `none`.

export type FetchResult =
  | { ok: true; status: number; finalUrl: string; body: string }
  | { ok: false; error: 'timeout' | 'network' | 'oversized' };

const HOST_SPACING_MS = 5000;
const TIMEOUT_MS = 10_000;
const MAX_BODY_BYTES = 2_097_152;

export function createFetcher(deps: {
  fetch: typeof fetch;
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  userAgent: string;
}): (url: string) => Promise<FetchResult> {
  const nextAllowed = new Map<string, number>();

  return async (url) => {
    // The slot is taken before waiting, so concurrent calls to one host queue up 5 s apart.
    const host = new URL(url).host;
    const nowMs = deps.now().getTime();
    const start = Math.max(nowMs, nextAllowed.get(host) ?? nowMs);
    nextAllowed.set(host, start + HOST_SPACING_MS);
    if (start > nowMs) await deps.sleep(start - nowMs);

    try {
      const res = await deps.fetch(url, {
        headers: { 'user-agent': deps.userAgent },
        redirect: 'follow',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const body = await readCapped(res);
      if (body === null) return { ok: false, error: 'oversized' };
      return { ok: true, status: res.status, finalUrl: res.url || url, body };
    } catch (err) {
      const timedOut = err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return { ok: false, error: timedOut ? 'timeout' : 'network' };
    }
  };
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
