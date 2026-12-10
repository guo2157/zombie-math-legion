import { describe, expect, it } from 'vitest';
import legacyHtml from '../index.html?raw';
import { LEVELS } from '../src/game/levels';
import type { GateOp } from '../src/game/rules/math';

/**
 * Level-data parity gate.
 *
 * The JSON files are the new source of truth, so they must stay byte-identical to the shipped
 * build's `GATES`/`LEVELS` tables. This test parses the legacy HTML at test time and diffs every
 * field — hand-editing a level becomes a red test instead of a silent difficulty change.
 */

function gateArrays(source: string): string[][][] {
  const out: string[][][] = [];
  let current: string[][] = [];
  for (const m of source.matchAll(/\['([^']+)',\s*'([^']+)'\]/g)) {
    current.push([m[1]!, m[2]!]);
    if (current.length === 8) {
      out.push(current);
      current = [];
    }
  }
  return out;
}

function slice(source: string, from: string, to: string): string {
  const a = source.indexOf(from);
  const b = source.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`cannot slice between ${from} and ${to}`);
  return source.slice(a, b);
}

const rowsBlock = slice(legacyHtml, 'const ROWS = [', 'const START_ARMY');
const gatesBlock = slice(legacyHtml, 'const GATES = [', '// Difficulty went up a notch');
const levelsBlock = slice(legacyHtml, 'const LEVELS = [', 'const LAST_LEVEL');

const legacyGates = [...gateArrays(rowsBlock), ...gateArrays(gatesBlock)];

interface LegacyLevel {
  army: number;
  hp: number;
  gap: number;
  burst: number;
  brute: number;
  bucket: number;
  gun: number;
  horde: number;
  gates: string[][];
}

const legacyLevels: LegacyLevel[] = levelsBlock
  .split('\n')
  .filter((line) => line.includes('army:'))
  .map((line) => {
    const num = (key: string): number => {
      const m = new RegExp(`${key}:\\s*(-?[\\d.]+)`).exec(line);
      if (!m) throw new Error(`missing ${key} in: ${line.trim()}`);
      return Number(m[1]);
    };
    const gateIndex = /GATES\[(\d)\]/.exec(line);
    if (!gateIndex) throw new Error(`missing GATES index in: ${line.trim()}`);
    return {
      army: num('army'),
      hp: num('hp'),
      gap: num('gap'),
      burst: num('burst'),
      brute: num('brute'),
      bucket: num('bucket'),
      gun: num('gun'),
      horde: num('horde'),
      gates: legacyGates[Number(gateIndex[1])]!,
    };
  });

describe('level data parity with the shipped build', () => {
  it('has the same seven levels', () => {
    expect(legacyLevels).toHaveLength(7);
    expect(LEVELS).toHaveLength(legacyLevels.length);
  });

  it('matches every numeric field of every level', () => {
    LEVELS.forEach((level, i) => {
      const legacy = legacyLevels[i]!;
      expect(level.index).toBe(i);
      expect(level.id).toBe(`level-0${i + 1}`);
      for (const key of ['army', 'hp', 'gap', 'burst', 'brute', 'bucket', 'gun', 'horde'] as const) {
        expect(level[key], `level ${i + 1}.${key}`).toBe(legacy[key]);
      }
    });
  });

  it('matches all 56 gate operators, in order', () => {
    LEVELS.forEach((level, i) => {
      const legacy = legacyLevels[i]!;
      expect(level.gates).toHaveLength(8);
      level.gates.forEach((pair, g) => {
        expect(pair[0] as GateOp).toBe(legacy.gates[g]![0]! as GateOp);
        expect(pair[1] as GateOp).toBe(legacy.gates[g]![1]! as GateOp);
      });
    });
  });

  it('uses the shipped minus sign (U+2212), not an ASCII hyphen', () => {
    const minus = LEVELS.flatMap((l) => l.gates.flat()).filter((op) => op.startsWith('−'));
    expect(minus.length).toBeGreaterThan(0);
    expect(LEVELS.flatMap((l) => l.gates.flat()).some((op) => op.startsWith('-'))).toBe(false);
  });
});
