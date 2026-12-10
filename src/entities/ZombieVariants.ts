import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Five zombie silhouettes.
 *
 * The design rule is borrowed from a reference build (a Canvas-2D PVZ clone): *gear is
 * identity*. Its cone / bucket / football zombies are one base body plus one unmistakable
 * headpiece, and a player tells them apart from the outline alone, before any colour is
 * involved. That is exactly what the plan forbids solving with a tint ("cannot pass five
 * recoloured copies off as five types").
 *
 * So every variant here shares ONE skin colour. Differentiation comes from:
 *
 *   walker   both arms reaching forward, nothing else
 *   runner   leaning body, long thin legs, no gear
 *   brute    1.38x scale, wide shoulders, thick arms
 *   bucket   steel bucket over the head plus a chest plate
 *   shooter  a long rifle that sticks out well past the body
 *
 * Heights follow docs/CAMERA_AND_SCALE_SPEC.md §5.2. This is still procedural stand-in
 * geometry: the rigged GLB replaces it later, but the GLB has to match these proportions,
 * because the on-screen percentages were measured against them.
 */

export type ZombieKind = 'walker' | 'runner' | 'brute' | 'bucket' | 'shooter';
export type GearKind = 'cloth' | 'metal';

export interface ZombieSpec {
  readonly kind: ZombieKind;
  readonly label: string;
  readonly note: string;
  /** total silhouette height in metres, headpiece included */
  readonly heightM: number;
  readonly gear: GearKind;
}

/** One skin colour for all five. Distinguishing them by tint is the failure mode. */
export const SKIN = 0x7fae6a;
export const CLOTH = 0x4a4458;
export const METAL = 0x9aa4b2;

export const ZOMBIE_SPECS: readonly ZombieSpec[] = [
  { kind: 'walker', label: '普通僵尸', note: '双臂前伸', heightM: 2.3, gear: 'cloth' },
  { kind: 'runner', label: '快速僵尸', note: '前倾细长', heightM: 2.15, gear: 'cloth' },
  { kind: 'brute', label: '大块头', note: '宽肩粗臂', heightM: 3.17, gear: 'cloth' },
  { kind: 'bucket', label: '铁桶僵尸', note: '铁桶护头', heightM: 2.4, gear: 'metal' },
  { kind: 'shooter', label: '射手僵尸', note: '长枪外伸', heightM: 2.3, gear: 'metal' },
];

/* ---------- geometry helpers: every part is de-indexed so the merge never returns null ---------- */

function boxAt(w: number, h: number, d: number, x: number, y: number, z: number): BufferGeometry {
  const g = new BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  return g;
}

function capAt(r: number, len: number, x: number, y: number, z: number): BufferGeometry {
  const g = new CapsuleGeometry(r, len, 4, 10).toNonIndexed();
  g.translate(x, y, z);
  return g;
}

function ballAt(r: number, x: number, y: number, z: number): BufferGeometry {
  const g = new IcosahedronGeometry(r, 1).toNonIndexed();
  g.translate(x, y, z);
  return g;
}

function tubeAt(r: number, h: number, x: number, y: number, z: number): BufferGeometry {
  const g = new CylinderGeometry(r, r, h, 12).toNonIndexed();
  g.translate(x, y, z);
  return g;
}

interface Parts {
  readonly body: BufferGeometry[];
  readonly gear: BufferGeometry[];
}

/* ---------- the five variants, feet on y = 0 ---------- */

function walkerParts(): Parts {
  const body: BufferGeometry[] = [];
  for (const s of [-1, 1]) body.push(boxAt(0.14, 1.05, 0.16, s * 0.1, 0.525, 0));
  body.push(capAt(0.19, 0.55, 0, 1.45, 0));
  body.push(ballAt(0.225, 0, 2.075, 0));
  // both arms out in front: the classic shambling read
  for (const s of [-1, 1]) body.push(boxAt(0.11, 0.11, 0.66, s * 0.3, 1.55, -0.28));
  const gear: BufferGeometry[] = [boxAt(0.42, 0.38, 0.34, 0, 1.34, 0)];
  return { body, gear };
}

function runnerParts(): Parts {
  const body: BufferGeometry[] = [];
  // long thin legs
  for (const s of [-1, 1]) body.push(boxAt(0.11, 1.02, 0.13, s * 0.085, 0.51, 0));
  // torso and head pushed forward: the lean IS the identity
  body.push(capAt(0.15, 0.52, 0, 1.36, -0.08));
  body.push(ballAt(0.2, 0, 1.95, -0.19));
  for (const s of [-1, 1]) body.push(boxAt(0.09, 0.09, 0.56, s * 0.24, 1.46, -0.32));
  const gear: BufferGeometry[] = [boxAt(0.36, 0.3, 0.3, 0, 1.26, -0.05)];
  return { body, gear };
}

function bruteParts(): Parts {
  const body: BufferGeometry[] = [];
  for (const s of [-1, 1]) body.push(boxAt(0.24, 1.42, 0.26, s * 0.17, 0.71, 0));
  body.push(capAt(0.33, 0.72, 0, 2.01, 0));
  body.push(ballAt(0.245, 0, 2.925, 0));
  // 0.68 m of shoulder: a third wider than the walker's whole body
  body.push(boxAt(0.68, 0.24, 0.36, 0, 2.52, 0));
  for (const s of [-1, 1]) body.push(boxAt(0.2, 0.86, 0.22, s * 0.4, 2.02, 0));
  const gear: BufferGeometry[] = [boxAt(0.72, 0.5, 0.4, 0, 1.95, 0)];
  return { body, gear };
}

function bucketParts(): Parts {
  const body: BufferGeometry[] = [];
  for (const s of [-1, 1]) body.push(boxAt(0.14, 1.1, 0.16, s * 0.1, 0.55, 0));
  body.push(capAt(0.2, 0.56, 0, 1.51, 0));
  body.push(ballAt(0.22, 0, 2.14, 0));
  for (const s of [-1, 1]) body.push(boxAt(0.11, 0.11, 0.6, s * 0.3, 1.6, -0.25));
  const gear: BufferGeometry[] = [
    // the bucket itself: the single most important silhouette cue of the whole set
    tubeAt(0.3, 0.44, 0, 2.2, 0),
    boxAt(0.52, 0.46, 0.12, 0, 1.52, -0.2),
  ];
  return { body, gear };
}

function shooterParts(): Parts {
  const body: BufferGeometry[] = [];
  for (const s of [-1, 1]) body.push(boxAt(0.14, 1.05, 0.16, s * 0.1, 0.525, 0));
  body.push(capAt(0.19, 0.55, 0, 1.45, 0));
  body.push(ballAt(0.225, 0, 2.075, 0));
  // one arm forward on the grip, the other braced at the hip
  body.push(boxAt(0.11, 0.11, 0.5, -0.28, 1.55, -0.22));
  body.push(boxAt(0.11, 0.11, 0.34, 0.28, 1.52, -0.1));
  const gear: BufferGeometry[] = [
    // the rifle has to break the silhouette, not hide inside it
    boxAt(0.09, 0.12, 0.95, 0.34, 1.5, -0.5),
    tubeAt(0.035, 0.5, 0.34, 1.5, -1.05),
    boxAt(0.34, 0.3, 0.3, 0, 1.33, 0),
  ];
  return { body, gear };
}

const BUILDERS: Readonly<Record<ZombieKind, () => Parts>> = {
  walker: walkerParts,
  runner: runnerParts,
  brute: bruteParts,
  bucket: bucketParts,
  shooter: shooterParts,
};

export interface ZombieGeometry {
  readonly body: BufferGeometry;
  readonly gear: BufferGeometry;
}

/**
 * Merged geometry for one variant: two buffers (skin, gear), so a scene of five zombies is
 * ten draw calls with three shared materials rather than forty meshes.
 */
export function buildZombie(kind: ZombieKind): ZombieGeometry {
  const parts = BUILDERS[kind]();
  const body = mergeGeometries(parts.body, false);
  const gear = mergeGeometries(parts.gear, false);
  for (const g of [...parts.body, ...parts.gear]) g.dispose();
  if (!body || !gear) throw new Error(`zombie geometry merge failed for ${kind}`);
  return { body, gear };
}

/** Spec lookup for callers that only have the kind. */
export function specOf(kind: ZombieKind): ZombieSpec {
  const found = ZOMBIE_SPECS.find((s) => s.kind === kind);
  if (!found) throw new Error(`unknown zombie kind ${kind}`);
  return found;
}
