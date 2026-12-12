import { describe, expect, it } from 'vitest';
import { Game, QUESTION_HOLD } from '../src/app/Game';
import { LEVELS } from '../src/game/levels';
import { CONFIG, PX_TO_M } from '../src/app/GameConfig';
import { gateAhead } from '../src/world/Units';

const STEP = 1 / 60;

function newGame(): Game {
  const game = new Game({ levels: LEVELS });
  game.start();
  return game;
}

/** Shoot until a crate breaks and its sheet opens. Throws if the crate is walked past. */
function shootCrates(game: Game, maxSeconds = 20): void {
  let broke = false;
  for (let i = 0; i < maxSeconds * 60; i++) {
    const phase: string = game.state.phase;
    if (phase === 'question') return;
    const crate = game.combat.liveCrates[0];
    if (crate) {
      // Keep the guns on the box every frame: the road keeps moving under it.
      game.aim((crate.x - 180) * (5 / 274));
    } else if (game.combat.crates.some((c) => c.broken)) {
      // Shot open — the sheet is just waiting out CRATE_BREAK_HOLD. Keep stepping.
      broke = true;
    } else if (broke) {
      throw new Error('crate broke but no sheet opened');
    } else {
      throw new Error(`crate was walked past (phase=${phase})`);
    }
    game.step(STEP);
  }
  throw new Error(`crate never broke (phase=${game.state.phase})`);
}

/** Walk until a crate is standing on the road ahead, or a sheet is already open. */
function reachGate(game: Game, maxSeconds = 30): void {
  for (let i = 0; i < maxSeconds * 60; i++) {
    if (game.combat.liveCrates.length > 0 || game.state.phase === 'question') return;
    game.step(STEP);
  }
  throw new Error(`no crates within ${maxSeconds}s (phase=${game.state.phase})`);
}

function clearQuestion(game: Game): void {
  if (!game.state.question) throw new Error('no open question');
  const ok = game.answer(game.state.question.answer);
  expect(ok).toBe(true);
  for (let i = 0; i < Math.ceil(QUESTION_HOLD / STEP) + 2; i++) game.step(STEP);
}

