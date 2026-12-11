import { expect, test, type Page } from '@playwright/test';

/** The debug facade the app exposes at `window.__game` (typed in src/main.ts). */
const game = (page: Page) => page.evaluate(() => window.__game.state());
const stats = (page: Page) => page.evaluate(() => window.__game.stats());

test.describe('3D build boots', () => {
  test('renders a WebGL scene with no console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    page.on('pageerror', (err) => errors.push(String(err)));

    await page.goto('/');
    await expect(page.getByTestId('start')).toBeVisible();
    await page.waitForFunction(() => window.__game !== undefined);

    const started = await game(page);
    expect(started.phase).toBe('ready');

    await page.getByTestId('start').click();
    await expect.poll(async () => (await game(page)).phase).toBe('marching');

    // The scene must actually be drawing something.
    await expect.poll(async () => (await stats(page)).calls, { timeout: 10_000 }).toBeGreaterThan(0);
    const s = await stats(page);
    expect(s.triangles).toBeGreaterThan(0);
    expect(s.squad).toBe(5);

    const canvasSize = await page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement;
      const rect = c.getBoundingClientRect();
      return { bufferW: c.width, bufferH: c.height, cssW: rect.width, cssH: rect.height };
    });
    expect(canvasSize.bufferW).toBeGreaterThan(0);
    // portrait stage is 9:16 (the same framing rule as the shipped build)
    expect(canvasSize.cssH / canvasSize.cssW).toBeGreaterThan(1.7);
    expect(canvasSize.cssH / canvasSize.cssW).toBeLessThan(1.85);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('moves the squad by dragging on the canvas', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('start').click();
    const before = (await game(page)).squadX;

    const box = (await page.locator('canvas').boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.75);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.75, { steps: 6 });
    await page.mouse.up();

    await expect.poll(async () => (await game(page)).squadX).toBeGreaterThan(before);
  });

  test('answers a gate with the real keypad and the army changes', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('start').click();

    // Fast-forward the simulation to the first gate through the facade.
    await page.evaluate(() => {
      for (let i = 0; i < 900; i++) {
        if (window.__game.state().phase === 'question') break;
        window.__game.step(1 / 60);
      }
    });

    const atGate = await game(page);
    expect(atGate.phase).toBe('question');
    expect(atGate.question).not.toBeNull();
    await expect(page.getByTestId('sum')).toContainText('=');

    const answer = String(atGate.question!.answer);
    for (const digit of answer) await page.locator(`[data-key="${digit}"]`).click();
    await page.locator('[data-key="确定"]').click();

    await expect.poll(async () => (await game(page)).army).toBeGreaterThan(atGate.army);
    await expect.poll(async () => (await game(page)).gatesDone).toBe(1);
  });

  test('pause stops marching and resume continues it', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('start').click();
    await page.evaluate(() => window.__game.pause());
    const z1 = (await game(page)).walked;
    await page.waitForTimeout(400);
    const z2 = (await game(page)).walked;
    expect(z2).toBe(z1);
    await page.evaluate(() => window.__game.resume());
    await expect.poll(async () => (await game(page)).walked).toBeGreaterThan(z2);
  });

  test('a failed model load keeps the procedural 3D placeholders, never a 2D fallback', async ({
    page,
  }) => {
    await page.route('**/models/**', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByTestId('start')).toBeVisible();
    await page.getByTestId('start').click();
    await expect.poll(async () => (await game(page)).phase).toBe('marching');

    // The renderer is still WebGL with live programs and submitted triangles.
    await expect.poll(async () => (await stats(page)).programs).toBeGreaterThan(0);
    const s = await stats(page);
    expect(s.triangles).toBeGreaterThan(0);
    expect(s.assets.failed).toBeGreaterThan(0);

    // No GLB arrived, so the rig stays absent and the procedural stand-ins are what is drawn.
    expect(await page.evaluate(() => window.__game.rig())).toBeNull();
    expect(await page.evaluate(() => window.__game.hordeRig())).toBeNull();
  });

  test('the simulated horde and its bullets are actually drawn', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('start').click();

    const advance = (seconds: number) =>
      page.evaluate((sec) => {
        const g = window.__game;
        for (let i = 0; i < sec * 60; i++) {
          const s = g.state();
          if (s.phase === 'question' && s.question) g.answer(s.question.answer);
          g.step(1 / 60);
        }
        return g.state();
      }, seconds);

    // Step the simulation (the render loop cannot run while this evaluate holds the thread).
    await advance(20);
    const painted = await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1)))),
    );
    void painted;

    const live = await page.evaluate(() => window.__game.combat());
    // The sim spawned zombies AND the view put the same number of bodies in the scene graph.
    expect(live.zombies).toBeGreaterThan(0);
    expect(live.rendered).toBe(live.zombies);
    expect(live.rigged).toBe(true);
    // A volley is in the air: bullets are instanced and drawn, not just simulated.
    expect(live.shots).toBeGreaterThan(0);
  });
});
