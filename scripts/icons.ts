// Builds src/web/icons.svg, one sprite: the Phosphor duotone icons named in src/web/icons.tsx (@phosphor-icons/core,
// MIT) and the channel logos named in src/web/brands.tsx (simple-icons, CC0), both devDependencies.
// Run: npx tsx scripts/icons.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { BRANDS, SOURCE_BRANDS } from '../src/web/brands';
import { ICON_NAMES } from '../src/web/icons';

const dir = new URL('../node_modules/@phosphor-icons/core/assets/duotone/', import.meta.url);
/** Lastcall's own glyphs, drawn on Phosphor's 256 grid with its 16-unit round stroke and duotone layer. */
const CUSTOM: Record<string, string> = {
  // Hush: a face with its mouth zipped shut, as 🤐: the zipper across the lips, its pull tab at the end.
  hush:
    '<symbol id="hush" viewBox="0 0 256 256" fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="128" cy="128" r="96" stroke="none" style="fill: var(--tint, currentColor); opacity: var(--tint-o, 0.2)"/><circle cx="128" cy="128" r="96"/>' +
    '<circle cx="94" cy="100" r="10" fill="currentColor" stroke="none"/><circle cx="162" cy="100" r="10" fill="currentColor" stroke="none"/>' +
    '<path d="M72 160H164"/><path d="M88 148v24M108 148v24M128 148v24M148 148v24" stroke-width="10"/>' +
    '<rect x="164" y="146" width="30" height="40" rx="10"/></symbol>',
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
