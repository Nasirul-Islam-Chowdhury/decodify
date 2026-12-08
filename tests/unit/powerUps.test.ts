import { describe, expect, it } from 'vitest';
import { POWER, PowerUpState, REWARDS, pickReward } from '../../src/systems/PowerUps';

describe('PowerUpState', () => {
  it('starts with nothing', () => {
    const p = new PowerUpState();
    expect(p.ride).toBeNull();
    expect(p.lifebuoy).toBe(false);
    expect(p.shieldHits).toBe(0);
    expect(p.speedMul).toBe(1);
    expect(p.jumpMul).toBe(1);
  });

  it('a ride lasts its duration, then expires and returns to normal', () => {
    const p = new PowerUpState();
    expect(p.grant('cycle').accepted).toBe(true);
    expect(p.ride).toBe('cycle');
    expect(p.speedMul).toBe(POWER.cycle.speed);
    expect(p.tick(POWER.cycle.durationMs - 1)).toBeNull();
    expect(p.rideFraction).toBeGreaterThan(0);
    expect(p.tick(5)).toBe('cycle');
    expect(p.ride).toBeNull();
    expect(p.speedMul).toBe(1);
    expect(p.rideFraction).toBe(0);
  });

  it('a new ride replaces the old one and restarts the timer', () => {
    const p = new PowerUpState();
    p.grant('skate');
    p.tick(4000);
    const result = p.grant('cycle');
    expect(result).toEqual({ accepted: true, replaced: 'skate' });
    expect(p.ride).toBe('cycle');
    expect(p.rideFraction).toBe(1);
  });

  it('picking up the same ride again just refreshes it', () => {
    const p = new PowerUpState();
    p.grant('skate');
    p.tick(4000);
    expect(p.grant('skate')).toEqual({ accepted: true, replaced: null });
    expect(p.rideFraction).toBe(1);
  });

  it('the aeroplane never times out and cannot be replaced mid-flight', () => {
    const p = new PowerUpState();
    p.grant('plane');
    expect(p.tick(10 * 60 * 1000)).toBeNull();
    expect(p.ride).toBe('plane');
    expect(p.rideFraction).toBe(1);
    expect(p.grant('cycle').accepted).toBe(false);
    expect(p.ride).toBe('plane');
    // Landing is explicit.
    expect(p.endRide()).toBe('plane');
    expect(p.ride).toBeNull();
  });

  it('lifebuoy is stored alongside a ride and is spent exactly once', () => {
    const p = new PowerUpState();
    p.grant('skate');
    p.grant('lifebuoy');
    expect(p.ride).toBe('skate');
    expect(p.useLifebuoy()).toBe(true);
    expect(p.useLifebuoy()).toBe(false);
  });

  it('shield absorbs a fixed number of hits and can be refilled', () => {
    const p = new PowerUpState();
    p.grant('shield');
    expect(p.shieldHits).toBe(POWER.shieldHits);
    expect(p.hitShield()).toBe(POWER.shieldHits - 1);
    p.hitShield();
    expect(p.hitShield()).toBe(0);
    expect(p.hitShield()).toBe(0);
    p.grant('shield');
    expect(p.shieldHits).toBe(POWER.shieldHits);
  });

  it('clear() removes everything (used on death)', () => {
    const p = new PowerUpState();
    p.grant('cycle');
    p.grant('lifebuoy');
    p.grant('shield');
    p.clear();
    expect([p.ride, p.lifebuoy, p.shieldHits]).toEqual([null, false, 0]);
  });
});

describe('pickReward', () => {
  it('picks from the pool using the supplied random source', () => {
    const none = { lifebuoy: false, shieldFull: false };
    expect(pickReward(['cycle', 'skate'], () => 0, none)).toBe('cycle');
    expect(pickReward(['cycle', 'skate'], () => 0.99, none)).toBe('skate');
  });

  it('skips rewards that would be wasted', () => {
    expect(pickReward(['lifebuoy', 'skate'], () => 0, { lifebuoy: true, shieldFull: false })).toBe(
      'skate',
    );
    expect(pickReward(['shield', 'cycle'], () => 0, { lifebuoy: false, shieldFull: true })).toBe(
      'cycle',
    );
  });

  it('still returns something when every option is wasted', () => {
    expect(pickReward(['lifebuoy'], () => 0, { lifebuoy: true, shieldFull: true })).toBe(
      'lifebuoy',
    );
  });

  it('every reward in the full list can be drawn', () => {
    const seen = new Set<string>();
    for (let i = 0; i < REWARDS.length; i++) {
      seen.add(
        pickReward(REWARDS, () => i / REWARDS.length, { lifebuoy: false, shieldFull: false }),
      );
    }
    expect(seen.size).toBe(REWARDS.length);
  });
});
