/**
 * Smoke test the *built* bundle over HTTP, from the nginx server that serves it.
 *
 * The dev server proves the source tree; this proves the artifact a phone actually downloads:
 * hashed assets resolve under /dist/, the debug facade exists, and the Phase-5 gate contract
 * still holds after minification.
 */
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:8896/dist/index.html';
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
});
// A request cancelled while the browser tears down is not a deploy failure; a 404 is, and the
// `response` listener above catches those. Keep ERR_ABORTED out of the error list for that reason.
page.on('requestfailed', (r) => {
  const why = r.failure()?.errorText ?? '';
  if (!why.includes('ERR_ABORTED')) errors.push(`requestfailed ${r.url()} ${why}`);
});

await page.goto(url);
await page.waitForFunction(() => window.__game !== undefined, null, { timeout: 30_000 });
await page.getByTestId('start').click();
// The rig only exists once the GLBs are in: this is what proves the build ships its models
// instead of silently falling back to the procedural placeholders.
await page.waitForFunction(() => window.__game.rig() !== null, null, { timeout: 30_000 });
await page.waitForTimeout(300);

// march a little so gates exist and the scene is drawing
for (let c = 0; c < 8; c++) {
  await page.evaluate(() => {
    for (let i = 0; i < 25; i++) {
      const s = window.__game.state();
      if (s.phase !== 'marching' || s.walked >= 9.9) return;
      window.__game.step(1 / 60);
    }
  });
  await page.waitForTimeout(60);
}
await page.evaluate(() => window.__game.pause());
await page.waitForTimeout(700);

const out = await page.evaluate(() => ({
  phase: window.__game.state().phase,
  walked: +window.__game.state().walked.toFixed(2),
  stats: window.__game.stats(),
  gates: window.__game.gates(),
  soldier: window.__game.measure(2.5),
  rig: window.__game.rig(),
}));
await page.screenshot({ path: 'docs/evidence/phase5/deployed-8896.png' });
await browser.close();

const checks = {
  phase: out.phase === 'marching',
  callsUnderBudget: out.stats.calls > 0 && out.stats.calls < 120,
  gateContract: out.gates.gates === 8 && out.gates.meshes === 112,
  clearance: out.gates.signBottomM > 2.5 + 0.2 && out.gates.openingM > 3.94,
  sheetAboveHead: out.gates.sheet && out.gates.sheet.y + out.gates.sheet.h <= out.gates.headY,
  sheetReadable: out.gates.sheet && out.gates.sheet.h >= 44,
  // rigged GLB, not the placeholder: the production build must ship models/
  riggedSoldier: out.rig !== null && out.rig.count > 0,
  zeroErrors: errors.length === 0,
};
console.log(JSON.stringify({ url, walked: out.walked, calls: out.stats.calls, tris: out.stats.triangles,
  sheet: out.gates.sheet, headY: out.gates.headY, soldierPct: +(out.soldier.percent * 100).toFixed(2),
  checks, errors }, null, 1));
if (Object.values(checks).some((v) => !v)) process.exit(1);
