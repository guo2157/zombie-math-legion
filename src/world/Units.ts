/**
 * The only px→m / m→px conversion in the project.
 *
 * Legacy world (index.html): a 360×640 logical canvas, road 43…317 px, apex at y=520, the
 * world scrolls downward while the player stays put.
 *
 * 3D world: metres. **Forward (into the horde) is −z**, which is three.js's native view
 * direction — a camera with up=+y looking along +z mirrors the screen, so +x would appear on
 * the left and every gate would swap sides. With −z forward, screen right = world +x and
 * "left gate / right gate" mean what they say.
 *
 * Mapping used everywhere:
 *   lane centre (legacy x=180)      → x = 0
 *   apex / defence line (y=520/500) → z ≈ 0, squads walk toward negative z
 *   one logical px                  → PX_TO_M metres (12 m of road / 274 px)
 */

import { CONFIG, PX_TO_M } from '../app/GameConfig';

export const pxToM = (px: number): number => px * PX_TO_M;
export const mToPx = (m: number): number => m / PX_TO_M;

/** Distance ahead of the defence line (positive metres) → world z (negative). */
export const aheadToWorldZ = (ahead: number): number => -ahead;

/** Legacy x (0…360) → world x, centred on the road (+x = screen right). */
export const laneX = (px: number): number => (px - CONFIG.world.roadWidthPx / 2 - 43) * PX_TO_M;

/** World x → legacy px (for tests and the debug facade). */
export const lanePx = (x: number): number => x / PX_TO_M + CONFIG.world.roadWidthPx / 2 + 43;

export const ROAD_HALF_M = CONFIG.world.roadWidthM / 2;

/** Player x clamp, identical to the legacy `ROAD_L+20 … ROAD_R−20`. */
export const LANE_CLAMP_M = ROAD_HALF_M - CONFIG.world.laneHalfMarginPx * PX_TO_M;

export const clampLaneX = (x: number): number => Math.max(-LANE_CLAMP_M, Math.min(LANE_CLAMP_M, x));

/**
 * Distance (metres, positive) the squad walks before gate `index` stands in front of it.
 *
 * Derived, not guessed: in the shipped build gate i starts at y = −410i − 160 and opens at
 * y = 470, i.e. the squad walks `630 + 410i` px before the question appears, and the gate
 * itself sits 50 px further on (the apex-to-trigger gap). Gate 0 therefore stands 680 px
 * (≈ 29.8 m) ahead; gates are 410 px (≈ 18 m) apart.
 */
export const gateAhead = (index: number): number =>
  pxToM(CONFIG.world.gateLeadPx + CONFIG.world.gateGapPx * index);

/** World z of gate `index`. */
export const gateZ = (index: number): number => aheadToWorldZ(gateAhead(index));

/** Distance the squad must walk before gate `index` opens its question. */
export const gateTriggerDistance = (index: number): number => gateAhead(index) - pxToM(CONFIG.world.gateTriggerPx);

/** Size of a legacy sprite box (px) expressed in metres, for collision volumes. */
export const boxM = (w: number, h: number): { w: number; h: number } => ({
  w: pxToM(w),
  h: pxToM(h),
});

/**
 * Legacy screen y (px, growing downward as the horde advances) → world z, given the squad's
 * own world z. The squad apex stands at `CONFIG.world.apexPx` (520), which is the same anchor
 * `SoldierView` uses, so a zombie at y = 520 and a soldier in the front rank occupy the same
 * metre of road.
 */
export const screenYToWorldZ = (legacyY: number, squadZ: number): number =>
  squadZ + pxToM(legacyY - CONFIG.world.apexPx);
