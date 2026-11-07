// Keyboard walk: Tab through each page, recording the order and whether every stop shows a visible focus ring.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1000, height: 800 } });
for (const name of process.argv.slice(2)) {
  await page.goto(`http://localhost:4177/${name}`);
  await page.evaluate(() => document.fonts.ready);
  const stops = []; const noRing = [];
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const s = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const st = getComputedStyle(el);
      return { text: (el.textContent || el.getAttribute('name') || el.tagName).trim().slice(0, 28), ring: st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) >= 2, h: el.getBoundingClientRect().height, w: el.getBoundingClientRect().width };
    });
    if (!s) break;
    stops.push(s.text);
    if (!s.ring) noRing.push(s.text);
    if (s.h < 24 && s.w < 24) noRing.push(`small target: ${s.text}`);
  }
  console.log(`${name}: ${stops.length} stops; first: ${stops.slice(0, 3).join(' > ')}; problems: ${noRing.length ? noRing.join(', ') : 'none'}`);
}
// The skip link really moves focus past the nav.
await page.goto('http://localhost:4177/timeline');
await page.keyboard.press('Tab');
const skipVisible = await page.evaluate(() => document.activeElement.getBoundingClientRect().top >= 0);
await page.keyboard.press('Enter');
await page.keyboard.press('Tab');
console.log({ skipVisible, afterSkip: await page.evaluate(() => document.activeElement.textContent.trim().slice(0, 30)) });
await browser.close();
