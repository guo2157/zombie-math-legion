/**
 * Generic object pool. Bullets, hit particles and floating numbers will all be reused through
 * this; the legacy build allocated a fresh object per shot and spliced arrays every frame.
 */

export interface PoolOptions<T> {
  readonly create: () => T;
  readonly reset?: (item: T) => void;
  /** hard cap: acquire() returns null instead of growing without bound */
  readonly max?: number;
}

export class ObjectPool<T> {
  private readonly free: T[] = [];
  private readonly live = new Set<T>();
  private readonly create: () => T;
  private readonly reset?: (item: T) => void;
  private readonly max: number;

  constructor(opts: PoolOptions<T>) {
    this.create = opts.create;
    this.reset = opts.reset;
    this.max = opts.max ?? 512;
  }

  get activeCount(): number {
    return this.live.size;
  }

  get freeCount(): number {
    return this.free.length;
  }

  acquire(): T | null {
    if (this.live.size >= this.max && this.free.length === 0) return null;
    const item = this.free.pop() ?? this.create();
    this.live.add(item);
    return item;
  }

  release(item: T): void {
    if (!this.live.delete(item)) return;
    this.reset?.(item);
    this.free.push(item);
  }

  /** Iterate live items without allocating an array in the hot path. */
  forEachLive(fn: (item: T) => void): void {
    for (const item of this.live) fn(item);
  }

  releaseAll(): void {
    for (const item of this.live) {
      this.reset?.(item);
      this.free.push(item);
    }
    this.live.clear();
  }

  dispose(): void {
    this.live.clear();
    this.free.length = 0;
  }
}
