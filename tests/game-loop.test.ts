import { describe, expect, it } from 'vitest';
import { GameLoop } from '../src/core/GameLoop';

/**
 * Loop contract: fixed step, capped catch-up, pause stops simulation but keeps rendering.
 * The clock and the frame scheduler are injected, so this runs in milliseconds and is exact.
 */
function makeLoop(opts: { maxCatchUpSteps?: number; maxFrameDelta?: number } = {}) {
  let now = 0;
  let scheduled: ((t: number) => void) | null = null;
  let steps = 0;
  let frames = 0;
  const stepTimes: number[] = [];

  const loop = new GameLoop({
    step: (dt) => {
      steps++;
      stepTimes.push(dt);
    },
    render: () => {
      frames++;
    },
    now: () => now,
    schedule: (cb) => {
      scheduled = cb;
      return 1;
    },
    cancel: () => {
      scheduled = null;
    },
    ...opts,
  });

  const frame = (deltaMs: number) => {
    now += deltaMs;
    const cb = scheduled;
    if (!cb) throw new Error('loop not running');
    cb(now);
  };

  return {
    loop,
    frame,
    get steps() {
      return steps;
    },
    get frames() {
      return frames;
    },
    stepTimes,
  };
}

describe('GameLoop', () => {
  it('runs one fixed step per 1/60 s of wall time', () => {
    const h = makeLoop();
    h.loop.start();
    for (let i = 0; i < 60; i++) h.frame(1000 / 60);
    expect(h.steps).toBeGreaterThanOrEqual(59);
    expect(h.steps).toBeLessThanOrEqual(61);
    expect(h.frames).toBe(61); // start() renders once, then 60 frames
    for (const dt of h.stepTimes) expect(dt).toBeCloseTo(1 / 60, 10);
  });

  it('caps catch-up so a stall cannot spiral', () => {
    const h = makeLoop({ maxCatchUpSteps: 5, maxFrameDelta: 0.25 });
    h.loop.start();
    h.frame(2000); // 2 s stall
    expect(h.steps).toBeLessThanOrEqual(5);
    expect(h.steps).toBeGreaterThanOrEqual(4);
  });

  it('keeps rendering while paused but stops simulating', () => {
    const h = makeLoop();
    h.loop.start();
    h.frame(16.7);
    const stepsBefore = h.steps;
    const framesBefore = h.frames;
    h.loop.pause();
    for (let i = 0; i < 10; i++) h.frame(16.7);
    expect(h.steps).toBe(stepsBefore);
    expect(h.frames).toBe(framesBefore + 10);
  });

  it('drops time spent paused instead of replaying it on resume', () => {
    const h = makeLoop({ maxCatchUpSteps: 5 });
    h.loop.start();
    h.loop.pause();
    for (let i = 0; i < 10; i++) h.frame(100);
    h.loop.resume();
    h.frame(16.7);
    expect(h.steps).toBeLessThanOrEqual(2);
  });

  it('advance() steps a deterministic amount regardless of the loop', () => {
    const h = makeLoop();
    h.loop.advance(1);
    expect(h.steps).toBe(60);
    expect(h.stepTimes.every((dt) => Math.abs(dt - 1 / 60) < 1e-9)).toBe(true);
  });
});
