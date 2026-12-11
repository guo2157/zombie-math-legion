import { expect, test, type Page } from '@playwright/test';

/** The rigged-horde probe from the debug facade; null until all five GLBs have loaded. */
const hordeRig = (page: Page) => page.evaluate(() => window.__game.hordeRig());

/**
 * The zombie showcase must be reversible.
 *
 * Asserting on `renderer.info.render.calls` looked obvious and was wrong: the squad keeps
 * marching, so gates and verge props leave the frustum behind it and the call count drifts
 * *downward* as often as up. A draw-call delta therefore proves nothing on its own.
 *
 * The stable signal is structural: count the meshes in the scene graph. The rigged horde is
 * one SkinnedMesh per zombie (the procedural placeholder was three), so five variants are
 * exactly +5 meshes, no matter where the squad is. Draw calls are still checked, but only as
 * a loose ceiling rather than an equality.
 */
test('the zombie showcase spawns five variants and releases them cleanly', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/?stats=1');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.getByTestId('start').click();
  await page.waitForTimeout(700);

  // The rigged horde takes over once all five GLBs resolve; the mesh delta below assumes the
  // rig (one SkinnedMesh each), so wait for it instead of racing the placeholder (three each).
  await expect.poll(async () => (await hordeRig(page)) !== null, { timeout: 30_000 }).toBe(true);

  const calls = (): Promise<number> => page.evaluate(() => window.__game.stats().calls);

  // `inspect().meshes` counts the whole scene graph, and gates + verge props scroll in and out of
  // the frustum while the squad marches: the delta ranged from +4 to +14 across runs. It cannot
  // isolate the horde. The structural count that can is the rig's own: one SkinnedMesh per
  // zombie, and `hordeRig().count` is maintained by the view, not by the camera.
  const placed = await page.evaluate(() => window.__game.showHorde());
  expect(placed).toBe(5);
  expect((await hordeRig(page))!.count).toBe(5);

  // Sanity: they are also actually being drawn, not merely present in the graph.
  const callsWithHorde = await calls();
  expect(callsWithHorde).toBeGreaterThan(0);
  expect(callsWithHorde).toBeLessThan(120); // draw-call budget from TECHNICAL_DECISIONS

  await page.evaluate(() => window.__game.clearHorde());
  await page.waitForTimeout(150);
  expect((await hordeRig(page))!.count).toBe(0);

  // An explicit list spawns only those, and an empty list is a no-op returning 0.
  expect(await page.evaluate(() => window.__game.showHorde(['brute']))).toBe(1);
  expect((await hordeRig(page))!.count).toBe(1);
  // `showHorde([])` is the documented "empty request": it returns 0 and clears the row rather
  // than leaving the previous spawn standing.
  expect(await page.evaluate(() => window.__game.showHorde([]))).toBe(0);
  expect((await hordeRig(page))!.count).toBe(0);

  expect(errors).toEqual([]);
});

test.describe('rigged horde', () => {
  test('the zombie GLBs replace the placeholder and their bones move', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/?stats=1');
    await expect(page.getByTestId('start')).toBeVisible();
    await page.waitForFunction(() => window.__game !== undefined);
    await page.getByTestId('start').click();

    // Null until all five GLBs resolve; the procedural set is what draws until then.
    await expect.poll(async () => (await hordeRig(page)) !== null, { timeout: 30_000 }).toBe(true);

    await page.evaluate(() => window.__game.showHorde());
    const first = await hordeRig(page);
    if (first === null) throw new Error('rigged horde never attached');
    expect(first.count).toBe(5);
    expect(first.thigh).toHaveLength(4);

    // Under swiftshader a single frame can take well over 200 ms, so poll for movement instead
    // of comparing two fixed samples: the walk cycle must keep turning the thigh bone.
    const started = first.thigh;
    await expect
      .poll(
        async () => {
          const now = await hordeRig(page);
          if (now === null) return false;
          return now.thigh.some((v, i) => Math.abs(v - started[i]) > 1e-4);
        },
        { timeout: 20_000, intervals: [200, 300, 500] },
      )
      .toBe(true);

    // Clearing must stop the mixers, not just hide the meshes: the next showcase starts from
    // a fresh rig, and a leaked mixer would keep animating an orphaned skeleton.
    await page.evaluate(() => window.__game.clearHorde());
    const cleared = await hordeRig(page);
    expect(cleared?.count).toBe(0);

    expect(errors, errors.join('\n')).toEqual([]);
  });
});
