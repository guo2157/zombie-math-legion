/**
 * Defence-line rules. Pure module.
 *
 * Legacy semantics (`logic.js`): the squad holds a line; every zombie that reaches it
 * cancels out with exactly one soldier ("trade"), and the army *is* the health bar.
 */

/** Logical screen y of the line in the legacy build (px). Kept for parity tests. */
export const LEGACY_LINE_Y = 500;
/** World z of the line in the 3D build: the squad apex stands on it. */
export const LINE_Z = 0;

/** A zombie at or past the line has broken through. */
export const lineBreached = (zombieY: number, lineY: number = LEGACY_LINE_Y): boolean =>
  zombieY >= lineY;

/** World-space equivalent: zombies advance along −z, so breaking through means z <= LINE_Z. */
export const lineBreachedZ = (zombieZ: number, lineZ: number = LINE_Z): boolean =>
  zombieZ <= lineZ;

/** One zombie through the line = one soldier gone. Never negative. */
export const tradeAtLine = (army: number, breaches: number): number =>
  Math.max(0, army - breaches);
