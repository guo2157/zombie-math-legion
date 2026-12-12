/**
 * The mystery crates standing on the road — blank wooden boxes that have to be shot open before
 * their arithmetic exists.
 *
 * The scene only mirrors the simulation: `CombatSim` owns position, armour and the break; this
 * class owns the boxes, the hit wobble, and the shards they leave behind. A crate's x and z come
 * straight from the sim (x is random per crate, z is the gate's own road position), so "the crate
 * you can see" and "the crate you can hit" are the same crate.
 *
 * The face is deliberately blank: the operator is revealed by the question sheet, not painted on
 * the wood. The only marking is a stencilled "?" band, which reads as "shoot me to find out"
 * rather than as a number the player is supposed to walk under.
 *
 * A crate is never a wall: the squad walks past it at full speed, and one that is still standing
 * when it falls behind the squad simply leaves the road — missed, not blocked.
 */

import {
  BoxGeometry,
  CanvasTexture,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  SRGBColorSpace,
  type Texture,
} from 'three';
import type { Crate } from '../game/rules/crates';
import { laneX, pxToM } from '../world/Units';

const CRATE_SIZE = {
  w: pxToM(44),
  h: pxToM(52),
  d: pxToM(46),
} as const;

/** How many crates can be on the road at once (the next one is armed a gate early). */
const MAX_LIVE = 4;

/** Shards spawned when a crate breaks. Pooled: one InstancedMesh, one draw call. */
const SHARD_COUNT = 16;
/** Long enough to be noticed at phone scale, short enough not to litter the road. */
const SHARD_S = 1.1;

/** Blank crate face: plank bands plus a stencilled "?" — never an operator. */
function crateTexture(): CanvasTexture {
  const W = 256;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#6b4526';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 5; i++) {
      const y = (i * H) / 5;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, W, H / 5);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    // Corner brackets, like a shipping crate — the only "expensive / open me" cue.
    ctx.strokeStyle = 'rgba(255,214,138,0.55)';
    ctx.lineWidth = 7;
    ctx.strokeRect(18, 18, W - 36, H - 36);

    // A stencilled "?" in the middle. Not an operator: the number is the reveal.
    ctx.font = '800 120px "Baloo 2", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(10,8,22,0.7)';
    ctx.strokeText('?', W / 2, H / 2 + 6);
    ctx.fillStyle = 'rgba(255,226,160,0.92)';
    ctx.fillText('?', W / 2, H / 2 + 6);
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface CrateSlot {
  mesh: Mesh;
  /** gate currently shown in this slot, −1 when the slot is idle */
  gate: number;
  /** last world position, kept for the burst when the crate breaks */
  x: number;
  z: number;
}

export class CrateView {
  readonly group = new Group();

  private readonly slots: CrateSlot[] = [];
  private readonly faceMaterial: MeshStandardMaterial;
  private readonly plainMaterial: MeshStandardMaterial;
  private readonly shards: InstancedMesh;
  private readonly shardDummy = new Object3D();
  /** Per-shard velocity + position, parallel arrays — no allocation per frame. */
  private readonly shardVel = new Float32Array(SHARD_COUNT * 3);
  private readonly shardPos = new Float32Array(SHARD_COUNT * 3);
  private shardClock = -1;

