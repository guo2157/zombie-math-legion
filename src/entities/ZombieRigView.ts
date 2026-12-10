import { AnimationMixer, Group, LoopRepeat } from 'three';
import type { AnimationClip, Bone, Object3D, SkinnedMesh } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ZOMBIE_SPECS, type ZombieKind } from './ZombieVariants';

/**
 * The rigged horde.
 *
 * Drop-in for ZombieView: same spawn/spawnRow/clear/count contract, so GameView.showHorde can
 * pick whichever is live without knowing which. The structural differences:
 *
 *  - one SkinnedMesh per zombie instead of three meshes, so the five-variant showcase costs
 *    five draw calls where the placeholder cost fifteen;
 *  - every zombie carries its own AnimationMixer - a shared mixer would replay one bone buffer
 *    for the whole row (the same reason SoldierView clones per man);
 *  - the GLB faces +Z after export_yup (Blender models it toward -Y), which is already the
 *    direction the horde walks, so the contract's rotY = PI (written for a model facing -Z)
 *    is offset by PI here: rotY = PI lands on rotation 0, facing the squad.
 *
 * The showcase plays the walk cycle: the horde is always advancing, and a moving thigh is also
 * the cheap proof the mixers run on a machine with no GPU.
 */
export class ZombieRigView {
  readonly group = new Group();

  private readonly protos = new Map<
    ZombieKind,
    { scene: Object3D; clips: Map<string, AnimationClip> }
  >();
  private readonly rigs: { root: Object3D; mixer: AnimationMixer; thigh: Bone | null }[] = [];

  constructor(gltfs: Readonly<Record<ZombieKind, GLTF>>) {
    this.group.name = 'horde-rigged';
    for (const spec of ZOMBIE_SPECS) {
      const gltf = gltfs[spec.kind];
      const clips = new Map<string, AnimationClip>();
      for (const clip of gltf.animations) clips.set(clip.name, clip);
      this.protos.set(spec.kind, { scene: gltf.scene, clips });
    }
  }

  /**
   * One zombie at world (x, z), feet on the ground, facing `rotY` under the ZombieView
   * contract (modelled facing -Z, so rotY = PI faces the squad at +Z).
   */
  spawn(kind: ZombieKind, x: number, z: number, rotY = Math.PI): Group {
    const proto = this.protos.get(kind);
    if (!proto) throw new Error(`unknown zombie kind ${kind}`);

    const root = cloneSkinned(proto.scene);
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

    const mixer = new AnimationMixer(root);
    const walk = proto.clips.get('walk');
    if (walk) {
      const action = mixer.clipAction(walk);
      action.setLoop(LoopRepeat, Infinity);
      action.play();
    }

    // GLTFLoader strips the dot (`thigh.L` arrives as `thighL`); match on the stem.
    let thigh: Bone | null = null;
    root.traverse((o) => {
      const b = o as Bone;
      if (!thigh && b.isBone && /^thigh/i.test(b.name)) thigh = b;
    });

    this.group.add(root);
    this.rigs.push({ root, mixer, thigh });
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
    for (const rig of this.rigs) {
      rig.mixer.stopAllAction();
      rig.mixer.uncacheRoot(rig.root);
    }
    this.rigs.length = 0;
    this.group.clear();
  }

  get count(): number {
    return this.group.children.length;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  /** Step every live mixer. `dt = 0` freezes the horde with the question sheet, like the squad. */
  update(dt: number): void {
    for (const rig of this.rigs) rig.mixer.update(dt);
  }

  /**
   * Read-only probe for tests and the debug facade: how many zombies, and the first one's
   * left-thigh quaternion. The quaternion moving between calls is the cheap proof that the
   * mixers actually run (a screen diff needs a GPU we do not have here).
   */
  debugSample(): { count: number; thigh: number[] } {
    const first = this.rigs[0];
    const q = first?.thigh?.quaternion;
    return {
      count: this.rigs.length,
      thigh: q ? [q.x, q.y, q.z, q.w] : [],
    };
  }

  dispose(): void {
    this.clear();
  }
}
