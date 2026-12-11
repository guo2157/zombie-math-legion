/**
 * Runtime pose maths — the whole animation layer, with no three.js import.
 *
 * Requirement (2026-12-11): **no animation may be baked into a GLB by Blender.** The Blender
 * scripts now export geometry + a 13-bone skeleton only (`export_animations=False`); every pose
 * in the game is computed here, from a clock and a state name. That makes the animation
 * testable as arithmetic — `tests/rig-pose.test.ts` asserts antiphase legs, bounded amplitudes
 * and a monotone death fall, which no baked clip could ever prove.
 *
 * Sign convention: bones point down their local −Y, so a **positive rotation about local X**
 * swings the limb backwards (−Z). Forward swings are therefore negative.
 */

export type PoseState = 'idle' | 'walk' | 'run' | 'shoot' | 'hurt' | 'death' | 'shamble';

export interface Pose {
  /** hip pitch, radians about X (negative = lean forward) */
  readonly hip: number;
  readonly spine: number;
  readonly head: number;
  readonly thighL: number;
  readonly thighR: number;
  readonly shinL: number;
  readonly shinR: number;
  readonly armL: number;
  readonly armR: number;
  readonly foreL: number;
  readonly foreR: number;
  /** vertical bob of the whole body, metres */
  readonly bobY: number;
  /** pelvis twist about Y: the hips lead the leg that is swinging forward */
  readonly hipYaw: number;
  /** chest counter-twist about Y: shoulders oppose the pelvis, which is what makes a gait read */
  readonly chestYaw: number;
  /** head yaw, keeps the gaze forward while the body twists */
  readonly headYaw: number;
  /** whole-body pitch for the death fall, radians */
  readonly fall: number;
}

const TAU = Math.PI * 2;

/** Stride frequency in Hz: one full left-right-left cycle per 1/Hz seconds. */
export const WALK_HZ = 1.35;
export const RUN_HZ = 1.95;
/** Walk cycle seconds — kept for the HUD/QA scripts. */
export const walkCycleS = 1 / WALK_HZ;

const IDLE: Pose = {
  hip: 0,
  spine: 0.02,
  head: 0,
  thighL: 0,
  thighR: 0,
  shinL: 0,
  shinR: 0,
  armL: 0.04,
  armR: -0.04,
  foreL: -0.06,
  foreR: -0.06,
  bobY: 0,
  hipYaw: 0,
  chestYaw: 0,
  headYaw: 0,
  fall: 0,
};

/**
 * Pose for a state at time `t` seconds. Pure and deterministic: same inputs, same numbers, so
 * two clients (or a test and the renderer) can never disagree about where a knee is.
 */
export function poseFor(state: PoseState, t: number): Pose {
  switch (state) {
    case 'walk':
      return locomotion(t, WALK_HZ, 0.72, 0.62, 0.03, 0.07);
    case 'run':
      return locomotion(t, RUN_HZ, 0.88, 0.72, 0.05, 0.18);
    case 'shamble':
      return shamblePose(t);
    case 'shoot': {
      // Braced stance, both arms out, a 5 Hz recoil that decays to nothing.
      const kick = Math.exp(-6 * (t % 0.5)) * Math.sin(t * TAU * 5) * 0.09;
      return {
        ...IDLE,
        hip: -0.06,
        spine: 0.1,
        thighL: -0.18,
        thighR: 0.12,
        shinL: 0.22,
        shinR: 0.1,
        armL: -1.15 + kick,
        armR: -1.05 + kick,
        foreL: -0.45,
        foreR: -0.35,
      };
    }
    case 'hurt': {
      // 0.4 s flinch: shoulders back, head down, then back to idle.
      const k = Math.min(1, t / 0.12) * Math.max(0, 1 - t / 0.4);
      return {
        ...IDLE,
        spine: 0.02 + 0.5 * k,
        head: 0.3 * k,
        armL: 0.04 + 0.5 * k,
        armR: -0.04 - 0.5 * k,
        thighL: -0.2 * k,
        thighR: 0.1 * k,
      };
    }
    case 'death': {
      // 0.8 s fall, held on the last frame: knees buckle, then the body pitches forward.
      const k = Math.min(1, t / 0.8);
      const ease = k * k * (3 - 2 * k);
      return {
        ...IDLE,
        hip: -0.25 * ease,
        spine: 0.5 * ease,
        head: 0.45 * ease,
        thighL: 0.55 * ease,
        thighR: 0.4 * ease,
        shinL: 0.9 * ease,
        shinR: 0.7 * ease,
        armL: -0.7 * ease,
        armR: -0.7 * ease,
        bobY: -0.25 * ease,
        fall: -1.42 * ease,
      };
    }
    case 'idle':
    default: {
      // Breathing, not stillness: 0.35 Hz on the spine and a slow arm sway.
      const b = Math.sin(t * TAU * 0.35);
      return {
        ...IDLE,
        spine: 0.02 + 0.018 * b,
        head: 0.012 * b,
        armL: 0.04 + 0.01 * b,
        armR: -0.04 - 0.01 * b,
        bobY: 0.004 * b,
      };
    }
  }
}

