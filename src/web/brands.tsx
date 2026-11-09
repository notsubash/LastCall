import { Icon, ICON_URL, type IconName } from './icons';
import { DISCORD_MARK, SLACK_MARK } from './chatLogos';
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

/** The platforms whose own feed Lastcall reads, by Simple Icons slug, in their own colours (Insights' "Read by"). */
export const SOURCE_BRANDS: Record<string, string> = {
  shopify: '#7AB55C',
  woocommerce: '#96588A',
  greenhouse: '#24A47F',
  youtube: '#FF0000',
};

/** A source's logo when it has one, else its icon. Decorative: the source's name is always written beside it. */
export function SourceMark({ brand, icon }: { brand?: string; icon: IconName }) {
  const color = brand && SOURCE_BRANDS[brand];
  if (!color) return <Icon name={icon} />;
  return (
    <svg class="brand-mark" style={`color: ${color}`} aria-hidden="true" focusable="false">
      <use href={`${ICON_URL}#brand-${brand}`} />
    </svg>
  );
}

/** The Discord or Slack mark for team alerts (ADR-0012), drawn inline in the service's own colours. Decorative. */
export function ChatLogo({ kind }: { kind: 'discord' | 'slack' }) {
  return (
    <svg class="brand-mark chat-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {kind === 'discord' ? <path fill={DISCORD_MARK.color} d={DISCORD_MARK.path} /> : SLACK_MARK.map(([fill, d]) => <path fill={fill} d={d} />)}
    </svg>
  );
}
