import { ICON_URL } from './icons';
import { serviceName } from './service';

// Channel logos (Simple Icons, CC0; the marks belong to their owners and name the channel, nothing more). They keep
// their own colours, because people recognise them before they read them. Black marks (X, TikTok, Threads) take the
// text colour so they show in both themes. LinkedIn asked Simple Icons to remove its mark and Start Page has none, so
// those get a letter tile rather than an imitation. To add one: put the Buffer service and its Simple Icons slug here,
// then run `npx tsx scripts/icons.ts`.
export const BRANDS: Record<string, { slug: string; color: string }> = {
  instagram: { slug: 'instagram', color: '#FF0069' },
  facebook: { slug: 'facebook', color: '#0866FF' },
  twitter: { slug: 'x', color: 'currentColor' },
  pinterest: { slug: 'pinterest', color: '#BD081C' },
  tiktok: { slug: 'tiktok', color: 'currentColor' },
  googlebusiness: { slug: 'google', color: '#4285F4' },
  mastodon: { slug: 'mastodon', color: '#6364FF' },
  youtube: { slug: 'youtube', color: '#FF0000' },
  threads: { slug: 'threads', color: 'currentColor' },
  bluesky: { slug: 'bluesky', color: '#1185FE' },
};

/** The channel's logo, or a letter tile when there is none. Decorative: the channel's name is always written beside it. */
export function Brand({ service }: { service: string }) {
  const brand = BRANDS[service];
  if (!brand) return <span class="brand-tile" aria-hidden="true">{serviceName(service).charAt(0)}</span>;
  return (
    <svg class="brand-mark" style={`color: ${brand.color}`} aria-hidden="true" focusable="false">
      <use href={`${ICON_URL}#brand-${brand.slug}`} />
    </svg>
  );
}
