/**
 * The mystery crate (`宝箱`) — **one** per gate, standing at a fixed spot on the road, with
 * nothing painted on it.
 *
 * The rule the player is taught: a crate has to be shot open before its arithmetic exists, and
 * **it never blocks the march**. The squad walks the whole level without stopping, so a crate
 * that is not broken in time simply slides past and is gone: no question, no head-count change.
 * Missing one is a real loss, which is what makes aiming at it a decision rather than a chore.
 *
 * Consequences that follow from "fixed on the road, not a toll gate":
 *
 *  - the crate carries no operator, so the gate's `+`/`−` pair is drawn at random when it
 *    breaks — there is no side to stand on;
 *  - the crate can stand anywhere the volley can reach, so the squad may have to slide across
 *    the lane while walking to line the shot up;
 *  - the crate is a *world* position. Its legacy screen y is re-derived every step from how far
 *    ahead of the squad it currently is, which is the same conversion the bullets use.
 *
 * Geometry is in the legacy logical pixel space (360 × 640, lane centre x = 180) because the
 * ballistics in `CombatSim` are.
 */

/** Legacy-px geometry. */
export const CRATE = {
  /**
   * Where a crate may stand: 180 ± 66 px.
   *
   * Bounded by the player's reach, not by taste. The squad's lane clamp is ±117 px about the
   * centre and a five-man volley spans about ±28 px, so a crate far outside ~90 px could never
   * be hit from any lane position and the gate would be unanswerable. 66 px keeps margin at
   * both edges of the road.
   */
  spreadPx: 66,
  /** hit half-width: 22 px ≈ 0.40 m, the crate's real face */
  halfWPx: 22,
  /** hit half-height */
  halfHPx: 26,
  /** armour: bullets needed to break one crate */
  hp: 6,
} as const;

export interface Crate {
  /** gate this crate belongs to */
  readonly gate: number;
  /** legacy px, lateral */
  readonly x: number;
  /** world z it stands at (negative: ahead of the start line). Fixed for the whole level. */
  readonly z: number;
  /** legacy px screen y, re-derived every step from `z` and the squad's own z */
  y: number;
  hp: number;
  readonly maxHp: number;
  /** > 0 while the crate is visibly hit — drives the view's wobble/flash */
  flash: number;
  broken: boolean;
  /** walked past without being opened: no question, no head-count change */
  missed: boolean;
}

/**
 * One crate at a random lane position, standing at world z `z`. `rng` is injected so the run and
 * the tests take the same code path: `Math.random` in the game, a seeded generator in tests.
 */
export function makeCrate(rng: () => number, gate: number, z: number, hp: number = CRATE.hp): Crate {
  const x = 180 + (rng() * 2 - 1) * CRATE.spreadPx;
  return { gate, x, z, y: 0, hp, maxHp: hp, flash: 0, broken: false, missed: false };
}

/** The crate a bullet at (bx, by) is touching, or null. `y` must be current. */
export function crateAt(crates: readonly Crate[], bx: number, by: number): Crate | null {
  for (const c of crates) {
    if (c.broken || c.missed) continue;
    if (Math.abs(bx - c.x) < CRATE.halfWPx && Math.abs(by - c.y) < CRATE.halfHPx) return c;
  }
  return null;
}
