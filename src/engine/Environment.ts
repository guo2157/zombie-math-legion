import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { CONFIG } from '../app/GameConfig';
import { ROAD_HALF_M } from '../world/Units';
import type { GateOp } from '../game/rules/math';

/** The squad walks toward −z, so the road exists mostly ahead of the line (last gate ≈ 155 m). */
const TRACK_BEHIND_M = 40;
const TRACK_AHEAD_M = 170;
const TRACK_LENGTH = TRACK_BEHIND_M + TRACK_AHEAD_M;
const TRACK_START = -TRACK_AHEAD_M;

/** Gates further than this are hidden: 8 full gate frames is 56 draw calls for nothing. */
const GATE_VISIBLE_AHEAD_M = 46;

interface GateMarker {
  readonly z: number;
  readonly ops: readonly [GateOp, GateOp];
}

/**
 * The battlefield: ground, road with kerbs, lane ticks, 3D gate frames, a wall of standing dead
 * at the far end, and verge props.
 *
 * Everything that gave the 2D build its depth is rebuilt as geometry, and three depth cues are
 * deliberate: a speckled ground texture (detail density falls off with distance), exponential
 * fog, and a staggered silhouette wall that overlaps itself instead of reading as a flat band.
 */
export class Environment {
  readonly root = new Group();
  private readonly gateGroup = new Group();
  private readonly gateNodes: { group: Group; z: number }[] = [];
  private readonly props = new Group();
  private readonly verge = new Group();
  private silhouette: InstancedMesh | null = null;
  private readonly textured: MeshStandardMaterial[] = [];

  constructor() {
    this.root.name = 'environment';
    this.buildGround();
    this.buildTicks();
    this.buildSilhouette();
    this.root.add(this.gateGroup, this.props, this.verge);
  }

  private buildGround(): void {
    const groundTex = noiseTexture('#3b3270', '#312a5e', 0.55);
    groundTex.repeat.set(6, 60);
    const roadTex = noiseTexture('#8a7cc8', '#7568b0', 0.85);
    roadTex.repeat.set(2, 70);

    const groundMat = new MeshStandardMaterial({ map: groundTex, roughness: 1, metalness: 0 });
    const roadMat = new MeshStandardMaterial({ map: roadTex, roughness: 0.92, metalness: 0 });
    this.textured.push(groundMat, roadMat);

    const ground = new Mesh(new PlaneGeometry(140, TRACK_LENGTH), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, 0, TRACK_START + TRACK_LENGTH / 2);
    ground.receiveShadow = true;

    const road = new Mesh(new PlaneGeometry(CONFIG.world.roadWidthM, TRACK_LENGTH), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, 0.012, TRACK_START + TRACK_LENGTH / 2);
    road.receiveShadow = true;

    this.root.add(ground, road);

    // Raised kerbs: the road edge has to read as geometry, not as a colour change.
    for (const side of [-1, 1]) {
      const kerb = new Mesh(
        new BoxGeometry(0.16, 0.12, TRACK_LENGTH),
        new MeshStandardMaterial({ color: 0x7b6ab8, emissive: 0x2a2148, emissiveIntensity: 0.7, roughness: 0.8 }),
      );
      kerb.position.set(side * (ROAD_HALF_M + 0.08), 0.06, TRACK_START + TRACK_LENGTH / 2);
      kerb.castShadow = true;
      kerb.receiveShadow = true;
      this.root.add(kerb);
    }

    // Soil shoulder, so the 12 m lane reads as a road and not a slab.
    for (const side of [-1, 1]) {
      const shoulder = new Mesh(
        new PlaneGeometry(1.8, TRACK_LENGTH),
        new MeshStandardMaterial({ color: 0x3d3468, roughness: 1 }),
      );
      shoulder.rotation.x = -Math.PI / 2;
      shoulder.position.set(side * (ROAD_HALF_M + 0.95), 0.006, TRACK_START + TRACK_LENGTH / 2);
      shoulder.receiveShadow = true;
      this.root.add(shoulder);
    }

    // Distance bands: a slightly darker strip every 24 m gives the eye a yardstick for depth
    // without any per-frame cost (11 static quads).
    for (let z = TRACK_START + 12; z < TRACK_START + TRACK_LENGTH; z += 24) {
      const band = new Mesh(
        new PlaneGeometry(CONFIG.world.roadWidthM, 0.5),
        new MeshBasicMaterial({ color: 0x1c1738, transparent: true, opacity: 0.35 }),
      );
      band.rotation.x = -Math.PI / 2;
      band.position.set(0, 0.014, z);
      this.root.add(band);
    }
  }

