/**
 * The mystery crate (`宝箱`) — **one** per gate, standing at a random lane position, with
 * nothing painted on it.
 *
 * The rule the player is taught: a crate has to be shot open before its arithmetic exists. Two
 * design consequences follow from "random and blank", and both are the point:
 *
 *  - the player cannot pick an operator by standing on one side (there is no side), so the
 *    gate's `+`/`−` pair is drawn at random when the crate breaks;
 *  - the player has to *find* the crate: it can stand anywhere the volley can reach, so the
 *    squad may have to slide across the lane before it stops being decoration.
 *
 * Geometry is in the legacy logical pixel space (360 × 640, lane centre x = 180) because the
 * ballistics in `CombatSim` are; the 3D side converts through `Units.laneX`, so "the shots hit
 * it" and "the crate is drawn there" cannot drift apart.
 */

/** Legacy-px geometry. */
export const CRATE = {
  /**
   * Where a crate may stand: 180 ± 66 px.
   *
   * Bounded by the player's reach, not by taste. The squad's lane clamp is ±117 px about the
   * centre and a five-man volley spans about ±28 px, so a crate far outside ~90 px could never
   * be hit from any lane position and the gate would be unwinnable. 66 px keeps margin at both
   * edges of the road.
   */
  spreadPx: 66,
  /** hit half-width: 22 px ≈ 0.40 m, the crate's real face */
  halfWPx: 22,
  /** hit half-height */
  halfHPx: 26,
  /**
   * Legacy y the crate stands at: 260 px, i.e. **4.75 m ahead of the squad apex**.
   *
   * This distance is geometry, not taste. The camera sits behind the squad pitched 38° down, so
   * a point's screen height grows with *both* its height and its distance ahead. A 0.95 m crate
   * only clears the helmet line of 2.5 m soldiers when it stands about 4.5 m in front of them —
   * at the old gate line (50 px) it was completely buried behind the front rank, and at 2.2 m
   * only the lid peeped between two helmets. 4.75 m keeps bullets in range (rounds live until
   * y = 60) and puts the whole box in the clear.
   */
  y: 260,
  /** armour: bullets needed to break one crate */
  hp: 6,
} as const;

export interface Crate {
  /** legacy px */
  readonly x: number;
  readonly y: number;
  hp: number;
  readonly maxHp: number;
  /** > 0 while the crate is visibly hit — drives the view's wobble/flash */
  flash: number;
  broken: boolean;
}

/**
 * One crate at a random lane position. `rng` is injected so the run and the tests take the same
 * code path: `Math.random` in the game, a seeded generator in tests.
 */
export function makeCrate(rng: () => number, hp: number = CRATE.hp): Crate {
  const x = 180 + (rng() * 2 - 1) * CRATE.spreadPx;
  return { x, y: CRATE.y, hp, maxHp: hp, flash: 0, broken: false };
}

/** The crate a bullet at (bx, by) is touching, or null. There is at most one. */
export function crateAt(crates: readonly Crate[], bx: number, by: number): Crate | null {
  for (const c of crates) {
    if (c.broken) continue;
    if (Math.abs(bx - c.x) < CRATE.halfWPx && Math.abs(by - c.y) < CRATE.halfHPx) return c;
  }
  return null;
}
