import type { Evidence } from '../evidence';
import { mapAvailability } from './jsonld';

// Page hints (tier 4): logged as a conflict or confirmation only. They never move a verdict (ADR-0004).

const SOURCE = 'page-hints';
const META = /<meta\b[^>]*>/gi;
const AVAILABILITY_PROPERTY = /\b(?:property|name)=["'](?:og|product):availability["']/i;
const CONTENT = /\bcontent=["']([^"']*)["']/i;
const SOLD_OUT_TEXT = /\b(sold out|out of stock)\b/i;
/** Open Graph's own availability words, which aren't schema.org values. */
const OG_VALUES: Record<string, 'available' | 'unavailable'> = {
  instock: 'available',
  'in stock': 'available',
  preorder: 'available',
  'available for order': 'available',
  oos: 'unavailable',
  'out of stock': 'unavailable',
  discontinued: 'unavailable',
};

/** At most one meta hint and one text hint. */
export function parsePageHints(html: string, fetchedAt: Date): Evidence[] {
  const base = { tier: 4 as const, source: SOURCE, fetchedAt };
  const hints: Evidence[] = [];

  const meta = [...html.matchAll(META)].map((m) => m[0]).find((tag) => AVAILABILITY_PROPERTY.test(tag));
  const content = meta ? CONTENT.exec(meta)?.[1] : undefined;
  if (content !== undefined) {
    const mapped = OG_VALUES[content.toLowerCase()] ?? mapAvailability(content);
    const says = typeof mapped === 'string' ? mapped : 'none';
    hints.push({ ...base, says, detail: `meta availability ${content}`, rawExcerpt: meta!.slice(0, 500) });
  }

  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, ' ');
  const sold = SOLD_OUT_TEXT.exec(text);
  if (sold) hints.push({ ...base, says: 'unavailable', detail: 'page text says sold out', rawExcerpt: sold[0] });
  return hints;
}
