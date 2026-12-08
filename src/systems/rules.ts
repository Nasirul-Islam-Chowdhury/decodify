/**
 * Pure gameplay rules for the Frozen Signal levels.
 *
 * Nothing in this file imports Phaser, so every rule here is unit tested in
 * plain Node (tests/unit/rules.test.ts). Scenes and entities call these
 * functions instead of re-implementing the maths.
 */

/* ------------------------------------------------------------ flip combo */

export const COMBO = {
  /** Flips needed in one chain before the speed boost kicks in. */
  flipsForBoost: 2,
  /** How long a chain survives on the ground without another flip, ms. */
  chainGraceMs: 1400,
  /** Boost length, ms. */
  boostMs: 3200,
  /** Run-speed multiplier while boosted. */
  boostSpeed: 1.3,
} as const;

/**
 * Tracks consecutive flips. A chain grows with every flip and expires when the
 * player stays grounded for `chainGraceMs` without flipping, or gets hurt.
 */
export class FlipCombo {
  chain = 0;
  private groundedMs = 0;
  private boostLeft = 0;

  /** Register a flip. Returns true when this flip (re)started the boost. */
  flip(): boolean {
    this.chain += 1;
    this.groundedMs = 0;
    if (this.chain >= COMBO.flipsForBoost) {
      this.boostLeft = COMBO.boostMs;
      return true;
    }
    return false;
  }

  tick(deltaMs: number, onGround: boolean): void {
    this.boostLeft = Math.max(0, this.boostLeft - deltaMs);
    if (this.chain === 0) return;
    this.groundedMs = onGround ? this.groundedMs + deltaMs : 0;
    if (this.groundedMs >= COMBO.chainGraceMs) this.chain = 0;
  }

  /** Getting hurt drops the chain and the boost. */
  break(): void {
    this.chain = 0;
    this.groundedMs = 0;
    this.boostLeft = 0;
  }

  get boosting(): boolean {
    return this.boostLeft > 0;
  }

  get speedMul(): number {
    return this.boosting ? COMBO.boostSpeed : 1;
  }
}

/* ------------------------------------------------------------ coin streak */

export const STREAK = { windowMs: 900, pitchStep: 0.07, maxPitch: 2 } as const;

/** Rising coin pitch: each coin inside the window is a semitone-ish higher. */
export class CoinStreak {
  count = 0;
  private lastAt = -Infinity;

  /** Register a pickup at `timeMs`; returns the playback pitch (1 = base). */
  collect(timeMs: number): number {
    this.count = timeMs - this.lastAt <= STREAK.windowMs ? this.count + 1 : 1;
    this.lastAt = timeMs;
    return Math.min(STREAK.maxPitch, 1 + (this.count - 1) * STREAK.pitchStep);
  }
}

/* ---------------------------------------------------------------- medals */

export type Medal = 'gold' | 'silver' | 'bronze';

export interface MedalThresholds {
  goldMs: number;
  silverMs: number;
}

export interface MedalInput {
  timeMs: number;
  deaths: number;
  /** Collected / available, 0..1. */
  coinRatio: number;
}

const ORDER: Medal[] = ['bronze', 'silver', 'gold'];

/**
 * Finishing always earns bronze. Time sets the base tier; three or more deaths
 * drop a tier, and gold additionally needs at least half the coins.
 */
export function calcMedal(input: MedalInput, t: MedalThresholds): Medal {
  let tier = input.timeMs <= t.goldMs ? 2 : input.timeMs <= t.silverMs ? 1 : 0;
  if (input.deaths >= 3) tier -= 1;
  if (tier === 2 && input.coinRatio < 0.5) tier = 1;
  return ORDER[Math.max(0, tier)];
}

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms));
  const m = Math.floor(total / 60000);
  const s = Math.floor((total % 60000) / 1000);
  const t = Math.floor((total % 1000) / 100);
  return `${m}:${String(s).padStart(2, '0')}.${t}`;
}

/* ------------------------------------------------------------ block/parry */

export const PARRY = {
  /** Press the shield key this close to impact for a parry, ms. */
  windowMs: 190,
} as const;

export type BlockOutcome = 'parry' | 'block' | 'hit';

/**
 * What happens when a projectile reaches the player.
 * `facingShot` is true when the player faces the incoming projectile.
 */
export function resolveBlock(o: {
  shieldHits: number;
  shieldHeld: boolean;
  msSincePress: number;
  facingShot: boolean;
}): BlockOutcome {
  if (o.shieldHits <= 0 || !o.shieldHeld || !o.facingShot) return 'hit';
  return o.msSincePress <= PARRY.windowMs ? 'parry' : 'block';
}

