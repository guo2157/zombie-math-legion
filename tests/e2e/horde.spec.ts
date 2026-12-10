import { expect, test } from '@playwright/test';

/**
 * The zombie showcase must be reversible.
 *
 * Asserting on `renderer.info.render.calls` looked obvious and was wrong: the squad keeps
 * marching, so gates and verge props leave the frustum behind it and the call count drifts
 * *downward* as often as up. A draw-call delta therefore proves nothing on its own.
 *
 * The stable signal is structural: count the meshes in the scene graph. Five variants are three
 * meshes each (skin, gear, outline), so the delta is exactly 15, no matter where the squad is.
 * Draw calls are still checked, but only as a loose ceiling rather than an equality.
 */
test('the zombie showcase spawns five variants and releases them cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/game.html?stats=1');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.getByTestId('start').click();
  await page.waitForTimeout(700);

  const meshes = (): Promise<number> => page.evaluate(() => window.__game.inspect().meshes);
  const calls = (): Promise<number> => page.evaluate(() => window.__game.stats().calls);

  const meshesBefore = await meshes();
  expect(meshesBefore).toBeGreaterThan(0);

  const placed = await page.evaluate(() => window.__game.showHorde());
  expect(placed).toBe(5);

  const meshesWithHorde = await meshes();
  // 5 variants x 3 meshes, exactly. This is independent of camera position.
  expect(meshesWithHorde - meshesBefore).toBe(15);

  // Sanity: they are also actually being drawn, not merely present in the graph.
  const callsWithHorde = await calls();
  expect(callsWithHorde).toBeGreaterThan(0);
  expect(callsWithHorde).toBeLessThan(120); // draw-call budget from TECHNICAL_DECISIONS

  await page.evaluate(() => window.__game.clearHorde());
  await page.waitForTimeout(150);
  expect(await meshes()).toBe(meshesBefore);

  // An explicit list spawns only those, and an empty list is a no-op returning 0.
  expect(await page.evaluate(() => window.__game.showHorde(['brute']))).toBe(1);
  expect(await meshes()).toBe(meshesBefore + 3);
  expect(await page.evaluate(() => window.__game.showHorde([]))).toBe(0);
  expect(await meshes()).toBe(meshesBefore);

  expect(errors).toEqual([]);
});
