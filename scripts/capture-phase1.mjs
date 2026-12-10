// Phase 1 visual + perf evidence: ready screen, marching view, gate question, 84-man wedge.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const out = process.argv[2] || 'docs/evidence/phase1';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto('http://127.0.0.1:5175/game.html?stats=1');
await page.waitForFunction(() => window.__game !== undefined);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${out}/01-ready.png` });

await page.getByTestId('start').click();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/02-marching.png` });

// walk up to the first gate
await page.evaluate(() => {
  for (let i = 0; i < 900; i++) {
    if (window.__game.state().phase === 'question') break;
    window.__game.step(1 / 60);
  }
});
await page.waitForTimeout(700);
await page.screenshot({ path: `${out}/03-gate-question.png` });
const atGate = await page.evaluate(() => window.__game.state());

// answer through the DOM keypad
const answer = String(atGate.question.answer);
for (const d of answer) await page.locator(`[data-key="${d}"]`).click();
await page.screenshot({ path: `${out}/04-typed.png` });
await page.locator('[data-key="确定"]').click();
await page.waitForTimeout(900);
const afterAnswer = await page.evaluate(() => window.__game.state());
await page.screenshot({ path: `${out}/05-correct.png` });

// 84-man wedge: the perf case Phase 7 must hold
await page.evaluate(() => window.__game.setArmy(84));
await page.waitForTimeout(900);
await page.screenshot({ path: `${out}/06-squad-84.png` });
const s84 = await page.evaluate(() => window.__game.stats());

// gate row in view: level 7 layout, mid-level
await page.evaluate(() => {
  window.__game.setLevel(6);
  window.__game.setArmy(40);
  for (let i = 0; i < 1500; i++) {
    const st = window.__game.state();
    if (st.phase === 'question') {
      window.__game.answer(st.question.answer);
      continue;
    }
    window.__game.step(1 / 60);
  }
});
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/07-level7.png` });
const s7 = await page.evaluate(() => window.__game.stats());

console.log(
  JSON.stringify(
    {
      atGate: { phase: atGate.phase, question: atGate.question, army: atGate.army },
      afterAnswer: { army: afterAnswer.army, gatesDone: afterAnswer.gatesDone, phase: afterAnswer.phase },
      stats84: s84,
      statsLevel7: s7,
      errors,
    },
    null,
    2,
  ),
);
await browser.close();
