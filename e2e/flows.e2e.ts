import { expect, test, type Page } from '@playwright/test';
import { expectNoWrappedTimes, setShop, signIn, tick, toggleShop, watchErrors, world, myCopy } from './helpers';

// The flows a judge and a real user go through, by clicking, against the mock Buffer. Each test checks the page
// (what the user sees) and the mock Buffer (what really happened to the post). One world per project, so the tests
// in this file run in order and clean up their samples.
test.describe.configure({ mode: 'serial' });

const SAMPLE = /^post_fake_created_/;

/** Creates one sample on the Bluesky channel for `item` from the Try page, and returns its Buffer post. */
async function createSample(page: Page, item = 'lastcall-tee', autoHold = true) {
  const before = (await world(page.request)).posts.map((p) => p.id);
  await page.goto('/try/real');
  await page.locator('label[for="channel-chan_bsky"]').click();
  await page.locator(`label[for="item-${item}"]`).click();
  await page.locator('#auto-hold').setChecked(autoHold);
  await page.locator('form.trial button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/samples'));
  const created = (await world(page.request)).posts.find((p) => SAMPLE.test(p.id) && !before.includes(p.id));
  expect(created, 'a sample post was created in Buffer').toBeTruthy();
  return created!;
}

async function deleteSamples(page: Page) {
  await page.goto('/try/real');
  await page.getByRole('button', { name: /Delete sample posts/ }).click();
  await expect.poll(async () => (await world(page.request)).posts.filter((p) => SAMPLE.test(p.id)).length).toBe(0);
}

const row = (page: Page, postId: string) => page.locator(`#live-post-${postId}`);

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await tick(page.request);
});

test('the judge path, by clicking: sample, sold out → Held, in stock, restore, delete, within the request budget', async ({ page }) => {
  const errors = watchErrors(page);
  const start = (await world(page.request)).ledger;
  const sample = await createSample(page);

  await toggleShop(page, `/products/${await myCopy(page)}`, /Mark sold out/);
  await page.goto('/');
  await expect(row(page, sample.id)).toContainText('Held');
  const held = (await world(page.request)).posts.find((p) => p.id === sample.id)!;
  expect(held.status).toBe('draft');
  // The sample links this user's own copy: a post linking the shared tee isn't touched
  expect((await world(page.request)).posts.find((p) => p.id === 'post_seed_1')?.status).toBe('scheduled');
  expect(held.text).toBe(sample.text);

  await toggleShop(page, `/products/${await myCopy(page)}`, /Mark in stock/);
  await page.goto('/');
  await row(page, sample.id).getByRole('button', { name: /Restore/ }).click();
  await expect.poll(async () => (await world(page.request)).posts.find((p) => p.id === sample.id)?.status).toBe('scheduled');
  const restored = (await world(page.request)).posts.find((p) => p.id === sample.id)!;
  expect(restored.dueAt).toBe(sample.dueAt);
  expect(restored.text).toBe(sample.text);

  await deleteSamples(page);
  const spent = (await world(page.request)).ledger - start;
  expect(spent, 'Buffer requests from sample to delete').toBeLessThanOrEqual(8);
  expect((await world(page.request)).requests.join(' ')).not.toMatch(/shareNow|shareNext/);
  expect(errors).toEqual([]);
});

