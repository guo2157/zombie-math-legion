// Five-zombie silhouette evidence.
//
// The horde is not simulated yet, so this drives the debug facade to line all five variants up
// ahead of the squad and photographs them. What it proves is narrow and honest: at the new 38°
// pitch each variant's outline is distinct, and the cost of showing five of them is known.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] || 'docs/evidence/phase3';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('http://127.0.0.1:5175/game.html?stats=1');
await page.waitForFunction(() => window.__game !== undefined);
await page.waitForTimeout(900);
await page.getByTestId('start').click();
await page.waitForTimeout(1000);

const before = await page.evaluate(() => window.__game.stats());
const placed = await page.evaluate(() => window.__game.showHorde());
await page.waitForTimeout(600);
const withHorde = await page.evaluate(() => window.__game.stats());

await page.screenshot({ path: `${out}/05-five-zombies.png` });

// One variant alone, close enough to judge gear readability.
for (const kind of ['walker', 'runner', 'brute', 'bucket', 'shooter']) {
  await page.evaluate((k) => window.__game.showHorde([k]), kind);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${out}/05-zombie-${kind}.png` });
}

await page.evaluate(() => window.__game.showHorde());
await page.waitForTimeout(350);
await page.evaluate(() => window.__game.clearHorde());
await page.waitForTimeout(250);
const cleared = await page.evaluate(() => window.__game.stats());

await browser.close();

console.log(
  JSON.stringify(
    {
      placed,
      drawCalls: { before: before.calls, withHorde: withHorde.calls, cleared: cleared.calls },
      triangles: { before: before.triangles, withHorde: withHorde.triangles, cleared: cleared.triangles },
      errors,
    },
    null,
    2,
  ),
);