/** How a chaser's lunge from behind ends. */
export type StrikeOutcome = 'miss' | 'parry' | 'block' | 'hit';

/**
 * A chaser lunges after a short wind-up. The player has four fair answers:
 * get out of reach, flip over it, slide under it, or turn and raise a shield.
 * `dodged` is true when a flip or slide was started during the wind-up (or is
 * still protecting the player now).
 */
export function resolveStrike(o: {
  inReach: boolean;
  dodged: boolean;
  invulnerable: boolean;
  shieldHits: number;
  shieldHeld: boolean;
  msSincePress: number;
  facingChaser: boolean;
}): StrikeOutcome {
  if (!o.inReach || o.dodged || o.invulnerable) return 'miss';
  const guard = resolveBlock({
    shieldHits: o.shieldHits,
    shieldHeld: o.shieldHeld,
    msSincePress: o.msSincePress,
    facingShot: o.facingChaser,
  });
  return guard;
}

/* ------------------------------------------------------------------ chase */

export interface ChaseProfile {
  /** Speed when it is at the ideal distance, px/s. */
  baseSpeed: number;
  /** Never slower / faster than this, px/s. */
  minSpeed: number;
  maxSpeed: number;
  /** Distance it tries to hold behind the player, px. */
  holdGap: number;
  /** Extra px/s per px of gap beyond `holdGap` (rubber band). */
  catchUp: number;
  /** Gap at which it attacks, px. */
  strikeGap: number;
  /** Where it is put after an attack so the player can recover, px. */
  resetGap: number;
}

export const WOLF_CHASE: ChaseProfile = {
  baseSpeed: 232,
  minSpeed: 150,
  maxSpeed: 420,
  holdGap: 190,
  catchUp: 0.9,
  strikeGap: 46,
  resetGap: 250,
};

export const SHADOW_CHASE: ChaseProfile = {
  baseSpeed: 222,
  minSpeed: 140,
  maxSpeed: 400,
  holdGap: 230,
  catchUp: 0.8,
  strikeGap: 54,
  resetGap: 280,
};

/**
 * A chaser always stays behind the player. It closes in steadily (base speed
 * is just under a full run) and speeds up when the player pulls far ahead, so
 * it is never left off-screen and never teleports.
 */
export function chaserSpeed(gap: number, p: ChaseProfile): number {
  const speed = p.baseSpeed + (gap - p.holdGap) * p.catchUp;
  return Math.min(p.maxSpeed, Math.max(p.minSpeed, speed));
}

/** 0 (far) .. 1 (about to strike). Drives the vignette and the heartbeat. */
export function dangerLevel(gap: number, p: ChaseProfile): number {
  const far = p.holdGap * 1.5;
  return Math.min(1, Math.max(0, (far - gap) / (far - p.strikeGap)));
}

/* ------------------------------------------------------------------- race */

export interface RacerProgress {
  id: string;
  x: number;
  /** Set once the racer crosses the line; earlier is better. */
  finishedAtMs?: number;
}

/** Finished racers first (by time), then by distance covered. */
export function rankRacers(racers: RacerProgress[]): string[] {
  return [...racers]
    .sort((a, b) => {
      const af = a.finishedAtMs !== undefined;
      const bf = b.finishedAtMs !== undefined;
      if (af && bf) return (a.finishedAtMs as number) - (b.finishedAtMs as number);
      if (af !== bf) return af ? -1 : 1;
      return b.x - a.x;
    })
    .map((r) => r.id);
}

export function raceProgress(x: number, startX: number, finishX: number): number {
  if (finishX <= startX) return 1;
  return Math.min(1, Math.max(0, (x - startX) / (finishX - startX)));
}

export function ordinal(n: number): string {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

/* -------------------------------------------------------- sky coin letters */

const FONT: Record<string, string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  G: ['.####', '#....', '#....', '#.###', '#...#', '#...#', '.###.'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  N: ['#...#', '##..#', '#.#.#', '#.#.#', '#..##', '#...#', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
};

/** Cell offsets (in letter cells) for a word drawn in a 5x7 pixel font. */
export function textCells(text: string): Array<{ cx: number; cy: number }> {
  const cells: Array<{ cx: number; cy: number }> = [];
  [...text.toUpperCase()].forEach((char, index) => {
    const glyph = FONT[char];
    if (!glyph) return;
    glyph.forEach((row, cy) => {
      [...row].forEach((cell, cx) => {
        if (cell === '#') cells.push({ cx: index * 6 + cx, cy });
      });
    });
  });
  return cells;
}
