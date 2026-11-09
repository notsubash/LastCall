import { SHORTENER_HOSTS, TRACKING_PARAMS, WALLED_HOSTS } from '../../config';
import { jobLink, type JobSource } from '../parse/jobs';
import { wooProduct } from '../parse/woo';

export type ExtractedLink = { url: string; source: 'text' | 'metadata' };
export type CheckerId = 'shopify-feed' | 'youtube-oembed' | JobSource | 'woocommerce' | 'page' | 'shortener' | 'walled' | 'unrouted';

/** Checkers that read a platform's own feed, so they answer for stock or status before any check has run. */
export const FEED_CHECKERS: CheckerId[] = ['shopify-feed', 'youtube-oembed', 'woocommerce', 'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'recruitee'];

/** A URL is not glued to a preceding word character, `.` or `/` (so `Visithttps://` and `x.www.` do not match). */
const TEXT_URL = /(?<![\w./])(?:https?:\/\/|www\.)\S+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?'"*]$/;
const CLOSER_OPENER: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
const TRACKING_PREFIX = 'utm_';
const SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;
const SHOPIFY_PATH = /^(\/[a-z]{2}(-[a-z]{2,4})?)?(\/collections\/[^/]+)?\/products\/[^/.]+\/?$/i;
const YOUTUBE_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com'];

/** Finds links in a post's text and link-card metadata, deduped by match key (first appearance wins). */
export function extractLinks(text: string, metadata: unknown): ExtractedLink[] {
  const candidates: ExtractedLink[] = [
    ...textUrls(text).map((url) => ({ url, source: 'text' as const })),
    ...metadataUrls(metadata).map((url) => ({ url, source: 'metadata' as const })),
  ];

  const seen = new Set<string>();
  const links: ExtractedLink[] = [];
  for (const candidate of candidates) {
    const key = matchKey(candidate.url);
    if (seen.has(key)) continue;
    seen.add(key);
    links.push(candidate);
  }
  return links;
}

/** The identity of a page: no tracking params, no fragment, one trailing `/` removed. Unparseable input is returned as is. */
export function matchKey(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  const pairs = parsed.search ? parsed.search.slice(1).split('&') : [];
  const kept = pairs.filter((pair) => !isTrackingParam(pair.split('=')[0]));
  parsed.hash = '';
  parsed.search = kept.join('&');

  const href = parsed.href;
  const queryAt = href.indexOf('?');
  const path = queryAt === -1 ? href : href.slice(0, queryAt);
  const query = queryAt === -1 ? '' : href.slice(queryAt);
  return (path.endsWith('/') ? path.slice(0, -1) : path) + query;
}

/**
 * Checker chain for a link (FR-C5). Accepts a URL or a match key; a bare host such as `www.etsy.com/x` is read as
 * https. Walled hosts come first, so a walled shortener (`amzn.to`) is never resolved.
 */
export function route(url: string): CheckerId {
  const parsed = parseRoutable(url);
  if (!parsed) return 'unrouted';
  const onHost = (entry: string) => parsed.hostname === entry || parsed.hostname.endsWith(`.${entry}`);
  if (WALLED_HOSTS.some(onHost)) return 'walled';
  if (SHORTENER_HOSTS.some(onHost)) return 'shortener';
  if (isYouTubeVideo(parsed)) return 'youtube-oembed';
  const job = jobLink(parsed);
  if (job) return job.source;
  if (SHOPIFY_PATH.test(parsed.pathname)) return 'shopify-feed';
  if (wooProduct(parsed)) return 'woocommerce';
  return 'page';
}

function isYouTubeVideo(url: URL): boolean {
  if (url.hostname === 'youtu.be') return /^\/[\w-]+$/.test(url.pathname);
  if (!YOUTUBE_HOSTS.includes(url.hostname)) return false;
  return (url.pathname === '/watch' && url.searchParams.has('v')) || /^\/shorts\/[\w-]+$/.test(url.pathname);
}

/**
 * The text with every link whose match key is `oldKey` replaced by `newUrl`, found exactly as textUrls finds links
 * (whole tokens, trailing punctuation left in place), or null when there is none. Nothing else changes.
 */
export function replaceLink(text: string, oldKey: string, newUrl: string): string | null {
  const spans: [number, number][] = [];
  for (const token of text.matchAll(/\S+/g)) {
    if (token[0].startsWith('@') || token[0].startsWith('#')) continue;
    for (const match of token[0].matchAll(TEXT_URL)) {
      const cleaned = trimTrailing(match[0]);
      const url = /^www\./i.test(cleaned) ? `https://${cleaned}` : cleaned;
      if (!isLinkUrl(url) || matchKey(url) !== oldKey) continue;
      const start = token.index + match.index;
      spans.push([start, start + cleaned.length]);
    }
  }
  if (spans.length === 0) return null;
  let out = text;
  for (const [start, end] of spans.reverse()) out = out.slice(0, start) + newUrl + out.slice(end);
  return out;
}

/** Scans whitespace-delimited tokens. Tokens starting with `@` (handles) or `#` (tags) are skipped. */
function textUrls(text: string): string[] {
  const urls: string[] = [];
  for (const token of text.split(/\s+/)) {
    if (token.startsWith('@') || token.startsWith('#')) continue;
    for (const match of token.matchAll(TEXT_URL)) {
      const cleaned = trimTrailing(match[0]);
      const url = /^www\./i.test(cleaned) ? `https://${cleaned}` : cleaned;
      if (isLinkUrl(url)) urls.push(url);
    }
  }
  return urls;
}

function metadataUrls(metadata: unknown): string[] {
  if (typeof metadata !== 'object' || metadata === null) return [];
  const fields = metadata as Record<string, unknown>;
  const attachment = fields.linkAttachment;
  const values = [
    typeof attachment === 'object' && attachment !== null ? (attachment as Record<string, unknown>).url : undefined,
    fields.link,
    fields.url,
  ];
  return values.filter((value): value is string => typeof value === 'string' && isLinkUrl(value));
}

/** Drops trailing sentence punctuation, and closing brackets that have no opener in the URL. */
function trimTrailing(raw: string): string {
  let url = raw;
  for (;;) {
    if (TRAILING_PUNCTUATION.test(url)) {
      url = url.slice(0, -1);
      continue;
    }
    const closer = url.slice(-1);
    const opener = CLOSER_OPENER[closer];
    if (opener && count(url, closer) > count(url, opener)) {
      url = url.slice(0, -1);
      continue;
    }
    return url;
  }
}

/** An http(s) URL with a dotted host, so `https://www` and `https://localhost` are not links. */
function isLinkUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

function parseRoutable(url: string): URL | null {
  try {
    return new URL(SCHEME.test(url) ? url : `https://${url}`);
  } catch {
    return null;
  }
}

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return TRACKING_PARAMS.includes(lower) || lower.startsWith(TRACKING_PREFIX);
}

function count(text: string, char: string): number {
  return text.split(char).length - 1;
}
