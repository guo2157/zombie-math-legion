import { expect, test, type Page } from '@playwright/test';

/** The debug facade the app exposes at `window.__game` (typed in src/main.ts). */
const rig = (page: Page) => page.evaluate(() => window.__game.rig());
const stats = (page: Page) => page.evaluate(() => window.__game.stats());

/** Same probe, but fails the test instead of handing back null once the pool must exist. */
const rigNow = async (page: Page) => {
  const sample = await rig(page);
  if (sample === null) throw new Error('rigged squad never attached');
  return sample;
};

test.describe('rigged squad', () => {
  test('the soldier GLB replaces the placeholder and its bones move', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/game.html?stats=1');
    await expect(page.getByTestId('start')).toBeVisible();
    await page.waitForFunction(() => window.__game !== undefined);
    await page.getByTestId('start').click();

    // The pool is built only after the GLB resolves. Until then `rig()` is null and the
    // procedural capsules are what draws, so this poll is the actual swap point.
    await expect.poll(async () => (await rig(page)) !== null, { timeout: 30_000 }).toBe(true);

    // Attach and the first `update()` are different ticks: the men stand up on the next
    // rendered frame, so poll for the count instead of sampling once (same pattern as the
    // setArmy(200) check below).
    await expect.poll(async () => (await rigNow(page)).count, { timeout: 10_000 }).toBe(5);

    const first = await rigNow(page);
    expect(first.state).toBe('walk');
    expect(first.thigh).toHaveLength(4);

    // Under swiftshader a single frame can take well over 200 ms, so poll for movement instead of
    // comparing two fixed samples: a fixed gap is exactly what made the first probe look frozen.
    const started = first.thigh;
    await expect
      .poll(
        async () => {
          const now = await rigNow(page);
          return now.thigh.some((v, i) => Math.abs(v - started[i]) > 1e-4);
        },
        { timeout: 20_000, intervals: [200, 300, 500] },
      )
      .toBe(true);

    // The render cap is 64 (CONFIG.army.maxRendered): past it the wedge stops growing and only
    // the HUD number carries the truth.
    await page.evaluate(() => window.__game.setArmy(200));
    await expect.poll(async () => (await rigNow(page)).count).toBe(64);
    const big = await stats(page);
    expect(big.squad).toBe(64);
    // 64 skinned men at one draw call each still has to fit under the 120 ceiling.
    expect(big.calls).toBeLessThanOrEqual(120);

    await page.evaluate(() => window.__game.setArmy(5));
    await expect.poll(async () => (await rigNow(page)).count).toBe(5);

    expect(errors, errors.join('\n')).toEqual([]);
  });
});
