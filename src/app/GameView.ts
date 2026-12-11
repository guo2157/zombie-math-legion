import type { Game } from './Game';
import type { Phase } from './GameState';
import { Renderer } from '../engine/Renderer';
import { SceneManager } from '../engine/SceneManager';
import { CameraManager } from '../engine/CameraManager';
import { Lighting } from '../engine/Lighting';
import { Environment } from '../engine/Environment';
import { SquadView } from '../entities/Squad';
import { SoldierView, type SoldierState } from '../entities/SoldierView';
import { Vector3 } from 'three';
import { CONFIG } from './GameConfig';
import { laneX, screenYToWorldZ } from '../world/Units';
import { GATE_SPEC, sheetPoint } from '../world/gateSpec';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ZombieView } from '../entities/ZombieView';
import { ZombieRigView } from '../entities/ZombieRigView';
import { HordeView } from '../entities/HordeView';
import { CombatFx } from '../entities/CombatFx';
import { CrateView } from '../entities/CrateView';
import { ArmyFx } from '../entities/ArmyFx';
import { ZOMBIE_SPECS, type ZombieKind } from '../entities/ZombieVariants';
import { AssetManager } from '../core/AssetManager';

const CHARACTER_URLS = [
  './models/characters/soldier.glb',
  './models/characters/zombies/walker.glb',
  './models/characters/zombies/runner.glb',
  './models/characters/zombies/brute.glb',
  './models/characters/zombies/bucket.glb',
  './models/characters/zombies/shooter.glb',
];

export interface ViewOptions {
  readonly canvas: HTMLCanvasElement;
  readonly game: Game;
  /** base path for decoders (`./` in dev and build, since vite base is './') */
  readonly base?: string;
}

/**
 * The three.js side of the app. It *subscribes* to game events and renders; it never mutates
 * rules. Swapping this class for a 2D renderer would leave the game playable — that is the
 * decoupling the plan asked for, and the reason `Game` has no three import.
 */
export class GameView {
  readonly renderer: Renderer;
  readonly scene: SceneManager;
  readonly camera: CameraManager;
  readonly lighting: Lighting;
  readonly environment: Environment;
  readonly squad: SquadView;
  readonly zombies: ZombieView;
  /** The simulated horde, mirrored from `game.combat` every frame. */
  readonly horde: HordeView;
  /** Bullets, foe bullets and the muzzle flash. */
  readonly fx: CombatFx;
  /** The two crates standing at the current gate — the only way a number is ever applied. */
  readonly crates: CrateView;
  /** The `+5` / `−3` pop and ground ring that fire when the head-count changes. */
  readonly armyFx: ArmyFx;
  readonly assets: AssetManager;
  /** Non-null once all five zombie GLBs are in; until then the procedural horde draws. */
  private zombiesRig: ZombieRigView | null = null;

  private readonly game: Game;
  /** Non-null once the rigged GLB is in the graph; until then the placeholder squad draws. */
  private soldier: SoldierView | null = null;
  private lastFrameMs = 0;
  private squadVisible = true;
  /** set by main.ts so HUD stats refresh when the army changes too */
  showStatsHook: (() => void) | null = null;

  constructor(opts: ViewOptions) {
    this.game = opts.game;
    this.renderer = new Renderer(opts.canvas);
    this.scene = new SceneManager();
    this.camera = new CameraManager();
    this.lighting = new Lighting();
    this.environment = new Environment();
    this.squad = new SquadView();
    this.zombies = new ZombieView();
    this.horde = new HordeView();
    this.fx = new CombatFx();
    this.crates = new CrateView();
    this.armyFx = new ArmyFx();
    this.assets = new AssetManager(this.renderer.gl, opts.base ?? './');

    this.scene.levelRoot.add(
      this.environment.root,
      this.squad.group,
      this.zombies.group,
      this.horde.group,
      this.fx.group,
      this.crates.group,
      this.armyFx.group,
    );
    this.scene.persistentRoot.add(this.lighting.root);

    this.dressVerge();
    this.wireEvents();
  }

