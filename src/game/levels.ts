import type { LevelDef } from './LevelManager';

// Levels are data, not code: generated from the shipped build's GATES/LEVELS tables and
// locked by tests/levels.test.ts.
import level01 from '../../levels/level-01.json';
import level02 from '../../levels/level-02.json';
import level03 from '../../levels/level-03.json';
import level04 from '../../levels/level-04.json';
import level05 from '../../levels/level-05.json';
import level06 from '../../levels/level-06.json';
import level07 from '../../levels/level-07.json';

export const LEVELS: readonly LevelDef[] = [level01, level02, level03, level04, level05, level06, level07] as unknown as LevelDef[];
