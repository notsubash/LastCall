import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

export type WorldState = {
  now: string;
  posts: { id: string; status: string; dueAt: string; text: string | null; tags: { name: string }[] }[];
  requests: string[];
  ledger: number;
  chat: { url: string; body: Record<string, unknown> }[];
  emails: { to: string; subject: string }[];
};

/** Signs in through the fake Buffer consent screen (e2e/server.ts approves at once). */
export async function signIn(page: Page): Promise<void> {
  const login = await page.request.get('/auth/login', { maxRedirects: 0 });
  const authorize = new URL(login.headers()['location']!);
  await page.goto(`/__e2e/authorize${authorize.search}`);
  await expect(page).toHaveURL(/\/(\?.*)?$/);
}

export const tick = async (request: APIRequestContext) => expect((await request.post('/__e2e/tick')).ok()).toBe(true);
export const settle = async (request: APIRequestContext) => expect((await request.post('/__e2e/settle')).ok()).toBe(true);
export const advance = async (request: APIRequestContext, minutes: number) => expect((await request.post(`/__e2e/advance?minutes=${minutes}`)).ok()).toBe(true);
export const world = async (request: APIRequestContext): Promise<WorldState> => (await request.get('/__e2e/state')).json() as Promise<WorldState>;

/** Collects console errors and uncaught page errors for the whole test. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

/** No sideways scroll on the page. */
export async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(overflow, `${page.url()} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(0);
}

/** No serious or critical WCAG 2.2 AA violations. */
export async function expectAccessible(page: Page): Promise<void> {
  // Measure the settled page: a fade-in caught halfway reads as low contrast
  await page.evaluate(() =>
    Promise.race([
      Promise.all(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect.soft(bad.map((v) => `${page.url()} ${v.impact} ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} (${(n.any[0]?.message ?? "").slice(0, 140)})`).join(" | ")}`)).toEqual([]);
}

/** Shop toggles, as a visitor on the demo shop presses them. */
export async function toggleShop(page: Page, path: string, button: RegExp): Promise<void> {
  const port = new URL(page.url()).port;
  // Each toggle as its own visitor, so the suite never trips the shop's 10-a-minute limit (tested on its own)
  await page.route('**/demo/toggle/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-forwarded-for': `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` } }));
  await page.goto(`http://shop.localhost:${port}${path}`);
  await page.getByRole('button', { name: button }).click();
  await page.unroute('**/demo/toggle/**');
  await settle(page.request);
}

/** Sets a demo item's state directly (a fresh visitor each time), and waits for the checks it starts. */
export async function setShop(request: APIRequestContext, baseURL: string, id: string, state: string): Promise<void> {
  const port = new URL(baseURL).port;
  // Node can't resolve *.localhost on every OS; the app picks the shop by its Host header anyway
  const res = await request.post(`http://localhost:${port}/demo/toggle/${id}`, {
    form: { state },
    headers: { host: 'shop.localhost', 'x-forwarded-for': `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
    maxRedirects: 0,
  });
  expect(res.status()).toBe(303);
  await settle(request);
}

/** No visible time or status chip breaks across lines ("13:5" over "0" on a phone). */
export async function expectNoWrappedTimes(page: Page): Promise<void> {
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll('time, .chip')]
      .filter((el) => (el as HTMLElement).offsetParent !== null || getComputedStyle(el).position === 'fixed')
      .filter((el) => {
        // The text's own line boxes (icons left out): a flex item that wraps inside is still one element box
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const tops: number[] = [];
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) if (r.width > 1) tops.push(r.top);
        }
        const half = parseFloat(getComputedStyle(el).fontSize) / 2;
        tops.sort((a, b) => a - b);
        return tops.some((top, i) => i > 0 && top - tops[i - 1]! > half);
      })
      .map((el) => `${el.tagName.toLowerCase()} "${el.textContent?.trim().slice(0, 40)}"`),
  );
  expect.soft(broken, `${page.url()} has text broken across lines`).toEqual([]);
}

/** This user's own copy of a demo item (`lastcall-tee~k7f3q2`), as the Try page links it. Samples link this copy. */
export async function myCopy(page: Page, item = 'lastcall-tee'): Promise<string> {
  const html = await (await page.request.get('/try/real')).text();
  const found = new RegExp(`/(?:products|events|jobs)/(${item}~[a-z0-9]{6})"`).exec(html);
  expect(found, `the Try page links a copy of ${item}`).toBeTruthy();
  return found![1]!;
}
