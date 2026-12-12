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
import { affordableOp, applyOp, isMinusOp, makeQuestion, type GateOp, type Question } from '../game/rules/math';
import { reinforcementBonus, ScoreLedger } from '../game/rules/score';
import { aheadToWorldZ, clampLaneX, gateAhead, gateTriggerDistance as triggerDistanceFor, lanePx } from '../world/Units';
import { CombatSim, type CombatContext, type CombatResult } from '../game/combat/CombatSim';

export type { CombatResult };

export interface GameEvents {
  phase: Phase;
  army: number;
  question: Question | null;
  level: { index: number; startingArmy: number; gates: readonly GateDef[]; def: LevelDef };
  gatesPassed: number;
  /** A crate was walked past without being opened: no question, no head-count change. */
  crateMissed: number;
  score: number;
  paused: boolean;
  outcome: 'clear' | 'won' | 'lost';
  /** Per-step combat tally. The audio layer listens to this instead of diffing entity arrays. */
  combat: CombatResult;
}

export interface GameOptions {
  readonly levels: readonly LevelDef[];
  readonly bus?: EventBus<GameEvents>;
}

/** How long the "correct" sheet stays up before marching resumes (legacy 0.95 s). */
export const QUESTION_HOLD = 0.95;

/**
 * Beat between the crate breaking and the arithmetic sheet opening.
 *
 * Without it the sheet appears on the same frame the box is destroyed, so the shards — the only
 * feedback that the crate was shot rather than simply walked past — play behind an opaque panel.
 * 0.45 s is long enough for the burst to clear the squad's silhouette.
 */
export const CRATE_BREAK_HOLD = 0.45;

/** Head-count a minus gate may not drop the squad below (see `openGate`). */
export const SAFE_FLOOR = 3;

/** A minus that would leave fewer than `SAFE_FLOOR` men becomes the same plus. */
function safeFloor(op: GateOp, army: number): GateOp {
  if (!isMinusOp(op)) return op;
  const after = army - Number(op.slice(1));
  if (after >= SAFE_FLOOR) return op;
  return `+${op.slice(1)}` as GateOp;
}

export class Game {
  readonly bus: EventBus<GameEvents>;
  readonly state = new GameState();
  readonly levels: LevelManager;
  private readonly ledger = new ScoreLedger();
  private readonly defs: readonly LevelDef[];
  private bonus = 0;
  /** Gate whose crate was just shot open, waiting out CRATE_BREAK_HOLD before its sheet. */
  private breakGate = -1;
  private breakSide: 0 | 1 = 0;
  private breakClock = 0;
  /** Crates already placed on this level's road, so each is armed exactly once. */
  private armed = new Set<number>();
  /** The horde, the bullets and the hits — pure logic, driven from `step`. */
  readonly combat = new CombatSim();
  /**
   * Battle trigger: the finale starts once the squad has walked past the last crate.
   *
   * Derived from the level's own gate count, not from the legacy eight-gate road. The old
   * constant (`800 + 410·7`) assumed eight crates; with four, the squad reached it while two
   * boxes were still unplaced, and the level "cleared" having never offered them.
   */
  private static readonly BATTLE_TRIGGER_PX =
    CONFIG.world.gateLeadPx + CONFIG.world.gateGapPx * (GATES_PER_LEVEL - 1) + 160;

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
    // runtime.gates[i].z is derived from its source index, so the road keeps the shipped spacing.
    const s = this.state;
    s.levelIndex = index;
    s.army = runtime.startingArmy;
    s.squadX = 0;
    s.travelledPx = 0;
    s.gatesDone = 0;
    s.gatesTotal = runtime.gates.length;
    s.misses = 0;
    s.levelKills = 0;
    s.question = null;
    s.questionGate = -1;
    s.questionHold = 0;
    s.answered = false;
    s.gates = runtime.gates;
    s.phase = 'marching';
    this.breakGate = -1;
    this.breakClock = 0;
    this.armed.clear();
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

