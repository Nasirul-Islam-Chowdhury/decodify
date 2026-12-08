import type { Medal } from '@/systems/rules';

export interface RunStatsSnapshot {
  timeMs: number;
  coins: number;
  totalCoins: number;
  flips: number;
  closeCalls: number;
  parries: number;
  deaths: number;
  skyCoins: number;
  skyTotal: number;
  /** 1-based finishing place in the level's race, when it has one. */
  racePlace: number | null;
  raceTotal: number;
  medal?: Medal;
}

/**
 * Per-level statistics. They survive a death (the scene restarts from the
 * checkpoint) and are reset only when a level is entered fresh.
 */
class RunStats {
  levelId = '';
  timeMs = 0;
  coins = 0;
  totalCoins = 0;
  flips = 0;
  closeCalls = 0;
  parries = 0;
  deaths = 0;
  skyCoins = 0;
  skyTotal = 0;
  racePlace: number | null = null;
  raceTotal = 0;
  /** Respawn point in pixels, set by checkpoints. */
  checkpoint: { x: number; y: number } | null = null;
  /** Keys of coins already banked, so a respawn cannot farm them again. */
  readonly collected = new Set<string>();
  /** One-shot story beats that should not replay after a respawn. */
  readonly seen = new Set<string>();

  begin(levelId: string): void {
    this.levelId = levelId;
    this.timeMs = 0;
    this.coins = 0;
    this.totalCoins = 0;
    this.flips = 0;
    this.closeCalls = 0;
    this.parries = 0;
    this.deaths = 0;
    this.skyCoins = 0;
    this.skyTotal = 0;
    this.racePlace = null;
    this.raceTotal = 0;
    this.checkpoint = null;
    this.collected.clear();
    this.seen.clear();
  }

  snapshot(): RunStatsSnapshot {
    return {
      timeMs: this.timeMs,
      coins: this.coins,
      totalCoins: this.totalCoins,
      flips: this.flips,
      closeCalls: this.closeCalls,
      parries: this.parries,
      deaths: this.deaths,
      skyCoins: this.skyCoins,
      skyTotal: this.skyTotal,
      racePlace: this.racePlace,
      raceTotal: this.raceTotal,
    };
  }
}

export const runStats = new RunStats();
