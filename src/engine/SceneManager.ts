import { Color, FogExp2, Group, Scene } from 'three';
import { CONFIG } from '../app/GameConfig';

/**
 * Owns the `Scene`: background, fog, and the two top-level groups systems write into.
 * `levelRoot` is wiped on every level change so a restart cannot leak meshes.
 */
export class SceneManager {
  readonly scene = new Scene();
  readonly levelRoot = new Group();
  readonly persistentRoot = new Group();

  constructor() {
    this.scene.background = new Color(CONFIG.render.clearColor);
    this.scene.fog = new FogExp2(CONFIG.render.fogColor, CONFIG.render.fogDensity);
    this.levelRoot.name = 'level';
    this.persistentRoot.name = 'persistent';
    this.scene.add(this.levelRoot, this.persistentRoot);
  }

  clearLevel(): void {
    this.levelRoot.clear();
  }

  dispose(): void {
    this.clearLevel();
    this.persistentRoot.clear();
    this.scene.clear();
  }
}