test('calendar: Next post reaches a held sample months out, it shows once, its card fits, and Show evidence opens that post’s evidence', async ({ page, baseURL }) => {
  const errors = watchErrors(page);
  const sample = await createSample(page, 'lastcall-tee', false);
  // Held by hand, so the card carries the long "Held: sold out, was …" chip
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  await page.goto('/?view=list');
  await row(page, sample.id).getByRole('button', { name: 'Hold post' }).click();
  await expect.poll(async () => (await world(page.request)).posts.find((p) => p.id === sample.id)?.status).toBe('draft');
  await page.goto('/?view=calendar');
  const chip = page.locator(`button[popovertarget="pc-${sample.id}"]:visible`);
  for (let presses = 0; presses < 12 && (await chip.count()) === 0; presses++) {
    const month = await page.locator('#cal-title').textContent();
    await page.getByRole('link', { name: /Next post/ }).click();
    // The month swaps in place: wait for it before looking again
    await expect(page.locator('#cal-title')).not.toHaveText(month!);
  }
  await expect(chip, 'the sample appears exactly once on its month').toHaveCount(1);
  await expect(page.getByRole('heading', { level: 2 })).toContainText(new Date(sample.dueAt).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Europe/London' }));
  await chip.click();
  const card = page.locator(`#pc-${sample.id}`);
  await expect(card).toBeVisible();
  await expectNoWrappedTimes(page);
  await card.getByRole('link', { name: /Show evidence/ }).click();
  await expect(row(page, sample.id).locator('details[open]')).toBeVisible();
  // The calendar is still the remembered view
  await page.goto('/');
  await expect(page.locator('#live-calendar')).toBeVisible();
  await page.getByRole('link', { name: 'Previous month' }).or(page.getByRole('link', { name: 'Next month' })).first().click();
  await expect(page.locator('#live-calendar')).toBeVisible();
  await setShop(page.request, baseURL!, await myCopy(page), 'in_stock');
  await deleteSamples(page);
  expect(errors).toEqual([]);
});

test('calendar: changing month swaps the board in place: no reload, no jump to the top, the address follows, and Back works', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/?view=calendar');
  const title = page.locator('#cal-title');
  const first = (await title.textContent())!.trim();
  // Scrolled down to the board, as someone reading the calendar is (the click itself must not move the page)
  await page.evaluate(() => window.scrollTo(0, document.getElementById('cal-title')!.getBoundingClientRect().top + window.scrollY - 80));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(100);
  await page.evaluate(() => ((window as unknown as { stayed: boolean }).stayed = true));

  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(title).not.toHaveText(first);
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed), 'the page was not reloaded').toBe(true);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before), 'the page kept its place').toBeLessThan(8);
  expect(page.url()).toMatch(/month=\d{4}-\d{2}/);
  const second = (await title.textContent())!.trim();

  await page.getByRole('link', { name: 'Previous month' }).click();
  await expect(title).toHaveText(first);
  await page.goBack();
  await expect(title).toHaveText(second);

  // Two quick presses: the second finishes the first and lands exactly two months on, with one board on screen
  await page.goto('/?view=calendar');
  const start = (await title.textContent())!.trim();
  const next = page.getByRole('link', { name: 'Next month' });
  await next.hover();
  await next.click();
  await next.click();
  const [m, y] = start.split(' ');
  const target = new Date(Date.UTC(Number(y), ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(m!) + 2, 1));
  await expect(title).toHaveText(target.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }));
  await expect(page.locator('ol.cal')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('calendar: with reduced motion the month still changes in place, with nothing moving', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?view=calendar');
  const title = page.locator('#cal-title');
  const first = (await title.textContent())!.trim();
  await page.evaluate(() => ((window as unknown as { stayed: boolean }).stayed = true));
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(title).not.toHaveText(first);
  expect(await page.evaluate(() => document.getAnimations().length), 'nothing animates').toBe(0);
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
});

test('calendar: a changed month and a switch to List stay put while the page refreshes itself', async ({ page }) => {
  // A sample keeps the timeline refreshing itself every 3 seconds (P4-02), which is when this went wrong
  await createSample(page, 'lastcall-cap', false);
  await page.goto('/?view=calendar');
  await expect(page.locator('#live')).toHaveCount(1);
  let redraws = 0;
  await page.exposeFunction('countRedraw', () => void redraws++);
  await page.evaluate(() => new MutationObserver((list) => list.some((m) => [...m.addedNodes].some((n) => (n as Element).id === 'live-calendar')) && (window as unknown as { countRedraw: () => void }).countRedraw()).observe(document.querySelector('main')!, { childList: true, subtree: true }));
  const title = page.locator('#cal-title');
  const first = (await title.textContent())!.trim();
  await page.getByRole('link', { name: 'Next month' }).click();
  await expect(title).not.toHaveText(first);
  const second = (await title.textContent())!.trim();
  // The live refresh runs every 3 seconds while links are being checked: give it two turns
  await page.waitForTimeout(7000);
  await expect(title).toHaveText(second);
  expect(redraws, 'one change of month draws the calendar once').toBe(1);
  // The month name is there to read, not left flipped away or faded out
  const look = () => page.locator('#cal-title').evaluate((el) => ({ opacity: getComputedStyle(el).opacity, transform: getComputedStyle(el).transform, animations: el.getAnimations().length }));
  expect(await look()).toEqual({ opacity: '1', transform: 'none', animations: 0 });
  // Two quick presses, then a refresh tick: still a readable month name
  await page.getByRole('link', { name: 'Next month' }).click();
  await page.getByRole('link', { name: 'Next month' }).click();
  await page.waitForTimeout(4000);
  expect(await look()).toEqual({ opacity: '1', transform: 'none', animations: 0 });

  await page.getByRole('link', { name: 'List' }).click();
  await expect(page.locator('#live-calendar')).toHaveCount(0);
  await page.waitForTimeout(7000);
  await expect(page.locator('#live-calendar'), 'the list stays the list').toHaveCount(0);
  await page.goto('/');
  await expect(page.locator('#live-calendar'), 'List is remembered').toHaveCount(0);
  await deleteSamples(page);
});

test('practice run: Mark sold out pressed at once, before the guide reaches it, still counts', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/try/practice');
  // The line already asks for it, so a phone user taps straight away
  await page.locator('.lc-practice button', { hasText: 'Mark sold out' }).click();
  await expect(page.locator('.practice-caption')).toContainText('Press Hold post', { timeout: 15_000 });
  expect(errors).toEqual([]);
});
