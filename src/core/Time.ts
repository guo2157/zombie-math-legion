/**
 * Time helpers. Nothing in the simulation may read a wall clock directly: `GameLoop` owns
 * the clock and passes `dt` down, which is what makes the balance runs reproducible.
 */

export const clamp = (v: number, min: number, max: number): number =>
  Math.max(min, Math.min(max, v));

/** Frame-rate independent smoothing (exponential decay). */
export const damp = (current: number, target: number, lambda: number, dt: number): number =>
  current + (target - current) * (1 - Math.exp(-lambda * dt));

/** Seconds → "1:23" for the result panel. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
