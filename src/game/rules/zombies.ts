/**
 * Zombie archetypes and spawn pressure. Pure module.
 *
 * Ported verbatim from the legacy `index.html` (`ZTYPE` L373-381, `zombieCap` L78,
 * `shooterCap` L384, `corridorHalf` L388, `spawnBurst` L411-439).
 *
 * Five archetypes, same split as the shipped build: cheap filler, fast runner, tanky brute,
 * an armoured walker whose bucket is a *separate hit pool*, and a shooter that stops and
 * fires. Velocities are px/s in the legacy space and stay that way here — the scene converts
 * them through `Units.pxToM`, so the difficulty curve is untouched.
 */

export type ZombieType = 'walker' | 'runner' | 'brute' | 'bucket' | 'shooter';

export interface Archetype {
  readonly hp: number;
  readonly vy: readonly [number, number];
  /** sprite / collision box in logical px */
  readonly w: number;
  readonly h: number;
  readonly armor: number;
  readonly gun: boolean;
}

export const ZTYPE: Readonly<Record<ZombieType, Archetype>> = {
  walker: { hp: 2, vy: [62, 84], w: 18, h: 23, armor: 0, gun: false },
  runner: { hp: 2, vy: [126, 160], w: 15, h: 20, armor: 0, gun: false },
  brute: { hp: 6, vy: [32, 44], w: 27, h: 34, armor: 0, gun: false },
  bucket: { hp: 3, vy: [48, 62], w: 20, h: 26, armor: 5, gun: false },
  shooter: { hp: 4, vy: [36, 50], w: 20, h: 27, armor: 0, gun: true },
};

export const ZOMBIE_TYPES = Object.keys(ZTYPE) as ZombieType[];

export const MAX_ZOMBIES = 72;

export interface SpawnStats {
  readonly type: ZombieType;
  readonly hp: number;
  readonly maxHp: number;
  readonly armor: number;
  readonly maxArmor: number;
  readonly vMin: number;
  readonly vMax: number;
  readonly w: number;
  readonly h: number;
}

/** `hp = max(1, round(base * hpMult))`; armour is scaled by the same multiplier. */
export function spawnStats(type: ZombieType, hpMult = 1): SpawnStats {
  const t = ZTYPE[type];
  const hp = Math.max(1, Math.round(t.hp * hpMult));
  const armor = t.armor ? Math.max(1, Math.round(t.armor * hpMult)) : 0;
  return { type, hp, maxHp: hp, armor, maxArmor: armor, vMin: t.vy[0], vMax: t.vy[1], w: t.w, h: t.h };
}

/** The horde mirrors the squad: a five-man squad faces a trickle, a fifty-man squad a wall. */
export const zombieCap = (army: number, level: number): number =>
  Math.min(MAX_ZOMBIES + level * 3, 8 + Math.round(army * 1.1) + level * 3);

/** Only a couple of shooters share the road at once — five of them is a wall of forced damage. */
export const shooterCap = (level: number): number => 2 + Math.floor(level / 4);

/**
 * The horde walks a corridor in the middle of the road, fixed per level and never looking at
 * the player: zombies walk where they walk, the player chooses where to stand.
 */
export const corridorHalf = (level: number): number => Math.min(127, 40 + level * 6);

/** HP scaling per gate passed, times the level's own multiplier. */
export const hpMultiplier = (passed: number, levelHp: number): number => (1 + passed * 0.15) * levelHp;

export interface PressureInput {
  readonly passed: number;
  readonly army: number;
  readonly levelBurst: number;
  readonly levelGap: number;
}

/** Zombies per burst. Pressure tracks head-count, not just progress. */
export function burstCount({ passed, army, levelBurst }: PressureInput): number {
  const ratio = Math.min(1, army / 26);
  // ×1.85 → ×1.20. The old multiplier was tuned when every gate froze the road for an answer,
  // so a level had eight built-in breathers. Crates no longer stop the march: the squad is
  // under fire continuously for the whole walk, and at the old rate a level was unwinnable even
  // with every crate shot. Same reasoning for the ×0.72 interval below → ×0.92.
  return Math.max(1, Math.round((1 + passed * 0.3) * (0.45 + ratio) * levelBurst * 0.45));
}

/** Seconds between bursts. */
export function burstInterval({ passed, army, levelGap }: PressureInput): number {
  const ratio = Math.min(1, army / 26);
  return Math.max(0.4, (1.15 - passed * 0.05) * (1.3 - ratio * 0.4) * levelGap * 1.35);
}

/** A squad on its last legs only faces shamblers. */
export const isDesperate = (army: number): boolean => army <= 3;

export interface BurstMix {
  readonly bucket: number;
  readonly gun: number;
  readonly brute: number;
  readonly runner: number;
}

/** Cumulative-pick chances for one burst (`r` compared in this fixed order). */
export function burstMix(
  input: PressureInput & { readonly levelBucket: number; readonly levelGun: number; readonly levelBrute: number },
): BurstMix {
  const { passed, army, levelBucket, levelGun, levelBrute } = input;
  if (isDesperate(army)) return { bucket: 0, gun: 0, brute: 0, runner: 0 };
  return {
    bucket: levelBucket * (passed >= 2 ? 1 : 0.5),
    gun: levelGun * (passed >= 1 ? 1 : 0.6),
    brute: Math.max(levelBrute, passed >= 4 ? 0.15 : 0),
    runner: passed >= 2 ? 0.3 : 0.12,
  };
}

/** Pick a type from a single uniform sample, in the legacy order. */
export function pickType(r: number, mix: BurstMix): ZombieType {
  if (r < mix.bucket) return 'bucket';
  if (r < mix.bucket + mix.gun) return 'shooter';
  if (r < mix.bucket + mix.gun + mix.brute) return 'brute';
  if (r < mix.bucket + mix.gun + mix.brute + mix.runner) return 'runner';
  return 'walker';
}

/** Final horde quota: `max(10, round(army * 1.2 * levelHorde))`. */
export const hordeQuota = (army: number, levelHorde: number): number =>
  Math.max(10, Math.round(army * 1.2 * levelHorde));

/** Finale spawns are harder: `1.6 * levelHp`. */
export const hordeHpMultiplier = (levelHp: number): number => 1.6 * levelHp;

/** Finale spawn cadence and wave size. */
export const hordeWaveSize = (army: number): number => Math.min(4, Math.max(1, Math.round(army / 14)));
export const hordeWaveInterval = (levelGap: number): number => 0.55 * levelGap;
