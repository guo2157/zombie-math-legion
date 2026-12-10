// Diagnose pointer→world mapping in the running dev build.
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await page.goto('http://127.0.0.1:5175/game.html');
await page.getByTestId('start').click();
await page.waitForTimeout(500);

const info = await page.evaluate(() => {
  const c = document.querySelector('canvas');
  const r = c.getBoundingClientRect();
  return { rect: { x: r.x, y: r.y, w: r.width, h: r.height }, inner: { w: innerWidth, h: innerHeight } };
});
console.log('layout', info);

const box = await page.locator('canvas').boundingBox();
for (const fx of [0.2, 0.5, 0.8]) {
  await page.evaluate(() => window.__game.aim(-99));
  await page.mouse.move(box.x + box.width * fx, box.y + box.height * 0.75);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * fx + 1, box.y + box.height * 0.75, { steps: 2 });
  await page.mouse.up();
  const s = await page.evaluate(() => window.__game.state());
  console.log(`fraction ${fx} → squadX ${s.squadX.toFixed(2)}`);
}

await browser.close();
