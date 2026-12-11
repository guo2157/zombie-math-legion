/** Title screen. Phase 6 reskins it; Phase 1 only needs one honest action. */
export class StartScreen {
  private readonly root: HTMLElement;
  private readonly onStart: () => void;
  private readonly musicBtn: HTMLButtonElement;
  /** Wired from `main.ts`; the title screen only owns the chip. */
  onToggleMusic: (() => void) | null = null;

  constructor(root: HTMLElement, onStart: () => void) {
    this.root = root;
    this.onStart = onStart;
    root.innerHTML = `
      <div class="panel panel--start">
        <p class="panel__eyebrow">3D 重构 · Phase 1</p>
        <h1 class="panel__title">丧尸数学军团</h1>
        <p class="panel__sub">人数就是生命 · 撞线同归于尽 · 答对才生效</p>
        <div data-testid="codex-root"></div>
        <button type="button" class="btn btn--ghost" data-testid="music-chip">♫ 播放音乐</button>
        <button type="button" class="btn btn--primary" data-testid="start">开始游戏</button>
      </div>
    `;
    (root.querySelector('[data-testid="start"]') as HTMLButtonElement).addEventListener('click', () =>
      this.onStart(),
    );
    this.musicBtn = root.querySelector('[data-testid="music-chip"]') as HTMLButtonElement;
    this.musicBtn.addEventListener('click', () => this.onToggleMusic?.());
    root.hidden = false;
  }

  /** The chip has to show whether the menu is silent — the run's HUD toggles it too. */
  setMusicOn(on: boolean): void {
    this.musicBtn.textContent = on ? '♫ 音乐 开' : '♫ 播放音乐';
    this.musicBtn.dataset.state = on ? 'on' : 'off';
  }

  hide(): void {
    this.root.hidden = true;
  }

  show(): void {
    this.root.hidden = false;
  }
}