  private wireEvents(): void {
    const { bus } = this.game;

    let lastArmy = this.game.state.army;
    /** Head-count change waiting for the answer sheet to close (it would be hidden behind it). */
    let pendingPop = 0;
    bus.on('army', (army) => {
      const delta = army - lastArmy;
      lastArmy = army;
      if (delta === 0) return;
      const s = this.game.state;
      // The sheet sits over the squad for QUESTION_HOLD, so a pop fired now would animate
      // behind an opaque panel and never be seen. Hold it until the road is visible again.
      if (s.phase === 'question') pendingPop = delta;
      else this.armyFx.play(delta, s.squadX, s.squadZ);
    });
    bus.on('phase', (phase) => {
      if (pendingPop === 0) return;
      if (phase !== 'marching' && phase !== 'battle') return;
      const s = this.game.state;
      this.armyFx.play(pendingPop, s.squadX, s.squadZ);
      pendingPop = 0;
    });

    bus.on('combat', (result) => {
      // The break is reported on the same step the sim disarms the gate, so the view can never
      // observe a broken crate. Read the box's position straight out of the sim here (it is
      // still on the road until `applyCombat` returns) and play the burst from that spot.
      if (result.crateBreaks.length === 0) return;
      const crate = this.game.combat.crates[0];
      if (!crate) return;
      this.crates.burstAt(laneX(crate.x), screenYToWorldZ(crate.y, this.game.state.squadZ));
    });

    bus.on('level', ({ gates, index }) => {
      lastArmy = this.game.state.army;
      this.environment.setGates(gates);
      this.crates.reset();
      this.camera.snap(this.game.state.squadX, this.game.state.squadZ);
      this.lastFrameMs = 0;
      void index;
    });

    bus.on('army', () => {
      this.squad.update(
        this.game.state.army,
        this.game.state.squadX,
        this.game.state.squadZ,
        this.game.state.elapsed,
      );
    });

    bus.on('army', () => {
      if (this.showStatsHook) this.showStatsHook();
    });

    bus.on('phase', (phase) => {
      this.squadVisible = phase !== 'ready';
      // The placeholder only steps aside for a rig that actually exists, so a failed load
      // degrades to the capsule squad instead of an empty lane.
      this.squad.setVisible(this.squadVisible && this.soldier === null);
      this.soldier?.setVisible(this.squadVisible);
      this.soldier?.setState(this.stateForPhase(phase));
    });
  }

  /**
   * Deterministic verge dressing (no RNG in the render path): trees and rocks alternate down
   * both sides so the corridor has parallax instead of empty floor.
   */
  private dressVerge(): void {
    for (let i = 0; i < 22; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -(10 + i * 6.5);
      const kind = i % 3 === 0 ? 'rock' : 'tree';
      // Half the visible width is 3.09 m at 38°, so anything past ~3.0 m is off-screen.
      const x = side * (2.55 + ((i * 5) % 4) * 0.14);
      this.environment.addVerge(kind, x, z, 0.85 + ((i * 3) % 5) * 0.08, (i * 1.3) % 6.283);
    }
    for (let i = 0; i < 10; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.environment.addVerge('rock', side * (2.55 + ((i * 7) % 3) * 0.14), -(18 + i * 13), 0.6 + ((i * 11) % 4) * 0.1, i);
    }
  }

  /**
   * Warm the character assets. There are no environment props to load any more: Poly Haven was
   * dropped from the runtime, and the drums/crates on the verge are built by
   * `Environment.addVerge('barrel' | 'crate')` out of primitives.
   */
  async warmupAssets(): Promise<{ loaded: string[]; failed: string[] }> {
    const result = { loaded: [] as string[], failed: [] as string[] };
    // The soldier is not a prop: adding it to `urls` would send it through `placeProps`.
    void this.assets
      .loadGLTF('./models/characters/soldier.glb')
      .then((gltf) => this.attachSoldier(gltf))
      .catch((err: unknown) =>
        console.warn('[soldier] rigged squad unavailable, keeping placeholder', err),
      );
    // The horde is the same idea: five GLBs, all-or-nothing, the procedural set stays on failure.
    void this.attachZombies();
    this.dressProps();
    return result;
  }

