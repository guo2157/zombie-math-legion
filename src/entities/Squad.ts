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
 * ⚠️ PLACEHOLDER GEOMETRY. Phase 3 swaps this for the rigged soldier GLB; the plan forbids
 * shipping capsules as the final characters. What is real here: two instanced draw calls, the
 * formation slots from the shared rules module, and the legacy count/spacing semantics
 * (84 rendered, ranks behind the apex, centre clamped by `squadCenter`).
 *
 * A 1.6 m capsule is a pill at 40 px, so each soldier also gets a helmet block — enough to
 * read "these are men, not markers" until the real models land.
 */
/** torso + shoulders + head, merged: a human silhouette in ONE draw call per army. */
function soldierGeometry(): BufferGeometry {
  // mergeGeometries requires a uniform index state: capsules/boxes are indexed, the
  // icosahedron is not — de-index everything first or the merge silently returns null.
  const torso = new CapsuleGeometry(0.15, 1.36, 4, 10).toNonIndexed();
  torso.translate(0, 0.7, 0);
  const shoulders = new BoxGeometry(0.34, 0.2, 0.26).toNonIndexed();
  shoulders.translate(0, 1.46, 0);
  const neck = new BoxGeometry(0.12, 0.12, 0.12).toNonIndexed();
  neck.translate(0, 1.6, 0);
  const head = new IcosahedronGeometry(0.155, 1).toNonIndexed();
  head.translate(0, 1.78, 0);
  const merged = mergeGeometries([torso, shoulders, neck, head], false);
  torso.dispose();
  shoulders.dispose();
  neck.dispose();
  head.dispose();
  return merged ?? new CapsuleGeometry(0.18, 1.6, 4, 10);
}

export class SquadView {
  readonly group = new Group();
  private readonly bodies: InstancedMesh;
  private readonly helmets: InstancedMesh;
  private readonly outline: InstancedMesh;
  private readonly dummy = new Object3D();
  private slots: Slot[] = [];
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

  /** Recompute slots only when the head-count actually changes. */
  private ensureSlots(army: number): void {
    const n = Math.min(army, CONFIG.army.maxRendered);
    if (n === this.renderedArmy) return;
    this.renderedArmy = n;
    this.slots = n > 0 ? squadSlots(n) : [];
    this.bodies.count = this.slots.length;
    this.helmets.count = this.slots.length;
    this.outline.count = this.slots.length;
  }

  /**
   * `elapsed` drives the idle bob the shipped build used (`sin(t*9 + i*.7) * .9` px).
   * The wedge centre is `squadCenter`, so what you see is where the guns will be in Phase 4.
   */
  update(army: number, squadXM: number, squadZM: number, elapsed: number): void {
    this.ensureSlots(army);
    if (this.slots.length === 0) return;

    const centre = this.centreM(squadXM);

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i]!;
      // forward is −z, so ranks behind the apex sit at larger z
      const z = squadZM + (slot.y - FORM.apexY) * PX_TO_M;
      const x = centre + slot.x * PX_TO_M;
      const bob = Math.sin(elapsed * 9 + i * 0.7) * 0.02;

      this.dummy.position.set(x, bob, z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.bodies.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, 1.82 + bob, z);
      this.dummy.updateMatrix();
      this.helmets.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(x, bob, z);
      this.dummy.scale.setScalar(1.07);
      this.dummy.updateMatrix();
      this.outline.setMatrixAt(i, this.dummy.matrix);
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.helmets.instanceMatrix.needsUpdate = true;
    this.outline.instanceMatrix.needsUpdate = true;
  }

  /** Legacy rule: the centre of what you see is the centre of the guns. */
  centreM(squadXM: number): number {
    if (this.slots.length === 0) return squadXM;
    const centrePx = squadCenter(this.slots, 180 + squadXM / PX_TO_M);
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
