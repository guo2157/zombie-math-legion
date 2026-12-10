/** Title screen. Phase 6 reskins it; Phase 1 only needs one honest action. */
export class StartScreen {
  private readonly root: HTMLElement;
  private readonly onStart: () => void;

  constructor(root: HTMLElement, onStart: () => void) {
    this.root = root;
    this.onStart = onStart;
    root.innerHTML = `
      <div class="panel panel--start">
        <p class="panel__eyebrow">3D 重构 · Phase 1</p>
        <h1 class="panel__title">丧尸数学军团</h1>
        <p class="panel__sub">人数就是生命 · 撞线同归于尽 · 答对才生效</p>
        <div data-testid="codex-root"></div>
        <button type="button" class="btn btn--primary" data-testid="start">开始游戏</button>
        <p class="panel__note">旧版 2D 入口仍在 <a href="./index.html">index.html</a></p>
      </div>
    `;
    (root.querySelector('[data-testid="start"]') as HTMLButtonElement).addEventListener('click', () =>
      this.onStart(),
    );
    root.hidden = false;
  }

  hide(): void {
    this.root.hidden = true;
  }

  show(): void {
    this.root.hidden = false;
  }
}