  /**
   * Deterministic prop layout: same drum/crate positions on every run, no RNG in the render path.
   * Sizes are metres, matching the 5 m road; the props sit just outside the kerb.
   */
  private dressProps(): void {
    for (let i = 0; i < 8; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -(7 + i * 12);
      const x = side * (2.62 + ((i * 7) % 3) * 0.12);
      this.environment.addVerge('barrel', x, z, 0.9 * (0.9 + ((i * 5) % 4) * 0.06), (i * 1.7) % 6.283);
    }
    for (let i = 0; i < 5; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -(13.5 + i * 12);
      const x = side * (2.62 + ((i * 3) % 3) * 0.12);
      this.environment.addVerge('crate', x, z, 1.1 * (0.9 + ((i * 5) % 4) * 0.06), (i * 1.7) % 6.283);
    }
  }

  /** Debug/probe access to the rig; null while the placeholder is still the only squad. */
  rig(): { ready: boolean; count: number; state: string; thigh: number[] } | null {
    return this.soldier?.debugSample() ?? null;
  }

  /** Swap the placeholder for the rig. Called once, after the GLB resolves. */
  private attachSoldier(gltf: GLTF): void {
    if (this.soldier) return;
    const soldier = new SoldierView(gltf);
    soldier.setState(this.stateForPhase(this.game.state.phase));
    soldier.setVisible(this.squadVisible);
    this.soldier = soldier;
    this.scene.levelRoot.add(soldier.group);
    // Hide the capsules only now that a real rig exists to take their place.
    this.squad.setVisible(false);
  }

  /**
   * Load the five zombie GLBs and swap them in. All-or-nothing: one failed URL keeps the
   * procedural horde, because a half-rigged showcase would compare rigged and placeholder
   * silhouettes side by side and prove nothing.
   */
  private async attachZombies(): Promise<void> {
    try {
      const gltfs = {} as Record<ZombieKind, GLTF>;
      await Promise.all(
        ZOMBIE_SPECS.map(async (spec) => {
          gltfs[spec.kind] = await this.assets.loadGLTF(
            `./models/characters/zombies/${spec.kind}.glb`,
          );
        }),
      );
      const rig = new ZombieRigView(gltfs);
      this.scene.levelRoot.add(rig.group);
      this.zombiesRig = rig;
      // The horde the player fights is the same five rigs; swap the placeholder bodies out.
      this.horde.useRig(gltfs);
    } catch (err: unknown) {
      console.warn('[zombies] rigged horde unavailable, keeping placeholder', err);
    }
  }

  /** Debug/probe access to the rigged horde; null while the procedural set is the only horde. */
  hordeRig(): { count: number; thigh: number[] } | null {
    return this.zombiesRig?.debugSample() ?? null;
  }

  /**
   * Combat probe: what the simulation spawned vs. what is actually in the scene graph, plus
   * the bullet instances on screen. `rendered` lagging `zombies` is a rendering bug, and this
   * is the number the E2E asserts so "no zombies on screen" cannot pass silently again.
   */
  combatView(): {
    zombies: number;
    rendered: number;
    rigged: boolean;
    shots: number;
    foes: number;
    flash: boolean;
    /** Yaw of the first live zombie; 0 = facing the squad. */
    facing: number | null;
  } {
    const probe = this.fx.probe;
    return {
      zombies: this.game.combat.zombies.filter((z) => !z.dead).length,
      rendered: this.horde.count,
      rigged: this.horde.usingRig,
      shots: probe.shots,
      foes: probe.foes,
      flash: probe.flash,
      facing: this.horde.firstYaw(),
    };
  }

  /** Phase to clip. Combat clips land properly in Phase 4; these are the honest stand-ins. */
  private stateForPhase(phase: Phase): SoldierState {
    switch (phase) {
      case 'marching':
        return 'walk';
      case 'battle':
        // The finale: the wedge has halted at the line and is firing into the horde.
        return 'shoot';
      case 'clear':
      case 'won':
        return 'shoot';
      case 'lost':
        return 'death';
      case 'ready':
      case 'question':
      default:
        return 'idle';
    }
  }

