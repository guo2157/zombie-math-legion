import { Group } from 'three';
import type { SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CONFIG } from '../app/GameConfig';
import { pxToM } from '../world/Units';
import { FORM, type Slot } from '../game/rules/formation';
import { RigDriver } from './RigDriver';
import type { PoseState } from './rigPose';

/**
 * The rigged squad.
 *
 * The GLB is one 200-triangle skinned mesh with 13 bones and **no animation clips**: animation
 * has to be computed in code, not baked by Blender. Each man therefore owns a `RigDriver` that
 * writes joint angles from `rigPose.poseFor(state, t)`.
 *
 * Three choices are deliberate:
 *
 *  - `SkeletonUtils.clone` per man: `Object3D.clone` shares the first skeleton, so all 64 would
 *    move as one body;
 *  - `frustumCulled = false`: a skinned mesh's bounding sphere is its bind pose, and a fallen man
 *    leaves it;
 *  - the front rank updates at the full frame rate, the rest at 30 Hz — in an orthographic
 *    close-in camera the front rank is what the player watches.
 */

export type SoldierState = PoseState;

/** Slots nearest the player's eye that animate at the full frame rate. */
const FULL_RATE_SLOTS = 24;
const FAR_INTERVAL_S = 1 / 30;
/** Deterministic per-man phase offset: 64 men in lockstep read as one rigid block. */
const STRIDE_SKEW_S = 0.137;

interface Soldier {
  readonly root: import('three').Object3D;
  readonly driver: RigDriver;
  readonly slot: number;
  /** Local animation clock, seconds. */
  t: number;
  /** Carried dt for the 30 Hz tier. */
  pending: number;
}

export class SoldierView {
  readonly group = new Group();
  private readonly pool: Soldier[] = [];
  private state: SoldierState = 'idle';
  private active = 0;

  constructor(gltf: GLTF) {
    this.group.name = 'squad-rigged';

    for (let i = 0; i < CONFIG.army.maxRendered; i++) {
      const root = cloneSkinned(gltf.scene);
      // Blender builds the man facing -Y; `export_yup` turns that into +Z, and the lane is -Z.
      root.rotation.y = Math.PI;
      root.visible = false;
      root.name = `soldier-${i}`;
      root.traverse((o) => {
        const mesh = o as SkinnedMesh;
        if (mesh.isSkinnedMesh) {
          mesh.frustumCulled = false;
          mesh.castShadow = false;
        }
      });

      this.pool.push({
        root,
        driver: new RigDriver(root),
        slot: i,
        t: i * STRIDE_SKEW_S,
        pending: 0,
      });
      this.group.add(root);
    }
  }

  /** True once the rigged pool exists; callers keep the placeholder while this is false. */
  get ready(): boolean {
    return this.pool.length > 0;
  }

  /** Men currently standing in the world (never more than `CONFIG.army.maxRendered`). */
  get count(): number {
    return this.active;
  }

  /** Every man shares one state; per-man variation is phase skew, not a different animation. */
  setState(next: SoldierState): void {
    this.state = next;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /**
   * Stand the pool on the same formation slots the placeholder uses. `centreM` comes from
   * `SquadView.centreM`, so what the player sees is still where the volley will leave from.
   */
  update(slots: readonly Slot[], centreM: number, squadZM: number, dt: number): void {
    const n = Math.min(slots.length, this.pool.length);
    for (let i = 0; i < n; i++) {
      const soldier = this.pool[i]!;
      const slot = slots[i]!;
      // forward is -z, so ranks behind the apex sit at larger z. y belongs to the driver (bob).
      soldier.root.position.x = centreM + pxToM(slot.x);
      soldier.root.position.z = squadZM + pxToM(slot.y - FORM.apexY);
      soldier.root.visible = true;

      if (i < FULL_RATE_SLOTS) {
        soldier.t += dt;
        soldier.driver.apply(this.state, soldier.t, dt);
      } else {
        soldier.pending += dt;
        if (soldier.pending >= FAR_INTERVAL_S) {
          soldier.t += soldier.pending;
          soldier.driver.apply(this.state, soldier.t, soldier.pending);
          soldier.pending = 0;
        }
      }
    }
    for (let i = n; i < this.active; i++) this.pool[i]!.root.visible = false;
    this.active = n;
  }

  /**
   * Read-only probe for tests and the debug facade: how many men, which state, and the first
   * man's left-thigh quaternion. Bone values changing between two calls is the cheap proof that
   * the pose driver runs (a screen diff needs a GPU we do not have here).
   */
  debugSample(): {
    ready: boolean;
    count: number;
    state: SoldierState;
    thigh: number[];
    joints: number;
  } {
    const first = this.pool[0];
    return {
      ready: this.ready,
      count: this.active,
      state: this.state,
      thigh: first?.driver.thighQuaternion() ?? [],
      joints: first?.driver.joints ?? 0,
    };
  }

  dispose(): void {
    this.pool.length = 0;
    this.active = 0;
    this.group.clear();
  }
}
