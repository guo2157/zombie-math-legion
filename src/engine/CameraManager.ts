import { MathUtils, OrthographicCamera, Vector3 } from 'three';
import { CONFIG } from '../app/GameConfig';
import { damp } from '../core/Time';

/**
 * Fixed isometric-like camera: orthographic (64 soldiers never distort at the edges),
 * 55° pitch, looking straight down +z, tracking the squad with a damped follow and a clamped
 * lateral drift. All parameters come from `CONFIG.camera` — no magic numbers elsewhere.
 */
export class CameraManager {
  readonly camera: OrthographicCamera;
  private readonly target = new Vector3(0, CONFIG.camera.targetLiftM, CONFIG.camera.leadM);
  private readonly offset = new Vector3();
  private readonly pitch = MathUtils.degToRad(CONFIG.camera.pitchDeg);
  private readonly yaw = MathUtils.degToRad(CONFIG.camera.yawDeg);
  private currentX = 0;
  private currentZ: number = -CONFIG.camera.leadM;

  constructor() {
    this.camera = new OrthographicCamera(-1, 1, 1, -1, CONFIG.camera.near, CONFIG.camera.far);
    // Unit vector from target to camera: behind the squad (+z) and above. Forward is −z.
    this.offset
      .set(
        Math.sin(this.yaw) * Math.cos(this.pitch),
        Math.sin(this.pitch),
        Math.cos(this.yaw) * Math.cos(this.pitch),
      )
      .normalize()
      .multiplyScalar(120);
    this.setAspect(9 / 16);
    this.update(0, 0, 1);
    this.snap(0, 0);
  }

  /** Frustum from `viewHeightM` and the current aspect ratio. */
  setAspect(aspect: number): void {
    const halfH = CONFIG.camera.viewHeightM / 2;
    const halfW = halfH * aspect;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  /** Damped follow. `squadZ` is the squad's world z (negative as it advances). */
  update(squadX: number, squadZ: number, dt: number): void {
    const clampedX = Math.max(-CONFIG.camera.xClampM, Math.min(CONFIG.camera.xClampM, squadX));
    this.currentX = damp(this.currentX, clampedX, 1 / CONFIG.camera.followTau, dt);
    this.currentZ = damp(this.currentZ, squadZ - CONFIG.camera.leadM, 1 / CONFIG.camera.followTau, dt);
    this.apply();
  }

  /** Teleport (level start, restart, tests). */
  snap(squadX: number, squadZ: number): void {
    this.currentX = Math.max(-CONFIG.camera.xClampM, Math.min(CONFIG.camera.xClampM, squadX));
    this.currentZ = squadZ - CONFIG.camera.leadM;
    this.apply();
  }

  private apply(): void {
    this.target.set(this.currentX, CONFIG.camera.targetLiftM, this.currentZ);
    this.camera.position.copy(this.target).add(this.offset);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /** Half-width of the visible ground plane in metres. */
  visibleHalfWidth(): number {
    return (this.camera.right - this.camera.left) / 2;
  }
}
