import { describe, expect, it } from 'vitest';
import {
  COMBO,
  CoinStreak,
  FlipCombo,
  PARRY,
  SHADOW_CHASE,
  STREAK,
  WOLF_CHASE,
  calcMedal,
  chaserSpeed,
  dangerLevel,
  formatTime,
  ordinal,
  raceProgress,
  rankRacers,
  resolveBlock,
  resolveStrike,
  textCells,
} from '../../src/systems/rules';

describe('FlipCombo', () => {
  it('one flip is not a combo', () => {
    const combo = new FlipCombo();
    expect(combo.flip()).toBe(false);
    expect(combo.boosting).toBe(false);
    expect(combo.speedMul).toBe(1);
  });

  it('two flips in a row start a visible speed boost', () => {
    const combo = new FlipCombo();
    combo.flip();
    expect(combo.flip()).toBe(true);
    expect(combo.chain).toBe(COMBO.flipsForBoost);
    expect(combo.boosting).toBe(true);
    expect(combo.speedMul).toBe(COMBO.boostSpeed);
  });

  it('the boost expires after its duration', () => {
    const combo = new FlipCombo();
    combo.flip();
    combo.flip();
    combo.tick(COMBO.boostMs - 1, false);
    expect(combo.boosting).toBe(true);
    combo.tick(2, false);
    expect(combo.boosting).toBe(false);
  });

  it('the chain survives short ground contact but not a long one', () => {
    const combo = new FlipCombo();
    combo.flip();
    combo.tick(COMBO.chainGraceMs - 10, true);
    expect(combo.chain).toBe(1);
    combo.tick(20, true);
    expect(combo.chain).toBe(0);
    // Starting over: one flip is again not enough.
    expect(combo.flip()).toBe(false);
  });

  it('time in the air does not count against the chain', () => {
    const combo = new FlipCombo();
    combo.flip();
    combo.tick(COMBO.chainGraceMs - 10, true);
    combo.tick(5000, false);
    combo.tick(COMBO.chainGraceMs - 10, true);
    expect(combo.chain).toBe(1);
  });

  it('getting hurt drops the chain and the boost', () => {
    const combo = new FlipCombo();
    combo.flip();
    combo.flip();
    combo.break();
    expect(combo.chain).toBe(0);
    expect(combo.boosting).toBe(false);
  });
});

describe('CoinStreak', () => {
  it('pitch rises with every coin in the streak', () => {
    const streak = new CoinStreak();
    const a = streak.collect(0);
    const b = streak.collect(200);
    const c = streak.collect(400);
    expect(a).toBe(1);
    expect(b).toBeCloseTo(1 + STREAK.pitchStep);
    expect(c).toBeGreaterThan(b);
    expect(streak.count).toBe(3);
  });

  it('a gap resets the streak and the pitch', () => {
    const streak = new CoinStreak();
    streak.collect(0);
    streak.collect(200);
    expect(streak.collect(200 + STREAK.windowMs + 1)).toBe(1);
    expect(streak.count).toBe(1);
  });

  it('pitch is capped', () => {
    const streak = new CoinStreak();
    let pitch = 0;
    for (let i = 0; i < 100; i++) pitch = streak.collect(i * 10);
    expect(pitch).toBe(STREAK.maxPitch);
  });
});

describe('calcMedal', () => {
  const targets = { goldMs: 120_000, silverMs: 180_000 };

  it('gold needs the time and half the coins', () => {
    expect(calcMedal({ timeMs: 100_000, deaths: 0, coinRatio: 0.6 }, targets)).toBe('gold');
    expect(calcMedal({ timeMs: 100_000, deaths: 0, coinRatio: 0.2 }, targets)).toBe('silver');
  });

  it('silver and bronze follow the time', () => {
    expect(calcMedal({ timeMs: 150_000, deaths: 0, coinRatio: 1 }, targets)).toBe('silver');
    expect(calcMedal({ timeMs: 500_000, deaths: 0, coinRatio: 1 }, targets)).toBe('bronze');
  });

  it('three or more deaths drop one tier, never below bronze', () => {
    expect(calcMedal({ timeMs: 100_000, deaths: 3, coinRatio: 1 }, targets)).toBe('silver');
    expect(calcMedal({ timeMs: 150_000, deaths: 5, coinRatio: 1 }, targets)).toBe('bronze');
    expect(calcMedal({ timeMs: 900_000, deaths: 9, coinRatio: 0 }, targets)).toBe('bronze');
  });
});

describe('formatTime', () => {
  it('formats minutes, seconds and tenths', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(65_430)).toBe('1:05.4');
    expect(formatTime(600_000)).toBe('10:00.0');
  });
});

