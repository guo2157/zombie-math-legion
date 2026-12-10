import {
  ACESFilmicToneMapping,
  BackSide,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { buildZombie, CLOTH, METAL, SKIN, ZOMBIE_SPECS, type ZombieKind } from '../entities/ZombieVariants';

/**
 * The horde codex: five thumbnails rendered at runtime.
 *
 * The idea is lifted from a reference build, which draws its seed cards from an offscreen canvas
 * and `toDataURL` instead of shipping hand-made icons. Doing the same here buys two things:
 *
 *   1. the codex can never drift from the actual models, because it renders them;
 *   2. zero image assets are added to the bundle.
 *
 * It renders into a WebGLRenderTarget on the *existing* renderer rather than creating a second
 * WebGL context: contexts are a scarce resource, and a second one on a phone is how a game ends
 * up with a black screen. Every renderer setting touched here is saved and restored.
 *
 * Failure is non-fatal by design. If anything throws, the cards keep their labels and the game
 * boots exactly as before.
 */

const SIZE = 160;

/** Short labels: the full names do not fit a 56 px card. */
const SHORT: Readonly<Record<ZombieKind, string>> = {
  walker: '普通',
  runner: '快速',
  brute: '大块',
  bucket: '铁桶',
  shooter: '射手',
};

let cache: Map<ZombieKind, string> | null = null;

/** Render one PNG data URL per variant. Cached: the second call is free. */
export function renderZombieThumbnails(renderer: WebGLRenderer): Map<ZombieKind, string> {
  if (cache) return cache;
  const out = new Map<ZombieKind, string>();
  cache = out;

  const prevTarget = renderer.getRenderTarget();
  const prevClear = renderer.getClearColor(new Color());
  const prevAlpha = renderer.getClearAlpha();
  const prevTone = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;

  const rt = new WebGLRenderTarget(SIZE, SIZE, { depthBuffer: true, stencilBuffer: false });
  rt.texture.colorSpace = SRGBColorSpace;

  const skin = new MeshStandardMaterial({ color: SKIN, roughness: 0.82, emissive: 0x1d2f18, emissiveIntensity: 0.35 });
  const cloth = new MeshStandardMaterial({ color: CLOTH, roughness: 0.9 });
  const metal = new MeshStandardMaterial({ color: METAL, roughness: 0.42, metalness: 0.55 });
  const outline = new MeshBasicMaterial({ color: 0x0a0916, side: BackSide });

  const scene = new Scene();
  scene.add(new HemisphereLight(0xd6e4ff, 0x4a3f6b, 2.2));
  const key = new DirectionalLight(0xfff1d6, 3.4);
  key.position.set(3, 6, 7);
  scene.add(key);
  const fill = new DirectionalLight(0x4a86ff, 1.7);
  fill.position.set(-5, 2, 4);
  scene.add(fill);

  const blit = document.createElement('canvas');
  blit.width = SIZE;
  blit.height = SIZE;
  const ctx = blit.getContext('2d');
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  const image = ctx ? ctx.createImageData(SIZE, SIZE) : null;

  try {
    if (!ctx || !image) throw new Error('2d canvas unavailable');

    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.55;

    for (const spec of ZOMBIE_SPECS) {
      const geo = buildZombie(spec.kind);
      const h = spec.heightM;

      const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
      const half = h * 0.62;
      camera.left = -half;
      camera.right = half;
      camera.top = half;
      camera.bottom = -half;
      // A mild three-quarter angle: straight-on hides depth, too much foreshortens the gear.
      camera.position.set(half * 1.25, h * 0.55, 11);
      camera.lookAt(0, h * 0.46, 0);
      camera.updateProjectionMatrix();

      const group = new Group();
      group.rotation.y = Math.PI; // variants are modelled facing -z; show their front
      const body = new Mesh(geo.body, skin);
      const gear = new Mesh(geo.gear, spec.gear === 'metal' ? metal : cloth);
      const shell = new Mesh(geo.body, outline);
      shell.scale.setScalar(1.05);
      group.add(body, gear, shell);
      scene.add(group);

      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(rt, 0, 0, SIZE, SIZE, pixels);

      // WebGL's framebuffer origin is bottom-left; ImageData is top-left.
      const rowBytes = SIZE * 4;
      for (let y = 0; y < SIZE; y++) {
        const src = (SIZE - 1 - y) * rowBytes;
        image.data.set(pixels.subarray(src, src + rowBytes), y * rowBytes);
      }
      ctx.putImageData(image, 0, 0);
      out.set(spec.kind, blit.toDataURL('image/png'));

      scene.remove(group);
      geo.body.dispose();
      geo.gear.dispose();
    }
  } catch (err) {
    // A missing WebGL feature must not cost the player the title screen.
    console.warn('[codex] thumbnails unavailable', err);
  } finally {
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.toneMapping = prevTone;
    renderer.toneMappingExposure = prevExposure;
    rt.dispose();
    skin.dispose();
    cloth.dispose();
    metal.dispose();
    outline.dispose();
  }

  return out;
}

/** Mounts the codex grid into `root` and fills the thumbnails once the first frame is done. */
export class ZombieCodex {
  constructor(root: HTMLElement, renderer: WebGLRenderer) {
    root.innerHTML = `
      <p class="codex__title">五种僵尸 · 装备即身份</p>
      <ul class="codex__grid" data-testid="codex">
        ${ZOMBIE_SPECS.map(
          (s) => `
          <li class="codex__card" data-kind="${s.kind}" title="${s.label}：${s.note}">
            <img class="codex__thumb" alt="" />
            <span class="codex__name">${SHORT[s.kind]}</span>
          </li>`,
        ).join('')}
      </ul>
    `;

    const paint = (): void => {
      const thumbs = renderZombieThumbnails(renderer);
      for (const [kind, url] of thumbs) {
        const img = root.querySelector<HTMLImageElement>(`[data-kind="${kind}"] .codex__thumb`);
        if (img) img.src = url;
      }
      if (thumbs.size === 0) root.classList.add('codex--text-only');
    };

    // After the first paint, so the title screen never waits on five renders.
    const idle = (
      window as unknown as {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (idle) idle(paint, { timeout: 1200 });
    else window.setTimeout(paint, 80);
  }
}
