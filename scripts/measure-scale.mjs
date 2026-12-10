// Phase 3 scale evidence: the real projected pixel height of a soldier at three viewports.
//
// This measures through `window.__game.measure(h)`, which projects the foot (y=0) and the helmet
// top (y=h) with the live camera matrix. It is NOT a formula check: if the camera, the frustum or
// the canvas size is wrong, the number here is wrong too.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const out = process.argv[2] || 'docs/evidence/phase3';
mkdirSync(out, { recursive: true });

const VIEWPORTS = [
  { name: '390x844', width: 390, height: 844 },
  { name: '360x800', width: 360, height: 800 },
  { name: '1280x720', width: 1280, height: 720 },
];

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});

const errors = [];
const report = [];

for (const vp of VIEWPORTS) {
  const page = await browser.newPage({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 2,
  });
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${vp.name}: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`${vp.name}: ${String(e)}`));

  await page.goto('http://127.0.0.1:5175/game.html?stats=1');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.waitForTimeout(900);

  // 84-man wedge from the very first frame: the widest thing the camera ever has to hold.
  await page.evaluate(() => window.__game.setArmy(84));
  await page.getByTestId('start').click();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/${vp.name}-84-army.png` });

  const soldier = await page.evaluate(() => window.__game.measure(2.5));
  const zombie = await page.evaluate(() => window.__game.measure(2.3));
  const brute = await page.evaluate(() => window.__game.measure(3.17));
  const stats = await page.evaluate(() => window.__game.stats());

  // Walk to the first gate: the banner must stay inside the frame at the new pitch.
  await page.evaluate(() => {
    for (let i = 0; i < 900; i++) {
      if (window.__game.state().phase === 'question') break;
      window.__game.step(1 / 60);
    }
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${vp.name}-gate.png` });
  const gateStats = await page.evaluate(() => window.__game.stats());

  report.push({
    viewport: vp.name,
    viewHeightM: soldier.viewHeightM,
    aspect: Number(soldier.aspect.toFixed(4)),
    soldier2_5m: { cssPx: Number(soldier.cssPx.toFixed(1)), percent: Number((soldier.percent * 100).toFixed(2)) },
    zombie2_3m: { cssPx: Number(zombie.cssPx.toFixed(1)), percent: Number((zombie.percent * 100).toFixed(2)) },
    brute3_17m: { cssPx: Number(brute.cssPx.toFixed(1)), percent: Number((brute.percent * 100).toFixed(2)) },
    callMarching: stats.calls,
    trisMarching: stats.triangles,
    callAtGate: gateStats.calls,
    trisAtGate: gateStats.triangles,
  });

  await page.close();
}

await browser.close();
writeFileSync(`${out}/measure-report.json`, JSON.stringify({ report, errors }, null, 2));
console.log(JSON.stringify({ report, errors }, null, 2));
