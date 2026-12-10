import type { Game } from './Game';
import { Renderer } from '../engine/Renderer';
import { SceneManager } from '../engine/SceneManager';
import { CameraManager } from '../engine/CameraManager';
import { Lighting } from '../engine/Lighting';
import { Environment } from '../engine/Environment';
import { SquadView } from '../entities/Squad';
import { ZombieView } from '../entities/ZombieView';
import type { ZombieKind } from '../entities/ZombieVariants';
import { AssetManager } from '../core/AssetManager';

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
  readonly assets: AssetManager;

  private readonly game: Game;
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
    this.assets = new AssetManager(this.renderer.gl, opts.base ?? './');

    this.scene.levelRoot.add(this.environment.root, this.squad.group, this.zombies.group);
    this.scene.persistentRoot.add(this.lighting.root);

    this.dressVerge();
    this.wireEvents();
  }

  private wireEvents(): void {
    const { bus } = this.game;

    bus.on('level', ({ gates, index }) => {
      this.environment.setGates(gates);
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
      this.squad.setVisible(this.squadVisible);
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

  /** Load the environment props; failures are logged, never fatal. */
  async warmupAssets(): Promise<{ loaded: string[]; failed: string[] }> {
    const urls = ['./models/props/barrel_01.glb', './models/props/crate_01.glb'];
    const result = await this.assets.loadAll(urls);
    for (const url of result.loaded) {
      const gltf = await this.assets.loadGLTF(url);
      if (url.includes('barrel')) this.placeProps(gltf.scene, 8, 0.9);
      else this.placeProps(gltf.scene, 5, 1.6, 6.5);
    }
    return result;
  }

  /** Deterministic verge dressing: same layout on every run, no RNG in the render path. */
  private placeProps(proto: import('three').Object3D, count: number, scale: number, offset = 0): void {
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -(7 + offset + i * 12); // props sit ahead of the line (−z)
      const x = side * (2.62 + ((i * 7) % 3) * 0.12);
      this.environment.addProp(proto, x, z, scale * (0.9 + ((i * 5) % 4) * 0.06), (i * 1.7) % 6.283);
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
    if (this.squadVisible) this.squad.update(s.army, s.squadX, s.squadZ, s.elapsed);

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
        loaded: ['barrel_01', 'crate_01'].filter((k) => this.assets.statusOf(`./models/props/${k}.glb`).state === 'ready').length,
        failed: ['barrel_01', 'crate_01'].filter((k) => this.assets.statusOf(`./models/props/${k}.glb`).state === 'failed').length,
      },
    };
  }

  /** Debug: what is actually in the graph and what survives frustum culling. */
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
    this.zombies.clear();
    // No argument means "show the whole family"; an explicit list means "only these".
    // An empty list is therefore a legitimate no-op returning 0, not a request for all five.
    if (kinds === undefined) {
      this.zombies.spawnRow(0, s.squadZ - 7);
    } else if (kinds.length > 0) {
      const spacing = 0.95;
      const startX = -((kinds.length - 1) * spacing) / 2;
      kinds.forEach((k, i) => this.zombies.spawn(k, startX + i * spacing, s.squadZ - 7));
    }
    return this.zombies.count;
  }

  clearHorde(): void {
    this.zombies.clear();
  }

  dispose(): void {
    this.squad.dispose();
    this.zombies.dispose();
    this.environment.dispose();
    this.lighting.dispose();
    this.assets.dispose();
    this.scene.dispose();
    this.renderer.dispose();
  }
}
