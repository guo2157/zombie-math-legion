import {
  AmbientLight,
  DirectionalLight,
  Group,
  HemisphereLight,
  PointLight,
} from 'three';
import { CONFIG } from '../app/GameConfig';

/**
 * Light rig: one shadow-casting key light, a hemisphere fill, two rim lights (the same
 * mint/indigo rims the shipped sprite baker used) and the squad's warm lantern pool.
 *
 * Budget rule from the plan: only characters cast shadows; props only receive. The shadow
 * camera hugs the squad (±9 m), which is what keeps a 2048² map sharp enough on a phone.
 */
export class Lighting {
  readonly root = new Group();
  private readonly key: DirectionalLight;
  private readonly warm: PointLight;
  private readonly rimWarm: PointLight;
  private keyX = Number.NaN;
  private keyZ = Number.NaN;

  constructor() {
    const hemi = new HemisphereLight(0xc8d8ff, 0x5b4d85, 1.25);
    const ambient = new AmbientLight(0xaab2e2, 0.75);

    this.key = new DirectionalLight(0xfff1d6, 4.2);
    this.key.castShadow = CONFIG.render.shadows;
    const size = CONFIG.render.shadowRadiusM;
    this.key.shadow.mapSize.set(CONFIG.render.shadowMapSize, CONFIG.render.shadowMapSize);
    this.key.shadow.camera.left = -size;
    this.key.shadow.camera.right = size;
    this.key.shadow.camera.top = size;
    this.key.shadow.camera.bottom = -size;
    this.key.shadow.camera.near = 1;
    this.key.shadow.camera.far = 80;
    this.key.shadow.bias = -0.0008;
    // The squad walks; re-rendering the shadow map every frame for nothing is a waste.
    this.key.shadow.autoUpdate = false;
    this.key.shadow.needsUpdate = true;

    const rimMint = new PointLight(0x4ee08a, 12, 26);
    rimMint.position.set(-6, 3.2, 6);
    const rimIndigo = new PointLight(0x4a86ff, 10, 26);
    rimIndigo.position.set(6, 2.4, 4);

    // A warm rim from behind-left separates the dark figures from the violet road; without it
    // a packed wedge reads as one blob at phone size.
    const rimWarm = new PointLight(0xffd9a0, 22, 14, 2);
    rimWarm.position.set(-2.2, 3.4, -2.4);
    this.rimWarm = rimWarm;

    this.warm = new PointLight(0xffc25c, 18, 22, 2);
    this.warm.position.set(0, 2.4, 0.5);

    this.root.add(hemi, ambient, this.key, this.key.target, rimMint, rimIndigo, this.warm, this.rimWarm);
  }

  /** Keep the shadow volume and the lantern pool on the squad. */
  follow(squadX: number, squadZ: number): void {
    if (Math.hypot(squadX - this.keyX, squadZ - this.keyZ) > 0.5 || Number.isNaN(this.keyX)) {
      this.keyX = squadX;
      this.keyZ = squadZ;
      this.key.position.set(squadX + 10, 26, squadZ + 12);
      this.key.target.position.set(squadX, 0, squadZ);
      this.key.target.updateMatrixWorld();
      this.key.shadow.needsUpdate = true;
    }
    this.warm.position.set(squadX, 2.4, squadZ + 0.5);
    this.rimWarm.position.set(squadX - 2.2, 3.4, squadZ - 2.4);
  }

  dispose(): void {
    this.root.clear();
  }
}
