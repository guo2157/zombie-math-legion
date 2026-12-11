/**
 * Capture the gate at a fixed point of the march, so before/after screenshots are comparable.
 *
 * Uses only the debug facade that has existed since Phase 1 (`start`, `step`, `state`, `pause`),
 * so the *same* script can shoot the pre-Phase-5 gate and the current one:
 *
 *   node scripts/capture-gate.mjs docs/evidence/phase5/gate-before-390x844.png 390 844
 *
 * The dev server must be running (`npm run dev`, :5175).
 */

import { chromium } from 'playwright';

const [out = 'docs/evidence/phase5/gate.png', w = '390', h = '844'] = process.argv.slice(2);
const width = Number(w);
const height = Number(h);

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });

const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('http://127.0.0.1:5175/game.html?stats=1');
await page.waitForFunction(() => window.__game !== undefined);
await page.getByTestId('start').click();

// Gate 0 stands 12.41 m ahead; at 9.9 m walked it is 2.5 m in front of the squad.
await page.evaluate(() => {
  for (let i = 0; i < 4000; i++) {
    const s = window.__game.state();
    if (s.phase !== 'marching' || s.walked >= 9.9) break;
    window.__game.step(1 / 60);
  }
  window.__game.pause();
});
await page.waitForTimeout(400);

const stats = await page.evaluate(() => window.__game.stats());
await page.screenshot({ path: out });
console.log(JSON.stringify({ out, calls: stats.calls, triangles: stats.triangles, walked: 9.9, errors }, null, 0));

await browser.close();
