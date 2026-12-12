import type { Question } from '../game/rules/math';
import type { GateDef } from '../game/LevelManager';
import { PX_TO_M } from './GameConfig';

export type Phase = 'ready' | 'marching' | 'question' | 'battle' | 'clear' | 'won' | 'lost';

export interface Snapshot {
  readonly phase: Phase;
  readonly paused: boolean;
  readonly level: number;
  readonly levelCount: number;
  readonly army: number;
  readonly squadX: number;
  readonly squadZ: number;
  /** metres walked since the level started (positive) */
  readonly walked: number;
  readonly travelledPx: number;
  readonly elapsed: number;
  readonly gatesDone: number;
  readonly gatesTotal: number;
  /** crates walked past without being opened (no question, no head-count change) */
  readonly misses: number;
  readonly kills: number;
  readonly levelKills: number;
  readonly score: number;
  readonly question: Question | null;
  readonly gates: readonly GateDef[];
}

/** Mutable run state. The only object allowed to hold "where are we". */
export class GameState {
  phase: Phase = 'ready';
  paused = false;
  levelIndex = 0;
  levelCount = 0;
  army = 0;
  /** world metres; +x right */
  squadX = 0;
  /** px walked since the level started (legacy speed unit) */
  travelledPx = 0;
  elapsed = 0;
  gatesDone = 0;
  gatesTotal = 0;
  misses = 0;
  kills = 0;
  levelKills = 0;
  score = 0;
  question: Question | null = null;
  /** gate index the open question belongs to */
  questionGate = -1;
  gates: readonly GateDef[] = [];
  /** countdown while the "correct" sheet is on screen (legacy 0.95 s) */
  questionHold = 0;
  /** the sheet only starts counting down after a correct answer (asking is not timed) */
  answered = false;

  /** World metres walked since the level started (always positive). */
  get walked(): number {
    return this.travelledPx * PX_TO_M;
  }

  /** World z of the squad: it walks toward negative z. */
  get squadZ(): number {
    return -this.walked;
  }

  snapshot(): Snapshot {
    return {
      phase: this.phase,
      paused: this.paused,
      level: this.levelIndex,
      levelCount: this.levelCount,
      army: this.army,
      squadX: this.squadX,
      squadZ: this.squadZ,
      walked: this.walked,
      travelledPx: this.travelledPx,
      elapsed: this.elapsed,
      gatesDone: this.gatesDone,
      gatesTotal: this.gatesTotal,
      misses: this.misses,
      kills: this.kills,
      levelKills: this.levelKills,
      score: this.score,
      question: this.question,
      gates: this.gates,
    };
  }
}
