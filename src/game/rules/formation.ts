/**
 * Wedge formation. Pure module (no three.js): the 3D scene only *consumes* these slots.
 *
 * Ported from the legacy `squadSlots`/`squadCenter` (index.html L884-922).
 *
 * The wedge points at the horde: one soldier in front, then 2, 3, 4 … widening ranks, and
 * the back rank flattens out at the width of the road. Rank spacing is capped at 26 px
 * because the squad's footprint IS its field of fire: any wider and a zombie walks through
 * the gaps between two neighbouring shots.
 */

export const ROAD_L = 43;
export const ROAD_R = 317;
export const ROAD_W = ROAD_R - ROAD_L;
export const LANE_HALF_MARGIN = 10;

/** Formation geometry, in logical pixels (converted to metres by the scene). */
export const FORM = {
  rows: 6,
  apexY: 520,
  rankGapY: 8,
  minGapX: 12,
  maxGapX: 26,
  spanBase: 44,
  spanPerHead: 2.4,
  spanMax: ROAD_W - 24,
} as const;

export interface Slot {
  /** offset from the squad centre, +x = right */
  readonly x: number;
  /** logical y (520 = apex, growing = further back) */
  readonly y: number;
  /** rank index, 0 = front */
  readonly rank: number;
}

/**
 * Row sizes for `n` soldiers. Rows grow with head-count, then widen instead of piling deeper.
 * Exported for tests: 1 → [1], 6 → [1,2,3], 20 → [1,3,4,5,7], 84 → [4,8,12,16,20,24].
 */
export function rankSizes(n: number): number[] {
  const rows = Math.max(1, Math.min(FORM.rows, Math.ceil(n / 8)));
  const t = (rows * (rows + 1)) / 2;
  const counts: number[] = [];
  let used = 0;
  for (let r = 0; r < rows; r++) {
    const last = r === rows - 1;
    const want = last ? n - used : Math.max(r + 1, Math.round((n * (r + 1)) / t));
    const count = Math.min(want, n - used);
    if (count <= 0) break;
    counts.push(count);
    used += count;
  }
  return counts;
}

/** Column spacing for the given ranks: wide enough to cover the lane, never gaps > 26 px. */
export function columnGap(n: number, counts: readonly number[]): number {
  const widest = Math.max(1, ...counts);
  const span = Math.min(FORM.spanMax, FORM.spanBase + n * FORM.spanPerHead);
  if (widest <= 1) return FORM.minGapX;
  return Math.max(FORM.minGapX, Math.min(FORM.maxGapX, span / (widest - 1)));
}

export function squadSlots(n: number): Slot[] {
  const counts = rankSizes(n);
  const gap = columnGap(n, counts);
  const slots: Slot[] = [];
  counts.forEach((count, rank) => {
    const y = FORM.apexY + rank * FORM.rankGapY;
    for (let i = 0; i < count; i++) {
      slots.push({ x: (i - (count - 1) / 2) * gap, y, rank });
    }
  });
  return slots;
}

/** Half-width of the widest rank, in logical px. */
export function squadHalfWidth(slots: readonly Slot[]): number {
  let half = 0;
  for (const s of slots) half = Math.max(half, Math.abs(s.x));
  return half;
}

/**
 * A wide back rank must not spill off the road: hugging an edge slides the whole wedge
 * inward by the minimum amount. Bullets and the counter use the same centre, so what you
 * see is where the guns are.
 */
export function squadCenter(slots: readonly Slot[], px: number): number {
  const half = squadHalfWidth(slots);
  const lo = ROAD_L + LANE_HALF_MARGIN + half;
  const hi = ROAD_R - LANE_HALF_MARGIN - half;
  return hi >= lo ? Math.max(lo, Math.min(hi, px)) : px;
}
