/**
 * Battle / level outcome rules. Pure module.
 *
 * Legacy (`logic.js`):
 *   battleReady(allPassed, lastGateY) = allPassed && lastGateY > 640
 *   battleWon(army, enemies)          = army > enemies
 * The 3D build keeps the same predicates but feeds them world-space values:
 * `lastGateZ` travelled past the staging distance, and `enemies` is the horde count.
 */

/** Legacy threshold: the final clash starts only after the last gate leaves the arena. */
export const LEGACY_BATTLE_TRIGGER_Y = 640;

export const battleReady = (allPassed: boolean, lastGateY: number): boolean =>
  allPassed && lastGateY > LEGACY_BATTLE_TRIGGER_Y;

export const battleWon = (army: number, enemies: number): boolean => army > enemies;

export type LevelOutcome = 'win' | 'loss' | null;

/**
 * The single place a run's outcome is decided.
 * `battleFinished` distinguishes "still marching" from "the horde is resolved".
 */
export function resolveOutcome(
  army: number,
  enemies: number,
  _allPassed: boolean,
  _lastGateY: number,
  battleFinished: boolean,
): LevelOutcome {
  if (!battleFinished) return army === 0 ? 'loss' : null;
  return battleWon(army, enemies) ? 'win' : 'loss';
}

/**
 * World-space battle trigger: the squad has walked past the staging distance after the
 * last gate (legacy `lastGateY > 640` ⇔ squad travelled 640 px beyond the line).
 */
export const battleReadyAtZ = (allPassed: boolean, squadZ: number, stagingM: number): boolean =>
  allPassed && squadZ >= stagingM;
