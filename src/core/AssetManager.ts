/**
 * Asset loading: one cache per URL, Draco/KTX2 decoders served from `public/` (never a CDN).
 *
 * The shipped build proves the Draco path works with a JS decoder from `vendor/`; here the
 * wasm decoder is the default and the same GLBs load through the npm loader.
 */

import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { WebGLRenderer } from 'three';

export type AssetState = 'idle' | 'loading' | 'ready' | 'failed';

export interface AssetStatus {
  readonly url: string;
  readonly state: AssetState;
  readonly error?: string;
}

export class AssetManager {
  private readonly gltfLoader: GLTFLoader;
  private readonly draco: DRACOLoader;
  private readonly ktx2: KTX2Loader;
  private readonly cache = new Map<string, Promise<GLTF>>();
  private readonly status = new Map<string, AssetStatus>();

  constructor(renderer: WebGLRenderer, base = './') {
    this.draco = new DRACOLoader().setDecoderPath(`${base}draco/`);
    this.ktx2 = new KTX2Loader().setTranscoderPath(`${base}basis/`).detectSupport(renderer);
    this.gltfLoader = new GLTFLoader().setDRACOLoader(this.draco).setKTX2Loader(this.ktx2);
  }

  statusOf(url: string): AssetStatus {
    return this.status.get(url) ?? { url, state: 'idle' };
  }

  /** Cached GLTF load. Concurrent callers share one request. */
  loadGLTF(url: string): Promise<GLTF> {
    const hit = this.cache.get(url);
    if (hit) return hit;

    this.status.set(url, { url, state: 'loading' });
    const promise = this.gltfLoader
      .loadAsync(url)
      .then((gltf) => {
        this.status.set(url, { url, state: 'ready' });
        return gltf;
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        this.status.set(url, { url, state: 'failed', error: message });
        this.cache.delete(url);
        throw err;
      });

    this.cache.set(url, promise);
    return promise;
  }

  /** Load a batch; a failure is reported but never rejects the whole boot. */
  async loadAll(urls: readonly string[]): Promise<{ loaded: string[]; failed: string[] }> {
    const results = await Promise.allSettled(urls.map((u) => this.loadGLTF(u)));
    const loaded: string[] = [];
    const failed: string[] = [];
    results.forEach((r, i) => (r.status === 'fulfilled' ? loaded : failed).push(urls[i]!));
    return { loaded, failed };
  }

  dispose(): void {
    this.cache.clear();
    this.status.clear();
    this.draco.dispose();
    this.ktx2.dispose();
  }
}
