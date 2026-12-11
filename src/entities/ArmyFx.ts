/**
 * Head-count feedback: a floating `+5` / `−3` over the squad plus a ground ring that expands
 * and fades.
 *
 * Why a sprite and not DOM: the number has to sit in the world at the squad's feet, under the
 * same camera the soldiers are under, or it reads as a UI badge. A single canvas-textured plane
 * is one draw call per pop and needs no font loading beyond what the page already has.
 *
 * The pop is driven by `play(delta)`, called once per army change from `GameView`. Nothing here
 * touches rules; it only reacts to a number it was handed.
 */

import {
  AdditiveBlending,
  CanvasTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  type Texture,
} from 'three';

const POP_S = 1.15;
const RING_S = 0.8;

/** One pop at a time is enough: two gates never resolve within a second of each other. */
export class ArmyFx {
  readonly group = new Group();

  private readonly label: Mesh;
  private readonly ring: Mesh;
  private readonly labelMat: MeshBasicMaterial;
  private readonly ringMat: MeshBasicMaterial;
  private textures = new Map<number, Texture>();
  private clock = -1;
  private delta = 0;
  /** Total pops started. A probe cannot reliably catch a 1.15 s animation, but it can count. */
  pops = 0;
  /** Largest |delta| ever shown, so the probe can prove the right number was painted. */
  maxDelta = 0;

  constructor() {
    this.group.name = 'army-fx';

    this.labelMat = new MeshBasicMaterial({
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      // Drawn over the men: this is feedback about the squad, not an object in the world.
      // Depth-testing it means the very soldiers it is counting hide it.
      depthTest: false,
      toneMapped: false,
    });
    this.label = new Mesh(new PlaneGeometry(1.5, 0.75), this.labelMat);
    this.label.visible = false;

    this.ringMat = new MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      toneMapped: false,
    });
    // A vertical ring, not a floor decal: the squad stands exactly where a ground ring would
    // be, so a flat one is hidden by the men's own bodies from a 38° camera. Standing it up
    // behind the formation puts the burst where nothing occludes it.
    this.ring = new Mesh(new PlaneGeometry(2.6, 2.6), this.ringMat);
    this.ring.visible = false;

    // Render after everything else, in that order, so the ring sits under the number.
    this.ring.renderOrder = 10;
    this.label.renderOrder = 11;
    this.group.add(this.label, this.ring);
  }

  /** Text texture, cached per delta — a level only ever produces a handful of distinct values. */
  private textureFor(delta: number): Texture {
    const hit = this.textures.get(delta);
    if (hit) return hit;
    const plus = delta > 0;
    const W = 512;
    const H = 256;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, W, H);
      const text = `${plus ? '+' : '−'}${Math.abs(delta)}`;
      // Dark outline first: a green glyph on a green-lit road is unreadable without it.
      ctx.font = '800 150px "Baloo 2", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 22;
      ctx.strokeStyle = 'rgba(10,8,22,0.85)';
      ctx.strokeText(text, W / 2, H / 2);
      ctx.fillStyle = plus ? '#5ef2a4' : '#ff7a68';
      ctx.fillText(text, W / 2, H / 2);
    }
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    this.textures.set(delta, tex);
    return tex;
  }

  /** Start a pop. `delta` is the head-count change (positive = reinforcement). */
  play(delta: number, x: number, z: number): void {
    if (delta === 0) return;
    this.delta = delta;
    this.clock = 0;
    this.pops += 1;
    if (Math.abs(delta) > Math.abs(this.maxDelta)) this.maxDelta = delta;
    this.labelMat.map = this.textureFor(delta);
    this.labelMat.needsUpdate = true;
    this.ringMat.color.set(delta > 0 ? 0x5ef2a4 : 0xff7a68);
    this.label.visible = true;
    this.ring.visible = true;
    this.group.position.set(x, 0, z);
  }

  /** Advance the pop. `dt` is real seconds — this is decoration, so it keeps moving on pause. */
  update(dt: number): void {
    if (this.clock < 0) return;
    this.clock += dt;
    const t = Math.min(1, this.clock / POP_S);

    // Number: rises 1.1 m and fades in the last third.
    this.label.position.y = 2.1 + t * 1.1;
    this.labelMat.opacity = t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.35);
    // A small pop on entry, so the eye catches it at phone scale.
    const scale = t < 0.18 ? 0.55 + (t / 0.18) * 0.55 : 1.1 - Math.min(0.1, (t - 0.18) * 0.4);
    this.label.scale.setScalar(scale);

    // Ring: expands 0.5 → 2.4 and fades out, centred on the squad's chest height.
    const rt = Math.min(1, this.clock / RING_S);
    this.ring.scale.setScalar(0.5 + rt * 1.9);
    this.ringMat.opacity = Math.max(0, 0.5 * (1 - rt));
    this.ring.position.y = 1.5;
    // Pull it toward the camera as well: additive blending over the men's dark uniforms is what
    // makes the burst read as a flash rather than as another prop on the road.
    this.ring.position.z = 0.8;

    if (this.clock >= POP_S) {
      this.clock = -1;
      this.label.visible = false;
      this.ring.visible = false;
    }
  }

  /** What the last frame drew — read by the debug probe, never re-synced. */
  get probe(): { active: boolean; delta: number; opacity: number; pops: number; maxDelta: number } {
    return {
      active: this.clock >= 0,
      delta: this.delta,
      opacity: this.labelMat.opacity,
      pops: this.pops,
      maxDelta: this.maxDelta,
    };
  }

  dispose(): void {
    this.label.geometry.dispose();
    this.ring.geometry.dispose();
    this.labelMat.dispose();
    this.ringMat.dispose();
    for (const tex of this.textures.values()) tex.dispose();
  }
}