describe('resolveBlock', () => {
  const base = { shieldHits: 3, shieldHeld: true, msSincePress: 1000, facingShot: true };

  it('a held shield blocks', () => {
    expect(resolveBlock(base)).toBe('block');
  });

  it('a press just before impact parries', () => {
    expect(resolveBlock({ ...base, msSincePress: PARRY.windowMs })).toBe('parry');
    expect(resolveBlock({ ...base, msSincePress: PARRY.windowMs + 1 })).toBe('block');
  });

  it('no shield, shield lowered, or facing away means a hit', () => {
    expect(resolveBlock({ ...base, shieldHits: 0 })).toBe('hit');
    expect(resolveBlock({ ...base, shieldHeld: false, msSincePress: 10 })).toBe('hit');
    expect(resolveBlock({ ...base, facingShot: false, msSincePress: 10 })).toBe('hit');
  });
});

describe('chaser', () => {
  for (const profile of [WOLF_CHASE, SHADOW_CHASE]) {
    it('runs at base speed at its ideal distance', () => {
      expect(chaserSpeed(profile.holdGap, profile)).toBe(profile.baseSpeed);
    });

    it('is slower than a full run when close, so the player can escape', () => {
      // 265 px/s is the hero's top running speed (config/physics.ts).
      expect(chaserSpeed(profile.strikeGap, profile)).toBeLessThan(265);
      expect(profile.baseSpeed).toBeLessThan(265);
    });

    it('speeds up when left far behind, within its limits', () => {
      expect(chaserSpeed(2000, profile)).toBe(profile.maxSpeed);
      expect(chaserSpeed(-500, profile)).toBe(profile.minSpeed);
      expect(chaserSpeed(profile.holdGap + 100, profile)).toBeGreaterThan(profile.baseSpeed);
    });

    it('gives the player room after an attack', () => {
      expect(profile.resetGap).toBeGreaterThan(profile.holdGap);
      expect(profile.resetGap).toBeGreaterThan(profile.strikeGap * 3);
    });

    it('danger rises from 0 to 1 as the gap closes', () => {
      expect(dangerLevel(profile.holdGap * 2, profile)).toBe(0);
      expect(dangerLevel(profile.strikeGap, profile)).toBe(1);
      const mid = dangerLevel(profile.holdGap, profile);
      expect(mid).toBeGreaterThan(0);
      expect(mid).toBeLessThan(1);
    });
  }
});

describe('race', () => {
  it('ranks finished racers by time, then the rest by distance', () => {
    const order = rankRacers([
      { id: 'YOU', x: 500 },
      { id: 'BOLT', x: 900, finishedAtMs: 12_000 },
      { id: 'PIXEL', x: 700 },
      { id: 'ZIP', x: 900, finishedAtMs: 10_000 },
    ]);
    expect(order).toEqual(['ZIP', 'BOLT', 'PIXEL', 'YOU']);
  });

  it('progress is clamped to 0..1', () => {
    expect(raceProgress(0, 100, 200)).toBe(0);
    expect(raceProgress(150, 100, 200)).toBe(0.5);
    expect(raceProgress(999, 100, 200)).toBe(1);
    expect(raceProgress(5, 100, 100)).toBe(1);
  });

  it('ordinals', () => {
    expect([1, 2, 3, 4].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th']);
  });
});

describe('textCells', () => {
  it('lays out a word on a 5x7 grid, six columns per letter', () => {
    const cells = textCells('AGAIN');
    expect(cells.length).toBeGreaterThan(50);
    expect(Math.max(...cells.map((c) => c.cx))).toBe(4 * 6 + 4);
    expect(Math.max(...cells.map((c) => c.cy))).toBe(6);
    expect(Math.min(...cells.map((c) => c.cx))).toBe(0);
  });

  it('is case-insensitive and skips unknown characters', () => {
    expect(textCells('again')).toEqual(textCells('AGAIN'));
    expect(textCells('?')).toEqual([]);
  });
});

describe('chaser strike', () => {
  const base = {
    inReach: true,
    dodged: false,
    invulnerable: false,
    shieldHits: 0,
    shieldHeld: false,
    msSincePress: 9999,
    facingChaser: false,
  };

  it('hits a player who does nothing', () => {
    expect(resolveStrike(base)).toBe('hit');
  });

  it('misses when the player is out of reach, dodging or still flashing', () => {
    expect(resolveStrike({ ...base, inReach: false })).toBe('miss');
    expect(resolveStrike({ ...base, dodged: true })).toBe('miss');
    expect(resolveStrike({ ...base, invulnerable: true })).toBe('miss');
  });

  it('is blocked by a raised shield only when the player faces the chaser', () => {
    const shield = { ...base, shieldHits: 2, shieldHeld: true };
    expect(resolveStrike({ ...shield, facingChaser: true })).toBe('block');
    expect(resolveStrike({ ...shield, facingChaser: false })).toBe('hit');
  });

  it('is parried by a shield raised just in time', () => {
    expect(
      resolveStrike({
        ...base,
        shieldHits: 1,
        shieldHeld: true,
        facingChaser: true,
        msSincePress: PARRY.windowMs - 1,
      }),
    ).toBe('parry');
  });
});
