import {
  ZTYPE,
  spawnStats,
  zombieCap,
  shooterCap,
  corridorHalf,
  hpMultiplier,
  burstCount,
  burstInterval,
  burstMix,
  pickType,
  hordeQuota,
  hordeHpMultiplier,
  hordeWaveSize,
  hordeWaveInterval,
  type ZombieType,
} from '../rules/zombies';
import { squadSlots, squadCenter } from '../rules/formation';
import { tradeAtLine, lineBreached, LEGACY_LINE_Y } from '../rules/line';
import { crateAt, makeCrate, CRATE, type Crate } from '../rules/crates';
import type { LevelDef } from '../LevelManager';
import { PX_TO_M } from '../../app/GameConfig';

/**
 * The combat simulation. Pure module: no three.js, no DOM, no clock — `Game` drives it with
 * `step(dt)` and owns the army; the view only reads `zombies` / `bullets` / `foes`.
 *
 * Ported verbatim from the legacy build (`index.html` L368-670): every constant, formula and
 * ordering decision below exists there. Positions stay in the legacy logical pixel space
 * (360×640, y grows downward, the squad apex sits at y=520) so the difficulty curve is
 * untouched; the scene converts through `Units` when it draws.
 */

export const BULLET_SPD = 430;
export const MAX_VOLLEY = 64;
export const BULLET_CAP = 320;
/** Legacy slots cap: the formation is computed for at most 84 men. */
export const SQUAD_SLOT_CAP = 84;
/** Legacy canvas width; volley bullets spawn clamped to 10…W−10. */
const LEGACY_W = 360;
/** A shooter's bullet costs one soldier if it lands within this radius of the squad centre. */
export const FOE_HIT_PX = 27;

export interface ZombieEntity {
  readonly id: number;
  readonly type: ZombieType;
  x: number;
  y: number;
  readonly vy: number;
  readonly limit: number;
  hp: number;
  readonly maxHp: number;
  armor: number;
  readonly maxArmor: number;
  readonly big: boolean;
  readonly gun: boolean;
  cd: number;
  flash: number;
  sway: number;
  hurt: number;
  readonly step: number;
  dead: boolean;
}

export interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  dead: boolean;
}

export interface FoeBullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dead: boolean;
}

export interface CombatContext {
  readonly army: number;
  /** player lane position in legacy px (180 = road centre) */
  readonly squadPx: number;
  /** squad apex in legacy px y — the anchor every road object's screen y is measured from */
  readonly squadPxY: number;
  /** squad world z (negative: it walks toward −z) */
  readonly squadZ: number;
  readonly levelIndex: number;
  readonly level: LevelDef;
  readonly passed: number;
  readonly battle: boolean;
}

export interface CombatResult {
  /** army after this step (line trades and shooter hits applied) */
  army: number;
  kills: number;
  levelKills: number;
  /** zombies that traded a soldier at the line */
  breaches: number;
  /** shooter bullets that landed on the squad */
  shotHits: number;
  /** bucket armours broken this step */
  armorBreaks: number;
  /** rifle volleys that left the line this step (the audio layer wants this, not the array) */
  volleys: number;
  /** enemy shots fired this step */
  foeShots: number;
  /** crates shot open this step, by side — the only way a gate's operator is ever applied */
  crateBreaks: { index: number; side: 0 | 1 }[];
  /** crates the squad walked past without opening: no question, no head-count change */
  crateMisses: number[];
}

function filterInPlace<T>(list: T[], keep: (item: T) => boolean): void {
  let w = 0;
  for (let i = 0; i < list.length; i++) {
    const item = list[i]!;
    if (keep(item)) list[w++] = item;
  }
  list.length = w;
}

/**
 * How far past the squad a crate has to be before it counts as missed (legacy px).
 *
 * One crate face: once its centre is level with the front rank the box is behind the guns and
 * unreachable anyway, so this is the last frame at which it can still be opened.
 */
const CRATE_PASS_PX = CRATE.halfHPx;