  resize(width: number, height: number, dpr: number): void {
    this.renderer.resize(width, height, dpr);
    this.camera.setAspect(this.renderer.aspect);
  }

  /** Called once per animation frame by the loop. */
  render(): void {
    const now = performance.now();
    const dt = this.lastFrameMs ? Math.min(0.25, (now - this.lastFrameMs) / 1000) : 1 / 60;
    this.lastFrameMs = now;

    const s = this.game.state;
    this.camera.update(s.squadX, s.squadZ, dt);
    this.lighting.follow(s.squadX, s.squadZ);
    this.environment.update(s.squadZ);
    if (this.squadVisible) {
      // The placeholder still owns the formation maths (and the legacy 64-man count); the rig
      // reads its slots so both can never drift into two different shapes.
      this.squad.update(s.army, s.squadX, s.squadZ, s.elapsed);
      // Legacy rule: the simulation freezes while a gate question is open, so the men must stop
      // striding too - otherwise the answer sheet hovers over a squad that keeps walking.
      const animateDt = s.phase === 'question' || s.paused ? 0 : dt;
      this.soldier?.update(this.squad.slots, this.squad.centreM(s.squadX), s.squadZ, animateDt);
    }
    // The showcase horde animates under the same freeze rule as the squad.
    this.zombiesRig?.update(s.phase === 'question' || s.paused ? 0 : dt);

    // The live horde and the firefight, mirrored from the simulation. Same freeze rule: a
    // question sheet stops the walk cycles and the bullets alike, because the sim stops too.
    const combatDt = s.phase === 'question' || s.paused ? 0 : dt;
    this.horde.sync(this.game.combat, s.squadZ, combatDt);
    this.fx.sync(this.game.combat, s.squadZ, s.squadX);
    this.crates.sync(this.game.combat.crates, s.squadZ);
    this.crates.update(dt);
    this.armyFx.update(dt);

    this.renderer.gl.render(this.scene.scene, this.camera.camera);
  }

  stats(): {
    calls: number;
    triangles: number;
    programs: number;
    squad: number;
    gates: number;
    assets: { loaded: number; failed: number };
  } {
    const r = this.renderer.stats();
    return {
      calls: r.calls,
      triangles: r.triangles,
      programs: r.programs,
      squad: this.squad.count,
      gates: this.game.state.gatesTotal,
      assets: {
        // Character GLBs only — the environment no longer loads any file.
        loaded: CHARACTER_URLS.filter((u) => this.assets.statusOf(u).state === 'ready').length,
        failed: CHARACTER_URLS.filter((u) => this.assets.statusOf(u).state === 'failed').length,
      },
    };
  }

  /** Debug: what is actually in the graph and what survives frustum culling. */
  /**
   * Gate-contract probe: `Environment.gateProbe` plus the live on-screen rectangle of the
   * nearest gate's right-hand paper sheet. The rectangle is projected through the real camera,
   * so `h` is the number that decides whether an operator is readable — not a cosine estimate.
   */
  gates(): ReturnType<Environment['gateProbe']> & {
    nearestZ: number | null;
    headY: number | null;
    sheet: { x: number; y: number; w: number; h: number } | null;
  } {
    const probe = this.environment.gateProbe();
    const z = this.environment.nearestGateZ();
    if (z === null) return { ...probe, nearestZ: null, headY: null, sheet: null };

    const cam = this.camera.camera;
    const rect = this.renderer.gl.domElement.getBoundingClientRect();
    const toCss = (x: number, y: number, zz: number): { x: number; y: number } => {
      const p = new Vector3(x, y, zz).project(cam);
      return { x: (p.x * 0.5 + 0.5) * rect.width, y: (0.5 - p.y * 0.5) * rect.height };
    };
    const halfH = GATE_SPEC.signH / 2;
    const halfW = GATE_SPEC.signW / 2;
    const topEdge = sheetPoint(1, halfH);
    const bottomEdge = sheetPoint(1, -halfH);
    const top = toCss(topEdge.x, topEdge.y, z + topEdge.dz);
    const bottom = toCss(bottomEdge.x, bottomEdge.y, z + bottomEdge.dz);
    const centre = sheetPoint(1, 0);
    const left = toCss(centre.x - halfW, centre.y, z + centre.dz);
    const right = toCss(centre.x + halfW, centre.y, z + centre.dz);
    return {
      ...probe,
      nearestZ: z,
      /** screen row of the tallest soldier's helmet, same projection, same frame */
      headY: toCss(this.game.state.squadX, CONFIG.army.soldierHeightM, this.game.state.squadZ).y,
      sheet: {
        x: left.x,
        y: top.y,
        w: right.x - left.x,
        h: bottom.y - top.y,
      },
    };
  }

