// Builds src/web/icons.svg, one sprite: the Phosphor duotone icons named in src/web/icons.tsx (@phosphor-icons/core,
// MIT) and the channel logos named in src/web/brands.tsx (simple-icons, CC0), both devDependencies.
// Run: npx tsx scripts/icons.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { BRANDS, SOURCE_BRANDS } from '../src/web/brands';
import { ICON_NAMES } from '../src/web/icons';

const dir = new URL('../node_modules/@phosphor-icons/core/assets/duotone/', import.meta.url);
/** Lastcall's own glyphs, drawn on Phosphor's 256 grid with its 16-unit round stroke and duotone layer. */
const CUSTOM: Record<string, string> = {
  // Hush: a face with closed eyes and a finger to its lips. Phosphor has no "shh".
  hush:
    '<symbol id="hush" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M150 205.5A92 92 0 1 0 106 205.5" stroke="none" style="fill: var(--tint, currentColor); opacity: var(--tint-o, 0.2)"/>' +
    '<path d="M150 205.5A92 92 0 1 0 106 205.5"/><path d="M78 98q18 14 36 0M142 98q18 14 36 0"/>' +
    '<path d="M78 156q12 6 22 2M156 158q10 4 22-2"/><rect x="112" y="124" width="32" height="116" rx="16"/></symbol>',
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
