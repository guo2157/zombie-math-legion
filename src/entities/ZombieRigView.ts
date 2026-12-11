import { Group, Matrix4 } from 'three';
import type { InstancedMesh, Object3D, SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ZOMBIE_SPECS, type ZombieKind } from './ZombieVariants';
import { RigDriver } from './RigDriver';
import { shadowDisc } from './contactShadow';
import { WALK_HZ, type PoseState } from './rigPose';

/**
 * The rigged horde.
 *
 * Drop-in for ZombieView: same spawn/spawnRow/clear/count contract, so GameView.showHorde can
 * pick whichever is live without knowing which. Structural differences:
 *
 *  - one SkinnedMesh per zombie instead of three meshes, so the five-variant showcase costs five
 *    draw calls where the placeholder cost fifteen;
 *  - every zombie carries its own `RigDriver` and its own phase offset; a shared clock would make
 *    a row of five shamble in perfect step;
 *  - the GLB faces +Z after export_yup (Blender models it toward -Y), already the direction the
 *    horde walks, so the contract's rotY = PI (written for a model facing -Z) lands on rotation 0.
 *
 * The clips are gone: `tools/blender-zombies.py` exports geometry + skeleton only, and the walk
 * cycle comes from `rigPose.poseFor('walk', t)`.
 */
export class ZombieRigView {
  readonly group = new Group();

  private readonly protos = new Map<ZombieKind, Object3D>();
  /** One instanced disc per zombie: a skinned mesh casts no cheap shadow of its own. */
  private readonly shadows: InstancedMesh;
  private readonly shadowMatrix = new Matrix4();

  private readonly rigs: {
    holder: Group;
    root: Object3D;
    driver: RigDriver;
    t: number;
    state: PoseState;
  }[] = [];

  constructor(gltfs: Readonly<Record<ZombieKind, GLTF>>) {
    this.group.name = 'horde-rigged';
    this.shadows = shadowDisc(96, 0.5);
    this.group.add(this.shadows);
    for (const spec of ZOMBIE_SPECS) {
      this.protos.set(spec.kind, gltfs[spec.kind].scene);
    }
  }

  /**
   * One zombie at world (x, z), feet on the ground, facing `rotY` under the ZombieView
   * contract (modelled facing -Z, so rotY = PI faces the squad at +Z).
   */
  /**
   * Apply a contract yaw. The GLB is modelled facing +Z after `export_yup`, while the contract
   * assumes -Z, so every yaw goes through a half-turn here. Centralising it means `HordeView`
   * can write `Math.PI` for "face the squad" and get the right answer on both renderers.
   */
  setFacing(root: Group, rotY: number): void {
    root.rotation.y = rotY - Math.PI;
  }

  spawn(kind: ZombieKind, x: number, z: number, rotY = Math.PI): Group {
    const proto = this.protos.get(kind);
    if (!proto) throw new Error(`unknown zombie kind ${kind}`);

    const root = cloneSkinned(proto);
    root.name = `zombie-${kind}`;
    // Facing on a holder, so `root.rotation.x` stays free for the driver's body pitch.
    const holder = new Group();
    holder.position.set(x, 0, z);
    // The GLB already faces +Z; the contract's rotY assumes -Z, so shift by PI.
    holder.rotation.y = rotY - Math.PI;
    holder.add(root);
    root.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        // Bind-pose bounds would cull mid-stride, same as the soldier.
        mesh.frustumCulled = false;
        mesh.castShadow = false;
      }
    });

    this.group.add(holder);
    // Start each zombie at a different point of the cycle, or the row shuffles in lockstep.
    const skew = (this.rigs.length * 0.37) % 1;
    this.rigs.push({
      holder,
      root,
      driver: new RigDriver(root),
      t: skew / WALK_HZ,
      // 'shamble', not 'walk': hunched spine, arms reaching forward, one leg dragging.
      state: 'shamble',
    });
    // The contract hands back a Group callers can position further; the holder is that group.
    return holder;
  }

  /** All five side by side on one line, same layout as the placeholder. */
  spawnRow(centreX: number, z: number, spacing = 0.95): Group[] {
    const count = ZOMBIE_SPECS.length;
    const startX = centreX - ((count - 1) * spacing) / 2;
    return ZOMBIE_SPECS.map((spec, i) => this.spawn(spec.kind, startX + i * spacing, z));
  }

  clear(): void {
    this.rigs.length = 0;
    this.group.clear();
  }

  /** Drop one zombie: detach it so kills do not leak a driver. */
  release(root: Group): void {
    const i = this.rigs.findIndex((rig) => rig.holder === root);
    if (i === -1) return;
    const [rig] = this.rigs.splice(i, 1);
    this.group.remove(rig!.holder);
  }

  get count(): number {
    return this.group.children.length;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /** Advance every driver. `dt = 0` freezes the horde with the question sheet, like the squad. */
  update(dt: number): void {
    const max = this.shadows.instanceMatrix.count;
    this.rigs.forEach((rig, i) => {
      rig.t += dt;
      rig.driver.apply(rig.state, rig.t, dt);
      if (i < max) {
        this.shadowMatrix
          .makeRotationX(-Math.PI / 2)
          .setPosition(rig.holder.position.x, 0.035, rig.holder.position.z);
        this.shadows.setMatrixAt(i, this.shadowMatrix);
      }
    });
    this.shadows.count = Math.min(this.rigs.length, max);
    this.shadows.instanceMatrix.needsUpdate = true;
  }

  /**
   * Read-only probe for tests and the debug facade: how many zombies, and the first one's
   * left-thigh quaternion. The quaternion moving between calls is the cheap proof the drivers
   * run (a screen diff needs a GPU we do not have here).
   */
  debugSample(): { count: number; thigh: number[] } {
    const first = this.rigs[0];
    return {
      count: this.rigs.length,
      thigh: first?.driver.thighQuaternion() ?? [],
    };
  }

  dispose(): void {
    this.clear();
  }
}
