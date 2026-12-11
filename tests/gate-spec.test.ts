/**
 * The gate portal contract, checked as numbers instead of screenshots.
 *
 * Phase 5 hangs the math signs above the squad. That only works if three clearances hold, and
 * they are easy to break silently by nudging one height. Each assertion below is derived from
 * the *other* side of the contract (the real soldier height, the real wedge width, the real
 * camera), never from a copy of the gate's own numbers.
 */

import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/app/GameConfig';
import {
  GATE_SPEC,
  beamUndersideM,
  gateOpeningM,
  headClearanceM,
  postInsideRoadM,
  shoulderClearanceM,
  signBottomM,
  signGapM,
  signScreenHeightPx,
  signTopM,
  widestSquadHalfM,
} from '../src/world/gateSpec';

describe('gate portal', () => {
  it('hangs the paper above the tallest helmet', () => {
    // 0.2 m of air, not 0.02: the helmet is a silhouette, and a 2 px overlap reads as clipping.
    expect(headClearanceM).toBeGreaterThanOrEqual(0.2);
    expect(signBottomM).toBeGreaterThan(CONFIG.army.soldierHeightM);
  });

  it('stands wide enough for the widest wedge to walk between the posts', () => {
    expect(widestSquadHalfM).toBeGreaterThan(1.9); // guards the test itself, not the gate
    expect(shoulderClearanceM).toBeGreaterThan(0);
    expect(gateOpeningM).toBeGreaterThan(2 * widestSquadHalfM);
  });

  it('keeps the posts on the road and the beam above the paper', () => {
    expect(postInsideRoadM).toBeLessThanOrEqual(0);
    expect(signTopM).toBeLessThan(beamUndersideM);
    expect(GATE_SPEC.postH).toBeGreaterThan(GATE_SPEC.beamY + GATE_SPEC.beamH / 2);
  });

  it('leaves a readable hole between the two sheets', () => {
    // The gap is the "walk through here" cue; below ~0.8 m the gate reads as a closed banner.
    expect(signGapM).toBeGreaterThanOrEqual(0.8);
  });

  it('keeps the operator legible at 390 x 844', () => {
    // 44 CSS px is the floor: below that the glyph is ~20 px and the number stops being
    // readable while the squad is still deciding. Derived from the live camera config.
    expect(signScreenHeightPx(390)).toBeGreaterThanOrEqual(44);
  });
});