/** Deterministic RNG for tests (mulberry32); the game itself uses `Math.random`. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class CombatSim {
  readonly zombies: ZombieEntity[] = [];
  /**
   * Every crate still standing on the road ahead of the squad. A crate is scenery, not a toll
   * gate: it never stops the march, and one the squad walks past is gone for good.
   */
  readonly crates: Crate[] = [];
  readonly bullets: Bullet[] = [];
  readonly foes: FoeBullet[] = [];
  /** Muzzle-flash timer, read by the view. */
  muzzle = 0;
  hordeSpawned = 0;
  hordeTotal = 0;

  private fireTimer = 0;
  private spawnTimer = 0;
  private nextId = 0;

  constructor(private readonly rng: () => number = Math.random) {}

  /** Enemies still standing plus the unspent finale quota (legacy `enemies`). */
  get enemies(): number {
    let alive = 0;
    for (const z of this.zombies) if (!z.dead) alive++;
    return Math.max(0, this.hordeTotal - this.hordeSpawned) + alive;
  }

  /** The finale is spent when every quota zombie has been spawned. */
  get hordeDone(): boolean {
    return this.hordeSpawned >= this.hordeTotal;
  }

  /**
   * Put gate `index`'s crate on the road at world z `z`. Idempotent — the run calls it once when
   * the crate comes into range, and calling it again is a no-op.
   */
  armGate(index: number, z: number, hp?: number): void {
    if (this.crates.some((c) => c.gate === index)) return;
    this.crates.push(makeCrate(this.rng, index, z, hp));
  }

  /** Forget every crate (level change). */
  clearCrates(): void {
    this.crates.length = 0;
  }

  /** Crates still standing, nearest first — the HUD and the view both want this order. */
  get liveCrates(): readonly Crate[] {
    return this.crates.filter((c) => !c.broken && !c.missed);
  }

  /** New level: clear the field and pre-seed the road (legacy `seedHorde`). */
  reset(levelIndex: number, level: LevelDef, army: number): void {
    this.clearCrates();
    this.zombies.length = 0;
    this.bullets.length = 0;
    this.foes.length = 0;
    this.fireTimer = 0;
    this.spawnTimer = 0;
    this.muzzle = 0;
    this.hordeSpawned = 0;
    this.hordeTotal = 0;
    const n = 6 + levelIndex * 2;
    for (let i = 0; i < n; i++) {
      const r = this.rng();
      const type = levelIndex >= 1 && r < 0.12 ? 'bucket' : i % 5 === 0 ? 'runner' : 'walker';
      // Seeded zombies start well up the road, so the opening question (which decides the first
      // reinforcement) is asked and answered before any of them can reach the line. A seed
      // dropped near the line costs a soldier before the player has done anything.
      this.spawnZombie(type, -720 + this.rng() * 140, this.hordeX(levelIndex), army, levelIndex, undefined, level.hp);
    }
  }

  /** The finale starts: the quota is fixed from the army at this moment. */
  startHorde(army: number, level: LevelDef): void {
    this.hordeTotal = hordeQuota(army, level.horde);
    this.hordeSpawned = 0;
    this.spawnTimer = 0;
  }

  private hordeX(levelIndex: number): number {
    return 180 + (this.rng() * 2 - 1) * corridorHalf(levelIndex);
  }

  private spawnZombie(
    type: ZombieType,
    y: number,
    x: number,
    army: number,
    levelIndex: number,
    limit: number | undefined,
    hpMult: number,
  ): boolean {
    if (this.zombies.length >= zombieCap(army, levelIndex)) return false;
    // Only a couple of shooters share the road at once; a surplus demotes to a walker.
    if (
      type === 'shooter' &&
      this.zombies.filter((z) => !z.dead && z.type === 'shooter').length >= shooterCap(levelIndex)
    ) {
      type = 'walker';
    }
    const stats = spawnStats(type, hpMult);
    this.zombies.push({
      id: ++this.nextId,
      type,
      x,
      y,
      vy: stats.vMin + this.rng() * (stats.vMax - stats.vMin),
      limit: limit ?? LEGACY_LINE_Y + 4,
      hp: stats.hp,
      maxHp: stats.hp,
      armor: stats.armor,
      maxArmor: stats.armor,
      big: type === 'brute',
      gun: ZTYPE[type].gun,
      cd: 0.7 + this.rng() * 0.9,
      flash: 0,
      sway: this.rng() * 6.28,
      hurt: 0,
      step: this.rng() * 6.28,
      dead: false,
    });
    return true;
  }

  /** Marching pressure: one burst, types drawn from the cumulative mix. */
  private spawnBurst(ctx: CombatContext): void {
    const { army, level, levelIndex, passed } = ctx;
    const count = burstCount({ passed, army, levelBurst: level.burst, levelGap: level.gap });
    const mix = burstMix({
      passed,
      army,
      levelBurst: level.burst,
      levelGap: level.gap,
      levelBucket: level.bucket,
      levelGun: level.gun,
      levelBrute: level.brute,
    });
    const hpMult = hpMultiplier(passed, level.hp);
    const yBase = -20 + this.rng() * 150;
    for (let i = 0; i < count; i++) {
      const type = pickType(this.rng(), mix);
      this.spawnZombie(type, yBase + this.rng() * 22, this.hordeX(levelIndex), army, levelIndex, undefined, hpMult);
    }
  }

  /** Finale wave: its own type mix, harder HP, counted against the quota. */
  private spawnWave(ctx: CombatContext): void {
    const { army, level, levelIndex } = ctx;
    const left = this.hordeTotal - this.hordeSpawned;
    const n = Math.min(hordeWaveSize(army), left);
    for (let i = 0; i < n; i++) {
      const r = this.rng();
      const bq = levelIndex === 0 ? 0 : 0.1 + (levelIndex - 1) * 0.02;
      const gq = level.gun;
      const br = 0.15;
      const rq = 0.3;
      const type =
        r < bq
          ? 'bucket'
          : r < bq + gq
            ? 'shooter'
            : r < bq + gq + br
              ? 'brute'
              : r < bq + gq + br + rq
                ? 'runner'
                : 'walker';
      if (
        this.spawnZombie(
          type,
          -20 - this.rng() * 70,
          this.hordeX(levelIndex),
          army,
          levelIndex,
          undefined,
          hordeHpMultiplier(level.hp),
        )
      ) {
        this.hordeSpawned++;
      }
    }
  }

  /** One man, one bullet, straight up from his slot. Returns how many fired. */
  private fireVolley(ctx: CombatContext): number {
    const slots = squadSlots(Math.min(ctx.army, SQUAD_SLOT_CAP));
    const cx = squadCenter(slots, ctx.squadPx);
    const n = Math.min(slots.length, MAX_VOLLEY);
    for (let i = 0; i < n; i++) {
      const s = slots[i]!;
      const bx = Math.max(10, Math.min(LEGACY_W - 10, cx + s.x));
      this.bullets.push({ x: bx, y: s.y - 10, vx: 0, vy: -BULLET_SPD, t: 1.2, dead: false });
    }
    if (this.bullets.length > BULLET_CAP) this.bullets.splice(0, this.bullets.length - BULLET_CAP);
    this.muzzle = 0.07;
    return n;
  }

  /**
   * Advance the simulation one step. `halted` reproduces the legacy early-return: on the
   * frame a gate opens its question the volley still fires (it runs before the gate check in
   * the legacy update), but nothing else moves.
   */
  step(dt: number, ctx: CombatContext, halted = false): CombatResult {
    const result: CombatResult = {
      army: ctx.army,
      kills: 0,
      levelKills: 0,
      breaches: 0,
      shotHits: 0,
      armorBreaks: 0,
      volleys: 0,
      foeShots: 0,
      crateBreaks: [],
      crateMisses: [],
    };

    for (const c of this.crates) c.flash = Math.max(0, c.flash - dt);
    this.muzzle = Math.max(0, this.muzzle - dt);
    this.fireTimer -= dt;
    if (this.fireTimer <= 0) {
      result.volleys++;
      this.fireVolley(ctx);
      this.fireTimer = ctx.battle ? 0.12 : Math.max(0.24, 0.85 - ctx.army * 0.011);
    }
    if (halted) return result;

    // Crates are anchored to the road, so their hit boxes have to be re-derived from how far
    // ahead of the squad they currently are. A crate the squad has walked level with is gone:
    // the march never stops for one, so missing it is a real loss rather than a delay.
    for (const c of this.crates) {
      if (c.broken || c.missed) continue;
      // Screen y grows downward: a crate still ahead of the squad has y < apex, and it is only
      // missed once it has drifted past the front rank (y > apex + half a face).
      c.y = ctx.squadPxY + (c.z - ctx.squadZ) / PX_TO_M;
      if (c.y > ctx.squadPxY + CRATE_PASS_PX) {
        c.missed = true;
        result.crateMisses.push(c.gate);
      }
    }

    if (!ctx.battle) {
      // Level start is a breather. Nobody walks in until the first gate has been answered, so
      // the opening question — which is also the first reinforcement — is never interrupted by
      // an unavoidable bite. (Before this guard, standing at the lane edge killed 3 of 5 men
      // before the first gate could even open.)
      if (ctx.passed >= 1) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this.spawnBurst(ctx);
          this.spawnTimer = burstInterval({
            passed: ctx.passed,
            army: ctx.army,
            levelBurst: ctx.level.burst,
            levelGap: ctx.level.gap,
          });
        }
      } else {
        this.spawnTimer = 0;
      }
    } else {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.hordeSpawned < this.hordeTotal) {
        this.spawnWave(ctx);
        this.spawnTimer = hordeWaveInterval(ctx.level.gap);
      }
    }

    // The squad centre is measured off the actual formation: the lane the horde walks into
    // is the lane the guns are standing in.
    const sq = squadSlots(Math.min(ctx.army, SQUAD_SLOT_CAP));
    const cx = squadCenter(sq, ctx.squadPx);

    // Zombies march straight down the road — no steering, no convergence on the player.
    for (const z of this.zombies) {
      if (z.y < z.limit) z.y += z.vy * dt;
      else z.sway += dt * 2;
      z.hurt = Math.max(0, z.hurt - dt);
    }

    // Shooters stop at range and fire at where the squad stands now: the only counter is
    // to move after the shot.
    for (const z of this.zombies) {
      if (!z.gun || z.dead) continue;
      z.flash = Math.max(0, z.flash - dt);
      if (z.y < 70 || z.y > LEGACY_LINE_Y - 96) continue;
      z.cd -= dt;
      if (z.cd <= 0) {
        z.cd = Math.max(2.2, 3.6 - ctx.levelIndex * 0.14) * (0.85 + this.rng() * 0.3);
        z.flash = 0.2;
        const spd = 185 + ctx.levelIndex * 6;
        const flight = Math.max(0.3, (LEGACY_LINE_Y - z.y) / spd);
        this.foes.push({ x: z.x, y: z.y - 16, vx: (cx - z.x) / flight, vy: spd, dead: false });
        result.foeShots++;
      }
    }

    // Foe bullets: one bullet, one soldier — the army is the health bar.
    for (const b of this.foes) {
      b.y += b.vy * dt;
      b.x += (b.vx || 0) * dt;
      if (b.y < LEGACY_LINE_Y - 16) continue;
      b.dead = true;
      if (Math.abs(b.x - cx) < FOE_HIT_PX) {
        result.army = tradeAtLine(result.army, 1);
        result.shotHits++;
      }
    }
    filterInPlace(this.foes, (b) => !b.dead);

    this.stepBullets(result, dt);

    // The line: any zombie that touches the squad trades one life for one soldier.
    for (const z of this.zombies) {
      if (!z.dead && lineBreached(z.y, LEGACY_LINE_Y)) {
        z.dead = true;
        result.army = tradeAtLine(result.army, 1);
        result.breaches++;
      }
    }

    filterInPlace(this.zombies, (z) => !z.dead && z.y < 620);
    filterInPlace(this.bullets, (b) => !b.dead && b.y > 60);
    return result;
  }

  /** Bullets in flight: crates first, then the horde. Shared by the hold and the march. */
  private stepBullets(result: CombatResult, dt: number): void {
    for (const b of this.bullets) {
      b.y += b.vy * dt;
      b.x += (b.vx || 0) * dt;
    }
    for (const b of this.bullets) {
      if (b.dead) continue;
      // Crates stand in front of the horde: a round that reaches a crate stops there.
      const crate = crateAt(this.crates, b.x, b.y);
      if (crate) {
        b.dead = true;
        crate.hp -= 1;
        crate.flash = 0.12;
        if (crate.hp <= 0 && !crate.broken) {
          crate.broken = true;
          // The operator is a reveal: the crate is blank, so the half of the gate's pair is
          // drawn here, at the moment of the break, not by where the squad happens to stand.
          result.crateBreaks.push({ index: crate.gate, side: this.rng() < 0.5 ? 0 : 1 });
        }
        continue;
      }
      for (const z of this.zombies) {
        if (z.dead) continue;
        const zt = ZTYPE[z.type];
        // The hit box is the sprite's real volume, so "hit" means "visually touched".
        const rx = zt.w * 0.72;
        const ry = zt.h * 0.62;
        if (Math.abs(b.x - z.x) < rx && Math.abs(b.y - z.y) < ry) {
          b.dead = true;
          if (z.armor > 0) {
            // The bucket is a separate hit pool: bullets ring off until it is gone.
            z.armor--;
            z.hurt = 0.12;
            if (z.armor === 0) result.armorBreaks++;
            break;
          }
          z.hp -= 1;
          z.hurt = 0.12;
          if (z.hp <= 0) {
            z.dead = true;
            result.kills++;
            result.levelKills++;
          }
          break;
        }
      }
    }
  }
}
