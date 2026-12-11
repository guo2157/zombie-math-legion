import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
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
import {
  GATE_SPEC,
  gateOpeningM,
  headClearanceM,
  shoulderClearanceM,
  signBottomM,
  signCentreY,
  signGapM,
} from '../world/gateSpec';
import type { GateOp } from '../game/rules/math';

/** The squad walks toward −z, so the road exists mostly ahead of the line (last gate ≈ 155 m). */
const TRACK_BEHIND_M = 40;
const TRACK_AHEAD_M = 170;
const TRACK_LENGTH = TRACK_BEHIND_M + TRACK_AHEAD_M;
const TRACK_START = -TRACK_AHEAD_M;

/** Gates further than this are hidden: 8 full gate frames is 56 draw calls for nothing. */
const GATE_VISIBLE_AHEAD_M = 46;

interface GateMaterials {
  readonly post: MeshStandardMaterial;
  readonly cap: MeshStandardMaterial;
  readonly glow: MeshBasicMaterial;
}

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
  /** Gate polarities (+ / −): built once and shared by every frame and every level. */
  private readonly gateMaterials = new Map<string, GateMaterials>();
  /** One paper texture per operator string; "+5" appears on many gates. */
  private readonly signTextures = new Map<string, CanvasTexture>();
  private stone: MeshStandardMaterial | null = null;

  constructor() {
    this.root.name = 'environment';
    this.buildGround();
    this.buildTicks();
    this.buildSilhouette();
    this.root.add(this.gateGroup, this.props, this.verge);
  }

  private buildGround(): void {
    const groundTex = noiseTexture('#241e42', '#1d1838', 0.55);
    groundTex.repeat.set(6, 60);
    const roadTex = noiseTexture('#4a4276', '#3f3768', 0.85);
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
   * A gate is a portal, not a signboard: two posts at ±2.20 m, a crossbeam at 3.74 m, and the
   * two torn-paper sheets hanging from the beam's underside at 2.75 m — above the tallest
   * helmet, so the squad walks *under* the gate instead of through the artwork. Every dimension
   * comes from `GATE_SPEC`, and `tests/gate-spec.test.ts` holds the clearances against the real
   * soldier height and the real wedge width.
   */
  setGates(gates: readonly GateMarker[]): void {
    this.gateGroup.clear();
    this.gateNodes.length = 0;

    for (const gate of gates) {
      const group = new Group();
      group.position.z = gate.z;
      group.name = `gate@${gate.z.toFixed(1)}`;

      // The beam is what turns two posts into one portal; it must be added before the sheets so
      // the sheets' 0.02 m drop reads as hanging *from* it.
      const beam = new Mesh(
        new BoxGeometry(GATE_SPEC.beamW, GATE_SPEC.beamH, GATE_SPEC.beamD),
        this.stoneMaterial(),
      );
      beam.position.set(0, GATE_SPEC.beamY, 0);
      beam.castShadow = true;
      beam.receiveShadow = true;
      group.add(beam);

      ([[-1, gate.ops[0]], [1, gate.ops[1]]] as const).forEach(([side, op]) => {
        const plus = op.startsWith('+');
        const mats = this.gateMaterialsFor(plus);

        const base = new Mesh(
          new BoxGeometry(GATE_SPEC.baseW, GATE_SPEC.baseH, GATE_SPEC.baseD),
          this.stoneMaterial(),
        );
        base.position.set(side * GATE_SPEC.postX, GATE_SPEC.baseH / 2, 0);
        base.castShadow = true;
        base.receiveShadow = true;

        const post = new Mesh(
          new BoxGeometry(GATE_SPEC.postW, GATE_SPEC.postH, GATE_SPEC.postD),
          mats.post,
        );
        post.position.set(side * GATE_SPEC.postX, GATE_SPEC.postH / 2, 0);
        post.castShadow = true;
        post.receiveShadow = true;

        const cap = new Mesh(new BoxGeometry(0.42, 0.12, 0.42), mats.cap);
        cap.position.set(side * GATE_SPEC.postX, GATE_SPEC.postH + 0.06, 0);
        cap.castShadow = true;

        // Diagonal strut from the post into the beam: three depth cues on one silhouette
        // (post, strut, beam) read as a frame from a 38° orthographic camera.
        const brace = new Mesh(new BoxGeometry(0.92, 0.1, 0.1), mats.post);
        brace.position.set(side * (GATE_SPEC.postX - 0.44), GATE_SPEC.beamY - 0.22, 0);
        brace.rotation.z = side * -0.6;
        brace.castShadow = true;

        // The sheet leans back 18° at the top: its normal then points 20° off the camera axis
        // instead of 38°, which is the difference between 79 % and 94 % of the glyph height.
        const sheet = new Mesh(
          new PlaneGeometry(GATE_SPEC.signW, GATE_SPEC.signH),
          new MeshBasicMaterial({
            map: this.signTexture(op),
            transparent: true,
            side: DoubleSide,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        sheet.position.set(side * GATE_SPEC.signX, signCentreY, 0.06);
        sheet.rotation.x = -MathUtils.degToRad(GATE_SPEC.signTiltDeg);
        sheet.name = `gate-sign${op}`;

        // Ground glow: the outcome's colour spills onto the road under its own half of the gate.
        const glow = new Mesh(new PlaneGeometry(1.7, 0.68), mats.glow);
        glow.rotation.x = -Math.PI / 2;
        glow.position.set(side * GATE_SPEC.signX, 0.03, 0.1);

        group.add(base, post, cap, brace, sheet, glow);
      });

      // The line where the question opens for this gate.
      const line = new Mesh(
        new PlaneGeometry(CONFIG.world.roadWidthM - 0.4, 0.2),
        new MeshBasicMaterial({ color: 0xffc25c, transparent: true, opacity: 0.55, blending: AdditiveBlending }),
      );
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.03, 0.4);
      group.add(line);

      this.gateGroup.add(group);
      this.gateNodes.push({ group, z: gate.z });
    }
  }

  /** Shared stone for bases + beams: one material, no per-gate allocation. */
  private stoneMaterial(): MeshStandardMaterial {
    this.stone ??= new MeshStandardMaterial({ color: 0x2b2444, roughness: 0.92, metalness: 0 });
    return this.stone;
  }

  /** Post colour is the choice itself (green = adds, red = costs), so it stays semantic. */
  private gateMaterialsFor(plus: boolean): GateMaterials {
    const key = plus ? 'plus' : 'minus';
    const cached = this.gateMaterials.get(key);
    if (cached) return cached;
    const accent = plus ? 0x3ec48b : 0xff6a5a;
    const accentDeep = plus ? 0x1f8f60 : 0xc93a2c;
    const made: GateMaterials = {
      post: new MeshStandardMaterial({
        color: accent,
        emissive: accentDeep,
        emissiveIntensity: 0.55,
        roughness: 0.5,
      }),
      cap: new MeshStandardMaterial({ color: 0xf6efe2, roughness: 0.7 }),
      glow: new MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.2,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    };
    this.gateMaterials.set(key, made);
    return made;
  }

  private signTexture(op: string): CanvasTexture {
    const cached = this.signTextures.get(op);
    if (cached) return cached;
    const made = labelTexture(op);
    this.signTextures.set(op, made);
    return made;
  }

  /**
   * Debug probe for the gate contract: the numbers e2e asserts, read from the live scene rather
   * than from a copy of the spec. `visible` counts frames currently inside the cull window.
   */
  gateProbe(): {
    gates: number;
    visible: number;
    meshes: number;
    visibleMeshes: number;
    postX: number;
    openingM: number;
    signBottomM: number;
    headClearanceM: number;
    shoulderClearanceM: number;
    signGapM: number;
  } {
    let meshes = 0;
    let visibleMeshes = 0;
    let visible = 0;
    for (const { group } of this.gateNodes) {
      let own = 0;
      group.traverse((o) => {
        if ((o as Mesh).isMesh) own++;
      });
      meshes += own;
      if (group.visible) {
        visible++;
        visibleMeshes += own;
      }
    }
    return {
      gates: this.gateNodes.length,
      visible,
      meshes,
      visibleMeshes,
      postX: GATE_SPEC.postX,
      openingM: gateOpeningM,
      signBottomM,
      headClearanceM,
      shoulderClearanceM,
      signGapM,
    };
  }

  /**
   * World z of the gate currently closest to the squad, or null when every frame is culled.
   * Used by the view's projection probe: the gate's *screen* size is the honest readability
   * number, and only a live camera can produce it.
   */
  nearestGateZ(): number | null {
    let best: number | null = null;
    for (const { group, z } of this.gateNodes) {
      if (!group.visible) continue;
      if (best === null || z > best) best = z;
    }
    return best;
  }

  /**
   * Clone a prototype along the verge. Unused since the Poly Haven props were dropped in favour
   * of `addVerge('crate' | 'barrel')`; kept for callers that still have a scene graph to place.
   */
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
  addVerge(kind: 'tree' | 'rock' | 'crate' | 'barrel', x: number, z: number, scale = 1, rotationY = 0): void {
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
    } else if (kind === 'rock') {
      const rock = new Mesh(
        new IcosahedronGeometry(0.65, 0),
        new MeshStandardMaterial({ color: 0x39315c, roughness: 0.95, flatShading: true }),
      );
      rock.position.y = 0.35;
      rock.scale.set(1.2, 0.75, 1);
      rock.castShadow = true;
      rock.receiveShadow = true;
      group.add(rock);
    } else if (kind === 'crate') {
      // Boarded crate, built from two boxes and three slats: no imported asset, no texture.
      // (Poly Haven was dropped from the runtime entirely — see ASSETS_LICENSE §1.3.)
      const wood = new MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.95 });
      const slat = new MeshStandardMaterial({ color: 0x8a6238, roughness: 0.9 });
      const box = new Mesh(new BoxGeometry(0.92, 0.92, 0.92), wood);
      box.position.y = 0.46;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
      for (const [yy, rot] of [
        [0.22, 0.28],
        [0.7, -0.22],
      ] as const) {
        const plank = new Mesh(new BoxGeometry(1.0, 0.14, 0.06), slat);
        plank.position.set(0, yy, 0.47);
        plank.rotation.z = rot;
        plank.castShadow = true;
        group.add(plank);
      }
    } else {
      // Oil drum: red body, two dark hoops, a lid rim. Three cylinders, no map.
      const body = new Mesh(
        new CylinderGeometry(0.32, 0.32, 0.92, 12),
        new MeshStandardMaterial({ color: 0xb8442f, roughness: 0.55, metalness: 0.15 }),
      );
      body.position.y = 0.46;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      for (const yy of [0.26, 0.66] as const) {
        const hoop = new Mesh(
          new CylinderGeometry(0.335, 0.335, 0.08, 12),
          new MeshStandardMaterial({ color: 0x2a2440, roughness: 0.7 }),
        );
        hoop.position.y = yy;
        group.add(hoop);
      }
      const lid = new Mesh(
        new CylinderGeometry(0.3, 0.3, 0.06, 12),
        new MeshStandardMaterial({ color: 0x8f3324, roughness: 0.6 }),
      );
      lid.position.y = 0.95;
      group.add(lid);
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

/**
 * Gate label texture: the shipped torn-paper banner, redrawn for a 1.4 × 0.86 m sheet.
 *
 * Three details keep it from reading as a UI card floating in the world: a torn bottom edge
 * (deterministic saw pattern — no randomness, so screenshots are reproducible), the semantic
 * accent strip across the top, and a hairline crease shadow that makes the sheet look bent.
 */
function labelTexture(op: string): CanvasTexture {
  const W = 384;
  const H = 236;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, W, H);

    // Paper body: rounded top corners, saw-toothed bottom (12 teeth, fixed depths).
    const top = 22;
    const bodyBottom = H - 32;
    ctx.beginPath();
    ctx.moveTo(8, top + 18);
    ctx.quadraticCurveTo(8, top, 26, top);
    ctx.lineTo(W - 26, top);
    ctx.quadraticCurveTo(W - 8, top, W - 8, top + 18);
    ctx.lineTo(W - 8, bodyBottom);
    for (let i = 1; i <= 12; i++) {
      const x = W - 8 - ((W - 16) * i) / 12;
      const y = bodyBottom + (i % 2 === 0 ? 22 : 6) - (i === 12 ? 12 : 0);
      ctx.lineTo(x, Math.min(H - 4, y));
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(253,248,238,0.97)';
    ctx.fill();

    // Crease: a soft diagonal band, so the sheet does not look like flat white vinyl.
    const crease = ctx.createLinearGradient(0, top, W, bodyBottom);
    crease.addColorStop(0, 'rgba(27,24,48,0)');
    crease.addColorStop(0.52, 'rgba(27,24,48,0.07)');
    crease.addColorStop(0.56, 'rgba(27,24,48,0.02)');
    crease.addColorStop(1, 'rgba(27,24,48,0)');
    ctx.fillStyle = crease;
    ctx.fill();

    // Semantic accent strip: green adds, red costs.
    ctx.fillStyle = op.startsWith('+') ? '#3ec48b' : '#ff6a5a';
    ctx.beginPath();
    ctx.roundRect(8, top, W - 16, 20, [18, 18, 0, 0]);
    ctx.fill();

    // The operator itself, sized to the sheet: 1.5 m wide means ~200 px on a portrait phone.
    ctx.fillStyle = '#1b1830';
    ctx.font = '800 104px "Baloo 2", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(op, W / 2, 130);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
