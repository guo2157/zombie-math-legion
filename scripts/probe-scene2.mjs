import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await p.goto('http://127.0.0.1:5175/game.html?stats=1');
await p.getByTestId('start').click();
for (const t of [800, 1600, 2600]) {
  await p.waitForTimeout(t === 800 ? 800 : 800);
  const out = await p.evaluate(() => ({
    hud: document.querySelector('[data-testid="stats"]').textContent,
    stats: window.__game.stats(),
    show: window.__game.inspect(),
  }));
  console.log(t, JSON.stringify({ hud: out.hud, calls: out.stats.calls, tris: out.stats.triangles, squad: out.stats.squad, halfW: +out.show.halfWidth.toFixed(2), meshes: out.show.meshes, names: out.show.names.slice(0, 8) }));
}
await b.close();