  /** Where the crate burst actually landed on screen, in CSS px. `null` when it is not running. */
  crateBurstOnScreen(): { x: number; y: number; z: number; visible: boolean } | null {
    const probe = this.crates.shardProbe;
    if (!probe.sample) return null;
    const [x, y, z] = probe.sample;
    const p = new Vector3(x, y, z).project(this.camera.camera);
    const el = this.renderer.gl.domElement;
    const w = el.clientWidth || 390;
    const h = el.clientHeight || 844;
    return {
      x: (p.x * 0.5 + 0.5) * w,
      y: (-p.y * 0.5 + 0.5) * h,
      z: p.z,
      // behind the camera or off-frame are both "the burst is not visible", and both looked
      // identical in the screenshots that missed it.
      visible: p.z > -1 && p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1,
    };
  }

  inspect(): { meshes: number; visible: number; inFrustum: number; names: string[]; halfWidth: number } {
    let meshes = 0;
    let visible = 0;
    const names: string[] = [];
    this.scene.scene.traverseVisible((o) => {
      visible++;
      const mesh = o as import('three').Mesh;
      if (mesh.isMesh || (o as import('three').InstancedMesh).isInstancedMesh) {
        meshes++;
        if (names.length < 24) names.push(`${o.name || o.type}@${o.position.z.toFixed(1)}`);
      }
    });
    return { meshes, visible, inFrustum: this.renderer.stats().calls, names, halfWidth: this.camera.visibleHalfWidth() };
  }

  /**
   * Showcase: the five zombie silhouettes on one line ahead of the squad.
   *
   * The horde is not simulated yet (combat arrives with a later phase), so this exists to make
   * the silhouette contract checkable in a browser now. It is driven from the debug facade and
   * never from gameplay, so it cannot be mistaken for working combat.
   */
  showHorde(kinds?: readonly ZombieKind[]): number {
    const s = this.game.state;
    // Both views are cleared so a rig that attached mid-showcase never leaves placeholder
    // zombies standing next to rigged ones; whichever is live does the spawning.
    this.zombies.clear();
    this.zombiesRig?.clear();
    const view = this.zombiesRig ?? this.zombies;
    // No argument means "show the whole family"; an explicit list means "only these".
    // An empty list is therefore a legitimate no-op returning 0, not a request for all five.
    if (kinds === undefined) {
      view.spawnRow(0, s.squadZ - 7);
    } else if (kinds.length > 0) {
      const spacing = 0.95;
      const startX = -((kinds.length - 1) * spacing) / 2;
      kinds.forEach((k, i) => view.spawn(k, startX + i * spacing, s.squadZ - 7));
    }
    return view.count;
  }

  clearHorde(): void {
    this.zombies.clear();
    this.zombiesRig?.clear();
  }

  dispose(): void {
    this.soldier?.dispose();
    this.soldier = null;
    this.squad.dispose();
    this.zombies.dispose();
    this.zombiesRig?.dispose();
    this.zombiesRig = null;
    this.horde.dispose();
    this.fx.dispose();
    this.environment.dispose();
    this.lighting.dispose();
    this.assets.dispose();
    this.scene.dispose();
    this.renderer.dispose();
  }
}
