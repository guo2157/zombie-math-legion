import { chromium } from '@playwright/test';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errs = [];
p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
p.on('pageerror', e => errs.push('EXC ' + e.message));
await p.goto('http://127.0.0.1:5175/game.html?stats=1');
await p.getByTestId('start').click();
await p.waitForTimeout(2500);
const info = await p.evaluate(() => {
  const g = window.__game;
  const s = g.stats();
  return { s, kids: document.querySelectorAll('canvas').length, hud: document.querySelector('[data-testid="stats"]').textContent };
});
console.log(JSON.stringify(info, null, 2));
console.log('errors', errs.slice(0, 5));
await p.screenshot({ path: '/tmp/probe-scene.png' });
await b.close();
