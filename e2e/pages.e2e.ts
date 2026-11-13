import { expect, test } from '@playwright/test';
import { expectAccessible, expectNoOverflow, expectNoWrappedTimes, signIn, tick, watchErrors } from './helpers';

// Every page a visitor or a signed-in user can reach, at desktop and phone size: it loads, throws nothing, never
// scrolls sideways, has no serious accessibility violation, and every link on it leads somewhere.

const PUBLIC = ['/', '/proof', '/about', '/about-checker', '/privacy', '/terms', '/cookies', '/ai-transparency', '/docs/getting-started', '/docs/verdicts', '/docs/holds', '/docs/team-alerts', '/docs/coverage', '/docs/safety', '/docs/site-owners'];
const SIGNED_IN = ['/', '/?view=list', '/?view=calendar', '/activity', '/insights', '/settings', '/try', '/try/practice', '/try/real', '/operator', '/docs/getting-started'];
const SHOP = ['/collections/summer', '/products/lastcall-tee', '/products/two-tone-hoodie', '/events/lastcall-live', '/jobs/barista', '/jobs/the-builder', '/teapot'];

/** Every same-origin link on the page answers below 400 (a HEAD-less GET, as a click would). */
async function expectLinksWork(page: import('@playwright/test').Page, seen: Set<string>) {
  const origin = new URL(page.url()).origin;
  const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
  for (const href of new Set(hrefs)) {
    const url = new URL(href);
    if (url.origin !== origin || url.pathname.startsWith('/auth/') || seen.has(url.pathname + url.search)) continue;
    seen.add(url.pathname + url.search);
    const res = await page.request.get(href, { maxRedirects: 5 });
    expect.soft(res.status(), `${href} linked from ${page.url()}`).toBeLessThan(400);
  }
}

test('signed out: every public page', async ({ page }) => {
  const errors = watchErrors(page);
  const seen = new Set<string>();
  for (const path of PUBLIC) {
    await test.step(path, async () => {
      const res = await page.goto(path);
      expect.soft(res?.status(), path).toBeLessThan(400);
      await expectNoOverflow(page);
      await expectNoWrappedTimes(page);
      await expectAccessible(page);
      await expectLinksWork(page, seen);
    });
  }
  expect(errors).toEqual([]);
});

test('signed in: every app page', async ({ page }) => {
  const errors = watchErrors(page);
  await signIn(page);
  await tick(page.request);
  const seen = new Set<string>();
  for (const path of SIGNED_IN) {
    await test.step(path, async () => {
      const res = await page.goto(path);
      expect.soft(res?.status(), path).toBeLessThan(400);
      await expectNoOverflow(page);
      await expectNoWrappedTimes(page);
      await expectAccessible(page);
      await expectLinksWork(page, seen);
    });
  }
  expect(errors).toEqual([]);
});

test('the demo shop', async ({ page, baseURL }) => {
  const errors = watchErrors(page);
  const port = new URL(baseURL!).port;
  for (const path of SHOP) {
    await test.step(path, async () => {
      const res = await page.goto(`http://shop.localhost:${port}${path}`);
      // The nav's Tea page is HTTP 418 on purpose
      expect.soft(res?.status(), path).toBe(path === '/teapot' ? 418 : 200);
      await expectNoOverflow(page);
      await expectAccessible(page);
    });
  }
  expect(errors.filter((e) => !e.includes("418 (I'm a Teapot)"))).toEqual([]);
});

test('Copy prompt copies the prompt, and a second click never leaves it saying Copied', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/docs/site-owners');
  const button = page.locator('[data-copy="owner-prompt"]');

  await button.click();
  await button.click();
  await expect(button).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Make my website');
  await expect(button).toHaveText('Copy prompt', { timeout: 5000 });
});
