/**
 * Run orchestrator — no three.js import, no DOM, no clock of its own.
 *
 * Everything here is driven by `step(dt)` and observable through events, which is what makes
 * the whole flow testable in node (see `tests/game-flow.test.ts`). The scene listens; it
 * never owns rules.
 */

import { CONFIG, PX_TO_M } from './GameConfig';
import { GameState, type Phase, type Snapshot } from './GameState';
import { EventBus } from '../core/EventBus';
import { GATES_PER_LEVEL, LevelManager, type GateDef, type LevelDef } from '../game/LevelManager';
import { affordableOp, applyOp, makeQuestion, type GateOp, type Question } from '../game/rules/math';
import { reinforcementBonus, ScoreLedger } from '../game/rules/score';
import { aheadToWorldZ, clampLaneX, gateAhead, gateTriggerDistance as triggerDistanceFor, lanePx } from '../world/Units';
import { CombatSim, type CombatContext, type CombatResult } from '../game/combat/CombatSim';

export interface GameEvents {
  phase: Phase;
  army: number;
  question: Question | null;
  level: { index: number; startingArmy: number; gates: readonly GateDef[]; def: LevelDef };
  gatesPassed: number;
  score: number;
  paused: boolean;
  outcome: 'clear' | 'won' | 'lost';
}

export interface GameOptions {
  readonly levels: readonly LevelDef[];
  readonly bus?: EventBus<GameEvents>;
}

/** How long the "correct" sheet stays up before marching resumes (legacy 0.95 s). */
export const QUESTION_HOLD = 0.95;

export class Game {
  readonly bus: EventBus<GameEvents>;
  readonly state = new GameState();
  readonly levels: LevelManager;
  private readonly ledger = new ScoreLedger();
  private readonly defs: readonly LevelDef[];
  private bonus = 0;
  /** The horde, the bullets and the hits — pure logic, driven from `step`. */
  readonly combat = new CombatSim();
  /**
   * Legacy battle trigger: the last gate starts at y = −160 − 410·7 and the clash begins
   * once it passes y = 640 — i.e. after the squad has walked 800 + 410·7 = 3670 px.
   */
  private static readonly BATTLE_TRIGGER_PX = 800 + CONFIG.world.gateGapPx * (GATES_PER_LEVEL - 1);

  constructor(opts: GameOptions) {
    this.defs = opts.levels;
    this.levels = new LevelManager(opts.levels);
    this.bus = opts.bus ?? new EventBus<GameEvents>();
    this.state.levelCount = this.levels.count;
  }

  /** ready → level 1. */
  start(): void {
    this.ledger.reset();
    this.bonus = 0;
    this.state.kills = 0;
    this.state.score = 0;
    this.state.elapsed = 0;
    this.startLevel(0);
  }

  restart(): void {
    this.start();
  }

  startLevel(index: number, bonus = this.bonus): void {
    const runtime = this.levels.runtime(index, bonus, (i) => aheadToWorldZ(gateAhead(i)));
    const s = this.state;
    s.levelIndex = index;
    s.army = runtime.startingArmy;
    s.squadX = 0;
    s.travelledPx = 0;
    s.gatesDone = 0;
    s.gatesTotal = runtime.gates.length;
    s.levelKills = 0;
    s.question = null;
    s.questionGate = -1;
    s.questionHold = 0;
    s.answered = false;
    s.gates = runtime.gates;
    s.phase = 'marching';
    this.combat.reset(index, runtime.def, s.army);
    this.bus.emit('level', { index, startingArmy: s.army, gates: runtime.gates, def: runtime.def });
    this.bus.emit('army', s.army);
    this.bus.emit('gatesPassed', 0);
    this.bus.emit('question', null);
    this.bus.emit('phase', 'marching');
  }

  snapshot(): Snapshot {
    return this.state.snapshot();
  }

  pause(): void {
    if (this.state.paused) return;
    this.state.paused = true;
    this.bus.emit('paused', true);
  }

  resume(): void {
    if (!this.state.paused) return;
    this.state.paused = false;
    this.bus.emit('paused', false);
  }

  togglePause(): void {
    if (this.state.phase === 'ready' || this.state.phase === 'won' || this.state.phase === 'lost') return;
    if (this.state.paused) this.resume();
    else this.pause();
  }

  /** Player lateral control, in world metres. */
  aim(x: number): void {
    this.state.squadX = clampLaneX(x);
  }

  get squadZ(): number {
    return this.state.travelledPx * PX_TO_M;
  }

  /** Distance walked until gate `index` opens its question (metres, positive). */
  gateTriggerDistance(index: number): number {
    return triggerDistanceFor(index);
  }

