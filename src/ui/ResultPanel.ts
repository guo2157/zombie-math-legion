import type { Snapshot } from '../app/GameState';

/** End-of-level / end-of-run sheet. Same skeleton as the shipped cards: title, rows, action. */
export class ResultPanel {
  private readonly root: HTMLElement;
  private readonly onContinue: () => void;
  private readonly onRestart: () => void;

  constructor(root: HTMLElement, onContinue: () => void, onRestart: () => void) {
    this.root = root;
    this.onContinue = onContinue;
    this.onRestart = onRestart;
    this.root.hidden = true;
    this.root.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      if (target.dataset.action === 'continue') this.onContinue();
      if (target.dataset.action === 'restart') this.onRestart();
    });
  }

  show(phase: 'clear' | 'won' | 'lost', s: Snapshot): void {
    const title =
      phase === 'clear' ? `第 ${s.level + 1} 关 完成` : phase === 'won' ? '七关全部通关' : '挑战结束';
    const next = phase === 'clear' ? '下一关' : '再玩一次';
    const rows: [string, string][] = [
      ['到达关卡', `${s.level + 1} / ${s.levelCount}`],
      ['剩余人数', `${s.army}`],
      ['用时', `${s.elapsed.toFixed(0)}s`],
      ['总分', `${s.score}`],
    ];
    this.root.innerHTML = `
      <div class="panel panel--result" data-testid="result" data-phase="${phase}">
        <h2 class="panel__title">${title}</h2>
        <dl class="rows">
          ${rows.map(([k, v]) => `<div class="rows__row"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}
        </dl>
        <button type="button" class="btn btn--primary" data-action="${phase === 'clear' ? 'continue' : 'restart'}"
          data-testid="continue">${next}</button>
      </div>
    `;
    this.root.hidden = false;
  }

  hide(): void {
    this.root.hidden = true;
    this.root.innerHTML = '';
  }
}