  /** Instanced lane ticks: the marks that give the road its sense of travel. */
  private buildTicks(): void {
    const geo = new BoxGeometry(0.26, 0.03, 1.9);
    const mat = new MeshStandardMaterial({
      color: 0xd4c9ff,
      roughness: 0.55,
      emissive: 0x6a58b0,
      emissiveIntensity: 1.1,
    });
    const step = 8;
    const count = Math.ceil(TRACK_LENGTH / step) * 2;
    const mesh = new InstancedMesh(geo, mat, count);
    const dummy = new Object3D();
    let i = 0;
    for (let z = TRACK_START; z < TRACK_START + TRACK_LENGTH; z += step) {
      for (const x of [-ROAD_HALF_M + 0.45, ROAD_HALF_M - 0.45]) {
        dummy.position.set(x, 0.03, z);
        dummy.updateMatrix();
        mesh.setMatrixAt(i++, dummy.matrix);
      }
    }
    mesh.count = i;
    this.root.add(mesh);
  }

  /** A wall of standing dead, two overlapping rows, at the far end of the road. */
  private buildSilhouette(): void {
    const geo = new BoxGeometry(0.44, 1.8, 0.32);
    const mat = new MeshStandardMaterial({
      color: 0x241f45,
      roughness: 1,
      emissive: 0xff9a3c,
      emissiveIntensity: 0.3,
    });
    const perRow = 18;
    const count = perRow * 2;
    const mesh = new InstancedMesh(geo, mat, count);
    const dummy = new Object3D();
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < perRow; i++) {
        const idx = row * perRow + i;
        const x = -3.0 + i * 0.34 + (row ? 0.17 : 0) + ((i * 37) % 5) * 0.02;
        dummy.position.set(x, 0.92 + row * 0.1, -(40 + row * 3) - ((i * 11) % 4) * 0.4);
        dummy.scale.setScalar(0.92 + ((i * 13) % 7) * 0.035);
        dummy.rotation.y = (i % 3) * 0.12;
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
      }
    }
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.silhouette = mesh;

    const backdrop = new Mesh(new PlaneGeometry(26, 10), new MeshBasicMaterial({ color: 0x151130 }));
    backdrop.position.set(0, 4.5, -66);
    this.silhouette.add(backdrop);

    this.root.add(mesh);
  }

  /**
   * A gate: two thick posts, a crossbar with real depth, and a banner plate that faces the
   * squad (+z). The plate must NOT be rotated 180° — a plane turned around shows mirrored text.
   */
  setGates(gates: readonly GateMarker[]): void {
    this.gateGroup.clear();
    this.gateNodes.length = 0;

    for (const gate of gates) {
      const group = new Group();
      group.position.z = gate.z;
      ([[-1, gate.ops[0]], [1, gate.ops[1]]] as const).forEach(([side, op]) => {
        const plus = op.startsWith('+');
        const accent = plus ? 0x3ec48b : 0xff6a5a;
        const accentDeep = plus ? 0x1f8f60 : 0xc93a2c;

        const post = new Mesh(
          new BoxGeometry(0.26, 2.5, 0.26),
          new MeshStandardMaterial({
            color: accent,
            emissive: accentDeep,
            emissiveIntensity: 0.85,
            roughness: 0.55,
          }),
        );
        post.position.set(side * 1.62, 1.25, 0);
        post.castShadow = true;
        post.receiveShadow = true;

        const cap = new Mesh(
          new BoxGeometry(0.4, 0.14, 0.4),
          new MeshStandardMaterial({ color: 0xf6efe2, roughness: 0.7 }),
        );
        cap.position.set(side * 1.62, 2.57, 0);

        const bar = new Mesh(
          new BoxGeometry(1.7, 0.16, 0.2),
          new MeshStandardMaterial({ color: accent, roughness: 0.6, emissive: accentDeep, emissiveIntensity: 0.4 }),
        );
        bar.position.set(side * 0.9, 2.42, 0);
        bar.castShadow = true;

        const plate = new Mesh(
          new PlaneGeometry(1.66, 0.78),
          new MeshBasicMaterial({
            map: labelTexture(op),
            transparent: true,
            side: DoubleSide,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        plate.position.set(side * 0.9, 1.86, 0.11);

        // Ground glow: the outcome's colour spills onto the road under the gate.
        const glow = new Mesh(
          new PlaneGeometry(1.6, 0.6),
          new MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.22, blending: AdditiveBlending, depthWrite: false }),
        );
        glow.rotation.x = -Math.PI / 2;
        glow.position.set(side * 0.9, 0.03, 0);

        group.add(post, cap, bar, plate, glow);
      });

      // The line where the question opens for this gate.
      const line = new Mesh(
        new PlaneGeometry(CONFIG.world.roadWidthM - 0.4, 0.2),
        new MeshBasicMaterial({ color: 0xffc25c, transparent: true, opacity: 0.6, blending: AdditiveBlending }),
      );
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.03, 0.4);
      group.add(line);

      this.gateGroup.add(group);
      this.gateNodes.push({ group, z: gate.z });
    }
  }

  /** Clone a loaded prop prototype along the verge (barrels/crates). */
  addProp(proto: Object3D, x: number, z: number, scale = 1, rotationY = 0): void {
    const instance = proto.clone(true);
    instance.position.set(x, 0, z);
    instance.scale.setScalar(scale);
    instance.rotation.y = rotationY;
    instance.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    this.props.add(instance);
  }

  /**
   * Procedural verge dressing: dead trees and rocks. Cheap low-poly stand-ins with the same
   * silhouette language as the horde wall, so the road does not read as a bare corridor.
   */
  addVerge(kind: 'tree' | 'rock', x: number, z: number, scale = 1, rotationY = 0): void {
    const group = new Group();
    if (kind === 'tree') {
      const bark = new MeshStandardMaterial({ color: 0x3a3050, roughness: 1 });
      const trunk = new Mesh(new CylinderGeometry(0.13, 0.2, 3.2, 6), bark);
      trunk.position.y = 1.6;
      trunk.castShadow = true;
      group.add(trunk);
      for (const [bx, by, bz, rot] of [
        [0.35, 2.5, 0, 0.7],
        [-0.32, 2.9, 0.1, -0.8],
        [0.1, 3.2, -0.3, 0.4],
      ] as const) {
        const branch = new Mesh(new CylinderGeometry(0.045, 0.09, 1.25, 5), bark);
        branch.position.set(bx, by, bz);
        branch.rotation.z = rot;
        branch.castShadow = true;
        group.add(branch);
      }
    } else {
      const rock = new Mesh(
        new IcosahedronGeometry(0.65, 0),
        new MeshStandardMaterial({ color: 0x39315c, roughness: 0.95, flatShading: true }),
      );
      rock.position.y = 0.35;
      rock.scale.set(1.2, 0.75, 1);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);
    }
    group.position.set(x, 0, z);
    group.scale.setScalar(scale);
    group.rotation.y = rotationY;
    this.verge.add(group);
  }

  /** Keep the horizon wall ahead of the squad and cull distant gates. */
  update(squadZ: number): void {
    if (this.silhouette) {
      this.silhouette.position.z = squadZ;
      this.silhouette.updateMatrixWorld();
    }
    for (const { group, z } of this.gateNodes) {
      group.visible = z < squadZ + 6 && z > squadZ - GATE_VISIBLE_AHEAD_M;
    }
  }

  dispose(): void {
    this.root.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) {
        mesh.geometry?.dispose();
        const m = mesh.material;
        if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
        else {
          const map = (m as MeshStandardMaterial | null)?.map;
          map?.dispose();
          m?.dispose();
        }
      }
    });
    this.root.clear();
    this.gateGroup.clear();
    this.props.clear();
    this.verge.clear();
  }
}

