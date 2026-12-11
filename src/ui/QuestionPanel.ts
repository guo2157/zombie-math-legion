/**
 * The question sheet. Phase 1 keeps it functional (real DOM input, same rules as the shipped
 * keypad); Phase 6 reskins it to the paper worksheet.
 *
 * Behaviour mirrored from the legacy build:
 *  - digits append, max 3 (a child never needs more);
 *  - wrong answer costs nothing and clears the entry;
 *  - two wrong answers in a row switch to a counting hint.
 */

import type { Question } from '../game/rules/math';
import { MAX_ANSWER_DIGITS } from '../game/rules/math';

export class QuestionPanel {
  private readonly root: HTMLElement;
  private readonly sumEl: HTMLElement;
  private readonly inputEl: HTMLElement;
  private readonly msgEl: HTMLElement;
  private readonly keysEl: HTMLElement;
  private input = '';
  private wrong = 0;
  private question: Question | null = null;
  private readonly onSubmit: (value: number) => void;
  /** Optional key feedback (click or keyboard) — wired to the audio kit from `main.ts`. */
  onKey: ((kind: 'digit' | 'clear' | 'submit') => void) | null = null;
  /** Optional wrong-answer feedback. Fired once per rejected submit. */
  onWrong: (() => void) | null = null;

  constructor(root: HTMLElement, onSubmit: (value: number) => void) {
    this.root = root;
    this.onSubmit = onSubmit;
    root.innerHTML = `
      <div class="sheet">
        <div class="sheet__sum" data-testid="sum">—</div>
        <div class="sheet__blank" data-testid="answer">?</div>
        <div class="sheet__msg" data-testid="msg"></div>
        <div class="sheet__keys" data-testid="keypad"></div>
      </div>
    `;
    this.sumEl = root.querySelector('[data-testid="sum"]') as HTMLElement;
    this.inputEl = root.querySelector('[data-testid="answer"]') as HTMLElement;
    this.msgEl = root.querySelector('[data-testid="msg"]') as HTMLElement;
    this.keysEl = root.querySelector('[data-testid="keypad"]') as HTMLElement;
    this.buildKeys();
    this.root.hidden = true;
  }

  private buildKeys(): void {
    const labels = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '清除', '0', '确定'];
    for (const label of labels) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = label === '确定' ? 'key key--ok' : label === '清除' ? 'key key--clear' : 'key';
      btn.textContent = label;
      btn.dataset.key = label;
      btn.addEventListener('click', () => this.press(label));
      this.keysEl.appendChild(btn);
    }
  }

  press(label: string): void {
    if (!this.question) return;
    if (label === '清除') {
      this.input = '';
      this.render();
      this.onKey?.('clear');
      return;
    }
    if (label === '确定') {
      this.submit();
      return;
    }
    if (this.input.length < MAX_ANSWER_DIGITS) {
      this.input += label;
      this.msg = '';
      this.render();
      this.onKey?.('digit');
    }
  }

  submit(): void {
    if (!this.question) return;
    if (!this.input) {
      this.msg = '先填上答案哦';
      this.render();
      return;
    }
    const value = Number(this.input);
    if (value === this.question.answer) {
      this.onKey?.('submit');
      this.onSubmit(value);
      return;
    }
    this.wrong += 1;
    this.onWrong?.();
    this.input = '';
    this.msg =
      this.wrong >= 2
        ? this.question.op === '+'
          ? `从 ${this.question.a} 往后数 ${this.question.b} 下`
          : `从 ${this.question.a} 往前数 ${this.question.b} 下`
        : '再算一次';
    this.render();
  }

  private msg = '';

  show(question: Question): void {
    this.question = question;
    this.input = '';
    this.wrong = 0;
    this.msg = '';
    this.render();
    this.root.hidden = false;
  }

  hide(): void {
    this.question = null;
    this.root.hidden = true;
  }

  get isOpen(): boolean {
    return this.question !== null;
  }

  private render(): void {
    if (!this.question) return;
    this.sumEl.textContent = `${this.question.a} ${this.question.op} ${this.question.b} =`;
    this.inputEl.textContent = this.input || '?';
    this.msgEl.textContent = this.msg || '算出得数，再按确定';
  }
}
