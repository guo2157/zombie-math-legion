import { describe, expect, it } from 'vitest';
import {
  columnGap,
  FORM,
  rankSizes,
  ROAD_L,
  ROAD_R,
  squadCenter,
  squadHalfWidth,
  squadSlots,
} from '../src/game/rules/formation';

/**
 * Formation parity. The shipped build's real behaviour is `rows = min(6, ceil(n/8))` — note
 * that `DESIGN.md` claims `ceil(√n)`, which is stale; the code (and these numbers) win.
 */
describe('rank sizes', () => {
  it('grows ranks with head-count, then widens instead of deepening', () => {
    expect(rankSizes(1)).toEqual([1]);
    expect(rankSizes(6)).toEqual([6]);
    expect(rankSizes(20)).toEqual([3, 7, 10]);
    expect(rankSizes(84)).toEqual([4, 8, 12, 16, 20, 24]);
    expect(rankSizes(120)).toHaveLength(FORM.rows);
  });

  it('sums back to the head-count for every size up to the render cap', () => {
    for (let n = 1; n <= 84; n++) {
      const sum = rankSizes(n).reduce((a, b) => a + b, 0);
      expect(sum, `n=${n}`).toBe(n);
    }
  });
});

describe('slot geometry', () => {
  it('produces exactly n slots in rank order', () => {
    for (const n of [1, 5, 6, 20, 84]) {
      const slots = squadSlots(n);
      expect(slots).toHaveLength(n);
      expect(slots[0]!.rank).toBe(0);
      expect(slots[slots.length - 1]!.rank).toBe(rankSizes(n).length - 1);
    }
  });

  it('keeps the column gap between 12 and 26 px so the volley has no dead gaps', () => {
    for (let n = 1; n <= 84; n++) {
      const counts = rankSizes(n);
      const gap = columnGap(n, counts);
      expect(gap).toBeGreaterThanOrEqual(FORM.minGapX);
      expect(gap).toBeLessThanOrEqual(FORM.maxGapX);
    }
  });

  it('sits ranks behind the apex on +y (legacy screen space)', () => {
    const slots = squadSlots(20);
    const ranks = [...new Set(slots.map((s) => s.rank))];
    for (const r of ranks) expect(slots.find((s) => s.rank === r)!.y).toBe(FORM.apexY + r * FORM.rankGapY);
  });
});

describe('lane clamping', () => {
  it('slides the wedge inward when the player hugs an edge', () => {
    const slots = squadSlots(20);
    const half = squadHalfWidth(slots);
    const left = squadCenter(slots, ROAD_L + 5);
    const right = squadCenter(slots, ROAD_R - 5);
    expect(left - half).toBeGreaterThanOrEqual(ROAD_L + 10 - 1e-9);
    expect(right + half).toBeLessThanOrEqual(ROAD_R - 10 + 1e-9);
  });

  it('uses the requested centre when it fits', () => {
    const slots = squadSlots(2);
    expect(squadCenter(slots, 180)).toBe(180);
  });

  it('fits the 64-man render cap inside the road and still clamps at the kerb', () => {
    // 64 is CONFIG.army.maxRendered. Ranks are [3,6,9,12,15,19]; the span wants 44 + 64*2.4 = 197.6 px
    // over 18 gaps (10.98 px), so the 12 px floor wins and the widest rank is 108 px half-wide
    // against 127 px of usable half-road - the wedge finally fits without overflow.
    const slots = squadSlots(64);
    expect(rankSizes(64)).toEqual([3, 6, 9, 12, 15, 19]);
    const half = squadHalfWidth(slots);
    expect(half).toBe(108);
    expect(half * 2).toBeLessThan(ROAD_R - ROAD_L);
    // A centred input is used verbatim; hugging a kerb slides the wedge inward, never off-road.
    expect(squadCenter(slots, 180)).toBe(180);
    const clamped = squadCenter(slots, 0);
    expect(clamped - half).toBeGreaterThanOrEqual(ROAD_L);
  });

  it('keeps 84 correct at the rule layer even though it is above the render cap', () => {
    // 24-wide back rank × 12 px minimum gap = 276 px on a 274 px road: the shipped build
    // overflows by ~1 px per side and `squadCenter` then falls back to the raw player x.
    const slots = squadSlots(84);
    const half = squadHalfWidth(slots);
    expect(half * 2).toBeGreaterThan(ROAD_R - ROAD_L);
    expect(squadCenter(slots, 100)).toBe(100);
  });
});
