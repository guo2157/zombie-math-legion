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
  /** Seconds the squad has stood at an unbroken crate; the grace before the side is forced. */
  private crateClock = 0;
  /** Pending gate waiting out CRATE_BREAK_HOLD so the shards are seen before the sheet. */
  private breakGate = -1;
  private breakSide: 0 | 1 = 0;
  private breakClock = 0;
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
    // runtime.gates[i].z is derived from its source index, so the road keeps the shipped spacing.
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
    this.crateClock = 0;
    this.breakGate = -1;
    this.breakClock = 0;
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
      const nextGate = s.gatesDone;
      // `breakGate >= 0` means a crate was just shot and its sheet is still pending: re-arming
      // here would put a fresh box on the road on the very next frame, and the view — which
      // hides its shards as soon as a live crate is on screen — would kill the burst before a
      // single frame of it was drawn.
      const atGate =
        this.breakGate < 0 && nextGate < s.gatesTotal && s.walked >= this.gateTriggerDistance(nextGate);
      if (atGate) {
        // The squad halts at the crates: the numbers only exist once a crate is shot open, so
        // standing here firing at the horde is the only way forward.
        this.combat.armGate(nextGate);
      } else if (this.combat.crateGate < 0 && this.breakGate < 0) {
        // The `breakGate` half matters: the sim disarms the crate the instant it breaks, so
        // without it the squad took a step during the 0.45 s the shards were still flying.
        s.travelledPx += CONFIG.world.marchSpeedPx * dt;
      }
    }

    // `holdHorde`: the squad is stopped at an unbroken crate. The road freezes with it, but the
    // volley keeps flying — shooting the crate open is the whole point of stopping.
    // The road freezes for the whole crate encounter: while it stands, and through the 0.45 s
    // the shards are still in the air. Without `breakGate` the horde walked — and bit — during
    // the beat between the box breaking and the sheet opening.
    const result = this.combat.step(
      dt,
      this.combatContext(s.phase === 'battle'),
      false,
      this.combat.crateGate >= 0 || this.breakGate >= 0,
    );
    this.applyCombat(result);

    if (result.crateBreaks.length > 0) {
      // One crate per gate: the first one shot open decides which operator the player gets.
      // The sheet waits a beat so the shards are actually seen (see CRATE_BREAK_HOLD).
      const broke = result.crateBreaks[0]!;
      this.combat.disarmGate();
      this.breakGate = Math.max(0, s.gatesDone);
      this.breakSide = broke.side;
      this.breakClock = CRATE_BREAK_HOLD;
      return;
    }
    if (this.breakGate >= 0) {
      this.breakClock -= dt;
      if (this.breakClock <= 0) {
        const gate = this.breakGate;
        this.breakGate = -1;
        this.openGate(gate, this.breakSide);
      }
      return;
    }
    if (this.combat.crateGate >= 0) {
      // Nothing ever stalls the run: a squad that refuses to shoot still gets the gate, one
      // crate-width to the side it is standing on, after a short grace.
      this.crateClock += dt;
      if (this.crateClock > 9) {
        this.crateClock = 0;
        // Nothing was shot, so the crate was never actually opened — draw the operator the
        // same way a break would, rather than silently granting whichever half the squad
        // happens to stand under. The crate decides; the squad's position never does.
        const side: 0 | 1 = Math.random() < 0.5 ? 0 : 1;
        this.combat.disarmGate();
        this.openGate(Math.max(0, s.gatesDone), side);
        return;
      }
    } else {
      this.crateClock = 0;
    }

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
    this.combat.disarmGate();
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
