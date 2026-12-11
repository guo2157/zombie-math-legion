import { Euler, Quaternion } from 'three';
import type { Bone, Object3D } from 'three';
import { poseFor, type Pose, type PoseState } from './rigPose';

/**
 * Applies `rigPose` to a cloned GLB skeleton. Replaces `AnimationMixer` entirely: the GLBs now
 * ship geometry + bones only (`export_animations=False` in `tools/blender-*.py`), so there are
 * no clips to play and every joint angle comes from `poseFor`.
 *
 * Two details that matter:
 *
 *  - bone lookup is by **stem** (`thigh.L` arrives as `thighL`, because GLTFLoader sanitises
 *    node names), and a missing bone must never throw — a variant without forearms should still
 *    walk with its hips;
 *  - targets are slerped, not assigned: a state change (walk → shoot) would otherwise snap the
 *    whole body in one frame once the mixer's cross-fade no longer exists.
 */

const DAMP = 14; // 1/s; ~70 ms to settle, close to the old 0.15 s cross-fade

const LIMB_KEYS = [
  ['thighL', 'thigh'],
  ['thighR', 'thigh'],
  ['shinL', 'shin'],
  ['shinR', 'shin'],
  ['upperarmL', 'upperarm'],
  ['upperarmR', 'upperarm'],
  ['lowerarmL', 'lowerarm'],
  ['lowerarmR', 'lowerarm'],
  ['spine', 'spine'],
  ['chest', 'chest'],
  ['head', 'head'],
  ['hips', 'hips'],
] as const;

type LimbName = (typeof LIMB_KEYS)[number][0];

export class RigDriver {
  private readonly bones = new Map<LimbName, Bone>();
  /**
   * Bind-pose rotations. A Blender bone's local Y runs head→tail, so a thigh that points down
   * arrives with a ~180° bind quaternion. Writing `quaternion = rot(angle)` would therefore
   * *replace* that 180° and swing the leg into the torso; every pose is composed on top of the
   * bind rotation instead.
   */
  private readonly bind = new Map<LimbName, Quaternion>();
  private readonly target = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'XYZ');
  readonly root: Object3D;

  constructor(root: Object3D) {
    this.root = root;
    root.traverse((o) => {
      const bone = o as Bone;
      if (!bone.isBone) return;
      for (const [want, stem] of LIMB_KEYS) {
        if (this.bones.has(want)) continue;
        // `thighL` / `thigh.L` / `thigh_l` all match the `thigh` stem plus a side suffix.
        if (bone.name.toLowerCase().startsWith(stem) && this.bones.size < LIMB_KEYS.length) {
          this.bones.set(want, bone);
          this.bind.set(want, bone.quaternion.clone());
        }
      }
    });
  }

  /** Which joints this rig actually has — the probe below reports it. */
  get joints(): number {
    return this.bones.size;
  }

  /** Apply `state` at local time `t`. `dt` drives the slerp; `dt = 0` freezes the pose. */
  apply(state: PoseState, t: number, dt: number): void {
    const pose = poseFor(state, t);
    const k = dt > 0 ? 1 - Math.exp(-DAMP * dt) : 0;
    this.drive('thighL', pose.thighL, k);
    this.drive('thighR', pose.thighR, k);
    this.drive('shinL', pose.shinL, k);
    this.drive('shinR', pose.shinR, k);
    this.drive('upperarmL', pose.armL, k);
    this.drive('upperarmR', pose.armR, k);
    this.drive('lowerarmL', pose.foreL, k);
    this.drive('lowerarmR', pose.foreR, k);
    // Yaw carries the twist that separates a gait from a scissor: pelvis leads, chest opposes.
    this.drive('spine', pose.spine, k, pose.chestYaw);
    this.drive('head', pose.head, k, pose.headYaw);
    this.drive('hips', pose.hip, k, pose.hipYaw);

    // Whole-body pitch (death) and the vertical bob are applied on the mesh root, not on a bone:
    // the skeleton has no root motion channel any more, so the fall has to live here.
    this.root.rotation.x = dampNumber(this.root.rotation.x, pose.fall, k);
    this.root.position.y = dampNumber(this.root.position.y, pose.bobY, k);
  }

  /** First left-thigh quaternion, for the e2e "bones actually move" probe. */
  thighQuaternion(): number[] {
    const q = this.bones.get('thighL')?.quaternion;
    return q ? [q.x, q.y, q.z, q.w] : [];
  }

  private drive(name: LimbName, angle: number, k: number, yaw = 0): void {
    const bone = this.bones.get(name);
    if (!bone) return;
    // LIMB_AXIS, not X: a Blender bone's local Y runs down the limb, and after `export_yup` the
    // swing axis that moves a leg forward/back is local Z. Rotating about X scissored the legs
    // sideways — invisible from behind, which is why the squad looked like it was sliding.
    const limb = name.startsWith('thigh') || name.startsWith('shin') ||
      name.startsWith('upperarm') || name.startsWith('lowerarm');
    if (limb) this.euler.set(0, yaw, angle);
    else this.euler.set(angle, yaw, 0);
    this.target.setFromEuler(this.euler);
    const rest = this.bind.get(name);
    // delta = bind * rot, i.e. the swing is applied in the bone's own space.
    if (rest) this.target.premultiply(rest);
    if (k <= 0) return;
    bone.quaternion.slerp(this.target, k);
  }
}

function dampNumber(current: number, target: number, k: number): number {
  return k <= 0 ? current : current + (target - current) * k;
}

/** Convenience: the pose a state produces at one instant (used by tests and docs). */
export const samplePose = (state: PoseState, t: number): Pose => poseFor(state, t);
