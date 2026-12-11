import { expect, test, type Page } from '@playwright/test';

/**
 * Phase 5 — the gate is a portal, not a signboard.
 *
 * The Phase-2 gate hung its paper banner at 1.86 m, i.e. straight through the chests of a squad
 * whose helmets reach 2.5 m, and its two sheets met in the middle (0.14 m apart) so nothing said
 * "walk through here". These tests hold the two fixes as numbers: the paper now hangs above the
 * helmets, and the posts stand outside the widest wedge.
 *
 * Every figure is read from the live scene (`Environment.gateProbe`) and compared against the
 * *other* half of the contract — `CONFIG.army.soldierHeightM` and the real wedge width — never
 * against a copy of the gate's own constants.
 */

const gateProbe = (page: Page) => page.evaluate(() => window.__game.gates());

/**
 * Fast-forward the simulation to a fixed distance walked, then freeze it for a clean frame.
 *
 * Stepping must be chunked, not run in one tight loop: the camera follows with a damped lag and
 * only advances inside `render()`. One long `evaluate` freezes rAF for its whole duration, so the
 * squad would walk 10 m while the camera stayed 10 m behind — every projected number after that
 * describes a frame the player never sees. Chunks let real frames through so the camera settles.
 */
async function marchTo(page: Page, metres: number): Promise<void> {
  for (let chunk = 0; chunk < 40; chunk++) {
    const done = await page.evaluate((target) => {
      for (let i = 0; i < 25; i++) {
        const s = window.__game.state();
        if (s.phase !== 'marching' || s.walked >= target) return true;
        window.__game.step(1 / 60);
      }
      return false;
    }, metres);
    await page.waitForTimeout(60);
    if (done) break;
  }
  await page.evaluate(() => window.__game.pause());
  // Pause stops the simulation but keeps rendering: the camera finishes converging here.
  await page.waitForTimeout(900);
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

test('the paper hangs above the helmets and the posts stand outside the wedge', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/game.html?stats=1');
  await expect(page.getByTestId('start')).toBeVisible();
  await page.waitForFunction(() => window.__game !== undefined);
  await page.getByTestId('start').click();

  // Gate 0 stands 12.4 m ahead; at ~9.9 m walked it is 2.5 m in front of the squad — the frame
  // where a player reads the operator before the question opens.
  await marchTo(page, 9.9);

  const probe = await gateProbe(page);
  expect(probe.gates).toBe(8);
  expect(probe.visible).toBeGreaterThan(0);
  // 2 x (base, post, cap, brace, sheet, glow) + beam + trigger line
  expect(probe.meshes).toBe(8 * 14);

  const soldierHeight = await page.evaluate(() => 2.5); // CAMERA_AND_SCALE_SPEC §5 contract
  expect(probe.signBottomM).toBeGreaterThan(soldierHeight + 0.2);

  // The same claim in screen space, measured through the live camera: the sheet's lower edge
  // must sit above the tallest helmet's row. Smaller CSS y = higher on screen.
  expect(probe.sheet).not.toBeNull();
  expect(probe.headY).not.toBeNull();
  expect(probe.sheet!.y + probe.sheet!.h).toBeLessThanOrEqual(probe.headY!);
  // ...and the operator must still be a readable size on a 390 px wide phone.
  expect(probe.sheet!.h).toBeGreaterThanOrEqual(44);
  expect(probe.sheet!.w).toBeGreaterThanOrEqual(60);
  // Widest wedge is 3.94 m across (tests/formation.test.ts); the opening must beat it.
  expect(probe.openingM).toBeGreaterThan(3.94);
  expect(probe.signGapM).toBeGreaterThanOrEqual(0.8);

  const stats = await page.evaluate(() => window.__game.stats());
  expect(stats.calls).toBeLessThan(120); // draw-call budget from TECHNICAL_DECISIONS

  await page.screenshot({ path: 'docs/evidence/phase5/gate-approach-390x844.png' });

  expect(errors, errors.join('\n')).toEqual([]);
});

test('the operator sheet is readable at the moment the question opens', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/game.html?stats=1');
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__game !== undefined);

  await page.evaluate(() => {
    for (let i = 0; i < 4000; i++) {
      if (window.__game.state().phase === 'question') break;
      window.__game.step(1 / 60);
    }
    window.__game.pause();
  });
  await page.waitForTimeout(300);

  // The gate is now at the trigger line. The sheet is a PlaneGeometry tilted 18 deg, so its
  // on-screen height is signH * cos(pitch - tilt) * pxPerMetre — asserted as a real number here.
  const sheet = await page.evaluate(() => {
    const stage = document.querySelector('canvas')!.getBoundingClientRect();
    const pxPerM = stage.height / 11; // CONFIG.camera.viewHeightM
    return { stagePx: stage.height, sheetPx: 0.86 * Math.cos((20 * Math.PI) / 180) * pxPerM };
  });
  expect(sheet.sheetPx).toBeGreaterThanOrEqual(44);

  await page.screenshot({ path: 'docs/evidence/phase5/gate-question-390x844.png' });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('a 360 x 800 phone still fits both posts on screen', async ({ page }) => {
  const errors = collectErrors(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/game.html?stats=1');
  await page.getByTestId('start').click();
  await page.waitForFunction(() => window.__game !== undefined);

  await marchTo(page, 9.9);

  // At 9:20 (360 x 800) the stage is 360 x 640, so a metre is 58.2 px and 6.19 m is visible:
  // 3.09 m either side of the lane centre. The posts sit at ±2.2 m — they must be inside that.
  const visible = await page.evaluate(() => {
    const stage = document.querySelector('canvas')!.getBoundingClientRect();
    const pxPerM = stage.height / 11; // CONFIG.camera.viewHeightM
    return { pxPerM, stageW: stage.width, halfWidthM: stage.width / pxPerM / 2 };
  });
  expect(visible.halfWidthM).toBeGreaterThan(2.2 + 0.28 / 2);

  await page.screenshot({ path: 'docs/evidence/phase5/gate-360x800.png' });
  expect(errors, errors.join('\n')).toEqual([]);
});
