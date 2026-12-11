/**
 * Seven levels, loaded from `levels/*.json`.
 *
 * The values were carried over verbatim from the original 2D build and are locked by
 * `tests/levels.test.ts`, which diffs every field against `tests/fixtures/levels.frozen.json`.
 * That test is the reason this file can stay dumb: hand-editing a JSON turns CI red.
 */

import type { GateOp } from './rules/math';

export interface LevelDef {
  readonly id: string;
  readonly index: number;
  readonly army: number;
  readonly hp: number;
  readonly gap: number;
  readonly burst: number;
  readonly brute: number;
  readonly bucket: number;
  readonly gun: number;
  readonly horde: number;
  /** eight gates, each with a left and a right operator, in the shipped order */
  readonly gates: readonly (readonly [GateOp, GateOp])[];
}

/** A gate placed in the world. `ops` is already mirrored for odd indices (legacy rule). */
export interface GateDef {
  /** position in the run (0…gatesPerLevel−1) */
  readonly index: number;
  /** index in the level JSON — the run uses every other entry, so this is `index * 2` */
  readonly sourceIndex: number;
  readonly ops: readonly [GateOp, GateOp];
  /** world z (metres) where the gate stands */
  readonly z: number;
}

export interface LevelRuntime {
  readonly def: LevelDef;
  readonly gates: readonly GateDef[];
  readonly startingArmy: number;
}

/**
 * Eight pairings' worth of level data, four crates on the road.
 *
 * The complaint that drove this was "太多数学题": eight interruptions per level is a quiz, not a
 * game. But the set of eight also carries the *economy* — the reinforcements per level are what
 * keep a run alive — so the four crates cannot just take the first four pairings. They are
 * spread over the whole set instead: `0, 2, 5, 7` of `0…7`. The last one is the level's biggest
 * pairing, which is what the original run used to reach before the finale.
 */
export const GATES_PER_LEVEL = 4;
/** JSON entry used for run gate `index` (0…3). Spread, not truncated. */
export const gateSourceIndex = (index: number): number =>
  Math.round((index * 7) / (GATES_PER_LEVEL - 1));

export interface GatePlacement {
  (index: number): number;
}

/**
 * Odd gates mirror left/right (`i % 2 ? [...r].reverse() : r` in the legacy build).
 * Level 1 gate 2 therefore reads `−2 | +6`, exactly as shipped.
 */
export function mirrorOps(index: number, ops: readonly [GateOp, GateOp]): readonly [GateOp, GateOp] {
  return index % 2 === 1 ? [ops[1], ops[0]] : [ops[0], ops[1]];
}

export class LevelManager {
  private readonly levels: readonly LevelDef[];

  constructor(levels: readonly LevelDef[]) {
    if (levels.length === 0) throw new Error('LevelManager needs at least one level');
    this.levels = [...levels].sort((a, b) => a.index - b.index);
  }

  get count(): number {
    return this.levels.length;
  }

  get lastIndex(): number {
    return this.levels.length - 1;
  }

  def(index: number): LevelDef {
    const l = this.levels[index];
    if (!l) throw new Error(`level ${index} does not exist`);
    return l;
  }

  /** Level setup: fresh squad plus the reinforcement bonus earned last level. */
  runtime(index: number, bonus: number, gateZ: GatePlacement): LevelRuntime {
    const def = this.def(index);
    console.assert(def.gates.length === 8, `level ${index} must ship 8 operator pairs`);
    const gates: GateDef[] = [];
    for (let i = 0; i < GATES_PER_LEVEL; i++) {
      const src = gateSourceIndex(i);
      const ops = def.gates[src];
      if (!ops) break;
      // z from the RUN index, ops from the shipped index. The pairing distances stay exactly
      // what they were (410 px apart), so the level is a shorter run rather than a longer walk:
      // fewer crates at the same cadence. Spacing them over the full eight-gate road with only
      // four reinforcements starved the squad — it died on gate 3 in 3 of 8 seeded runs.
      gates.push({ index: i, sourceIndex: src, ops: mirrorOps(src, ops), z: gateZ(i) });
    }
    return { def, startingArmy: def.army + bonus, gates };
  }
}
