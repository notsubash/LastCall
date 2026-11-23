import { expect, test, type Page } from '@playwright/test';
import { advance, setShop, signIn, tick, watchErrors, world, myCopy } from './helpers';

// What happens to a held post, end to end: the user changing it in Buffer, the automatic restore, Quick Swap,
// Notify-only, Ignore link, Check links now, team alerts, Hush, the toggle limit, and Delete my data last.
test.describe.configure({ mode: 'serial' });

const SAMPLE = /^post_fake_created_/;
const row = (page: Page, postId: string) => page.locator(`#live-post-${postId}`);
const post = async (page: Page, id: string) => (await world(page.request)).posts.find((p) => p.id === id);

async function createSample(page: Page, autoHold: boolean) {
  const before = (await world(page.request)).posts.map((p) => p.id);
  await page.goto('/try/real');
  await page.locator('label[for="channel-chan_bsky"]').click();
  await page.locator('label[for="item-lastcall-tee"]').click();
  await page.locator('#auto-hold').setChecked(autoHold);
  await page.locator('form.trial button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/samples'));
  return (await world(page.request)).posts.find((p) => SAMPLE.test(p.id) && !before.includes(p.id))!;
}

async function deleteSamples(page: Page) {
  await page.goto('/try/real');
  const button = page.getByRole('button', { name: /Delete sample posts/ });
  if (await button.count()) await button.click();
  await expect.poll(async () => (await world(page.request)).posts.filter((p) => SAMPLE.test(p.id)).length).toBe(0);
}

/** Opens a post's evidence in the list. */
async function openEvidence(page: Page, postId: string) {
  await page.goto(`/?view=list&evidence=${postId}#live-post-${postId}`);
  await expect(row(page, postId).locator('details[open]')).toBeVisible();
}

/** The user holds a Stale sample by hand (no automatic rule): Hold post on its row. */
async function holdByHand(page: Page, postId: string) {
  await page.goto('/?view=list');
  await row(page, postId).getByRole('button', { name: 'Hold post' }).click();
  await expect.poll(async () => (await post(page, postId))?.status).toBe('draft');
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await tick(page.request);
});

test.afterEach(async ({ page, baseURL }) => {
  await setShop(page.request, baseURL!, await myCopy(page), 'in_stock');
  await deleteSamples(page);
});

test('a held post the user scheduled by hand in Buffer is released, never moved (FR-F7)', async ({ page, baseURL }) => {
  const sample = await createSample(page, false);
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  await holdByHand(page, sample.id);
  expect((await post(page, sample.id))?.status).toBe('draft');

  const theirTime = new Date(Date.parse(sample.dueAt) + 3 * 86_400_000).toISOString();
  await page.request.post('/__e2e/edit', { data: { id: sample.id, status: 'scheduled', dueAt: theirTime } });
  await page.goto('/');
  await row(page, sample.id).getByRole('button', { name: /Restore/ }).click();
  await expect(page.getByText('You changed this post in Buffer, so Lastcall let go of its hold')).toBeVisible();
  expect(await post(page, sample.id)).toMatchObject({ status: 'scheduled', dueAt: theirTime });
});

test('a held post whose words the user edited is restored with their words, exactly (non-negotiable 3)', async ({ page, baseURL }) => {
  const sample = await createSample(page, false);
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  await holdByHand(page, sample.id);
  const theirs = `${sample.text} (edited by hand, with an emoji 🎉)`;
  await page.request.post('/__e2e/edit', { data: { id: sample.id, text: theirs } });
  await page.goto('/');
  await row(page, sample.id).getByRole('button', { name: /Restore/ }).click();
  await expect.poll(async () => (await post(page, sample.id))?.status).toBe('scheduled');
  expect(await post(page, sample.id)).toMatchObject({ text: theirs, dueAt: sample.dueAt });
});

test('back in stock: the held post restores on its own after the second Fresh check, at its time, and says so', async ({ page, baseURL }) => {
  const sample = await createSample(page, true);
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  expect((await post(page, sample.id))?.status).toBe('draft');
  await setShop(page.request, baseURL!, await myCopy(page), 'in_stock');
  expect((await post(page, sample.id))?.status, 'one Fresh check is not enough').toBe('draft');
  await advance(page.request, 6);
  await tick(page.request);
  expect(await post(page, sample.id)).toMatchObject({ status: 'scheduled', dueAt: sample.dueAt, text: sample.text });
  await page.goto('/');
  await expect(row(page, sample.id)).not.toContainText('Held');
  expect((await world(page.request)).emails.map((e) => e.subject).join(' | ')).toMatch(/restored|back/i);
});

