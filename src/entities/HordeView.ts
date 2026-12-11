import {
  CircleGeometry,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  Object3D,
} from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { CombatSim } from '../game/combat/CombatSim';
import { laneX, screenYToWorldZ } from '../world/Units';
import { ZombieView } from './ZombieView';
import { ZombieRigView } from './ZombieRigView';
import type { ZombieKind } from './ZombieVariants';

/**
 * The simulated horde, drawn.
 *
 * `CombatSim` owns identity, position and health in legacy pixel space; this class only mirrors
 * it. Every step it reconciles the live scene against `sim.zombies` by id — spawn what appeared,
 * move what is alive, release what died — so a kill disappears on the frame the sim retires it
 * and nothing leaks.
 *
 * Two renderers implement the same four calls: the placeholder `ZombieView` (always available)
 * and the rigged `ZombieRigView` (swapped in once the five GLBs are in). That keeps the
 * "models fail → still playable" contract: the horde simply stays procedural.
 */

/** Upper bound on bodies drawn with a contact shadow (matches the sim's MAX_ZOMBIES headroom). */
const SHADOW_CAP = 96;

interface HordeRenderer {
  readonly group: Group;
  spawn(kind: ZombieKind, x: number, z: number, rotY?: number): Group;
  /** Contract yaw → object yaw. Differs per renderer: the GLB faces +Z, the placeholder −Z. */
  setFacing(root: Group, rotY: number): void;
  release(root: Group): void;
  update(dt: number): void;
  clear(): void;
}

export class HordeView {
  readonly group = new Group();

  private renderer: HordeRenderer = new ZombieView();
  private readonly live = new Map<number, Group>();
  private rigged = false;

  /**
   * Contact shadows. The rigged meshes have `castShadow = false` (each skinned man is its own
   * draw call, so the shadow pass would repeat all of them), and without any grounding cue a
   * column of overlapping zombies reads as floating blocks. One instanced dark disc per body
   * fixes that for a single draw call.
   */
  private readonly shadows = new InstancedMesh(
    new CircleGeometry(0.34, 12).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ color: 0x0a0916, transparent: true, opacity: 0.34, depthWrite: false }),
    SHADOW_CAP,
  );
  private readonly shadowDummy = new Object3D();

  constructor() {
    this.group.name = 'horde-sim';
    this.shadows.name = 'horde-shadows';
    this.shadows.frustumCulled = false;
    this.shadows.count = 0;
    this.group.add(this.renderer.group, this.shadows);
  }

  /** True once the rigged GLBs are what the player sees. */
  get usingRig(): boolean {
    return this.rigged;
  }

  /** Instances currently on the road (mirrors the live zombies of the sim). */
  get count(): number {
    return this.live.size;
  }

  /** Swap the procedural bodies for the rigged ones; identities are re-created on the next sync. */
  useRig(gltfs: Readonly<Record<ZombieKind, GLTF>>): void {
    if (this.rigged) return;
    for (const root of this.live.values()) this.renderer.release(root);
    this.live.clear();

    const rig = new ZombieRigView(gltfs);
    const previous = this.renderer;
    this.renderer = rig;
    this.rigged = true;

    this.group.add(rig.group);
    this.group.remove(previous.group);
    previous.clear();
  }

  /**
   * Mirror `sim.zombies` into the scene. `dt` is 0 while a question sheet is open or the game
   * is paused, which freezes the walk cycles exactly like the squad's.
   */
  sync(sim: CombatSim, squadZ: number, dt: number): void {
    const seen = new Set<number>();

    for (const z of sim.zombies) {
      if (z.dead) continue;
      seen.add(z.id);
      const x = laneX(z.x);
      const wz = screenYToWorldZ(z.y, squadZ);
      let root = this.live.get(z.id);
      if (!root) {
        // `rotY = PI` in the ZombieView contract means "face the squad at +Z", and `spawn` has
        // already resolved that into the holder's own yaw.
        root = this.renderer.spawn(z.type, x, wz, Math.PI);
        this.live.set(z.id, root);
      } else {
        root.position.x = x;
        root.position.z = wz;
        // `Math.PI` in the contract means "face the squad at +Z". Writing it straight onto the
        // object was the bug: the rigged GLB already carries a half-turn inside its holder, so
        // the horde walked backwards. `setFacing` owns that conversion per renderer.
        this.renderer.setFacing(root, Math.PI + Math.sin(z.sway) * 0.12);
      }
    }

    for (const [id, root] of [...this.live]) {
      if (seen.has(id)) continue;
      this.renderer.release(root);
      this.live.delete(id);
    }

    this.renderer.update(dt);
    this.syncShadows();
  }

  /**
   * Yaw of the first live zombie, radians. 0 means "facing +Z", i.e. facing the squad: the
   * `spawn` contract resolved `rotY = PI` into a holder yaw of 0. Exposed so a test can prove
   * the horde walks *towards* the player instead of away — a sign flip here is invisible in a
   * state assertion and very visible on screen.
   */
  firstYaw(): number | null {
    for (const root of this.live.values()) return root.rotation.y;
    return null;
  }

  /** One dark disc under every live zombie, in the same order as `live`. */
  private syncShadows(): void {
    let i = 0;
    for (const root of this.live.values()) {
      if (i >= SHADOW_CAP) break;
      this.shadowDummy.position.set(root.position.x, 0.015, root.position.z);
      this.shadowDummy.scale.setScalar(1);
      this.shadowDummy.updateMatrix();
      this.shadows.setMatrixAt(i, this.shadowDummy.matrix);
      i++;
    }
    this.shadows.count = i;
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  /** Used on level change / restart: the sim's own reset is the source of truth. */
  clear(): void {
    for (const root of this.live.values()) this.renderer.release(root);
    this.live.clear();
  }

  dispose(): void {
    this.clear();
    this.renderer.clear();
    this.shadows.geometry.dispose();
    (this.shadows.material as MeshBasicMaterial).dispose();
    this.shadows.dispose();
    this.group.clear();
  }
}
