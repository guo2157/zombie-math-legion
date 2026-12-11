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
  private readonly soundBtn: HTMLButtonElement;
  private readonly musicBtn: HTMLButtonElement;
  private readonly game: Game;
  /** Set from `main.ts`; the HUD only owns the buttons, never the audio context. */
  onToggleSound: (() => void) | null = null;
  onToggleMusic: (() => void) | null = null;
  private readonly pips: HTMLElement[] = [];
  private timer: number | null = null;

  constructor(root: HTMLElement, game: Game) {
    this.root = root;
    this.game = game;

    root.innerHTML = `
      <div class="hud__row">
        <span class="hud__title">丧尸数学军团</span>
        <span class="hud__tools">
          <button type="button" class="hud__toggle" data-testid="sound" aria-pressed="false">♪ 音效</button>
          <button type="button" class="hud__toggle" data-testid="music" aria-pressed="false">♫ 音乐</button>
          <span class="hud__phase" data-testid="phase">—</span>
        </span>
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
    this.soundBtn = root.querySelector('[data-testid="sound"]') as HTMLButtonElement;
    this.musicBtn = root.querySelector('[data-testid="music"]') as HTMLButtonElement;
    this.soundBtn.addEventListener('click', () => this.onToggleSound?.());
    this.musicBtn.addEventListener('click', () => this.onToggleMusic?.());

    for (let i = 0; i < 8; i++) {
      const pip = document.createElement('i');
      pip.className = 'pip';
      this.pipsEl.appendChild(pip);
      this.pips.push(pip);
    }

    this.timer = window.setInterval(() => this.refresh(), CONFIG.ui.hudIntervalMs);
    this.refresh();
  }

  /** Reflect the audio kit's actual state; called from `main.ts` after every toggle. */
  setAudioState(sound: boolean, music: boolean): void {
    this.soundBtn.textContent = sound ? '♪ 音效' : '♪ 静音';
    this.soundBtn.setAttribute('aria-pressed', String(sound));
    this.soundBtn.dataset.state = sound ? 'on' : 'off';
    this.musicBtn.textContent = music ? '♫ 音乐' : '♫ 关';
    this.musicBtn.setAttribute('aria-pressed', String(music));
    this.musicBtn.dataset.state = music ? 'on' : 'off';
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
