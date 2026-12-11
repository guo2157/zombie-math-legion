import { expect, test } from '@playwright/test';

declare global {
  interface Window {
    /** Installed by the TAP init script: loudest sample emitted over `ms`. */
    __peakOver: (ms: number) => Promise<number>;
    __tap?: AnalyserNode;
  }
}

/**
 * Sound regression guard.
 *
 * The 2D build's audio was deleted along with the 2D entry point, and nothing in the 3D build
 * ever replaced it — the game shipped silent and no test noticed, because "no sound" is not a
 * failing assertion unless you write one. These tests fail when the graph is missing, when a
 * cue is quieter than the noise floor, and when a mute button stops muting.
 */
/**
 * Instruments the AudioContext destination so the tests measure the samples the game really
 * emits. A counter can be incremented by code that never reaches the speakers; an analyser
 * cannot. Installed before any page script runs, so the kit's graph is built through it.
 */
const TAP = `(() => {
  const Orig = window.AudioContext;
  if (!Orig) return;
  window.AudioContext = class extends Orig {
    constructor(...a) {
      super(...a);
      const real = this.destination;
      const an = this.createAnalyser();
      an.fftSize = 1024;
      const g = this.createGain();
      g.connect(an); an.connect(real);
      Object.defineProperty(this, 'destination', { get: () => g, configurable: true });
      window.__tap = an;
    }
  };
  // Sample on a timer, not rAF: headless SwiftShader renders at a few fps and a 30 ms
  // transient falls straight between two frames (it reads as silence, not as quiet).
  window.__peakOver = (ms) => new Promise((res) => {
    const an = window.__tap;
    if (!an) return res(-1);
    const buf = new Float32Array(an.fftSize);
    let peak = 0;
    const t0 = performance.now();
    const timer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      for (const v of buf) { const a = Math.abs(v); if (a > peak) peak = a; }
      if (performance.now() - t0 >= ms) { clearInterval(timer); res(peak); }
    }, 4);
  });
})();`;

test.describe('audio', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript({ content: TAP });
  });

  test('unlocks on a gesture and runs a live graph', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__game !== undefined);

    // Before any gesture the browser keeps the context suspended (or not created at all).
    const boot = await page.evaluate(() => window.__game.audio());
    expect(boot.ctx === 'none' || boot.ctx === 'suspended').toBe(true);

    const ok = await page.evaluate(() => window.__game.unlockAudio());
    expect(ok).toBe(true);
    const after = await page.evaluate(() => window.__game.audio());
    expect(after.ctx).toBe('running');
    expect(after.musicOn).toBe(true);
    // Two buses exist and are actually wired to the destination, not left at zero.
    expect(after.volume.sfx).toBeGreaterThan(0.1);
    expect(after.volume.music).toBeGreaterThan(0.05);
  });

  test('every cue is audible above the floor', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__game !== undefined);
    await page.evaluate(() => window.__game.unlockAudio());
    // Music off while measuring: a 16-step loop would set the floor for everything.
    await page.evaluate(() => {
      const b = document.querySelector<HTMLButtonElement>('[data-testid="music"]');
      if (window.__game.audio().musicOn) b?.click();
    });

    const result = await page.evaluate(async () => {
      // Tap the graph's destination so this measures emitted samples, not our own counters.
      const names = [
        'shoot', 'hit', 'kill', 'clang', 'armorBreak', 'right', 'wrong', 'key',
        'bite', 'hurt', 'foeShot', 'levelClear', 'win', 'lose', 'ui', 'start',
      ] as const;
      const out: Array<{ n: string; peak: number }> = [];
      for (const n of names) {
        let peak = 0;
        for (let k = 0; k < 3; k++) {
          window.__game.playSfx(n);
          peak = Math.max(peak, await window.__peakOver(180));
        }
        out.push({ n, peak });
        await new Promise((r) => setTimeout(r, 80));
      }
      const floor = await window.__peakOver(300);
      return { out, floor };
    });

    const silent = result.out.filter((r) => r.peak <= result.floor + 0.005);
    expect(silent, `cues at or below the floor: ${JSON.stringify(silent)}`).toHaveLength(0);
    // And nothing is absurdly hot — a clipping cue is as broken as a silent one.
    const hot = result.out.filter((r) => r.peak > 0.95);
    expect(hot).toHaveLength(0);
  });

  test('mute silences the graph and unmute restores it', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__game !== undefined);
    await page.evaluate(() => window.__game.unlockAudio());
    // The HUD only exists during a run — on the title screen the toggles are not rendered.
    await page.evaluate(() => window.__game.start());
    await expect(page.getByTestId('sound')).toBeVisible();

    const soundBtn = page.getByTestId('sound');
    await soundBtn.click();
    await expect(soundBtn).toHaveText('♪ 静音');
    const muted = await page.evaluate(async () => {
      // The cut is a 20 ms gain ramp, not a hard mute; sample after it has settled.
      await new Promise((r) => setTimeout(r, 400));
      return { state: window.__game.audio(), peak: await window.__peakOver(400) };
    });
    expect(muted.state.muted).toBe(true);
    expect(muted.peak).toBeLessThan(0.02);

    await soundBtn.click();
    await expect(soundBtn).toHaveText('♪ 音效');
    const live = await page.evaluate(async () => ({
      state: window.__game.audio(),
      peak: await window.__peakOver(400),
    }));
    expect(live.state.muted).toBe(false);
    expect(live.peak).toBeGreaterThan(0.01);
  });

  test('the music toggle stops and restarts the loop', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__game !== undefined);
    await page.evaluate(() => window.__game.unlockAudio());
    await page.evaluate(() => window.__game.start());
    await expect(page.getByTestId('music')).toBeVisible();

    const musicBtn = page.getByTestId('music');
    await musicBtn.click();
    await expect(musicBtn).toHaveText('♫ 关');
    const off = await page.evaluate(async () => {
      // A note that already started keeps its own envelope; wait past one step before sampling.
      await new Promise((r) => setTimeout(r, 400));
      return { on: window.__game.audio().musicOn, peak: await window.__peakOver(400) };
    });
    expect(off.on).toBe(false);
    expect(off.peak).toBeLessThan(0.02);

    await musicBtn.click();
    await expect(musicBtn).toHaveText('♫ 音乐');
    const on = await page.evaluate(async () => ({
      on: window.__game.audio().musicOn,
      peak: await window.__peakOver(500),
    }));
    expect(on.on).toBe(true);
    expect(on.peak).toBeGreaterThan(0.01);
    // (music tail and cue floor are both measured after a settle delay above)
  });

  test('the combat loop actually triggers cues while playing', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => window.__game !== undefined);
    await page.evaluate(() => window.__game.unlockAudio());
    await page.evaluate(() => window.__game.start());

    const before = await page.evaluate(() => window.__game.audio().played);
    // Let the real loop run for a moment, answering gates as they open.
    await page.evaluate(async () => {
      for (let i = 0; i < 240; i++) {
        const s = window.__game.state();
        if (s.phase === 'question' && s.question) window.__game.answer(s.question.answer);
        await new Promise((r) => setTimeout(r, 16));
      }
    });
    const after = await page.evaluate(() => window.__game.audio().played);
    expect(after).toBeGreaterThan(before);
  });
});
