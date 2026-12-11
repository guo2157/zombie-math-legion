import { Group } from 'three';
import type { Object3D, SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ZOMBIE_SPECS, type ZombieKind } from './ZombieVariants';
import { RigDriver } from './RigDriver';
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
  private readonly rigs: { root: Object3D; driver: RigDriver; t: number; state: PoseState }[] = [];

  constructor(gltfs: Readonly<Record<ZombieKind, GLTF>>) {
    this.group.name = 'horde-rigged';
    for (const spec of ZOMBIE_SPECS) {
      this.protos.set(spec.kind, gltfs[spec.kind].scene);
    }
  }

  /**
   * One zombie at world (x, z), feet on the ground, facing `rotY` under the ZombieView
   * contract (modelled facing -Z, so rotY = PI faces the squad at +Z).
   */
  spawn(kind: ZombieKind, x: number, z: number, rotY = Math.PI): Group {
    const proto = this.protos.get(kind);
    if (!proto) throw new Error(`unknown zombie kind ${kind}`);

    const root = cloneSkinned(proto);
    root.name = `zombie-${kind}`;
    root.position.set(x, 0, z);
    // The GLB already faces +Z; the contract's rotY assumes -Z, so shift by PI.
    root.rotation.y = rotY - Math.PI;
    root.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        // Bind-pose bounds would cull mid-stride, same as the soldier.
        mesh.frustumCulled = false;
        mesh.castShadow = false;
      }
    });

    this.group.add(root);
    // Start each zombie at a different point of the cycle, or the row marches in lockstep.
    const skew = (this.rigs.length * 0.37) % 1;
    this.rigs.push({
      root,
      driver: new RigDriver(root),
      t: skew / WALK_HZ,
      state: 'walk',
    });
    // The prototype is a Group, so the clone is one too; the cast only satisfies the contract.
    return root as Group;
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
    const i = this.rigs.findIndex((rig) => rig.root === root);
    if (i === -1) return;
    this.rigs.splice(i, 1);
    this.group.remove(root);
  }

  get count(): number {
    return this.group.children.length;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /** Advance every driver. `dt = 0` freezes the horde with the question sheet, like the squad. */
  update(dt: number): void {
    for (const rig of this.rigs) {
      rig.t += dt;
      rig.driver.apply(rig.state, rig.t, dt);
    }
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
