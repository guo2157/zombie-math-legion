/**
 * Scoring rules. Pure module.
 *
 * Legacy (`index.html` bankScore): a level is banked exactly once, whether it ends in a
 * clear or a wipe. Survivors are worth 10, kills 2 — so clearing level 7 always beats
 * dying on level 7. The reinforcement bonus between levels is capped so carrying cannot
 * snowball into an easy run.
 */

export const POINTS_PER_SURVIVOR = 10;
export const POINTS_PER_KILL = 2;
export const MAX_LEVEL_BONUS = 6;

export const levelScore = (army: number, levelKills: number): number =>
  Math.round(army * POINTS_PER_SURVIVOR + levelKills * POINTS_PER_KILL);

/** Reinforcements carried into the next level: floor(army / 6), capped at 6. */
export const reinforcementBonus = (army: number): number =>
  Math.min(MAX_LEVEL_BONUS, Math.floor(army / 6));

/** A tiny ledger so "banked once" is enforceable instead of a boolean someone forgets. */
export class ScoreLedger {
  private banked = new Set<number>();
  private total = 0;

  /** Returns true when this call actually banked the level (first time only). */
  bank(level: number, army: number, levelKills: number): boolean {
    if (this.banked.has(level)) return false;
    this.banked.add(level);
    this.total += levelScore(army, levelKills);
    return true;
  }

  get score(): number {
    return this.total;
  }

  reset(): void {
    this.banked.clear();
    this.total = 0;
  }
}
