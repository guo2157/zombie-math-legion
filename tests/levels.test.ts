import { describe, expect, it } from 'vitest';
import frozen from './fixtures/levels.frozen.json';
import { LEVELS } from '../src/game/levels';
import type { GateOp } from '../src/game/rules/math';

/**
 * Level-data lock.
 *
 * `levels/*.json` is what the game actually plays. `tests/fixtures/levels.frozen.json` is a
 * separate copy taken from the shipped 2D build's `GATES`/`LEVELS` tables (HEAD 8140e97) at the
 * moment the 2D version was removed. Keeping the two apart is the point: hand-editing a level
 * makes this test red instead of silently changing the difficulty curve.
 */

interface FrozenLevel {
  id: string;
  index: number;
  army: number;
  hp: number;
  gap: number;
  burst: number;
  brute: number;
  bucket: number;
  gun: number;
  horde: number;
  gates: [string, string][];
}

const frozenLevels = frozen as unknown as FrozenLevel[];

describe('level data matches the frozen shipped tables', () => {
  it('has the same seven levels', () => {
    expect(frozenLevels).toHaveLength(7);
    expect(LEVELS).toHaveLength(frozenLevels.length);
  });

  it('matches every numeric field of every level', () => {
    LEVELS.forEach((level, i) => {
      const expected = frozenLevels[i]!;
      expect(level.index).toBe(expected.index);
      expect(level.id).toBe(expected.id);
      for (const key of ['army', 'hp', 'gap', 'burst', 'brute', 'bucket', 'gun', 'horde'] as const) {
        expect(level[key], `level ${i + 1}.${key}`).toBe(expected[key]);
      }
    });
  });

  it('matches all 56 gate operators, in order', () => {
    LEVELS.forEach((level, i) => {
      const expected = frozenLevels[i]!;
      expect(level.gates).toHaveLength(8);
      level.gates.forEach((pair, g) => {
        expect(pair[0] as GateOp).toBe(expected.gates[g]![0] as GateOp);
        expect(pair[1] as GateOp).toBe(expected.gates[g]![1] as GateOp);
      });
    });
  });

  it('uses the shipped minus sign (U+2212), not an ASCII hyphen', () => {
    const ops = LEVELS.flatMap((l) => l.gates.flat());
    expect(ops.filter((op) => op.startsWith('−')).length).toBeGreaterThan(0);
    expect(ops.some((op) => op.startsWith('-'))).toBe(false);
  });
});