test('Quick Swap: a working link replaces the dead one, only that, and the post goes back to its time', async ({ page, baseURL }) => {
  const sample = await createSample(page, false);
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  await holdByHand(page, sample.id);
  await openEvidence(page, sample.id);
  const fresh = 'https://shop.localhost/products/night-shift-tee';
  await row(page, sample.id).locator('input[name="newUrl"]').fill(fresh);
  await row(page, sample.id).getByRole('button', { name: 'Check and swap' }).click();
  await expect.poll(async () => (await post(page, sample.id))?.status).toBe('scheduled');
  const swapped = (await post(page, sample.id))!;
  expect(swapped.text).toBe(sample.text!.replace(`https://shop.localhost/products/${await myCopy(page)}`, fresh));
  expect(swapped.dueAt).toBe(sample.dueAt);
  // The page lands on the post; what happened shows there too, not at the top of a long page
  await expect(page.locator('.notice-toast')).toContainText('Link swapped');
  await expect(page.locator('.notice-toast')).toBeInViewport();
});

test('Quick Swap with the link the post already has says so, and changes nothing', async ({ page, baseURL }) => {
  const sample = await createSample(page, false);
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  await holdByHand(page, sample.id);
  await openEvidence(page, sample.id);
  const ledger = (await world(page.request)).ledger;
  await advance(page.request, 1); // past the last test's swap: one swap every 30 seconds
  await row(page, sample.id).locator('input[name="newUrl"]').fill(`https://shop.localhost/products/${await myCopy(page)}`);
  await row(page, sample.id).getByRole('button', { name: 'Check and swap' }).click();
  await expect(page.locator('.notice-toast')).toContainText('That’s the link the post has now.');
  await expect(page.locator('.notice-toast')).toBeInViewport();
  // Closing it keeps the page where it is
  const scrolled = await page.evaluate(() => scrollY);
  await page.locator('.notice-toast .notice-close').click();
  await expect(page.locator('.notice-toast')).toHaveCount(0);
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  expect((await post(page, sample.id))?.status).toBe('draft');
  expect((await world(page.request)).ledger).toBe(ledger);
});

test('Notify only: a Stale post is flagged and emailed, and nothing is sent to Buffer', async ({ page, baseURL }) => {
  const errors = watchErrors(page);
  const sample = await createSample(page, false);
  const before = (await world(page.request)).ledger;
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  await tick(page.request);
  expect((await post(page, sample.id))?.status).toBe('scheduled');
  expect((await world(page.request)).ledger, 'no Buffer request for a notify-only Stale').toBe(before);
  await page.goto('/');
  await expect(row(page, sample.id)).toContainText('Stale');
  expect((await world(page.request)).emails.map((e) => e.subject).join(' | ')).toMatch(/stale|sold out/i);

  // Ignore link: the post stops counting it
  await openEvidence(page, sample.id);
  await row(page, sample.id).getByRole('button', { name: /Ignore/ }).click();
  await expect(row(page, sample.id)).not.toContainText(/Stale: sold out/);
  expect(errors).toEqual([]);
});

test('Check links now checks, then asks to wait', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Check links now/ }).click();
  await expect(page.getByText(/Checked \d+ link/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Check again in \d+ min/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /Check links now/ })).toHaveCount(0);
});

test('Hush, next 24 hours: only the posts due in that window go to drafts, and Unhush puts them back', async ({ page }) => {
  // The server's clock, not this one: earlier tests move it forward, and Hush measures its 24 hours from it
  const before = await world(page.request);
  const soon = before.posts.filter((p) => p.status === 'scheduled' && Date.parse(p.dueAt) - Date.parse(before.now) < 24 * 3_600_000).map((p) => p.id);
  expect(soon.length).toBeGreaterThan(0);
  await page.goto('/settings');
  await page.locator('button.pop-opener[popovertarget^="confirm-freeze-"]').first().click();
  await page.locator('input[name="window"][value="24"]').check();
  await page.locator('form[action="/freeze"] button[type="submit"]').click();
  await expect.poll(async () => (await world(page.request)).posts.filter((p) => soon.includes(p.id) && p.status === 'draft').length, { timeout: 20_000 }).toBe(soon.length);
  const later = (await world(page.request)).posts.filter((p) => !soon.includes(p.id) && !SAMPLE.test(p.id));
  expect(later.every((p) => p.status === 'scheduled'), 'nothing outside the 24 hours is hushed').toBe(true);

  await page.goto('/settings');
  await page.getByRole('button', { name: /Unhush/ }).first().click();
  await expect.poll(async () => (await world(page.request)).posts.filter((p) => soon.includes(p.id) && p.status === 'scheduled').length, { timeout: 20_000 }).toBe(soon.length);
});

test('the shop refuses the 11th toggle in a minute from one visitor', async ({ page, baseURL }) => {
  const port = new URL(baseURL!).port;
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const res = await page.request.post(`http://localhost:${port}/demo/toggle/lastcall-tee`, {
      form: { state: i % 2 ? 'in_stock' : 'sold_out' },
      headers: { host: 'shop.localhost', 'x-forwarded-for': '10.7.7.7' },
      maxRedirects: 0,
    });
    statuses.push(res.status());
  }
  expect(statuses.slice(0, 10).every((s) => s === 303)).toBe(true);
  expect(statuses[10]).toBe(429);
  await setShop(page.request, baseURL!, 'lastcall-tee', 'in_stock');
});
