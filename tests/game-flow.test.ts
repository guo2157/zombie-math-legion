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

function runToQuestion(game: Game, maxSeconds = 30): void {
  for (let i = 0; i < maxSeconds * 60; i++) {
    if (game.state.phase === 'question') return;
    game.step(STEP);
  }
  throw new Error(`no question within ${maxSeconds}s (phase=${game.state.phase})`);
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
    expect(s.gatesTotal).toBe(8);
    expect(s.gates).toHaveLength(8);
  });

  it('opens the first gate after the shipped walking distance (~6.85 s)', () => {
    const game = newGame();
    runToQuestion(game);
    const s = game.snapshot();
    expect(s.phase).toBe('question');
    expect(s.question).not.toBeNull();
    // gate 0 is "+4 / +5"; standing at x=0 picks the right side (legacy px >= 180)
    expect(s.question!.a).toBe(5);
    expect(s.question!.op).toBe('+');
    expect(s.question!.b).toBe(5);
    expect(s.question!.text).toBe('5 + 5 = ?');
    expect(s.elapsed).toBeGreaterThan(6.5);
    expect(s.elapsed).toBeLessThan(7.2);
  });

  it('applies a correct answer and resumes marching after the hold', () => {
    const game = newGame();
    runToQuestion(game);
    const answer = game.state.question!.answer;
    expect(game.answer(answer)).toBe(true);
    expect(game.state.army).toBe(10);
    expect(game.state.phase).toBe('question'); // sheet stays up for QUESTION_HOLD
    for (let i = 0; i < Math.ceil(QUESTION_HOLD / STEP) + 2; i++) game.step(STEP);
    expect(game.state.phase).toBe('marching');
    expect(game.state.gatesDone).toBe(1);
  });

  it('keeps the sheet open until an answer arrives, no matter how much time passes', () => {
    const game = newGame();
    runToQuestion(game);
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
    runToQuestion(game);
    const before = game.state.army;
    expect(game.answer(before - 1)).toBe(false);
    expect(game.state.army).toBe(before);
    expect(game.state.phase).toBe('question');
    expect(game.state.gatesDone).toBe(0);
  });

  it('picks the left gate when the squad stands left of the centre line', () => {
    const game = newGame();
    game.aim(-2);
    runToQuestion(game);
    // gate 0 left operator is +4
    expect(game.state.question!.b).toBe(4);
  });

  it('leaves the opening question free of bites, even at the lane edge', () => {
    const game = newGame();
    game.aim(-2); // worst case: the guns point at the empty edge of the road
    const army = game.state.army;
    runToQuestion(game);
    expect(game.state.army).toBe(army);
    expect(game.state.kills).toBe(0);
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

  it('clears level 1 after eight correct gates and carries reinforcements', () => {
    const game = newGame();
    for (let i = 0; i < 60 * 120 && game.state.phase !== 'clear'; i++) {
      if (game.state.phase === 'question') clearQuestion(game);
      else game.step(STEP);
    }
    const s = game.snapshot();
    expect(s.phase).toBe('clear');
    expect(s.gatesDone).toBe(8);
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