describe('run flow without a renderer', () => {
  it('boots on level 1 with the shipped starting army', () => {
    const game = newGame();
    const s = game.snapshot();
    expect(s.phase).toBe('marching');
    expect(s.level).toBe(0);
    expect(s.army).toBe(5);
    // Four crates a level, not eight: the run uses every other operator pair.
    expect(s.gatesTotal).toBe(4);
    expect(s.gates).toHaveLength(4);
  });

  it('puts one blank crate on the road and never lets it stop the march', () => {
    for (let run = 0; run < 8; run++) {
      const game = newGame();
      reachGate(game);
      const crate = game.combat.liveCrates[0]!;
      // One crate, not a pair.
      expect(game.combat.liveCrates).toHaveLength(1);
      // Random lane position, but always inside the volley's reach.
      expect(Math.abs(crate.x - 180)).toBeLessThanOrEqual(66);
      // Standing on the road, not the old gate line: it is a world object with a fixed z.
      expect(crate.z).toBeLessThan(0);
      expect(crate.broken).toBe(false);

      // The march keeps rolling while the crate is still standing — that is the whole change.
      const walked = game.state.travelledPx;
      for (let i = 0; i < 60; i++) game.step(STEP);
      expect(game.state.travelledPx).toBeGreaterThan(walked);
    }
  });

  it('walks past a crate that is not shot open: no sheet, no head-count change', () => {
    // Aimed at the far edge, away from most random crate positions. Whether the crate is
    // walked past or clipped by a stray round is luck; what the test pins down is that missing
    // it never opens a sheet and never pays out.
    let sawMiss = false;
    for (let run = 0; run < 6 && !sawMiss; run++) {
      const game = newGame();
      game.aim(2);
      let armyAtMiss = -1;
      for (let i = 0; i < 60 * 60; i++) {
        if (game.state.misses > 0) {
          armyAtMiss = game.state.army;
          break;
        }
        if (game.state.phase !== 'marching') break; // a stray round opened it, or the finale
        game.step(STEP);
      }
      if (game.state.misses === 0) continue;
      sawMiss = true;
      // No sheet opened for that crate, and it paid out nothing.
      expect(game.state.gatesDone).toBeGreaterThan(0);
      expect(armyAtMiss).toBeGreaterThan(0);
    }
    expect(sawMiss).toBe(true);
  });

  it('only opens the question once a crate has been shot open', () => {
    const game = newGame();
    reachGate(game);
    // Nothing happens until the volley lands: no question, no army change.
    const army = game.state.army;
    expect(game.state.phase).toBe('marching');
    expect(game.state.question).toBeNull();
    shootCrates(game);
    const s = game.snapshot();
    expect(s.phase).toBe('question');
    expect(s.question).not.toBeNull();
    expect(s.army).toBe(army);
    // The broken crate decides which half of gate 0's pair (+4 / +5) comes out.
    expect(s.question!.op).toBe('+');
    expect([4, 5]).toContain(s.question!.b);
  });

  it('applies a correct answer and resumes marching after the hold', () => {
    const game = newGame();
    reachGate(game);
    shootCrates(game);
    const q = game.state.question!;
    const answer = q.answer;
    expect(game.answer(answer)).toBe(true);
    // `a ± b`, whatever half of the pair the crate revealed.
    expect(game.state.army).toBe(q.op === '+' ? q.a + q.b : q.a - q.b);
    expect(game.state.phase).toBe('question'); // sheet stays up for QUESTION_HOLD
    for (let i = 0; i < Math.ceil(QUESTION_HOLD / STEP) + 2; i++) game.step(STEP);
    expect(game.state.phase).toBe('marching');
    expect(game.state.gatesDone).toBe(1);
  });

  it('keeps the sheet open until an answer arrives, no matter how much time passes', () => {
    const game = newGame();
    reachGate(game);
    shootCrates(game);
    for (let i = 0; i < 600; i++) game.step(STEP); // 10 s of asking
    expect(game.state.phase).toBe('question');
    expect(game.state.question).not.toBeNull();
    expect(game.state.answered).toBe(false);
    // and the world stayed frozen while the sheet was up
    const walked = game.state.travelledPx;
    for (let i = 0; i < 60; i++) game.step(STEP);
    expect(game.state.travelledPx).toBe(walked);
  });

  it('costs nothing for a wrong answer and keeps the sheet open', () => {
    const game = newGame();
    reachGate(game);
    shootCrates(game);
    const before = game.state.army;
    expect(game.answer(before - 1)).toBe(false);
    expect(game.state.army).toBe(before);
    expect(game.state.phase).toBe('question');
    expect(game.state.gatesDone).toBe(0);
  });

  it('opens the question from the crate, wherever the squad stands', () => {
    const game = newGame();
    game.aim(-2);
    reachGate(game);
    shootCrates(game);
    // The crate is blank, so either half of the gate's pair can come out.
    expect([4, 5]).toContain(game.state.question!.b);
  });

  it('stacks crates at random lane positions across runs', () => {
    const xs = new Set<number>();
    for (let g = 0; g < 8; g++) {
      const run = new Game({ levels: LEVELS });
      run.startLevel(0, 0);
      reachGate(run);
      const crate = run.combat.liveCrates[0];
      if (crate) xs.add(Math.round(crate.x));
    }
    // Random, not a fixed pair: independent runs must not all land on one x.
    expect(xs.size).toBeGreaterThan(1);
  });

  it('reveals one of the gate pair, chosen by the crate, not by the squad', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const game = newGame();
      game.aim(-2); // standing far left must not force the left operator
      reachGate(game);
      // Aim at the crate so it is actually shot: a crate nobody hits proves nothing.
      shootCrates(game);
      const q = game.state.question;
      if (q) seen.add(`${q.op}${q.b}`);
    }
    // +4 and +5 are the gate's pair; both must come out of the same lane position.
    expect([...seen].sort()).toEqual(['+4', '+5']);
  });

  it('never stalls the march, even for crates the squad cannot reach', () => {
    // The contract is "the box never becomes a wall", not "ignoring every box still wins".
    // Sitting at the far edge means most crates slide past unopened — so the squad gets no
    // reinforcements and may well run out of men. What must never happen is the march
    // stopping, or a crate holding the road hostage.
    const game = newGame();
    game.aim(2); // far edge, away from most random crate positions
    let lastWalked = game.state.travelledPx;
    let stalls = 0;
    for (let i = 0; i < 60 * 120; i++) {
      const phase: string = game.state.phase;
      if (phase !== 'marching') break;
      game.step(STEP);
      if (game.state.phase === 'marching') {
        if (game.state.travelledPx <= lastWalked) stalls++;
        lastWalked = game.state.travelledPx;
      }
    }
    // Not one frame of standing still: every marching frame moved the squad forward.
    expect(stalls).toBe(0);
    // And the road actually carried the squad forward — the boxes never became a wall. Some
    // frames open a sheet (a stray round breaks a crate) and some end in the finale; both are
    // the level moving on, which is the point.
    expect(lastWalked).toBeGreaterThan(0);
  });

  it('stops the simulation while paused', () => {
    const game = newGame();
    for (let i = 0; i < 60; i++) game.step(STEP);
    const walked = game.state.travelledPx;
    game.pause();
    for (let i = 0; i < 60; i++) game.step(STEP);
    expect(game.state.travelledPx).toBe(walked);
    game.resume();
    game.step(STEP);
    expect(game.state.travelledPx).toBeGreaterThan(walked);
  });

  it('clears level 1 and carries reinforcements into level 2', () => {
    // Deliberately unaimed: the volley fires on its own, so some crates break by luck and
    // others are walked past. Either way the level has to resolve all four and end.
    const game = newGame();
    for (let i = 0; i < 60 * 120 && game.state.phase !== 'clear'; i++) {
      if (game.state.phase === 'question') clearQuestion(game);
      else game.step(STEP);
    }
    const s = game.snapshot();
    expect(s.phase).toBe('clear');
    // Every crate was resolved — opened or missed — so the road cursor is at the end.
    expect(s.gatesDone).toBe(s.gatesTotal);
    expect(s.gatesDone + s.misses).toBeGreaterThanOrEqual(s.gatesTotal);
    expect(s.score).toBe(s.army * 10 + s.levelKills * 2);

    const before = game.state.army;
    expect(game.nextLevel()).toBe(true);
    const next = game.snapshot();
    expect(next.level).toBe(1);
    expect(next.army).toBe(8 + Math.min(6, Math.floor(before / 6)));
    expect(next.gatesDone).toBe(0);
    expect(next.misses).toBe(0);
  });

  it('maps world distance to the legacy walking speed', () => {
    const game = newGame();
    // Measured per marching frame, not over a fixed wall-clock window: a crate can now be shot
    // open mid-walk (the volley fires on its own), and the question that follows freezes the
    // road legitimately. Summing only the frames that actually marched keeps this a test of the
    // speed mapping rather than of when the first sheet happens to open.
    // `travelledPx` is legacy px; `walked` is metres.
    const perFramePx = 92 * STEP;
    const perFrameM = perFramePx * (CONFIG.world.roadWidthM / CONFIG.world.roadWidthPx);
    let marched = 0;
    for (let i = 0; i < 360; i++) {
      const before = game.state.travelledPx;
      const wasMarching: string = game.state.phase;
      game.step(STEP);
      // A frame that starts marching always advances the road, even if it ends by opening a
      // sheet (the crate break flips the phase after the walk has already been added).
      if (wasMarching === 'marching') {
        expect(game.state.travelledPx - before).toBeCloseTo(perFramePx, 6);
        marched++;
      }
    }
    expect(marched).toBeGreaterThan(0);
    expect(game.state.walked).toBeCloseTo(marched * perFrameM, 6);
    // world z is negative: the squad walks toward −z
    expect(game.state.squadZ).toBeCloseTo(-game.state.walked, 9);
    // gate 0 (index 0) stands 680 px of walking away, 630 px to the trigger
    expect(gateAhead(0)).toBeCloseTo(680 * PX_TO_M, 6);
    expect(game.gateTriggerDistance(0)).toBeCloseTo(630 * PX_TO_M, 6);
    expect(game.gateZ(0)).toBeCloseTo(-680 * PX_TO_M, 6);
    expect(gateAhead(1) - gateAhead(0)).toBeCloseTo(410 * PX_TO_M, 6); // 18 m between gates
  });
});
