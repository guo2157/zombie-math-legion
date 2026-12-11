import { expect, test } from '@playwright/test';

/**
 * Zombies must walk *towards* the squad.
 *
 * This exists because the bug was invisible to every other assertion: `zombies === rendered`
 * was green while the horde moon-walked away from the player. Two renderers apply the same
 * "face the squad" contract differently — the rigged GLB faces +Z, the procedural placeholder
 * faces -Z — and `HordeView` used to write the yaw straight onto the object, which re-applied
 * the rig's half-turn. `combat().facing` exposes the resulting object yaw: 0 means facing +Z,
 * i.e. facing the squad standing at a larger z.
 */
test('the horde faces the squad, not away from it', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/?stats=1');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => window.__game.start());

  // Wait for the rigged horde: the placeholder path is a different renderer with a different
  // yaw convention, and the bug lived in the rigged one.
  await page.waitForFunction(() => window.__game.hordeRig() !== null, null, { timeout: 60_000 });

  let probe: { zombies: number; rendered: number; rigged: boolean; facing: number | null } | null = null;
  for (let i = 0; i < 6_000; i++) {
    probe = await page.evaluate(() => {
      const s = window.__game.state();
      if (s.phase === 'question') {
        window.__game.answer(s.question?.correct ?? 0);
        return null;
      }
      window.__game.step(1 / 60);
      const c = window.__game.combat();
      if (c.zombies > 0 && c.rigged && c.facing !== null) {
        return { zombies: c.zombies, rendered: c.rendered, rigged: c.rigged, facing: c.facing };
      }
      return null;
    });
    if (probe) break;
  }

  expect(probe, 'no rigged zombies appeared within the simulated window').not.toBeNull();
  expect(probe!.rendered).toBe(probe!.zombies);
  // 0 = facing +Z = facing the squad. The sway adds at most ±0.12 rad.
  expect(Math.abs(probe!.facing!)).toBeLessThan(0.2);

  expect(errors).toEqual([]);
});
