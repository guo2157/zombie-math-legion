/**
 * Math-gate portal geometry — every dimension of a gate, in metres.
 *
 * Phase 5 replaced the Phase-2 gate (two posts + a banner plate hung at 1.86 m, i.e. straight
 * through the soldiers' chests) with a portal the squad literally walks under. The contract:
 *
 *  1. **Nothing hangs inside the formation.** The tallest man is 2.5 m, so the paper sheets
 *     start at 2.75 m. The widest wedge is 3.94 m across, so the posts stand at ±2.20 m and the
 *     opening is 4.12 m — the men pass between the posts instead of through them.
 *  2. **It reads as one gate, not two signposts.** A crossbeam at 3.74 m joins the posts and the
 *     two sheets hang from its underside, bolted over each post's inner half, which leaves a
 *     1.84 m gap in the middle. The
 *     gap is what says "walk through here"; the sheets say "this side is +, that side is −".
 *  3. **The paper language survives.** The sheets are the shipped torn-paper banners (canvas
 *     texture with an accent strip), just hung higher and tilted 18° toward the camera so a
 *     38° pitch does not flatten the glyphs.
 *
 * Numbers are derived from each other where they can be, so tuning one height cannot silently
 * break the clearance. `tests/gate-spec.test.ts` re-checks the three invariants above against
 * `CONFIG.army` and the real wedge formation, not against copies of these numbers.
 */

import { CONFIG, PX_TO_M } from '../app/GameConfig';
import { squadHalfWidth, squadSlots } from '../game/rules/formation';

export const GATE_SPEC = {
  /** post centre, ± from the lane centre */
  postX: 2.2,
  postW: 0.28,
  postD: 0.28,
  /** posts are taller than the beam so the caps read above it */
  postH: 3.9,
  baseW: 0.62,
  baseH: 0.22,
  baseD: 0.62,

  /** crossbeam centre height, width and section */
  beamY: 3.74,
  beamH: 0.22,
  beamW: 4.6,
  beamD: 0.3,

  /** paper sheet: width, height, centre x, and how far it leans out of the vertical plane */
  signW: 1.4,
  signH: 0.86,
  /** sheet centre: mounted over the post's inner half, so the opening itself stays clear */
  signX: 1.62,
  signTiltDeg: 18,
  /** sheet top hangs this far under the beam's underside */
  signDropM: 0.02,
} as const;

/** Opening between the two posts' inner faces, metres. */
export const gateOpeningM = 2 * (GATE_SPEC.postX - GATE_SPEC.postW / 2);

/** Beam underside: the highest a hanging sheet may reach. */
export const beamUndersideM = GATE_SPEC.beamY - GATE_SPEC.beamH / 2;

/** Sheet top / centre / bottom heights, all derived so they can never cross the beam. */
export const signTopM = beamUndersideM - GATE_SPEC.signDropM;
export const signCentreY = signTopM - GATE_SPEC.signH / 2;
export const signBottomM = signTopM - GATE_SPEC.signH;

/** Vertical air between the tallest soldier's helmet and the lowest paper edge. */
export const headClearanceM = signBottomM - CONFIG.army.soldierHeightM;

/** Gap between the two hanging sheets, metres. */
export const signGapM = 2 * (GATE_SPEC.signX - GATE_SPEC.signW / 2);

/** Half-width of the widest possible wedge, metres — what the opening has to clear. */
export const widestSquadHalfM = squadHalfWidth(squadSlots(CONFIG.army.maxRendered)) * PX_TO_M;

/** Air between the widest rank's shoulder and the posts' inner faces. */
export const shoulderClearanceM = gateOpeningM / 2 - widestSquadHalfM;

/** How far the posts poke past the kerb (negative = they stand on the road). */
export const postInsideRoadM = GATE_SPEC.postX + GATE_SPEC.postW / 2 - CONFIG.world.roadWidthM / 2;

/**
 * Height of a hanging sheet **on screen**, in CSS px, for a 9:16 stage: a metre is
 * `stageHeight / viewHeightM` pixels, and a plane is foreshortened by the cosine of the angle
 * between its normal and the view direction. Tilting the sheet by `signTiltDeg` is exactly what
 * buys back `cos(38°) → cos(20°)`, i.e. 79 % → 94 % of the glyph height.
 *
 * Reference viewport: 390 × 844 gives a 390 × 693.33 stage (the shipped 9:16 framing rule).
 */
export const signScreenHeightPx = (stageWidthPx = 390): number => {
  const stageHeightPx = (stageWidthPx * 16) / 9;
  const pxPerM = stageHeightPx / CONFIG.camera.viewHeightM;
  const cos = Math.cos(((CONFIG.camera.pitchDeg - GATE_SPEC.signTiltDeg) * Math.PI) / 180);
  return GATE_SPEC.signH * cos * pxPerM;
};

/**
 * World position of a point on a hanging sheet, `dy` metres above its centre.
 *
 * The sheet is tilted by `signTiltDeg` about x, so a point at local height `dy` moves to
 * `y = dy·cos t`, `z = −dy·sin t` — the top edge leans *away* from the camera, which is what
 * turns the sheet's normal up toward a camera looking 38° down. Projection probes must use
 * this, or they measure a plane that does not exist.
 */
export const sheetPoint = (side: -1 | 1, dy: number): { x: number; y: number; dz: number } => {
  const t = (GATE_SPEC.signTiltDeg * Math.PI) / 180;
  return {
    x: side * GATE_SPEC.signX,
    y: signCentreY + dy * Math.cos(t),
    dz: -dy * Math.sin(t),
  };
};
