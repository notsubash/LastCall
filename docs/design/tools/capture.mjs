// Screenshots, axe and an overflow check for each page. Usage: node capture.mjs <outDir> [baseUrl] [names...]
import { chromium } from 'playwright-core';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';

const out = process.argv[2];
const base = process.argv[3] ?? 'http://localhost:4177';
const only = process.argv.slice(4);
mkdirSync(out, { recursive: true });
const names = only.length ? only : await (await fetch(base + '/')).json();
const axe = readFileSync(createRequire(process.cwd() + '/').resolve('axe-core/axe.min.js'), 'utf8');
const browser = await chromium.launch({ channel: 'chrome' });
const problems = [];
for (const [label, width, height] of [['desktop', 1280, 900], ['phone', 360, 780]]) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  for (const name of names) {
    await page.goto(`${base}/${name}`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    if (name.endsWith('-drawers')) await page.evaluate(() => document.querySelectorAll('details').forEach((d) => (d.open = true)));
    await page.screenshot({ path: `${out}/${name}-${label}.png`, fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0) problems.push(`${name} ${label}: overflows by ${overflow}px`);
    await page.evaluate(axe);
    const res = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
    for (const v of res.violations) problems.push(`${name} ${label}: ${v.impact} ${v.id} x${v.nodes.length}: ${v.nodes[0].target} ${(v.nodes[0].any[0]?.message ?? '').slice(0, 110)}`);
  }
  await page.close();
}
await browser.close();
console.log(problems.length ? problems.join('\n') : `clean: ${names.length} pages at 2 widths`);
