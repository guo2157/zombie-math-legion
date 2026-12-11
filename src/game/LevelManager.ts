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
  readonly index: number;
  readonly ops: readonly [GateOp, GateOp];
  /** world z (metres) where the gate stands */
  readonly z: number;
}

export interface LevelRuntime {
  readonly def: LevelDef;
  readonly gates: readonly GateDef[];
  readonly startingArmy: number;
}

export const GATES_PER_LEVEL = 8;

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
    console.assert(def.gates.length === GATES_PER_LEVEL, `level ${index} must have 8 gates`);
    return {
      def,
      startingArmy: def.army + bonus,
      gates: def.gates.map((ops, i) => ({ index: i, ops: mirrorOps(i, ops), z: gateZ(i) })),
    };
  }
}
