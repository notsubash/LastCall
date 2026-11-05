import type { FetchResult } from '../../fetcher/fetcher';

// Media reachability (FR-C4, W5.7). Buffer's own rules for media, from §14 run 4: 200, an image or video type, no
// redirect, no auth. Separate from the verdict engine: a finding is notify-only and can never cause a hold.

const AMZ_DATE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;
const MEDIA_TYPE = /^(image|video)\//i;

/** When a signed URL stops working: S3 (`X-Amz-Date` + `X-Amz-Expires`), CloudFront (`Expires=` + `Signature=`) or Azure (`se=` + `sig=`). */
export function signedExpiry(url: URL): Date | undefined {
  const params = new Map([...url.searchParams].map(([name, value]) => [name.toLowerCase(), value]));
  const amz = AMZ_DATE.exec(params.get('x-amz-date') ?? '');
  const seconds = params.get('x-amz-expires');
  if (amz && seconds && /^\d+$/.test(seconds)) {
    const [, y, mo, d, h, mi, s] = amz.map(Number);
    return new Date(Date.UTC(y!, mo! - 1, d, h, mi, s) + Number(seconds) * 1000);
  }
  const expires = params.get('expires');
  if (expires && params.has('signature') && /^\d+$/.test(expires)) return new Date(Number(expires) * 1000);
  const se = params.get('se');
  if (se && params.has('sig') && !Number.isNaN(Date.parse(se))) return new Date(se);
  return undefined;
}

/** What's wrong with this asset for a post due at `dueAt`, or undefined. A failed check says nothing. */
export function mediaProblem(res: FetchResult, url: string, dueAt: Date): string | undefined {
  const expires = signedExpiry(new URL(url));
  if (expires && expires < dueAt) return 'its signed link expires before the post is due';
  if (!res.ok) return undefined;
  if (res.redirects.length > 0) return 'it redirects, and Buffer needs a direct link';
  // A busy or failing server says nothing about the file.
  if (res.status === 429 || res.status >= 500) return undefined;
  if (res.status !== 200) return `it answers HTTP ${res.status}`;
  if (!MEDIA_TYPE.test(res.contentType)) return "it isn't an image or a video";
  return undefined;
}
