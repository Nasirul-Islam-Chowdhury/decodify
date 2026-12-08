/**
 * Power-up lifecycle: grant -> active -> expire, plus replacement rules.
 *
 * Framework-free on purpose (unit tested in tests/unit/powerups.test.ts).
 *
 * Slots:
 *   - ride     one of cycle / skate / plane. A new ride replaces the old one,
 *              except that nothing replaces a plane in mid-flight.
 *   - lifebuoy a single stored rescue. A second one is not stacked.
 *   - shield   a number of hits. A new shield refills it to full.
 */

export type RideKind = 'cycle' | 'skate' | 'plane';
export type RewardKind = RideKind | 'lifebuoy' | 'shield';

export const REWARDS: RewardKind[] = ['lifebuoy', 'cycle', 'skate', 'plane', 'shield'];

export const POWER = {
  cycle: { durationMs: 9000, speed: 1.6, jump: 1.08 },
  skate: { durationMs: 10000, speed: 1.35, jump: 1 },
  /** The plane ends at a landing point, not on a timer. */
  plane: { durationMs: Infinity, speed: 1, jump: 1 },
  shieldHits: 3,
} as const;

export const REWARD_LABEL: Record<RewardKind, string> = {
  lifebuoy: 'LIFEBUOY',
  cycle: 'BICYCLE',
  skate: 'SKATEBOARD',
  plane: 'AEROPLANE',
  shield: 'SHIELD',
};

export interface GrantResult {
  accepted: boolean;
  /** The ride that was thrown away to make room, if any. */
  replaced: RideKind | null;
}

export class PowerUpState {
  ride: RideKind | null = null;
  rideLeftMs = 0;
  rideTotalMs = 0;
  lifebuoy = false;
  shieldHits = 0;

  grant(kind: RewardKind): GrantResult {
    if (kind === 'lifebuoy') {
      this.lifebuoy = true;
      return { accepted: true, replaced: null };
    }
    if (kind === 'shield') {
      this.shieldHits = POWER.shieldHits;
      return { accepted: true, replaced: null };
    }
    if (this.ride === 'plane') return { accepted: false, replaced: null };
    const replaced = this.ride;
    this.ride = kind;
    this.rideTotalMs = POWER[kind].durationMs;
    this.rideLeftMs = this.rideTotalMs;
    return { accepted: true, replaced: replaced === kind ? null : replaced };
  }

  /** Advance timers. Returns the ride that just ran out, if any. */
  tick(deltaMs: number): RideKind | null {
    if (!this.ride || !Number.isFinite(this.rideLeftMs)) return null;
    this.rideLeftMs -= deltaMs;
    if (this.rideLeftMs > 0) return null;
    return this.endRide();
  }

  endRide(): RideKind | null {
    const ended = this.ride;
    this.ride = null;
    this.rideLeftMs = 0;
    this.rideTotalMs = 0;
    return ended;
  }

  /** Spend the stored rescue. False when there is none. */
  useLifebuoy(): boolean {
    if (!this.lifebuoy) return false;
    this.lifebuoy = false;
    return true;
  }

  /** A blocked hit costs one shield point. Returns what is left. */
  hitShield(): number {
    this.shieldHits = Math.max(0, this.shieldHits - 1);
    return this.shieldHits;
  }

  /** 0..1 of the ride's time remaining (1 for the plane). */
  get rideFraction(): number {
    if (!this.ride) return 0;
    if (!Number.isFinite(this.rideTotalMs)) return 1;
    return Math.max(0, this.rideLeftMs / this.rideTotalMs);
  }

  get speedMul(): number {
    return this.ride ? POWER[this.ride].speed : 1;
  }

  get jumpMul(): number {
    return this.ride ? POWER[this.ride].jump : 1;
  }

  clear(): void {
    this.endRide();
    this.lifebuoy = false;
    this.shieldHits = 0;
  }
}

/**
 * Random reward for a `?` box. Skips rewards that would be wasted (a second
 * lifebuoy, a shield that is already full) when the pool offers anything else.
 */
export function pickReward(
  pool: RewardKind[],
  rnd: () => number,
  has: { lifebuoy: boolean; shieldFull: boolean },
): RewardKind {
  const useful = pool.filter(
    (kind) => !(kind === 'lifebuoy' && has.lifebuoy) && !(kind === 'shield' && has.shieldFull),
  );
  const from = useful.length > 0 ? useful : pool;
  const index = Math.min(from.length - 1, Math.floor(rnd() * from.length));
  return from[index] ?? 'lifebuoy';
}
