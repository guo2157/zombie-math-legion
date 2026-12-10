/**
 * Fixed-timestep loop with an accumulator, decoupled simulation and rendering.
 *
 * Rules (from the refactor plan, all enforced here and covered by tests):
 *  1. simulation runs on a fixed step (1/60 s), rendering runs once per animation frame;
 *  2. catch-up is capped so a long stall cannot spiral;
 *  3. pause stops the simulation but still renders (so overlays stay live);
 *  4. a hidden tab / a multi-second stall is clamped, not replayed.
 */

import { CONFIG } from '../app/GameConfig';

export type StepFn = (dt: number) => void;
export type RenderFn = (alpha: number) => void;

export interface LoopOptions {
  readonly step: StepFn;
  readonly render: RenderFn;
  readonly fixedStep?: number;
  readonly maxCatchUpSteps?: number;
  readonly maxFrameDelta?: number;
  /** injectable for tests: returns the current time in ms */
  readonly now?: () => number;
  /** injectable for tests: schedules the next frame */
  readonly schedule?: (cb: (t: number) => void) => number;
  readonly cancel?: (handle: number) => void;
}

export class GameLoop {
  private readonly stepFn: StepFn;
  private readonly renderFn: RenderFn;
  private readonly fixedStep: number;
  private readonly maxCatchUp: number;
  private readonly maxFrameDelta: number;
  private readonly now: () => number;
  private readonly schedule: (cb: (t: number) => void) => number;
  private readonly cancel: (h: number) => void;

  private handle: number | null = null;
  private last = 0;
  private accumulator = 0;
  private running = false;
  private paused = false;

  /** Diagnostics for the HUD / tests. */
  readonly stats = { frames: 0, steps: 0, lastFrameMs: 0, stepsLastFrame: 0, simulatedSeconds: 0 };

  constructor(opts: LoopOptions) {
    this.stepFn = opts.step;
    this.renderFn = opts.render;
    this.fixedStep = opts.fixedStep ?? CONFIG.loop.fixedStep;
    this.maxCatchUp = opts.maxCatchUpSteps ?? CONFIG.loop.maxCatchUpSteps;
    this.maxFrameDelta = opts.maxFrameDelta ?? CONFIG.loop.maxFrameDelta;
    this.now = opts.now ?? (() => performance.now());
    this.schedule =
      opts.schedule ??
      ((cb) => requestAnimationFrame(cb) as unknown as number);
    this.cancel = opts.cancel ?? ((h) => cancelAnimationFrame(h));
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get isRunning(): boolean {
    return this.running;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = this.now();
    this.accumulator = 0;
    this.tick(this.last);
  }

  stop(): void {
    this.running = false;
    if (this.handle !== null) {
      this.cancel(this.handle);
      this.handle = null;
    }
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    // Drop the time spent paused instead of replaying it on the next frame.
    this.last = this.now();
    this.accumulator = 0;
  }

  /**
   * Advance the simulation by `dt` seconds right now, regardless of the loop state.
   * Used by tests and by the debug facade (`__game.step`).
   */
  advance(dt: number): void {
    if (dt <= 0) return;
    let remaining = dt;
    let guard = 0;
    while (remaining > 1e-9 && guard++ < 10_000) {
      const slice = Math.min(this.fixedStep, remaining);
      this.stepFn(slice);
      remaining -= slice;
      this.stats.steps++;
      this.stats.simulatedSeconds += slice;
    }
  }

  private tick = (timeMs: number): void => {
    if (!this.running) return;
    this.handle = this.schedule(this.tick);

    const rawDelta = (timeMs - this.last) / 1000;
    this.last = timeMs;
    const delta = Math.min(this.maxFrameDelta, Math.max(0, rawDelta || 0));
    this.stats.frames++;
    this.stats.lastFrameMs = delta * 1000;

    if (!this.paused) {
      this.accumulator += delta;
      let steps = 0;
      while (this.accumulator >= this.fixedStep && steps < this.maxCatchUp) {
        this.stepFn(this.fixedStep);
        this.accumulator -= this.fixedStep;
        steps++;
        this.stats.steps++;
        this.stats.simulatedSeconds += this.fixedStep;
      }
      // Hard stall: throw the surplus away rather than simulating a burst.
      if (steps === this.maxCatchUp && this.accumulator > this.fixedStep) this.accumulator = 0;
      this.stats.stepsLastFrame = steps;
    } else {
      this.stats.stepsLastFrame = 0;
    }

    this.renderFn(this.accumulator / this.fixedStep);
  };
}
