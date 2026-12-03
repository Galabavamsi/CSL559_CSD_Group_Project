// Full-resolution screenshots of the built app, for slides and reports.
//   npm run build; npx vite preview --port 4173 (or any static server); npx tsx tools/screenshots.ts <out folder>
// Uses the Chrome installed on this machine (channel "chrome"), so no browser is downloaded. Each shot is 1920 x 1080.
import { chromium, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2] ?? 'shots';
const base = process.argv[3] ?? 'http://localhost:4173/';
mkdirSync(out, { recursive: true });

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function open(page: Page, query = ''): Promise<void> {
  await page.goto(base + query);
  await page.waitForSelector('.loading', { state: 'detached', timeout: 120_000 });
  await wait(1500);
}
const click = (page: Page, text: string) => page.getByRole('button', { name: text, exact: true }).first().click();
async function jump(page: Page, hour: string): Promise<void> {
  await click(page, hour);
  await page.waitForFunction(() => !document.body.innerText.includes('Fast-forwarding'), null, { timeout: 120_000 });
  await wait(800);
}
async function play(page: Page, ms: number): Promise<void> { await click(page, 'Play'); await wait(ms); await click(page, 'Pause'); await wait(600); }
async function shot(page: Page, name: string): Promise<void> { await page.screenshot({ path: join(out, `${name}.png`) }); console.log('saved', name); }
async function slider(page: Page, label: RegExp, key: 'End' | 'Home'): Promise<void> {
  const box = page.locator('label.slider').filter({ hasText: label }).locator('input[type=range]');
  await box.focus(); await page.keyboard.press(key); await wait(300);
}
async function applyCase(page: Page, id: string): Promise<void> {
  await page.locator('.case-head').filter({ hasText: id }).first().click();
  await page.getByRole('button', { name: 'Apply', exact: true }).first().click();
  await wait(400);
  await page.locator('.case-head').filter({ hasText: id }).first().click();     // fold it again
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.log('page error:', e.message));

// 1. The region: midday and the evening peak, with riders, routes and order pulses
await open(page);
await jump(page, '12:00'); await play(page, 5000); await shot(page, 'region-midday');
console.log('fps', await page.locator('.fps').innerText());
await jump(page, '18:00'); await play(page, 6000); await shot(page, 'region-evening');
// 2. Inside a hub
await click(page, 'Inside a hub'); await play(page, 4000); await shot(page, 'hub');
// back to the region: the camera comes down close over the hub, with its riders and their routes
await page.getByRole('button', { name: /Back to the region/ }).click(); await play(page, 5000); await shot(page, 'region-closeup');
await click(page, 'Region');
// 3. Hinder: a cold-room failure, then "Why is this red?" and cause and effect
await applyCase(page, 'C7'); await play(page, 9000); await shot(page, 'hindered-region');
const why = page.getByRole('button', { name: 'Why is this red?' }).first();
if (await why.count()) { await why.click(); await wait(1500); await shot(page, 'why-red'); await page.keyboard.press('Escape'); }
await page.goto('about:blank');
// 4. A/B compare with a picker shortage
await open(page); await jump(page, '18:00'); await applyCase(page, 'C19'); await play(page, 8000);
await click(page, 'A/B compare'); await play(page, 3000); await shot(page, 'compare');
await click(page, 'Region');
await page.getByRole('button', { name: 'Cause and effect' }).click(); await wait(1200); await shot(page, 'cause-effect');
// 5. Sizing: capacity, accounts and the exam, after a whole day
await open(page); await click(page, '3600×'); await jump(page, '18:00'); await play(page, 4000);
await click(page, 'Sizing'); await wait(1500); await shot(page, 'sizing-capacity');
await click(page, 'Accounts'); await wait(800); await shot(page, 'sizing-accounts');
await click(page, 'Exam A3 sizing'); await wait(800); await shot(page, 'sizing-exam');
// 6. Households as agents, a mixed fleet and street selling
await open(page);
await page.getByRole('button', { name: /Every setting as a slider/ }).click(); await wait(400);
await slider(page, /Customers are households/, 'End');
await jump(page, '12:00'); await click(page, '3600×'); await play(page, 5000); await click(page, '60×'); await jump(page, '12:00'); await play(page, 4000);
await shot(page, 'households');
// 7. The guided demo's first card
await open(page); await click(page, 'Guided demo'); await wait(2500); await shot(page, 'guided-demo');
await browser.close();
