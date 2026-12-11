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

/** Stand still and shoot: the crates break under the volley, then the sheet opens. */
function shootCrates(game: Game, maxSeconds = 12): void {
  for (let i = 0; i < maxSeconds * 60; i++) {
    if (game.state.phase === 'question') return;
    game.step(STEP);
  }
  throw new Error(`crates never broke (phase=${game.state.phase})`);
}

function reachGate(game: Game, maxSeconds = 30): void {
  for (let i = 0; i < maxSeconds * 60; i++) {
    if (game.combat.crateGate >= 0 || game.state.phase === 'question') return;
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

  it('stands one crate in front of the squad and stops the march', () => {
    for (let run = 0; run < 8; run++) {
      const game = newGame();
      reachGate(game);
      const crates = game.combat.crates;
      // One crate, not a pair.
      expect(crates).toHaveLength(1);
      // Random lane position, but always inside reach.
      expect(Math.abs(crates[0]!.x - 180)).toBeLessThanOrEqual(66);
      // Ahead of the squad's silhouette, not on the old 50 px gate line.
      expect(crates[0]!.y).toBe(260);
      expect(game.state.phase).toBe('marching');
      // Standing at the crate is what stops the march.
      const walked = game.state.travelledPx;
      for (let i = 0; i < 60; i++) game.step(STEP);
      expect(game.state.travelledPx).toBe(walked);
    }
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

  it('stacks crates at random lane positions across gates', () => {
    const xs = new Set<number>();
    for (let g = 0; g < 6; g++) {
      const run = new Game({ levels: LEVELS });
      run.startLevel(0, 0);
      reachGate(run);
      const crate = run.combat.crates[0];
      if (crate) xs.add(Math.round(crate.x));
    }
    // Random, not a fixed pair: six independent runs must not all land on one x.
    expect(xs.size).toBeGreaterThan(1);
  });

  it('reveals one of the gate pair, chosen by the crate, not by the squad', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 24; i++) {
      const game = newGame();
      reachGate(game);
      // Aim at the crate so it is actually shot: a crate nobody hits proves nothing.
      const c = game.combat.crates[0];
      if (c) game.aim((c.x - 180) * (5 / 274));
      shootCrates(game);
      const q = game.state.question;
      if (q) seen.add(`${q.op}${q.b}`);
    }
    // +4 and +5 are the gate's pair; both must be reachable from the same lane position.
    expect([...seen].sort()).toEqual(['+4', '+5']);
  });

  it('charges nothing for standing at a crate, even when the squad cannot hit it', () => {
    // The guarantee is about the *hold*, not the approach: seed zombies are placed by luck, so
    // a bite on the walk in is not a contract violation. What must never happen is the squad
    // bleeding while it stands at a crate it cannot reach.
    const game = newGame();
    game.aim(-2); // worst case: the crate may be out of the volley's reach from here
    reachGate(game);
    const atGate = game.state.army;
    const kills = game.state.kills;
    for (let i = 0; i < 60 * 8; i++) {
      if (game.state.phase === 'question') break; // the crate broke under the volley
      game.step(STEP);
    }
    // Either outcome is fine — the squad standing there must cost nothing. Whether the box
    // breaks in 8 s depends on the random lane position, which is not what this test is about.
    // `kills` standing still proves the horde was not eating the squad either.
    expect(game.state.army).toBe(atGate);
    expect(game.state.kills).toBe(kills);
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

  it('clears level 1 after four correct crates and carries reinforcements', () => {
    const game = newGame();
    for (let i = 0; i < 60 * 120 && game.state.phase !== 'clear'; i++) {
      if (game.state.phase === 'question') clearQuestion(game);
      else game.step(STEP);
    }
    const s = game.snapshot();
    expect(s.phase).toBe('clear');
    expect(s.gatesDone).toBe(4);
    expect(s.score).toBe(s.army * 10 + s.levelKills * 2);

    const before = game.state.army;
    expect(game.nextLevel()).toBe(true);
    const next = game.snapshot();
    expect(next.level).toBe(1);
    expect(next.army).toBe(8 + Math.min(6, Math.floor(before / 6)));
    expect(next.gatesDone).toBe(0);
  });

  it('maps world distance to the legacy walking speed', () => {
    const game = newGame();
    for (let i = 0; i < 360; i++) game.step(STEP); // 6 s, before the first gate opens
    // legacy marching speed is 92 px/s; the px→m factor comes from the world scale config
    const expected = 92 * 6 * (CONFIG.world.roadWidthM / CONFIG.world.roadWidthPx);
    expect(game.state.walked).toBeCloseTo(expected, 3);
    // world z is negative: the squad walks toward −z
    expect(game.state.squadZ).toBeCloseTo(-game.state.walked, 9);
    expect(game.state.phase).toBe('marching');
    // gate 0 (index 0) stands 680 px of walking away, 630 px to the trigger
    expect(gateAhead(0)).toBeCloseTo(680 * PX_TO_M, 6);
    expect(game.gateTriggerDistance(0)).toBeCloseTo(630 * PX_TO_M, 6);
    expect(game.gateZ(0)).toBeCloseTo(-680 * PX_TO_M, 6);
    expect(gateAhead(1) - gateAhead(0)).toBeCloseTo(410 * PX_TO_M, 6); // 18 m between gates
  });
});
