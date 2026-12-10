/**
 * HUD: the numbers the player must always see. Pure DOM, updated on a throttle — the legacy
 * build redrew text into the canvas 60 times a second, which is exactly what the plan forbids.
 */

import type { Game } from '../app/Game';
import { CONFIG } from '../app/GameConfig';

export class HUD {
  private readonly root: HTMLElement;
  private readonly levelEl: HTMLElement;
  private readonly armyEl: HTMLElement;
  private readonly pipsEl: HTMLElement;
  private readonly phaseEl: HTMLElement;
  private readonly statsEl: HTMLElement;
  private readonly game: Game;
  private readonly pips: HTMLElement[] = [];
  private timer: number | null = null;

  constructor(root: HTMLElement, game: Game) {
    this.root = root;
    this.game = game;

    root.innerHTML = `
      <div class="hud__row">
        <span class="hud__title">丧尸数学军团</span>
        <span class="hud__phase" data-testid="phase">—</span>
      </div>
      <div class="hud__pips" data-testid="pips"></div>
      <div class="hud__row hud__row--numbers">
        <span class="hud__level" data-testid="level">第 1 / 7 关</span>
        <span class="hud__army"><span class="hud__army-icon" aria-hidden="true"></span><b data-testid="army">0</b></span>
      </div>
      <div class="hud__stats" data-testid="stats"></div>
    `;

    this.levelEl = root.querySelector('[data-testid="level"]') as HTMLElement;
    this.armyEl = root.querySelector('[data-testid="army"]') as HTMLElement;
    this.pipsEl = root.querySelector('[data-testid="pips"]') as HTMLElement;
    this.phaseEl = root.querySelector('[data-testid="phase"]') as HTMLElement;
    this.statsEl = root.querySelector('[data-testid="stats"]') as HTMLElement;

    for (let i = 0; i < 8; i++) {
      const pip = document.createElement('i');
      pip.className = 'pip';
      this.pipsEl.appendChild(pip);
      this.pips.push(pip);
    }

    this.timer = window.setInterval(() => this.refresh(), CONFIG.ui.hudIntervalMs);
    this.refresh();
  }

  refresh(): void {
    const s = this.game.state;
    this.levelEl.textContent = `第 ${s.levelIndex + 1} / ${Math.max(1, s.levelCount)} 关`;
    this.armyEl.textContent = String(s.army);
    this.phaseEl.textContent = this.phaseLabel(s.phase);
    this.pips.forEach((pip, i) => {
      pip.dataset.state = i < s.gatesDone ? 'done' : i === s.gatesDone ? 'next' : 'todo';
    });
  }

  private phaseLabel(phase: string): string {
    switch (phase) {
      case 'ready':
        return '待出发';
      case 'marching':
        return '行军中';
      case 'question':
        return '答题';
      case 'clear':
        return '过关';
      case 'won':
        return '通关';
      case 'lost':
        return '失败';
      default:
        return phase;
    }
  }

  /** Debug line: draw calls / triangles / army — the numbers later phases must not regress. */
  setStats(text: string): void {
    if (this.statsEl.textContent !== text) this.statsEl.textContent = text;
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  dispose(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.root.innerHTML = '';
  }
}
