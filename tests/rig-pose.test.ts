/**
 * The animation layer is arithmetic now, so it can be tested like arithmetic.
 *
 * These assertions are the ones a baked clip could never give us: "the legs are in antiphase",
 * "a knee never bends forwards", "the death fall saturates after 0.8 s".
 */

import { describe, expect, it } from 'vitest';
import { WALK_HZ, poseFor, walkCycleS, type PoseState } from '../src/entities/rigPose';

const STATES: PoseState[] = ['idle', 'walk', 'run', 'shoot', 'hurt', 'death'];
const SAMPLES = Array.from({ length: 64 }, (_, i) => i * 0.017);

describe('rig pose', () => {
  it('produces finite numbers in every state', () => {
    for (const state of STATES) {
      for (const t of SAMPLES) {
        const p = poseFor(state, t);
        for (const [key, v] of Object.entries(p)) {
          expect(Number.isFinite(v), `${state}.${key}@${t}`).toBe(true);
        }
      }
    }
  });

  it('keeps limbs inside human limits', () => {
    for (const state of STATES) {
      for (const t of SAMPLES) {
        const p = poseFor(state, t);
        expect(Math.abs(p.thighL)).toBeLessThanOrEqual(0.9);
        expect(Math.abs(p.thighR)).toBeLessThanOrEqual(0.9);
        // A knee is a hinge: it may only bend backwards, never forwards.
        expect(p.shinL).toBeGreaterThanOrEqual(0);
        expect(p.shinR).toBeGreaterThanOrEqual(0);
        expect(p.shinL).toBeLessThanOrEqual(1.0);
        expect(p.shinR).toBeLessThanOrEqual(1.0);
      }
    }
  });

  it('walks with the legs in antiphase and is periodic with the stride', () => {
    for (const t of SAMPLES.slice(0, 20)) {
      const p = poseFor('walk', t);
      expect(Math.abs(p.thighL + p.thighR)).toBeLessThan(1e-9);
      const q = poseFor('walk', t + 1 / WALK_HZ);
      expect(Math.abs(q.thighL - p.thighL)).toBeLessThan(1e-6);
    }
    expect(walkCycleS).toBeCloseTo(1 / WALK_HZ, 12);
  });

  it('moves: adjacent samples are not identical in a walking state', () => {
    const a = poseFor('walk', 0.1);
    const b = poseFor('walk', 0.1 + 0.05);
    expect(Math.abs(a.thighL - b.thighL)).toBeGreaterThan(1e-3);
    // ...while idle is a breathing loop, an order of magnitude smaller.
    const i1 = poseFor('idle', 0.1);
    const i2 = poseFor('idle', 0.15);
    expect(Math.abs(i1.thighL - i2.thighL)).toBeLessThan(1e-9);
    expect(Math.abs(i1.spine - i2.spine)).toBeLessThan(0.01);
  });

  it('falls forward monotonically and holds the last frame', () => {
    let prevMag = 0;
    for (const t of [0, 0.1, 0.2, 0.4, 0.6, 0.79]) {
      const mag = Math.abs(poseFor('death', t).fall);
      expect(mag).toBeGreaterThanOrEqual(prevMag);
      prevMag = mag;
    }
    const end = poseFor('death', 0.8);
    const later = poseFor('death', 5);
    expect(later.fall).toBeCloseTo(end.fall, 12);
    expect(Math.abs(end.fall)).toBeGreaterThan(1.3);
  });

  it('raises both arms for the shooting stance', () => {
    const p = poseFor('shoot', 0.25);
    expect(p.armL).toBeLessThan(-0.9);
    expect(p.armR).toBeLessThan(-0.9);
  });

  it('is deterministic: same state and time, same numbers', () => {
    for (const state of STATES) {
      expect(poseFor(state, 1.234)).toEqual(poseFor(state, 1.234));
    }
  });
});
