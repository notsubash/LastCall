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
  await page.goto(`http://shop.localhost:${port}${path}`);
  await page.getByRole('button', { name: button }).click();
  await settle(page.request);
}
