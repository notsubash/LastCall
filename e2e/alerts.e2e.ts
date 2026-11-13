import { expect, test, type Page } from '@playwright/test';
import { setShop, signIn, tick, world, myCopy } from './helpers';

// Team alerts (ADR-0012), first in the run: sample posts may act automatically 6 times a day (decision 5.67), and the
// other files spend that allowance.

const SAMPLE = /^post_fake_created_/;

async function createSample(page: Page) {
  const before = (await world(page.request)).posts.map((p) => p.id);
  await page.goto('/try/real');
  await page.locator('label[for="channel-chan_bsky"]').click();
  await page.locator('label[for="item-lastcall-tee"]').click();
  await page.locator('#auto-hold').setChecked(true);
  await page.locator('form.trial button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/samples'));
  return (await world(page.request)).posts.find((p) => SAMPLE.test(p.id) && !before.includes(p.id))!;
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await tick(page.request);
});

test.afterEach(async ({ page, baseURL }) => {
  await setShop(page.request, baseURL!, await myCopy(page), 'in_stock');
  await page.goto('/try/real');
  const button = page.getByRole('button', { name: /Delete sample posts/ });
  if (await button.count()) await button.click();
});

test('team alerts: connecting Discord sends a test with Lastcall’s avatar, and a hold posts there too', async ({ page, baseURL }) => {
  await page.goto('/settings');
  await page.locator('#webhook-discord').fill('https://discord.com/api/webhooks/123456789012345678/e2e_Token-abc');
  await page.locator('#webhook-discord').locator('xpath=ancestor::form').getByRole('button').last().click();
  await expect(page.getByText('Connected. Check the channel for the test message.')).toBeVisible();
  const test1 = (await world(page.request)).chat.at(-1)!;
  // The app runs on localhost here, so the avatar comes from the public site, where Discord can fetch it
  expect(test1.body.avatar_url).toBe('https://lastcall.subash-pandey.com/brand/apple-touch-icon.png');
  expect((await page.request.get('/brand/apple-touch-icon.png')).headers()['content-type']).toBe('image/png');

  const sample = await createSample(page);
  await setShop(page.request, baseURL!, await myCopy(page), 'sold_out');
  await tick(page.request);
  const said = (await world(page.request)).chat.map((m) => String(m.body.content ?? ''));
  expect(said.some((c) => /held/i.test(c) && c.includes(sample.text!.slice(0, 20)))).toBe(true);
});

test('a refused webhook says why where you pasted it, not at the top of a long page', async ({ page }) => {
  await page.goto('/settings');
  await page.locator('#webhook-slack').fill('https://example.com/not-a-webhook');
  await page.locator('#webhook-slack').locator('xpath=ancestor::form').getByRole('button').last().click();
  const said = page.locator('#alerts-slack [role="alert"]');
  await expect(said).toContainText('Paste your Slack webhook URL');
  await expect(said).toBeInViewport();
});
