/**
 * One place for every tunable. Nothing outside this file may hard-code a distance, a
 * speed, a camera angle or a shadow size — the legacy build's biggest maintenance problem
 * was constants scattered across 1,577 lines of one file.
 *
 * Gameplay numbers are *not* here: they live in `src/game/rules/*` and `levels/*.json`,
 * ported verbatim from the shipped build and locked by tests.
 */

export const FIXED_TIME_STEP = 1 / 60;

/** Logical portrait canvas of the shipped build. The 3D world is derived from it. */
export const LOGICAL = { width: 360, height: 640 } as const;

export const CONFIG = {
  loop: {
    fixedStep: FIXED_TIME_STEP,
    /** Never simulate more than this many fixed steps for one frame (avoids a death spiral). */
    maxCatchUpSteps: 5,
    /** A tab that was asleep for a minute must not replay a minute of zombies. */
    maxFrameDelta: 0.25,
  },

  world: {
    /** 274 logical px of road become 12 m — the single px→m definition. */
    roadWidthPx: 274,
    /**
     * 5 m of road. The absolute size of the world is arbitrary — every speed, gate gap and
     * spawn distance is time-driven, so shrinking the metre does not change the game. It only
     * changes how big the men look on a portrait phone, which is the point.
     */
    roadWidthM: 5,
    laneHalfMarginPx: 20,
    /** legacy marching speed, px/s */
    marchSpeedPx: 92,
    /** legacy gate spacing, px */
    gateGapPx: 410,
    /** distance the squad walks before gate 0 (legacy: 630 px to trigger + 50 px gap) */
    gateLeadPx: 680,
    /** the gate opens 50 px ahead of the apex — legacy `HIT_Y` 470 vs apex 520 */
    gateTriggerPx: 50,
    apexPx: 520,
    linePx: 500,
    /** longest stretch of road kept alive behind/ahead of the squad, metres */
    trackBehindM: 30,
    trackAheadM: 80,
  },

  army: {
    /** the wedge stops growing here; the number carries the truth beyond it */
    maxRendered: 64,
    /** one round per soldier, capped */
    maxVolley: 64,
    /**
     * Helmet height of the rigged soldier, and the number every overhead object must clear
     * (`src/world/gateSpec.ts`). It is the silhouette contract from CAMERA_AND_SCALE_SPEC §5,
     * not a rendering knob.
     */
    soldierHeightM: 2.5,
  },

  camera: {
    /**
     * Battle pitch. Lower than the Phase-2 52° on purpose: at a shallow angle the ground plane
     * compresses less, so the depth of the corridor reads and the men stop looking like map
     * markers. Below ~35° the gates' banners start to graze the top edge.
     */
    pitchDeg: 38,
    yawDeg: 0,
    /**
     * Vertical world height visible. 11 m with a 38° pitch puts a 2.5 m soldier at
     * 2.5·cos38° / 11 = 17.9 % of the screen height (needs 12–16 %), and a 2.3 m zombie at
     * 16.5 % (needs 14–20 %). Raising this number makes everyone smaller — it is the single
     * knob the “too small to see” complaint maps to.
     */
    viewHeightM: 11, // 9:16 → 6.19 m wide: the 5 m lane still fits with verges
    targetLiftM: 1.2,
    /**
     * Look this far down the road of the squad. 6 m put the wedge on the bottom edge of the
     * frame (92 % of the stage height) and left the middle third empty; 4.2 m lifts the men to
     * ~84 % so the gate, the road ahead and the horde all sit inside the frame.
     */
    leadM: 4.2,
    /** how fast the camera catches up with the squad (critically damped) */
    followTau: 0.25,
    /**
     * The camera never pans sideways: at 9:16 the 26 m vertical frustum is ~14.6 m wide, so the
     * whole 12 m lane is always on screen. Panning would make drag-to-aim fight the follow.
     */
    xClampM: 0,
    near: 1,
    far: 260,
  },

  render: {
    maxPixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    shadowRadiusM: 9,
    fogColor: 0x1a1636,
    fogDensity: 0.008,
    clearColor: 0x0e0c1d,
  },

  ui: {
    /** DOM updates are throttled: the HUD is not a per-frame canvas any more */
    hudIntervalMs: 100,
  },
} as const;

// Derived once, so every module agrees on the scale.
export const PX_TO_M = CONFIG.world.roadWidthM / CONFIG.world.roadWidthPx;
