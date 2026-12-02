// Smoke test of the BUILT app (dist/): it must start, run, and make no request to the internet.
//   npm run build && npx playwright install chromium && npx playwright test
import { expect, test } from '@playwright/test';

test('the built app starts, runs a morning and makes no request to the internet', async ({ page }) => {
  const outside: string[] = [], errors: string[] = [];
  page.on('request', (r) => { if (!r.url().startsWith('http://localhost:4173') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) outside.push(r.url()); });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('http://localhost:4173/');
  await expect(page.locator('.clock')).toContainText('Tue 1 Dec 05:00');
  await page.getByRole('button', { name: '600×', exact: true }).click();
  await page.getByRole('button', { name: '06:00', exact: true }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(12_000);
  await expect(page.locator('.clock')).not.toContainText('05:00');
  await expect(page.locator('.ticker li').first()).toBeVisible();
  await expect(page.locator('.tile').first()).toBeVisible();
  await page.getByRole('button', { name: 'Inside a hub', exact: true }).click();
  await expect(page.locator('.hubside')).toBeVisible();
  await page.getByRole('button', { name: 'A/B compare', exact: true }).click();
  await expect(page.locator('.compare')).toBeVisible();
  expect(outside).toEqual([]);
  expect(errors).toEqual([]);
});
