import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Phosphor duotone icons (MIT, phosphoricons.com) and Lastcall's own (scripts/icons.ts: hush), served as one cached sprite. To add one: put its Phosphor name here,
// run `npx tsx scripts/icons.ts`, then use <Icon name="..." />.
export const ICON_NAMES = [
  'check-circle', 'warning-circle', 'pause-circle', 'question', 'circle-notch', 'hourglass-medium', 'link-break', 'link',
  'calendar-dots', 'flask', 'binoculars', 'pulse', 'gear-six', 'sun', 'moon', 'arrow-up-right', 'arrow-square-out',
  'snowflake', 'trash', 'envelope-simple', 'sign-in', 'sign-out', 'arrow-counter-clockwise', 'magnifying-glass',
  'caret-down', 'caret-left', 'caret-right', 'storefront', 'shield-check', 'clock', 'seal-check', 'play', 'pause', 'check', 'x', 'info',
  'lock-simple', 'paper-plane-tilt', 'eye-slash', 'broadcast', 'lightning', 'cursor-click', 'file-text', 'hand-palm',
  'monitor', 'arrow-left', 'arrow-right', 'arrows-clockwise', 'tag',
  'shopping-bag', 'ticket', 'briefcase', 'calendar-x', 'file-x', 'arrow-bend-up-right', 'video-camera-slash',
  'chart-bar', 'list-bullets', 'sidebar-simple', 'swap', 'robot', 'hush', 'image-broken', 'alarm', 'video-camera', 'book-open-text', 'globe', 'keyboard',
] as const;

export type IconName = (typeof ICON_NAMES)[number];

export const ICON_SPRITE = readFileSync(new URL('./icons.svg', import.meta.url));
/** The sprite's URL, versioned by content so it can be cached forever. */
export const ICON_URL = `/icons.svg?v=${createHash('sha256').update(ICON_SPRITE).digest('hex').slice(0, 10)}`;

/** A decorative icon (aria-hidden); the words beside it carry the meaning. `spin` turns it, for "Checking". */
export function Icon({ name, spin }: { name: IconName; spin?: boolean }) {
  return (
    <svg class={spin ? 'i i-spin' : 'i'} aria-hidden="true" focusable="false">
      <use href={`${ICON_URL}#${name}`} />
    </svg>
  );
}