  step(dt: number): void {
    const s = this.state;
    if (s.paused || dt <= 0) return;

    if (s.phase === 'question') {
      if (!s.answered) return; // the sheet waits for an answer; nothing is timed
      s.questionHold -= dt;
      if (s.questionHold <= 0 && s.question) {
        s.question = null;
        s.questionGate = -1;
        s.phase = 'marching';
        this.bus.emit('question', null);
        this.bus.emit('phase', 'marching');
      }
      return;
    }

    if (s.phase !== 'marching' && s.phase !== 'battle') return;

    s.elapsed += dt;
    s.squadX = clampLaneX(s.squadX);

    if (s.phase === 'marching') {
      s.travelledPx += CONFIG.world.marchSpeedPx * dt;
      const nextGate = s.gatesDone;
      if (nextGate < s.gatesTotal && s.walked >= this.gateTriggerDistance(nextGate)) {
        // The volley still fires on the frame a gate opens (it runs before the gate check in
        // the legacy update); then the world halts for the question.
        this.applyCombat(this.combat.step(dt, this.combatContext(false), true));
        this.openGate(nextGate);
        return;
      }
    }

    const result = this.combat.step(dt, this.combatContext(s.phase === 'battle'));
    this.applyCombat(result);

    if (s.army <= 0) {
      this.finish('lost');
      return;
    }

    if (s.phase === 'marching') {
      // All gates answered and the last gate has left the arena: the finale begins.
      if (s.gatesDone >= s.gatesTotal && s.travelledPx >= Game.BATTLE_TRIGGER_PX) {
        s.phase = 'battle';
        this.combat.startHorde(s.army, this.levelDef(s.levelIndex));
        this.bus.emit('phase', 'battle');
      }
    } else if (this.combat.hordeDone && this.combat.enemies === 0) {
      // Quota spent and the road is clear: the level is won.
      this.finish('clear');
    }
  }

  private levelDef(index: number): LevelDef {
    return this.defs[index] ?? this.defs[this.defs.length - 1]!;
  }

  private combatContext(battle: boolean): CombatContext {
    const s = this.state;
    return {
      army: s.army,
      squadPx: lanePx(s.squadX),
      levelIndex: s.levelIndex,
      level: this.levelDef(s.levelIndex),
      passed: s.gatesDone,
      battle,
    };
  }

  private applyCombat(result: CombatResult): void {
    const s = this.state;
    if (result.kills > 0) {
      s.kills += result.kills;
      s.levelKills += result.levelKills;
    }
    if (result.army !== s.army) {
      s.army = result.army;
      this.bus.emit('army', s.army);
    }
  }

  /** Open the question for `index`, picking the side by where the squad stands. */
  private openGate(index: number): void {
    const s = this.state;
    const gate = s.gates[index];
    if (!gate) return;
    const side = s.squadX < 0 ? 0 : 1; // lane centre is x=0 in world space (legacy px<180)
    const raw = gate.ops[side];
    // A minus gate the squad cannot afford flips to plus (legacy `openQuestion`).
    const op: GateOp = affordableOp(raw, s.army);
    s.question = makeQuestion(s.army, op);
    s.questionGate = index;
    s.phase = 'question';
    s.questionHold = 0;
    s.answered = false;
    this.bus.emit('question', s.question);
    this.bus.emit('phase', 'question');
  }

  /**
   * Submit an answer. Returns true when accepted (i.e. the question was open).
   * Wrong answers cost nothing — the sheet simply stays open, exactly like the shipped build.
   */
  answer(value: number): boolean {
    const s = this.state;
    if (s.phase !== 'question' || !s.question || s.questionHold > 0) return false;
    if (value !== s.question.answer) return false;

    const op = opFromQuestion(s.question);
    s.army = applyOp(op, s.army);
    s.questionHold = QUESTION_HOLD;
    s.answered = true;
    s.gatesDone += 1;
    this.bus.emit('army', s.army);
    this.bus.emit('gatesPassed', s.gatesDone);

    if (s.army <= 0) {
      this.finish('lost');
      return true;
    }
    // The eighth gate does not end the level: marching continues until the last gate has
    // left the arena, then the finale horde begins (legacy `battleReady`).
    return true;
  }

  private finish(outcome: 'clear' | 'won' | 'lost'): void {
    const s = this.state;
    this.ledger.bank(s.levelIndex, s.army, s.levelKills);
    s.score = this.ledger.score;
    this.bus.emit('score', s.score);
    s.phase = outcome === 'clear' ? 'clear' : outcome;
    s.question = null;
    this.bus.emit('question', null);
    this.bus.emit('phase', s.phase);
    this.bus.emit('outcome', outcome);
  }

  /** Continue from the clear screen. Returns false on the last level (win). */
  nextLevel(): boolean {
    const s = this.state;
    if (s.phase !== 'clear') return false;
    if (s.levelIndex >= this.levels.lastIndex) {
      s.phase = 'won';
      this.bus.emit('phase', 'won');
      this.bus.emit('outcome', 'won');
      return false;
    }
    this.bonus = reinforcementBonus(s.army);
    this.startLevel(s.levelIndex + 1, this.bonus);
    return true;
  }

  /**
   * QA hook: force a head-count without playing gates. Used by the perf harness (64-man wedge)
   * and by screenshots; never called from gameplay code.
   */
  debugSetArmy(army: number): void {
    this.state.army = Math.max(0, Math.min(999, Math.round(army)));
    this.bus.emit('army', this.state.army);
  }

  /** World z of gate `index` (negative: gates stand ahead of the line). */
  gateZ(index: number): number {
    return aheadToWorldZ(gateAhead(index));
  }
}

/** Rebuild the operator from a question ("+" or "−") and its value. */
function opFromQuestion(q: Question): GateOp {
  return `${q.op}${q.b}` as GateOp;
}