  /** Distance walked until the crates for gate `index` stand in front of the squad. */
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
      // The march never stops for a crate. Boxes are placed a little way up the road and the
      // squad keeps walking, so a crate that is not shot open in time slides past: no question,
      // no head-count change. That is the whole tension — aim now, or lose the arithmetic.
      this.placeCrates();
      s.travelledPx += CONFIG.world.marchSpeedPx * dt;
    }

    const result = this.combat.step(dt, this.combatContext(s.phase === 'battle'));
    this.applyCombat(result);

    if (result.crateBreaks.length > 0) {
      // One crate per gate: the crate that was shot open decides which operator the player
      // gets. The sheet waits a beat so the shards are actually seen (CRATE_BREAK_HOLD).
      const broke = result.crateBreaks[0]!;
      this.breakGate = broke.index;
      this.breakSide = broke.side;
      this.breakClock = CRATE_BREAK_HOLD;
    }
    if (this.breakGate >= 0) {
      this.breakClock -= dt;
      if (this.breakClock <= 0) {
        const gate = this.breakGate;
        this.breakGate = -1;
        this.openGate(gate, this.breakSide);
      }
    }

    if (s.army <= 0) {
      this.finish('lost');
      return;
    }

    if (result.crateMisses.length > 0) {
      // Walked past. No sheet, no arithmetic: the crate was scenery the squad failed to break.
      // The road cursor still advances — the level has to be able to end — but nothing is
      // granted, so a missed shot costs exactly the reinforcement it would have carried.
      for (const gate of result.crateMisses) {
        s.misses += 1;
        s.gatesDone = Math.max(s.gatesDone, gate + 1);
        this.bus.emit('crateMissed', gate);
        this.bus.emit('gatesPassed', s.gatesDone);
      }
    }

    if (s.phase === 'marching') {
      // All gates resolved and the squad has walked past the last crate: the finale begins.
      if (s.gatesDone >= s.gatesTotal && s.travelledPx >= Game.BATTLE_TRIGGER_PX) {
        s.phase = 'battle';
        this.combat.startHorde(s.army, this.levelDef(s.levelIndex));
        this.bus.emit('phase', 'battle');
      }
    } else if (s.phase === 'battle' && this.combat.hordeDone && this.combat.enemies === 0) {
      // The `battle` guard is load-bearing. `openGate` runs a few lines above and flips the
      // phase to `question` without returning, so without this check the very step that opened
      // a sheet also saw `enemies === 0` (the finale had not started, so the quota was empty)
      // and declared the level cleared — while two crates were still up the road.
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
      squadPxY: CONFIG.world.apexPx,
      squadZ: s.squadZ,
      levelIndex: s.levelIndex,
      level: this.levelDef(s.levelIndex),
      passed: s.gatesDone,
      battle,
    };
  }

  /**
   * Put a crate on the road ahead of the squad, once per gate.
   *
   * Each gate's crate is anchored to the gate's own world z, which is fixed by the level, so the
   * box stands still while the squad walks up to it. It is armed one gate early: the squad needs
   * time to line the shot up, and the box has to be visible before it is in range.
   */
  private placeCrates(): void {
    const s = this.state;
    const next = s.gatesDone;
    if (next >= s.gatesTotal || this.armed.has(next)) return;
    const gate = s.gates[next];
    if (!gate) return;
    // Arm when the squad is one gap away, so the box is on screen well before the shot matters.
    if (s.walked < this.gateTriggerDistance(next) - CONFIG.world.gateGapPx * PX_TO_M) return;
    this.armed.add(next);
    this.combat.armGate(next, gate.z);
  }

  private applyCombat(result: CombatResult): void {
    const s = this.state;
    // Emitted before the early-outs: a volley that killed nothing still has a report.
    this.bus.emit('combat', result);
    if (result.kills > 0) {
      s.kills += result.kills;
      s.levelKills += result.levelKills;
    }
    if (result.army !== s.army) {
      s.army = result.army;
      this.bus.emit('army', s.army);
    }
  }

  /**
   * Open the question for `index`. `side` comes from the crate that was shot open; only the
   * fallback path (nothing shot for 9 s) derives it from where the squad stands.
   */
  private openGate(index: number, side: 0 | 1 = 0): void {
    const s = this.state;
    const gate = s.gates[index];
    if (!gate) return;
    if (s.phase !== 'marching') return;
    const raw = gate.ops[side];
    // Two flips, both for the same reason — a blank crate cannot let the player price the risk
    // before taking it, so it must never hand out a cliff:
    //  1. `affordableOp`: the squad cannot pay the minus at all (legacy rule);
    //  2. `SAFE_FLOOR`: paying it would leave too few men to survive the walk to the next crate.
    //     With four crates instead of eight, a −5 landing three times in a row is a dead run
    //     with no decision the player could have made differently.
    const affordable: GateOp = affordableOp(raw, s.army);
    const op: GateOp = safeFloor(affordable, s.army);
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
    // `gatesDone` counts crates *resolved* (opened or missed): it is the road cursor. A missed
    // crate advances it too, in `step`, so the next box can be placed.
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
