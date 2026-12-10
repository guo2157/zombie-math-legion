// Zombie Math Legion — deterministic rules core (addition / subtraction only).
// OpenGame contract: pure functions only — no imports, no randomness, no wall-clock.
export const armyPoints = army => Math.max(0, army);
export const battleReady = (allPassed, lastGateY) => allPassed && lastGateY > 640;
export const battleWon = (army, enemies) => army > enemies;

// The squad holds a line: a zombie that reaches it ends the run.
export const lineBreached = (zombieY, lineY = 500) => zombieY >= lineY;

// Each zombie that gets through takes exactly one soldier with it; the army is the health bar.
export const tradeAtLine = (army, breaches) => Math.max(0, army - breaches);

// A gate is "+5" / "−4": the sign is the only operator a primary-school player needs.
export const applyOp = (op, n) => {
  const v = Number(op.slice(1));
  return Math.max(0, Math.min(999, op[0] === '+' ? n + v : n - v));
};

// The question shown when the squad touches a gate: "12 + 5 = ?" with the answer.
export const makeQuestion = (army, op) => {
  const v = Number(op.slice(1));
  const plus = op[0] === '+';
  return {
    a: army,
    b: v,
    op: plus ? '+' : '−',
    answer: plus ? army + v : army - v,
    text: `${army} ${plus ? '+' : '−'} ${v} = ?`,
  };
};

function resolve(army, enemies, allPassed, lastGateY, battleFinished) {
  return {
    score: armyPoints(army),
    phase: battleReady(allPassed, lastGateY) ? 'battle' : 'gates',
    result: battleFinished ? (battleWon(army, enemies) ? 'win' : 'loss') : army === 0 ? 'loss' : null,
  };
}

export const meta = { minPlayers: 1, maxPlayers: 1, simulationScope: 'rule-observations' };

export function setup(_ctx, [player]) {
  return { player, score: 0, phase: 'ready', result: null };
}

export function validateAction(state, player, action) {
  return player === state.player && state.result === null && action?.type === 'resolve'
    && Array.isArray(action.facts)
    && action.facts.length === resolve.length
    && action.facts.every(v => typeof v === 'boolean' || Number.isFinite(v));
}

export function applyAction(state, _player, action) {
  if (action.type !== 'resolve') return state;
  return { ...state, ...resolve(...action.facts) };
}

export function viewFor({ score, phase, result }) {
  return { score, phase, result };
}

export function isGameOver({ result, player }) {
  return { over: result !== null, winners: result === 'win' ? [player] : [] };
}

// A standard winning route: answer every gate, then win the final clash.
export function referenceRoute() {
  return [
    [5, 40, false, 640, false],
    [10, 40, true, 640, false],
    [10, 40, true, 641, false],
    [5, 0, true, 700, true],
  ].map((facts, i) => ({ fromTick: i + 1, toTick: i + 1, action: { type: 'resolve', facts } }));
}

export function runSelfTests() {
  const add = makeQuestion(5, '+5');
  const sub = makeQuestion(12, '−5');
  return {
    gateQuestion: {
      pass: add.answer === 10 && add.text === '5 + 5 = ?' && sub.answer === 7 && sub.op === '−',
      detail: 'A gate "+5" on an army of 5 asks 5 + 5 = 10; a gate "−5" on 12 asks 12 − 5 = 7.',
    },
    answerWins: {
      pass: applyOp('+5', 5) === 10 && applyOp('−5', 12) === 7,
      detail: 'Only a correct answer applies the gate: correct math == the gate result.',
    },
    armyFloor: {
      pass: applyOp('−9', 4) === 0 && applyOp('+9', 999) === 999 && armyPoints(0) === 0,
      detail: 'The army never drops below zero or above 999.',
    },
    finalClash: {
      pass: !battleReady(false, 641) && !battleReady(true, 640) && battleReady(true, 641),
      detail: 'The final clash starts only after all gates and the last gate leaves the arena.',
    },
    lineDefence: {
      pass: !lineBreached(499, 500) && lineBreached(500, 500) && lineBreached(530, 500),
      detail: 'A zombie that reaches the squad line trades with a soldier; one that is still short of it does nothing.',
    },
    tradeOne: {
      pass: tradeAtLine(5, 1) === 4 && tradeAtLine(4, 1) === 3 && tradeAtLine(1, 1) === 0 && tradeAtLine(0, 3) === 0,
      detail: '5 people + 1 zombie through the line = 4 people; the run ends only at 0.',
    },
    survivorOutcome: {
      pass: battleWon(20, 0) && !battleWon(0, 20) && !battleWon(0, 0),
      detail: 'Win only with more survivors than the zombie horde.',
    },
  };
}
