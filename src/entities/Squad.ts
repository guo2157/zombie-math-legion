import type { BufferGeometry } from 'three';
import {
  BackSide,
  BoxGeometry,
  CapsuleGeometry,
  Color,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG, PX_TO_M } from '../app/GameConfig';
import { FORM, squadCenter, squadSlots, type Slot } from '../game/rules/formation';

/**
 * The squad in the world.
 *
 * PLACEHOLDER GEOMETRY. The next step swaps this for the rigged soldier GLB; the plan forbids
 * shipping capsules as the final characters. What is real here: three instanced draw calls, the
 * formation slots from the shared rules module, and the legacy count/spacing semantics
 * (64 rendered, ranks behind the apex, centre clamped by `squadCenter`).
 *
 * Sizing follows docs/CAMERA_AND_SCALE_SPEC.md: feet at y = 0, helmet top at 2.5 m, and no
 * dimension over 0.30 m wide. The 64-man wedge packs at 0.219 m, so a wider man turns the back
 * ranks into one solid blue slab. A separate, lighter helmet block is what keeps the ranks
 * readable until the rigged GLB lands.
 */

/** Soldier silhouette in ONE draw call per army: legs, torso, shoulders, neck, head, rifle. */
function soldierGeometry(): BufferGeometry {
  // mergeGeometries requires a uniform index state: capsules and boxes are indexed, the
  // icosahedron is not, so de-index everything first or the merge silently returns null.
  const parts: BufferGeometry[] = [];

  // legs: 0 to 1.00 m, stance 0.26 m wide
  for (const side of [-1, 1]) {
    const leg = new BoxGeometry(0.105, 1.0, 0.13).toNonIndexed();
    leg.translate(side * 0.075, 0.5, 0);
    parts.push(leg);
  }

  // torso: capsule from the hips to the shoulders, 0.965 to 1.835 m
  const torso = new CapsuleGeometry(0.135, 0.6, 4, 10).toNonIndexed();
  torso.translate(0, 1.4, 0);
  parts.push(torso);

  // shoulders: the widest element at exactly 0.30 m, 1.72 to 1.88 m
  const shoulders = new BoxGeometry(0.3, 0.16, 0.22).toNonIndexed();
  shoulders.translate(0, 1.8, 0);
  parts.push(shoulders);

  // neck: 1.91 to 2.01 m
  const neck = new BoxGeometry(0.1, 0.1, 0.1).toNonIndexed();
  neck.translate(0, 1.96, 0);
  parts.push(neck);

  // head: 2.035 to 2.345 m; the helmet block on top brings the silhouette to 2.5 m
  const head = new IcosahedronGeometry(0.155, 1).toNonIndexed();
  head.translate(0, 2.19, 0);
  parts.push(head);

  // rifle held down the lane (-z): the silhouette says this one shoots
  const rifle = new BoxGeometry(0.06, 0.06, 0.5).toNonIndexed();
  rifle.translate(0.17, 1.55, -0.22);
  parts.push(rifle);

  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged ?? new CapsuleGeometry(0.15, 2.2, 4, 10);
}

export class SquadView {
  readonly group = new Group();
  private readonly bodies: InstancedMesh;
  private readonly helmets: InstancedMesh;
  private readonly outline: InstancedMesh;
  private readonly dummy = new Object3D();
  private slotList: Slot[] = [];
  private renderedArmy = -1;

  constructor() {
    this.bodies = new InstancedMesh(
      soldierGeometry(),
      new MeshStandardMaterial({
        color: new Color(0x63b6ff),
        emissive: 0x16324a,
        emissiveIntensity: 0.45,
        roughness: 0.62,
        metalness: 0.05,
      }),
      CONFIG.army.maxRendered,
    );
    this.bodies.castShadow = true;
    this.bodies.receiveShadow = false;
    this.bodies.frustumCulled = false;
    this.bodies.count = 0;
    this.bodies.name = 'squad-bodies';

    this.helmets = new InstancedMesh(
      new BoxGeometry(0.3, 0.18, 0.3),
      new MeshStandardMaterial({
        color: new Color(0xa8dcff),
        roughness: 0.6,
        emissive: 0x24405c,
        emissiveIntensity: 0.6,
      }),
      CONFIG.army.maxRendered,
    );
    this.helmets.castShadow = true;
    this.helmets.frustumCulled = false;
    this.helmets.count = 0;
    this.helmets.name = 'squad-helmets';

    this.outline = new InstancedMesh(
      soldierGeometry(),
      new MeshBasicMaterial({ color: 0x0a0916, side: BackSide }),
      CONFIG.army.maxRendered,
    );
    this.outline.castShadow = false;
    this.outline.frustumCulled = false;
    this.outline.count = 0;
    this.outline.name = 'squad-outline';

    this.group.add(this.bodies, this.helmets, this.outline);
  }

  /** Instance count, for stats and tests. */
  get count(): number {
    return this.bodies.count;
  }

  /**
   * The formation the men stand on. The rigged view reads this array instead of recomputing it,
   * so the placeholder and the GLB cannot drift into two different shapes.
   */
  get slots(): readonly Slot[] {
    return this.slotList;
  }

  /** Recompute slots only when the head-count actually changes. */
  private ensureSlots(army: number): void {
    const n = Math.min(army, CONFIG.army.maxRendered);
    if (n === this.renderedArmy) return;
    this.renderedArmy = n;
    this.slotList = n > 0 ? squadSlots(n) : [];
    this.bodies.count = this.slotList.length;
    this.helmets.count = this.slotList.length;
    this.outline.count = this.slotList.length;
  }

  /**
   * `elapsed` drives the idle bob the shipped build used (`sin(t*9 + i*.7) * .9` px).
   * The wedge centre is `squadCenter`, so what you see is where the guns will be in Phase 4.
   */
  update(army: number, squadXM: number, squadZM: number, elapsed: number): void {
    this.ensureSlots(army);
    if (this.slotList.length === 0) return;
    const centre = this.centreM(squadXM);
    for (let i = 0; i < this.slotList.length; i++) {
      const slot = this.slotList[i]!;
      // forward is -z, so ranks behind the apex sit at larger z
      const z = squadZM + (slot.y - FORM.apexY) * PX_TO_M;
      const x = centre + slot.x * PX_TO_M;
      const bob = Math.sin(elapsed * 9 + i * 0.7) * 0.02;

      this.dummy.position.set(x, bob, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.bodies.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, 2.42 + bob, z);
      this.dummy.updateMatrix();
      this.helmets.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, bob, z);
      this.dummy.scale.setScalar(1.04);
      this.dummy.updateMatrix();
      this.outline.setMatrixAt(i, this.dummy.matrix);
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.helmets.instanceMatrix.needsUpdate = true;
    this.outline.instanceMatrix.needsUpdate = true;
  }

  /** Legacy rule: the centre of what you see is the centre of the guns. */
  centreM(squadXM: number): number {
    if (this.slotList.length === 0) return squadXM;
    const centrePx = squadCenter(this.slotList, 180 + squadXM / PX_TO_M);
    return (centrePx - 180) * PX_TO_M;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  dispose(): void {
    for (const mesh of [this.bodies, this.helmets, this.outline]) {
      mesh.geometry.dispose();
      const m = mesh.material;
      if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
      else m.dispose();
    }
  }
}
