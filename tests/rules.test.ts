import { describe, expect, it } from 'vitest';
import { affordableOp, applyOp, armyPoints, gateValue, makeQuestion, MAX_ANSWER_DIGITS } from '../src/game/rules/math';
import { battleReady, battleWon, resolveOutcome } from '../src/game/rules/battle';
import { lineBreached, tradeAtLine } from '../src/game/rules/line';
import { MAX_LEVEL_BONUS, reinforcementBonus, ScoreLedger } from '../src/game/rules/score';

/**
 * The seven self-tests that shipped inside `logic.js`, ported one-for-one.
 * If any of these changes behaviour, the game's difficulty changes with it.
 */
describe('gate arithmetic (legacy logic.js self-tests)', () => {
  it('asks "5 + 5 = ?" for +5 on an army of 5, "12 − 5 = ?" for −5 on 12', () => {
    const add = makeQuestion(5, '+5');
    const sub = makeQuestion(12, '−5');
    expect(add.answer).toBe(10);
    expect(add.text).toBe('5 + 5 = ?');
    expect(sub.answer).toBe(7);
    expect(sub.op).toBe('−');
  });

  it('only a correct answer applies the gate', () => {
    expect(applyOp('+5', 5)).toBe(10);
    expect(applyOp('−5', 12)).toBe(7);
  });

  it('never drops below 0 or above 999', () => {
    expect(applyOp('−9', 4)).toBe(0);
    expect(applyOp('+9', 999)).toBe(999);
    expect(armyPoints(0)).toBe(0);
  });

  it('flips an unaffordable minus gate into a plus', () => {
    expect(affordableOp('−9', 4)).toBe('+9');
    expect(affordableOp('−9', 10)).toBe('−9');
    expect(affordableOp('+4', 0)).toBe('+4');
  });

  it('reads the gate value from the operator', () => {
    expect(gateValue('+12')).toBe(12);
    expect(gateValue('−7')).toBe(7);
    expect(MAX_ANSWER_DIGITS).toBe(3);
  });
});

describe('final clash, line and survivors', () => {
  it('starts only after all gates passed and the last one left the arena', () => {
    expect(battleReady(false, 641)).toBe(false);
    expect(battleReady(true, 640)).toBe(false);
    expect(battleReady(true, 641)).toBe(true);
  });

  it('trades one soldier per breach, never below zero', () => {
    expect(lineBreached(499, 500)).toBe(false);
    expect(lineBreached(500, 500)).toBe(true);
    expect(tradeAtLine(5, 1)).toBe(4);
    expect(tradeAtLine(1, 1)).toBe(0);
    expect(tradeAtLine(0, 3)).toBe(0);
  });

  it('wins only with more survivors than the horde', () => {
    expect(battleWon(20, 0)).toBe(true);
    expect(battleWon(0, 20)).toBe(false);
    expect(battleWon(0, 0)).toBe(false);
    expect(resolveOutcome(0, 10, true, 700, true)).toBe('loss');
    expect(resolveOutcome(20, 0, true, 700, true)).toBe('win');
    expect(resolveOutcome(5, 10, false, 0, false)).toBeNull();
  });
});

describe('scoring', () => {
  it('banks a level exactly once, 10 per survivor + 2 per kill', () => {
    const ledger = new ScoreLedger();
    expect(ledger.bank(0, 12, 40)).toBe(true);
    expect(ledger.bank(0, 12, 40)).toBe(false);
    expect(ledger.score).toBe(12 * 10 + 40 * 2);
    ledger.bank(1, 5, 10);
    expect(ledger.score).toBe(120 + 80 + 50 + 20);
  });

  it('carries reinforcements capped at six', () => {
    expect(reinforcementBonus(5)).toBe(0);
    expect(reinforcementBonus(35)).toBe(5);
    expect(reinforcementBonus(84)).toBe(MAX_LEVEL_BONUS);
  });
});
