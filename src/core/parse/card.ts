import type { FetchResult } from '../../fetcher/fetcher';

// The link card (ADR-0011): the title and preview image a network shows under a post, read from the linked page's
// Open Graph and Twitter tags. Notify-only, like the media check: a broken card never causes a hold.

export type Card = { title?: string; image?: string };

const META = /<meta\b[^>]*>/gi;
const ATTR = /([a-z:-]+)\s*=\s*("([^"]*)"|'([^']*)')/gi;
const TITLE = /<title\b[^>]*>([^<]*)<\/title>/i;
const IMAGE_TYPE = /^image\//i;

/** The card a network would build from this page: og:/twitter: title and image, the <title> as a fallback. */
export function parseCard(html: string, pageUrl: string): Card {
  const tags = new Map<string, string>();
  for (const [tag] of html.matchAll(META)) {
    const attrs = new Map([...tag.matchAll(ATTR)].map((m) => [m[1]!.toLowerCase(), m[3] ?? m[4] ?? '']));
    const key = (attrs.get('property') ?? attrs.get('name'))?.toLowerCase();
    const content = attrs.get('content')?.trim();
    if (key && content && !tags.has(key)) tags.set(key, content);
  }
  const card: Card = {};
  const title = tags.get('og:title') ?? tags.get('twitter:title') ?? TITLE.exec(html)?.[1]?.trim();
  if (title) card.title = title;
  const image = tags.get('og:image') ?? tags.get('og:image:url') ?? tags.get('twitter:image');
  if (image) {
    try {
      card.image = new URL(image, pageUrl).href;
    } catch {
      // A malformed image URL can't load: kept as given so the check reports it.
      card.image = image;
    }
  }
  return card;
}

/**
 * What's wrong with the card, or undefined. `imageRes` is the fetch of `card.image`. A failed fetch, a busy server or a
 * blocked one proves nothing, so it never counts as a problem.
 */
export function cardProblem(card: Card, imageRes?: FetchResult): string | undefined {
  if (!card.title) return 'its link card has no title';
  if (!card.image || !imageRes || !imageRes.ok) return undefined;
  if (imageRes.status === 429 || imageRes.status >= 500) return undefined;
  if (imageRes.status !== 200) return `its preview image answers HTTP ${imageRes.status}`;
  if (!IMAGE_TYPE.test(imageRes.contentType)) return "its preview image isn't an image";
  return undefined;
}
