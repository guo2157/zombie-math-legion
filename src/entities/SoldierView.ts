import { Group, Matrix4 } from 'three';
import type { InstancedMesh, Object3D, SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CONFIG } from '../app/GameConfig';
import { pxToM } from '../world/Units';
import { FORM, type Slot } from '../game/rules/formation';
import { RigDriver } from './RigDriver';
import { shadowDisc } from './contactShadow';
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
/**
 * Deterministic per-man phase offset.
 *
 * 0.137 s looked like a crowd of individuals but read as a *mess* from the chase camera: five
 * men in one rank at five different points of the cycle produce a fan of legs, not a column.
 * A squad marching together only needs a few hundredths of a second of drift to avoid looking
 * mechanical.
 */
const STRIDE_SKEW_S = 0.052;

interface Soldier {
  /** Pivot that carries facing and body scale; the GLB root stays at identity. */
  readonly holder: Group;
  /** The cloned GLB scene; `RigDriver` writes the death fall onto its rotation.x. */
  readonly root: Object3D;
  readonly driver: RigDriver;
  readonly slot: number;
  /** Local animation clock, seconds. */
  t: number;
  /** Carried dt for the 30 Hz tier. */
  pending: number;
}

export class SoldierView {
  readonly group = new Group();
  /**
   * Contact shadows, one InstancedMesh for the whole squad: a skinned mesh is one draw call per
   * man and enabling its shadow would double the pass. A disc under each pair of boots is the
   * cheap cue that grounds them — without it a dense rank reads as blocks hovering over a road.
   */
  private readonly shadows: InstancedMesh;
  private readonly shadowMatrix = new Matrix4();
  private readonly pool: Soldier[] = [];
  private state: SoldierState = 'idle';
  private active = 0;

  constructor(gltf: GLTF) {
    this.group.name = 'squad-rigged';

    this.shadows = shadowDisc(CONFIG.army.maxRendered, 0.42);
    this.group.add(this.shadows);

    for (let i = 0; i < CONFIG.army.maxRendered; i++) {
      const root = cloneSkinned(gltf.scene);
      // Facing lives on the holder, not on the root: the driver rotates `root.rotation.x` for
      // the death fall, and a 180° yaw on the same object would send the fall backwards.
      root.rotation.set(0, 0, 0);
      const holder = new Group();
      // Blender builds the man facing -Y; `export_yup` turns that into +Z, and the lane is -Z.
      holder.rotation.y = Math.PI + ((((i * 41) % 7) - 3) * 0.075);
      // Posture bias per man: a couple of degrees of pitch and roll. Five men who lean by the
      // exact same amount read as one model repeated, no matter how well they walk.
      holder.rotation.x = (((i * 17) % 5) - 2) * 0.022;
      holder.rotation.z = (((i * 29) % 5) - 2) * 0.018;
      // Individuals, not clones: a 0.94–1.06 height spread plus a small yaw keeps five men in a
      // 0.26 m-spaced rank from reading as one extruded block.
      holder.scale.setScalar(0.88 + (((i * 37) % 13) / 13) * 0.24);
      holder.add(root);
      holder.visible = false;
      root.name = `soldier-${i}`;
      root.traverse((o) => {
        const mesh = o as SkinnedMesh;
        if (mesh.isSkinnedMesh) {
          mesh.frustumCulled = false;
          mesh.castShadow = false;
        }
      });

      this.pool.push({
        holder,
        root,
        driver: new RigDriver(root),
        slot: i,
        t: i * STRIDE_SKEW_S,
        pending: 0,
      });
      this.group.add(holder);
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
      soldier.holder.position.x = centreM + pxToM(slot.x);
      soldier.holder.position.z = squadZM + pxToM(slot.y - FORM.apexY);
      soldier.holder.visible = true;
      this.shadowMatrix
        .makeRotationX(-Math.PI / 2)
        .setPosition(soldier.holder.position.x, 0.035, soldier.holder.position.z);
      this.shadows.setMatrixAt(i, this.shadowMatrix);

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
    for (let i = n; i < this.active; i++) this.pool[i]!.holder.visible = false;
    this.shadows.count = n;
    this.shadows.instanceMatrix.needsUpdate = true;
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
