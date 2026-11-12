// Builds src/web/icons.svg, one sprite: the Phosphor duotone icons named in src/web/icons.tsx (@phosphor-icons/core,
// MIT) and the channel logos named in src/web/brands.tsx (simple-icons, CC0), both devDependencies.
// Run: npx tsx scripts/icons.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { BRANDS, SOURCE_BRANDS } from '../src/web/brands';
import { ICON_NAMES } from '../src/web/icons';

const dir = new URL('../node_modules/@phosphor-icons/core/assets/duotone/', import.meta.url);
/** Lastcall's own glyphs, drawn on Phosphor's 256 grid with its 16-unit round stroke and duotone layer. */
const CUSTOM: Record<string, string> = {
  // Hush: "shh", a finger across closed lips (docs/brand/silence.png), as lips cut by the finger, the mouth's line
  // narrowing to each corner and the fingernail; the duotone layer fills the lips around the finger.
  hush:
    '<symbol id="hush" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M24 104C44 64 76 32 100 32L128 42L156 32C180 32 212 64 232 104C216 140 188 166 156 172V104A28 28 0 0 0 128 76H100V172C68 166 40 140 24 104Z" stroke="none" style="fill: var(--tint, currentColor); opacity: var(--tint-o, 0.2)"/>' +
    '<path d="M100 172C68 166 40 140 24 104C44 64 76 32 100 32L128 42L156 32C180 32 212 64 232 104C216 140 188 166 156 172"/>' +
    '<path d="M100 90L24 104L100 126"/>' +
    '<path d="M156 90L232 104L156 126"/>' +
    '<path d="M100 232V76H128A28 28 0 0 1 156 104V232"/>' +
    '<path d="M122 76V104A20 20 0 0 1 102 124"/>' +
    '</symbol>',
};
const symbols = ICON_NAMES.map((name) => {
  if (CUSTOM[name]) return CUSTOM[name];
  const svg = readFileSync(new URL(`${name}-duotone.svg`, dir), 'utf8');
  // The duotone layer takes --tint (and --tint-o) when the page sets them.
  const body = svg
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replaceAll('opacity="0.2"', 'style="fill: var(--tint, currentColor); opacity: var(--tint-o, 0.2)"');
  return `<symbol id="${name}" viewBox="0 0 256 256" fill="currentColor">${body}</symbol>`;
});
const brandDir = new URL('../node_modules/simple-icons/icons/', import.meta.url);
const brands = [...new Set([...Object.values(BRANDS).map((b) => b.slug), ...Object.keys(SOURCE_BRANDS)])].map((slug) => {
  const svg = readFileSync(new URL(`${slug}.svg`, brandDir), 'utf8');
  const path = /<path d="([^"]+)"/.exec(svg)![1];
  return `<symbol id="brand-${slug}" viewBox="0 0 24 24" fill="currentColor"><path d="${path}"/></symbol>`;
});
writeFileSync(new URL('../src/web/icons.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg">${[...symbols, ...brands].join('')}</svg>\n`);
console.log(`icons.svg: ${ICON_NAMES.length} icons, ${brands.length} channel logos`);
