import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
} from 'three';
import { BULLET_CAP, type CombatSim } from '../game/combat/CombatSim';
import { laneX, screenYToWorldZ } from '../world/Units';

/**
 * The visible firefight: every bullet the squad fires, every bullet a shooter zombie fires
 * back, and the muzzle flash that says the volley left the barrels.
 *
 * `CombatSim` already moves these in legacy pixel space and decides what hits; this class only
 * draws them as instanced streaks (one draw call per side) so a 64-man volley costs the same
 * as a single shot. Bullet y is a screen row in the sim, so it converts through the same
 * `screenYToWorldZ` the horde and the squad use.
 */

/** Chest height of a shot, in metres: above the road, below the helmet. */
const SHOT_Y = 1.15;
const FOE_SHOT_Y = 1.0;
const STREAK_M = 0.35;
/** Foe bullets are drawn slightly fatter/longer so the two directions never blur together. */
const FOE_STREAK_M = 0.3;
const FOE_CAP = 96;
/** `CombatSim.muzzle` is 0.07 s; the flash is scaled by how much of that window is left. */
const MUZZLE_S = 0.07;

export interface CombatFxProbe {
  readonly shots: number;
  readonly foes: number;
  readonly flash: boolean;
}

export class CombatFx {
  readonly group = new Group();

  private readonly shots: InstancedMesh;
  private readonly foes: InstancedMesh;
  private readonly flash: Mesh;
  private readonly dummy = new Object3D();
  /** What the last `sync` actually drew — read by the debug probe, never re-synced. */
  private last: CombatFxProbe = { shots: 0, foes: 0, flash: false };

  constructor() {
    this.group.name = 'combat-fx';

    this.shots = new InstancedMesh(
      new BoxGeometry(0.06, 0.06, STREAK_M),
      // Opaque, not additive: a 300-round battle volley stacked additively turns the whole
      // corridor into a white curtain and hides the horde it is aimed at.
      new MeshBasicMaterial({ color: 0xffcf5c, toneMapped: false }),
      BULLET_CAP,
    );
    this.shots.name = 'shots';
    this.shots.frustumCulled = false;
    this.shots.count = 0;

    this.foes = new InstancedMesh(
      new BoxGeometry(0.06, 0.06, FOE_STREAK_M),
      new MeshBasicMaterial({ color: 0xff6a4a, toneMapped: false }),
      FOE_CAP,
    );
    this.foes.name = 'foe-shots';
    this.foes.frustumCulled = false;
    this.foes.count = 0;

    // A glowing disc in front of the front rank: at 38° the vertical squash reads as a flash.
    this.flash = new Mesh(
      new CircleGeometry(0.26, 14),
      new MeshBasicMaterial({
        color: 0xffe9a8,
        toneMapped: false,
        transparent: true,
        opacity: 0.9,
        blending: AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.flash.name = 'muzzle';
    this.flash.visible = false;

    this.group.add(this.shots, this.foes, this.flash);
  }

  /** Mirror the sim's bullets. Called every frame from `GameView.render`. */
  sync(sim: CombatSim, squadZ: number, squadX: number): CombatFxProbe {
    const shots = Math.min(sim.bullets.length, BULLET_CAP);
    for (let i = 0; i < shots; i++) {
      const b = sim.bullets[i]!;
      this.dummy.position.set(laneX(b.x), SHOT_Y, screenYToWorldZ(b.y, squadZ));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.shots.setMatrixAt(i, this.dummy.matrix);
    }
    this.shots.count = shots;
    this.shots.instanceMatrix.needsUpdate = true;

    const foes = Math.min(sim.foes.length, FOE_CAP);
    for (let i = 0; i < foes; i++) {
      const b = sim.foes[i]!;
      this.dummy.position.set(laneX(b.x), FOE_SHOT_Y, screenYToWorldZ(b.y, squadZ));
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.foes.setMatrixAt(i, this.dummy.matrix);
    }
    this.foes.count = foes;
    this.foes.instanceMatrix.needsUpdate = true;

    const lit = sim.muzzle > 0;
    this.flash.visible = lit;
    if (lit) {
      this.flash.position.set(squadX, SHOT_Y, squadZ - 0.45);
      this.flash.scale.setScalar(0.7 + (sim.muzzle / MUZZLE_S) * 0.7);
    }

    this.last = { shots, foes, flash: lit };
    return this.last;
  }

  /** Last frame's counts, without touching the scene. */
  get probe(): CombatFxProbe {
    return this.last;
  }

  dispose(): void {
    for (const mesh of [this.shots, this.foes]) {
      mesh.geometry.dispose();
      (mesh.material as MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.flash.geometry.dispose();
    (this.flash.material as MeshBasicMaterial).dispose();
    this.group.clear();
  }
}
