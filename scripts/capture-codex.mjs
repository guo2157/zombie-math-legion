// Codex evidence: are the five thumbnails actually produced by the renderer?
//
// The point of rendering thumbnails at runtime instead of shipping icons is that the codex can
// never drift from the models. That claim is only worth anything if the images exist in a real
// browser, so this checks the `src` of every card and fails loudly if any is still empty.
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

// The codex fills in on an idle callback, so wait for the images rather than a fixed delay.
let settled = true;
try {
  await page.waitForFunction(
    () => {
      const imgs = [...document.querySelectorAll('.codex__thumb')];
      return imgs.length === 5 && imgs.every((img) => img.src.startsWith('data:image/png'));
    },
    undefined,
    { timeout: 8000 },
  );
} catch {
  settled = false;
}

const codex = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.codex__card')];
  return {
    cards: cards.length,
    withImage: cards.filter((c) => {
      const img = c.querySelector('img');
      return img && img.src.startsWith('data:image/png');
    }).length,
    textOnly: document.querySelector('.codex__grid')?.parentElement?.classList.contains('codex--text-only') ?? false,
    names: cards.map((c) => c.querySelector('.codex__name')?.textContent?.trim() ?? ''),
    kinds: cards.map((c) => c.getAttribute('data-kind') ?? ''),
    firstBytes: document.querySelector('.codex__thumb')?.getAttribute('src')?.length ?? 0,
  };
});

await page.screenshot({ path: `${out}/06-title-codex.png` });

// Zoom the codex itself so the glyphs can be judged by eye.
const grid = page.locator('.codex__grid');
if (await grid.count()) await grid.screenshot({ path: `${out}/06-codex-grid.png` });

await browser.close();

console.log(JSON.stringify({ settled, codex, errors }, null, 2));
if (!settled || codex.withImage !== 5) process.exitCode = 1;
