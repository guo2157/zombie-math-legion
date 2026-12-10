/**
 * Arithmetic rules — the whole lesson of the game.
 *
 * Ported verbatim (semantics included) from the legacy `logic.js`: a gate is "+5" / "−4",
 * the sign is the only operator a primary-school player needs, and a wrong answer never
 * costs soldiers. The minus sign is U+2212, exactly like the legacy build, so level data
 * and rendered labels stay byte-compatible.
 *
 * Pure module: no imports, no randomness, no clock, no three.js.
 */

export const ARMY_MIN = 0;
export const ARMY_MAX = 999;

/** A gate operator: `+n` or `−n` (U+2212 minus). */
export type GateOp = `+${number}` | `−${number}`;

export interface Question {
  /** army size when the gate was touched */
  readonly a: number;
  /** gate value */
  readonly b: number;
  /** '+' or '−' (U+2212) */
  readonly op: '+' | '−';
  readonly answer: number;
  readonly text: string;
}

/** The army is also the health bar, so it can never be negative. */
export const armyPoints = (army: number): number => Math.max(ARMY_MIN, army);

export const isMinusOp = (op: GateOp): boolean => op.startsWith('−');

export const gateValue = (op: GateOp): number => Number(op.slice(1));

/**
 * Apply a gate operator: clamped to [0, 999]. This is the *only* place an answer becomes
 * a head-count change, so a gate can never push the squad below zero or past the cap.
 */
export function applyOp(op: GateOp, n: number): number {
  const v = gateValue(op);
  const raw = isMinusOp(op) ? n - v : n + v;
  return Math.max(ARMY_MIN, Math.min(ARMY_MAX, raw));
}

/**
 * The question shown when the squad touches a gate: "12 + 5 = ?".
 * Answer is the unclamped arithmetic result (legacy behaviour: 2 − 5 asks for −3, which the
 * keypad cannot express — which is why a minus gate the squad cannot afford flips to plus).
 */
export function makeQuestion(army: number, op: GateOp): Question {
  const v = gateValue(op);
  const plus = !isMinusOp(op);
  return {
    a: army,
    b: v,
    op: plus ? '+' : '−',
    answer: plus ? army + v : army - v,
    text: `${army} ${plus ? '+' : '−'} ${v} = ?`,
  };
}

/** Answer check. Kept separate from `applyOp` so a UI can validate without mutating. */
export const isCorrectAnswer = (q: Question, value: number): boolean => value === q.answer;

/**
 * A minus gate the squad cannot afford becomes an addition.
 * Reason (legacy `openQuestion`): the keypad has no minus key and a child should never be
 * asked for a negative army. Returns the (possibly flipped) operator.
 */
export function affordableOp(op: GateOp, army: number): GateOp {
  if (!isMinusOp(op)) return op;
  if (army > gateValue(op)) return op;
  return `+${gateValue(op)}` as GateOp;
}

/** 3-digit cap on the keypad, mirrored here so rules and UI agree. */
export const MAX_ANSWER_DIGITS = 3;
