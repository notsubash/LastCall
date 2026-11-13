import { expect, test } from '@playwright/test';
import { signIn, tick, watchErrors } from './helpers';

// Keyboard shortcuts (pages.tsx UI_SCRIPT): they only move around and open things. None may send a request that
// changes anything, and they can be turned off (WCAG 2.1.4).
/** As a person would: once the new page has painted and its script is listening. */
const painted = (page: import('@playwright/test').Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await tick(page.request);
});

test('? lists the shortcuts, g then a letter goes to a page, v swaps the view, and none of it sends a form', async ({ page }) => {
  const errors = watchErrors(page);
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') posts.push(r.url());
  });
  await page.goto('/?view=list');

  await page.keyboard.press('?');
  await expect(page.locator('#keys')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#keys')).toBeHidden();

  await page.keyboard.press('v');
  await expect(page).toHaveURL(/view=calendar/);
  // As a person would: once the page has painted. A key before the first frame makes Chrome abort the page-to-page
  // fade inside its own code and log it, which no page script can catch.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const title = await page.locator('#cal-title').textContent();
  await page.keyboard.press(']');
  await expect(page.locator('#cal-title')).not.toHaveText(title!);
  await page.keyboard.press('[');
  await expect(page.locator('#cal-title')).toHaveText(title!);
  await page.keyboard.press('v');
  await expect(page).toHaveURL(/view=list/);
  await painted(page);

  await page.keyboard.press('g');
  await page.keyboard.press('a');
  await expect(page).toHaveURL(/\/activity$/);
  await painted(page);
  await page.keyboard.press('g');
  await page.keyboard.press('p');
  await expect(page).toHaveURL(/\/try$/);
  await painted(page);
  await page.keyboard.press('g');
  await page.keyboard.press('t');
  await expect(page).toHaveURL(/\/$|\/\?/);

  expect(posts).toEqual([]);
  expect(errors).toEqual([]);
});

test('j and k move between posts, and Enter opens the focused post’s evidence', async ({ page }) => {
  await page.goto('/?view=list');
  const rows = page.locator('li.post');
  expect(await rows.count()).toBeGreaterThan(1);

  await page.keyboard.press('j');
  await expect(rows.nth(0).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('j');
  await expect(rows.nth(1).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('k');
  await expect(rows.nth(0).locator(':focus')).toHaveCount(1);

  await page.keyboard.press('Enter');
  await expect(rows.nth(0).locator('details').first()).toHaveAttribute('open', '');
});

test('in the calendar, j and k move between the posts you can see, and Enter opens the focused one', async ({ page }) => {
  await page.goto('/?view=calendar');
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const chips = page.locator('.cal button.cal-chip');
  expect(await chips.count()).toBeGreaterThan(2);

  await page.keyboard.press('j');
  await expect(chips.nth(0)).toBeFocused();
  await page.keyboard.press('j');
  await expect(chips.nth(1)).toBeFocused();
  await page.keyboard.press('j');
  await expect(chips.nth(2)).toBeFocused();
  await page.keyboard.press('k');
  await expect(chips.nth(1)).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page.locator('.post-card:popover-open')).toHaveCount(1);
  // While a post is open, j and k leave the calendar behind it alone
  await page.keyboard.press('j');
  await expect(page.locator('.post-card:popover-open')).toHaveCount(1);
});

test('shortcuts never fire while typing, and turned off they stay off until turned back on', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'A touch screen has no keyboard, and the rail hides its Shortcuts entry there');
  await page.goto('/settings');
  const field = page.locator('input[type="url"], input[type="text"], input[type="email"]').first();
  await field.focus();
  await page.keyboard.type('ga');
  await expect(page).toHaveURL(/\/settings$/);
  await field.fill('');
  await field.blur();

  await page.keyboard.press('?');
  await page.locator('#keys input[type="checkbox"]').uncheck();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.keyboard.press('g');
  await page.keyboard.press('a');
  await expect(page).toHaveURL(/\/settings$/);
  await page.keyboard.press('?');
  await expect(page.locator('#keys')).toBeHidden();

  // The rail's Shortcuts entry still opens the list, to turn them back on
  await page.locator('.rail-keys').click();
  await page.locator('#keys input[type="checkbox"]').check();
  await page.keyboard.press('Escape');
  await page.keyboard.press('g');
  await page.keyboard.press('a');
  await expect(page).toHaveURL(/\/activity$/);
});

test('the hints show where the keys act: a rail place on hover, a tooltip’s keycaps, and none once shortcuts are off', async ({ page }, info) => {
  test.skip(info.project.name === 'phone', 'A touch screen has no keyboard: the hints stay hidden there');
  await page.goto('/?view=calendar');

  const activity = page.locator('.rail nav a[href="/activity"]');
  await expect(activity.locator('.nav-keys')).toHaveCSS('opacity', '0');
  await activity.hover();
  await expect(activity.locator('.nav-keys')).toHaveCSS('opacity', '1');

  await page.locator('a[aria-label="Next month"]').hover();
  await expect(page.locator('.tip[data-show] .tip-keys kbd')).toHaveText(']');

  await page.locator('.rail-keys').click();
  await expect(page.locator('#keys')).toBeVisible();
  await page.locator('#keys input[type="checkbox"]').uncheck();
  await page.keyboard.press('Escape');
  await expect(activity.locator('.nav-keys')).toBeHidden();
  await page.locator('a[aria-label="Next month"]').hover();
  await expect(page.locator('.tip[data-show]')).toBeVisible();
  await expect(page.locator('.tip[data-show] .tip-keys')).toHaveCount(0);
});
