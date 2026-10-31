import type { Evidence } from '../evidence';

// YouTube oEmbed (tier 1). 401/403 (private or embedding off) stay `none` until experiment E6 settles them.

const SOURCE = 'youtube-oembed';

export function oEmbedUrl(videoUrl: string): string {
  return `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`;
}

export function parseOEmbed(res: { status: number; body: string }, fetchedAt: Date): Evidence {
  const base = { tier: 1 as const, source: SOURCE, fetchedAt, rawExcerpt: res.body.slice(0, 200) };
  if (res.status === 400 || res.status === 404) {
    return { ...base, says: 'gone', reason: 'video removed', detail: 'video removed' };
  }
  if (res.status === 401 || res.status === 403) return { ...base, says: 'none', detail: 'private or embedding disabled' };
  if (res.status !== 200) return { ...base, says: 'none', detail: `HTTP ${res.status}` };
  let title: unknown;
  try {
    title = (JSON.parse(res.body) as { title?: unknown }).title;
  } catch {
    // Unreadable is `none` below.
  }
  if (typeof title !== 'string') return { ...base, says: 'none', detail: 'unreadable oEmbed' };
  return { ...base, says: 'available', detail: 'video available' };
}