  constructor() {
    this.group.name = 'crates';

    this.faceMaterial = new MeshStandardMaterial({
      map: crateTexture() as Texture,
      roughness: 0.85,
      metalness: 0.05,
    });
    this.plainMaterial = new MeshStandardMaterial({ color: 0x6b4526, roughness: 0.92, metalness: 0 });
    // BoxGeometry order: +x, −x, +y, −y, +z, −z. The squad walks toward −z and the camera sits
    // behind it, so +z is the face the player looks at. Only that face carries the stencil — a
    // shared material put the marking on the lid too, which read as two crates stacked.
    const faces = [
      this.plainMaterial,
      this.plainMaterial,
      this.plainMaterial,
      this.plainMaterial,
      this.faceMaterial,
      this.plainMaterial,
    ];
    const geometry = new BoxGeometry(CRATE_SIZE.w, CRATE_SIZE.h, CRATE_SIZE.d);
    for (let i = 0; i < MAX_LIVE; i++) {
      const mesh = new Mesh(geometry, faces);
      mesh.name = `crate${i}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      this.slots.push({ mesh, gate: -1, x: 0, z: 0 });
    }

    this.shards = new InstancedMesh(
      // 0.22 m, not 0.09: at 4.75 m from the camera a 9 cm cube is under two pixels — the
      // burst existed in the scene graph and was invisible in the screenshot.
      new BoxGeometry(0.22, 0.16, 0.22),
      new MeshBasicMaterial({ color: 0xc98b46, toneMapped: false }),
      SHARD_COUNT,
    );
    this.shards.name = 'crate-shards';
    this.shards.frustumCulled = false;
    this.shards.count = 0;
    this.shards.visible = false;
    this.group.add(this.shards);
  }

  /** Level change: hide whatever the previous level left standing (shards included). */
  reset(): void {
    this.clear();
  }

  /**
   * Mirror the simulation. Crates are world objects: their z is fixed, and their screen y is
   * re-derived by the sim every step from how far ahead of the squad they are.
   */
  sync(crates: readonly Crate[], scale = 1): void {
    const live = crates.filter((c) => !c.broken && !c.missed);
    const used = new Set<number>();

    for (const crate of live) {
      // Prefer a slot already showing this gate, so the box does not jump between meshes.
      let index = this.slots.findIndex((s, i) => s.gate === crate.gate && !used.has(i));
      if (index < 0) index = this.slots.findIndex((_, i) => !used.has(i));
      if (index < 0) break;
      const slot = this.slots[index]!;
      used.add(index);

      slot.gate = crate.gate;
      slot.x = laneX(crate.x);
      // World z straight from the sim: the crate stands at the gate's own road position.
      slot.z = crate.z;
      slot.mesh.visible = true;
      slot.mesh.scale.setScalar(scale);

      // A struck crate leans off-axis for a frame or two: cheap, and it is the only hit
      // feedback that survives at phone scale.
      const kick = crate.flash > 0 ? 0.1 : 0;
      slot.mesh.rotation.z = kick;
      slot.mesh.rotation.y = 0.06;
      const damaged = 1 - crate.hp / crate.maxHp;
      slot.mesh.position.set(
        slot.x,
        (CRATE_SIZE.h / 2) * scale * (1 - damaged * 0.06),
        slot.z,
      );
    }

    // Idle slots: hide, and forget which gate they were showing.
    for (let i = 0; i < this.slots.length; i++) {
      if (used.has(i)) continue;
      const slot = this.slots[i]!;
      slot.mesh.visible = false;
      slot.gate = -1;
    }
  }

  /**
   * Scatter the pooled shards from where a crate was standing.
   *
   * Public because the sim marks the crate broken on the same step it reports the break — the
   * view would otherwise never observe a live→broken transition for that crate. `Game` reports
   * the break and the view plays the burst at the crate's last known spot.
   */
  burstAt(x: number, z: number): void {
    this.burst(x, z);
  }

  /** Scatter the pooled shards from the crate's last position. */
  private burst(x: number, z: number): void {
    for (let i = 0; i < SHARD_COUNT; i++) {
      const a = (i / SHARD_COUNT) * Math.PI * 2;
      const speed = 1.6 + (i % 4) * 0.45;
      this.shardPos[i * 3] = x;
      this.shardPos[i * 3 + 1] = CRATE_SIZE.h / 2;
      this.shardPos[i * 3 + 2] = z;
      this.shardVel[i * 3] = Math.cos(a) * speed;
      this.shardVel[i * 3 + 1] = 2.6 + (i % 3) * 0.5;
      this.shardVel[i * 3 + 2] = Math.sin(a) * speed;
    }
    this.shardClock = 0;
    this.shards.visible = true;
    this.shards.count = SHARD_COUNT;
    // Write the matrices now: `update` only runs on the next frame, and the first rendered frame
    // of the burst would otherwise show 16 shards stacked at the origin.
    for (let i = 0; i < SHARD_COUNT; i++) {
      const k = i * 3;
      this.shardDummy.position.set(this.shardPos[k]!, this.shardPos[k + 1]!, this.shardPos[k + 2]!);
      this.shardDummy.rotation.set(0, 0, 0);
      this.shardDummy.scale.setScalar(1);
      this.shardDummy.updateMatrix();
      this.shards.setMatrixAt(i, this.shardDummy.matrix);
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }

  private stopShards(): void {
    this.shardClock = -1;
    this.shards.visible = false;
    this.shards.count = 0;
  }

  /** Advance the shards. Real seconds: this is decoration and keeps moving while paused. */
  update(dt: number): void {
    if (this.shardClock < 0) return;
    // Clamp the step. A single long frame (tab return, a hitch, or headless SwiftShader running
    // at 3 fps) would otherwise consume the whole 1.1 s lifetime in one update and the burst
    // would never appear on screen at all — the failure that made three screenshots look like
    // "no effect was implemented".
    this.shardClock += Math.min(dt, 1 / 12);
    const t = this.shardClock / SHARD_S;
    if (t >= 1) {
      this.stopShards();
      return;
    }
    for (let i = 0; i < SHARD_COUNT; i++) {
      const k = i * 3;
      this.shardVel[k + 1] = this.shardVel[k + 1]! - 9.8 * dt;
      this.shardPos[k] = this.shardPos[k]! + this.shardVel[k]! * dt;
      this.shardPos[k + 1] = this.shardPos[k + 1]! + this.shardVel[k + 1]! * dt;
      this.shardPos[k + 2] = this.shardPos[k + 2]! + this.shardVel[k + 2]! * dt;
      this.shardDummy.position.set(
        this.shardPos[k]!,
        Math.max(0.05, this.shardPos[k + 1]!),
        this.shardPos[k + 2]!,
      );
      this.shardDummy.rotation.set(this.shardClock * 6 + i, this.shardClock * 4 + i, 0);
      this.shardDummy.scale.setScalar(1 - t * 0.5);
      this.shardDummy.updateMatrix();
      this.shards.setMatrixAt(i, this.shardDummy.matrix);
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }

  /** How many crate meshes the last `sync` left visible — read by the debug probe. */
  get visibleCount(): number {
    return this.slots.reduce((n, s) => n + (s.mesh.visible ? 1 : 0), 0);
  }

  /** Shard probe: are the break pieces on screen right now? */
  get shardProbe(): { active: boolean; count: number; sample: [number, number, number] | null } {
    return {
      active: this.shards.visible,
      count: this.shards.count,
      sample: this.shards.visible
        ? [this.shardPos[0]!, this.shardPos[1]!, this.shardPos[2]!]
        : null,
    };
  }

  clear(): void {
    for (const slot of this.slots) {
      slot.mesh.visible = false;
      slot.gate = -1;
    }
    this.stopShards();
  }

  dispose(): void {
    for (const slot of this.slots) slot.mesh.geometry.dispose();
    this.faceMaterial.map?.dispose();
    this.faceMaterial.dispose();
    this.plainMaterial.dispose();
    this.shards.geometry.dispose();
    (this.shards.material as MeshBasicMaterial).dispose();
    this.shards.dispose();
  }
}
