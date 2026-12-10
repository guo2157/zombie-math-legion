import { ACESFilmicToneMapping, PCFSoftShadowMap, SRGBColorSpace, WebGLRenderer } from 'three';
import { CONFIG } from '../app/GameConfig';

/** Thin wrapper around `WebGLRenderer`: colour pipeline, shadows, pixel ratio, stats. */
export class Renderer {
  readonly gl: WebGLRenderer;
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = SRGBColorSpace;
    this.gl.toneMapping = ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 2.0;
    this.gl.setClearColor(CONFIG.render.clearColor, 1);
    if (CONFIG.render.shadows) {
      this.gl.shadowMap.enabled = true;
      this.gl.shadowMap.type = PCFSoftShadowMap;
    }
    this.resize(1, 1, 1);
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.width = Math.max(1, Math.round(cssWidth));
    this.height = Math.max(1, Math.round(cssHeight));
    this.gl.setPixelRatio(Math.min(dpr, CONFIG.render.maxPixelRatio));
    this.gl.setSize(this.width, this.height, false);
  }

  get aspect(): number {
    return this.width / this.height;
  }

  get drawingBufferSize(): { width: number; height: number } {
    return { width: Math.round(this.width * this.gl.getPixelRatio()), height: Math.round(this.height * this.gl.getPixelRatio()) };
  }

  /** Live counters for the HUD and for the perf gate in later phases. */
  stats(): { calls: number; triangles: number; points: number; lines: number; programs: number } {
    const info = this.gl.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      points: info.render.points,
      lines: info.render.lines,
      programs: info.programs?.length ?? 0,
    };
  }

  dispose(): void {
    this.gl.dispose();
  }
}
