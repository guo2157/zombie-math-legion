import { AnimationMixer, Group, LoopOnce, LoopRepeat } from 'three';
import type { AnimationAction, AnimationClip, SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CONFIG } from '../app/GameConfig';
import { pxToM } from '../world/Units';
import { FORM, type Slot } from '../game/rules/formation';

/**
 * The rigged squad.
 *
 * The GLB is one 200-triangle skinned mesh, 13 bones, six clips. Every man is a
 * `SkeletonUtils.clone` of it: `Object3D.clone` keeps a reference to the first man's skeleton,
 * so all 64 would replay one bone buffer and move as a single body.
 *
 * Three choices are deliberate:
 *
 *  - one `AnimationMixer` per man, but only the nearest `FULL_RATE_SLOTS` tick at 60 Hz; the rest
 *    use a 30 Hz accumulator. In an orthographic close-in camera the front rank is what the
 *    player actually watches, so the rate tier is by slot, not by distance.
 *  - `frustumCulled = false`, because a skinned mesh's bounding sphere is its bind pose and the
 *    death clip leaves the body well outside it - men would blink out mid-animation.
 *  - `castShadow` stays false for now: each skinned mesh is its own draw call and the shadow pass
 *    would repeat all of them. Contact shadows come back with the Phase 7 budget pass.
 */

export type SoldierState = 'idle' | 'walk' | 'run' | 'shoot' | 'hurt' | 'death';

/** Clip names as exported from Blender (`tools/blender-soldier.py`). */
const STATES: readonly SoldierState[] = ['idle', 'walk', 'run', 'shoot', 'hurt', 'death'];

/** Cross-fade duration between locomotion states. */
const FADE_S = 0.15;
/** Slots nearest the player's eye that animate at the full frame rate. */
const FULL_RATE_SLOTS = 24;
const FAR_INTERVAL_S = 1 / 30;
/** Deterministic per-man phase offset: 64 men in lockstep read as one rigid block. */
const STRIDE_SKEW_S = 0.137;

interface Soldier {
  readonly root: import('three').Object3D;
  readonly bone: import('three').Bone | null;
  readonly mixer: AnimationMixer;
  readonly actions: Map<SoldierState, AnimationAction>;
  readonly slot: number;
  state: SoldierState;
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
    const clips = new Map<string, AnimationClip>();
    for (const clip of gltf.animations) clips.set(clip.name, clip);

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

      const mixer = new AnimationMixer(root);
      const actions = new Map<SoldierState, AnimationAction>();
      for (const name of STATES) {
        const clip = clips.get(name);
        if (!clip) continue;
        const action = mixer.clipAction(clip);
        action.setEffectiveWeight(0);
        actions.set(name, action);
      }
      // Rest in idle so the first visible frame is a standing man, not the bind pose.
      const idle = actions.get('idle');
      if (idle) {
        idle.reset().play();
        idle.setEffectiveWeight(1);
      }

      let bone: import('three').Bone | null = null;
      root.traverse((o) => {
        const b = o as import('three').Bone;
        // GLTFLoader runs node names through `sanitizeNodeName`, which strips the dot: the
        // Blender bone `thigh.L` arrives as `thighL`. Match on the stem, not the exact name.
        if (!bone && b.isBone && /^thigh/i.test(b.name)) bone = b;
      });

      this.pool.push({ root, bone, mixer, actions, slot: i, state: 'idle', pending: 0 });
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

  /** The squad shares one clip; per-man variation is phase skew, not different animations. */
  setState(next: SoldierState): void {
    if (this.state === next) return;
    this.state = next;
    for (let i = 0; i < this.active; i++) this.transition(this.pool[i]!, next);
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
      // forward is -z, so ranks behind the apex sit at larger z
      soldier.root.position.set(
        centreM + pxToM(slot.x),
        0,
        squadZM + pxToM(slot.y - FORM.apexY),
      );
      if (i >= this.active) {
        soldier.root.visible = true;
        this.transition(soldier, this.state);
      }
      if (i < FULL_RATE_SLOTS) {
        soldier.mixer.update(dt);
      } else {
        soldier.pending += dt;
        if (soldier.pending >= FAR_INTERVAL_S) {
          soldier.mixer.update(soldier.pending);
          soldier.pending = 0;
        }
      }
    }
    for (let i = n; i < this.active; i++) this.pool[i]!.root.visible = false;
    this.active = n;
  }

  /**
   * Read-only probe for tests and the debug facade: how many men, which clip, and the first
   * man's left thigh quaternion. Bone values changing between two calls is the only cheap proof
   * that the mixers are actually running (a screen diff needs a GPU we do not have here).
   */
  debugSample(): { ready: boolean; count: number; state: SoldierState; thigh: number[] } {
    const first = this.pool[0];
    const q = first?.bone?.quaternion;
    return {
      ready: this.ready,
      count: this.active,
      state: this.state,
      thigh: q ? [q.x, q.y, q.z, q.w] : [],
    };
  }

  private transition(soldier: Soldier, next: SoldierState): void {
    if (soldier.state === next) return;
    const from = soldier.actions.get(soldier.state);
    const to = soldier.actions.get(next);
    soldier.state = next;
    if (!to) return;

    const duration = to.getClip().duration || 1;
    to.reset();
    to.setEffectiveTimeScale(1);
    to.setEffectiveWeight(1);
    to.time = (soldier.slot * STRIDE_SKEW_S) % duration;

    if (next === 'death') {
      // Death holds its last frame; cross-fading into it would blend the pose away again.
      to.setLoop(LoopOnce, 1);
      to.clampWhenFinished = true;
      to.play();
      to.fadeIn(FADE_S);
      from?.fadeOut(FADE_S);
      return;
    }

    to.setLoop(LoopRepeat, Infinity);
    to.clampWhenFinished = false;
    to.play();
    if (from) from.crossFadeTo(to, FADE_S, false);
    else to.fadeIn(FADE_S);
  }

  dispose(): void {
    for (const soldier of this.pool) {
      soldier.mixer.stopAllAction();
      soldier.mixer.uncacheRoot(soldier.root);
    }
    this.pool.length = 0;
    this.active = 0;
    this.group.clear();
  }
}
