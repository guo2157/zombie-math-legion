/**
 * Binds game events to the AudioKit. Kept out of `main.ts` so the mapping ("a kill is a kill
 * sound, a breach is a bite") is one readable table instead of callbacks scattered through the
 * wiring, and so nothing in the rules layer ever imports an audio class.
 */

import type { AudioKit } from '../audio/AudioKit';
import type { Game } from '../app/Game';

export function wireAudio(game: Game, audio: AudioKit): () => void {
  const offs: Array<() => void> = [];

  offs.push(
    game.bus.on('combat', (r) => {
      // One sound per event, not per bullet: 60 volleys a second must not become 60 reports.
      if (r.volleys > 0) audio.play('shoot');
      if (r.kills > 0) audio.play('kill');
      if (r.armorBreaks > 0) audio.play('armorBreak');
      if (r.breaches > 0) audio.play('bite');
      if (r.shotHits > 0) audio.play('hurt');
      if (r.foeShots > 0) audio.play('foeShot');
      // A crate exploding is the one moment the player spent real aim on: give it its own cue.
      if (r.crateBreaks.length > 0) audio.play('crateBreak');
    }),
  );

  offs.push(
    game.bus.on('phase', (phase) => {
      switch (phase) {
        case 'question':
          audio.play('ui');
          break;
        case 'battle':
          // The finale gets its own sting; the marching loop keeps playing underneath.
          audio.play('start');
          break;
        case 'clear':
          audio.play('levelClear');
          break;
        case 'won':
          audio.play('win');
          break;
        case 'lost':
          audio.play('lose');
          break;
        default:
          break;
      }
    }),
  );

  offs.push(
    game.bus.on('gatesPassed', () => {
      // Gate answered correctly — the reinforcement fanfare. Wrong answers never reach here
      // (the sheet just stays open), so this can only ever be the good outcome.
      audio.play('right');
    }),
  );

  let lastArmy = game.state.army;
  offs.push(
    game.bus.on('army', (army) => {
      // The pop rides the head-count change, not the gate: a minus gate is still a correct
      // answer, but it must not sound like a reward.
      const delta = army - lastArmy;
      lastArmy = army;
      if (delta > 0) audio.play('gain');
      else if (delta < 0) audio.play('loss');
    }),
  );

  return () => {
    for (const off of offs) off();
  };
}