/**
 * Deterministic speckle texture. A flat colour plane is what made the first 3D pass read as a
 * slab; a little grain restores scale (and costs one 256² canvas per surface).
 */
function noiseTexture(base: string, speck: string, density: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    let seed = 1337;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    ctx.fillStyle = speck;
    const dots = Math.round(900 * density);
    for (let i = 0; i < dots; i++) {
      const x = Math.floor(rnd() * 256);
      const y = Math.floor(rnd() * 256);
      const s = rnd() < 0.85 ? 1 : 2;
      ctx.globalAlpha = 0.25 + rnd() * 0.45;
      ctx.fillRect(x, y, s, s);
    }
    ctx.globalAlpha = 1;
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

/** Gate label texture: the operator, drawn once on a canvas so the gate text is readable. */
function labelTexture(op: string): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 148;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 320, 148);
    // torn-paper banner: keep the shipped visual language (paper sheet + accent strip)
    ctx.fillStyle = 'rgba(253,248,238,0.96)';
    ctx.beginPath();
    ctx.roundRect(6, 22, 308, 104, 20);
    ctx.fill();
    ctx.fillStyle = op.startsWith('+') ? '#3ec48b' : '#ff6a5a';
    ctx.beginPath();
    ctx.roundRect(6, 22, 308, 14, [20, 20, 0, 0]);
    ctx.fill();
    ctx.fillStyle = '#1b1830';
    ctx.font = '800 66px "Baloo 2", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(op, 160, 88);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