/** Shared gait generator: legs antiphase, knees only bend one way, arms counter-swing. */
function locomotion(
  t: number,
  hz: number,
  swing: number,
  knee: number,
  bob: number,
  lean: number,
): Pose {
  const p = t * TAU * hz;
  const s = Math.sin(p);
  const s2 = Math.sin(p + Math.PI);
  // A knee bends backwards only, so the shin angle is clamped to one side of zero.
  const kneeL = Math.max(0, Math.sin(p + 1.15)) * knee;
  const kneeR = Math.max(0, Math.sin(p + 1.15 + Math.PI)) * knee;
  return {
    hip: 0,
    // Forward lean grows with speed; the head counter-rotates so the men still look ahead.
    spine: lean + 0.03 * Math.sin(2 * p),
    head: -lean * 0.7,
    thighL: swing * s,
    thighR: swing * s2,
    shinL: kneeL,
    shinR: kneeR,
    armL: -swing * 0.8 * s,
    armR: -swing * 0.8 * s2,
    foreL: -0.25 - 0.15 * s,
    foreR: -0.25 - 0.15 * s2,
    bobY: bob * Math.abs(Math.sin(p)),
    // Pelvis and chest turn opposite ways; the head cancels most of it so the men keep looking
    // down the road. Without these three the gait reads as a scissor, not as a walk.
    hipYaw: swing * 0.22 * s,
    chestYaw: -swing * 0.26 * s,
    headYaw: swing * 0.1 * s,
    fall: 0,
  };
}

/**
 * The undead walk: hunched, arms out, and asymmetrical.
 *
 * Symmetry is what makes a figure read as a model. A zombie drags one leg, holds its shoulders
 * higher on one side and lets its head loll, so the two halves of the body disagree about what
 * they are doing — that disagreement is the "not a man" cue.
 */
export function shamblePose(t: number): Pose {
  const p = t * TAU * 0.62;
  const drag = Math.sin(p) * 0.34;
  const push = Math.sin(p + 2.1) * 0.5;
  const sway = Math.sin(p * 0.5);
  return {
    hip: -0.12 + 0.03 * sway,
    spine: 0.46 + 0.05 * sway,
    head: 0.3 + 0.1 * Math.sin(p * 1.7),
    // Left leg pushes, right leg drags: different amplitudes, and the drag lags behind.
    thighL: push,
    thighR: drag * 0.6,
    shinL: Math.max(0, Math.sin(p + 1.4)) * 0.42,
    shinR: 0.1 + Math.max(0, Math.sin(p + 2.4)) * 0.16,
    armL: -1.15 + 0.18 * Math.sin(p + 0.6),
    armR: -0.85 + 0.22 * Math.sin(p + 1.9),
    foreL: -0.3,
    foreR: -0.55,
    bobY: 0.02 * Math.abs(Math.sin(p)),
    hipYaw: 0.1 * sway,
    chestYaw: 0.06 * sway,
    headYaw: -0.14 * sway,
    fall: 0,
  };
}
