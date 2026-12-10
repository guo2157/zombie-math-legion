import { CONFIG } from '../app/GameConfig';

export type ResizeHandler = (cssWidth: number, cssHeight: number, dpr: number) => void;

/**
 * Keeps the drawing buffer in sync with the element that actually hosts the canvas.
 * The shipped build recomputed sizes inside `fit()` on window resize only, which missed
 * CSS-driven layout changes (rotation, address-bar show/hide, split view).
 */
export class ResizeManager {
  private readonly el: HTMLElement;
  private readonly handler: ResizeHandler;
  private readonly observer: ResizeObserver | null;
  private lastW = 0;
  private lastH = 0;

  constructor(el: HTMLElement, handler: ResizeHandler) {
    this.el = el;
    this.handler = handler;
    this.observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.flush()) : null;
    this.observer?.observe(el);
    window.addEventListener('orientationchange', this.flush);
    this.flush();
  }

  flush = (): void => {
    const rect = this.el.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = window.devicePixelRatio || 1;
    if (w === this.lastW && h === this.lastH) return;
    this.lastW = w;
    this.lastH = h;
    this.handler(w, h, dpr);
  };

  dispose(): void {
    this.observer?.disconnect();
    window.removeEventListener('orientationchange', this.flush);
  }

  static get limits(): { maxPixelRatio: number } {
    return { maxPixelRatio: CONFIG.render.maxPixelRatio };
  }
}
