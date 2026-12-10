import { expect, test } from '@playwright/test';

/**
 * The codex must be rendered, not decorated.
 *
 * Its whole value is that the thumbnails come from the live models. If a refactor breaks the
 * render target, the graceful fallback (text-only cards) would hide the regression: the title
 * screen still looks fine, and nobody notices the images are gone. So this asserts the positive
 * case: five real PNG data URLs produced by the renderer.
 */
test('the title screen renders five zombie thumbnails from the models', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.goto('/game.html');
  await page.waitForFunction(() => window.__game !== undefined);

  // Thumbnails are painted on an idle callback, so wait for them instead of a fixed delay.
  await page.waitForFunction(
    () => {
      const imgs = [...document.querySelectorAll<HTMLImageElement>('.codex__thumb')];
      return imgs.length === 5 && imgs.every((img) => img.src.startsWith('data:image/png'));
    },
    undefined,
    { timeout: 10_000 },
  );

  const cards = page.locator('.codex__card');
  await expect(cards).toHaveCount(5);

  // One card per variant, in the order the spec table declares.
  // Note: `toHaveAttribute` is not used here on purpose - it asserts against a single element
  // and would fail strict mode on a five-element locator. The array comparison below is both
  // legal and a stronger statement.
  const kinds = await cards.evaluateAll((els) => els.map((el) => el.getAttribute('data-kind')));
  expect(kinds).toEqual(['walker', 'runner', 'brute', 'bucket', 'shooter']);

  // Every card carries a readable name, so a lost thumbnail is still identifiable.
  const names = await cards.evaluateAll((els) =>
    els.map((el) => el.querySelector('.codex__name')?.textContent?.trim() ?? ''),
  );
  expect(names).toEqual(['普通', '快速', '大块', '铁桶', '射手']);

  // A real PNG, not a 1x1 placeholder.
  const payload = await page.locator('.codex__thumb').first().getAttribute('src');
  expect(payload?.startsWith('data:image/png;base64,')).toBe(true);
  expect((payload?.length ?? 0)).toBeGreaterThan(1500);

  // The text-only fallback must NOT be active when rendering works.
  await expect(page.locator('.codex--text-only')).toHaveCount(0);

  expect(errors).toEqual([]);
});
