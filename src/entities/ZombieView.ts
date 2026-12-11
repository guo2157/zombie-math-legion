import { BackSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type BufferGeometry } from 'three';
import { buildZombie, CLOTH, METAL, SKIN, ZOMBIE_SPECS, type ZombieKind } from './ZombieVariants';

/**
 * The horde, rendered.
 *
 * Geometries are built once per variant and cached; materials are shared across every instance.
 * A zombie is three meshes (skin, gear, outline), so a five-variant showcase costs 15 draw calls
 * and the same three materials. That is deliberate: the outline is what makes a 0.30 m wide
 * body readable when the wedge packs at 0.219 m, and a per-instance material would multiply it.
 *
 * This is still stand-in geometry. It exists so the silhouette contract can be *seen* in a
 * browser now, instead of being asserted in a document until the rigged GLB arrives.
 */
export class ZombieView {
  readonly group = new Group();

  private readonly cache = new Map<ZombieKind, { body: BufferGeometry; gear: BufferGeometry }>();
  private readonly skin = new MeshStandardMaterial({
    color: SKIN,
    roughness: 0.82,
    metalness: 0,
    emissive: 0x1d2f18,
    emissiveIntensity: 0.35,
  });
  private readonly cloth = new MeshStandardMaterial({
    color: CLOTH,
    roughness: 0.9,
    metalness: 0,
  });
  private readonly metal = new MeshStandardMaterial({
    color: METAL,
    roughness: 0.42,
    metalness: 0.55,
  });
  private readonly outlineMat = new MeshBasicMaterial({ color: 0x0a0916, side: BackSide });

  constructor() {
    this.group.name = 'horde';
  }

  private geometryFor(kind: ZombieKind): { body: BufferGeometry; gear: BufferGeometry } {
    const hit = this.cache.get(kind);
    if (hit) return hit;
    const built = buildZombie(kind);
    this.cache.set(kind, built);
    return built;
  }

  /**
   * One zombie at world (x, z), feet on the ground, facing `rotY`.
   * The variants are modelled facing -z (toward the horde's own forward), so a zombie walking
   * at the squad wants rotY = PI.
   */
  /**
   * Apply a contract yaw. The geometry in this file is modelled facing -Z, so the contract yaw
   * is the object's own yaw. `ZombieRigView` overrides this because its GLB faces +Z.
   */
  setFacing(root: Group, rotY: number): void {
    root.rotation.y = rotY;
  }

  spawn(kind: ZombieKind, x: number, z: number, rotY = Math.PI): Group {
    const geo = this.geometryFor(kind);
    const spec = ZOMBIE_SPECS.find((s) => s.kind === kind)!;
    const gearMat = spec.gear === 'metal' ? this.metal : this.cloth;

    const root = new Group();
    root.name = `zombie-${kind}`;
    root.position.set(x, 0, z);
    root.rotation.y = rotY;

    const body = new Mesh(geo.body, this.skin);
    body.castShadow = true;
    body.receiveShadow = false;
    body.name = `zombie-${kind}-body`;

    const gear = new Mesh(geo.gear, gearMat);
    gear.castShadow = true;
    gear.name = `zombie-${kind}-gear`;

    // Back-side shell, scaled about the feet: the classic cheap outline.
    const outline = new Mesh(geo.body, this.outlineMat);
    outline.scale.setScalar(1.05);
    outline.castShadow = false;
    outline.name = `zombie-${kind}-outline`;

    root.add(body, gear, outline);
    this.group.add(root);
    return root;
  }

  /**
   * All five side by side on one line. Same z for every variant, so under the orthographic
   * camera the only thing that differs on screen is the silhouette itself — which is exactly
   * the comparison the plan asks for.
   */
  spawnRow(centreX: number, z: number, spacing = 0.95): Group[] {
    const count = ZOMBIE_SPECS.length;
    const startX = centreX - ((count - 1) * spacing) / 2;
    return ZOMBIE_SPECS.map((spec, i) => this.spawn(spec.kind, startX + i * spacing, z));
  }

  clear(): void {
    for (const child of [...this.group.children]) this.group.remove(child);
  }

  /** Drop one instance (the simulation owns identities; the view only mirrors them). */
  release(root: Group): void {
    this.group.remove(root);
  }

  /** Placeholder bodies are static geometry; the sim supplies their motion. */
  update(dt: number): void {
    void dt;
  }

  get count(): number {
    return this.group.children.length;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  dispose(): void {
    this.clear();
    for (const geo of this.cache.values()) {
      geo.body.dispose();
      geo.gear.dispose();
    }
    this.cache.clear();
    this.skin.dispose();
    this.cloth.dispose();
    this.metal.dispose();
    this.outlineMat.dispose();
  }
}
