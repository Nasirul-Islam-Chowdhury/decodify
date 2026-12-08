import type { StorageLike } from '@/systems/SaveManager';

/**
 * Lightweight replay recording for the Level 4 twist.
 *
 * While a level is played the scene samples the player's position ten times a
 * second. When the run ends (death, completion or quitting) the samples are
 * stored. The ending replays those *real* recordings as ghosts. If nothing was
 * ever recorded, `runs()` is empty and the scene shows no fake ghosts.
 */

export const GHOST_KEY = 'decodify.ghosts.v1';

export interface GhostRun {
  levelId: string;
  /** How the run ended. */
  end: 'death' | 'complete' | 'quit';
  /** Flat samples: x, y, angle, flip(0/1) repeated. */
  pts: number[];
}

export const GHOST = {
  sampleMs: 100,
  maxSamples: 900,
  /** Runs kept in total, and at most this many of any one level. */
  maxRuns: 9,
  perLevel: 3,
  /** Runs shorter than this are noise and are not kept. */
  minSamples: 12,
} as const;

function detectStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export class GhostRecorder {
  private pts: number[] = [];
  private acc = 0;
  private levelId = '';
  private stored: GhostRun[];

  constructor(private storage: StorageLike | null = detectStorage()) {
    this.stored = this.load();
  }

  private load(): GhostRun[] {
    try {
      const raw = this.storage?.getItem(GHOST_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (run): run is GhostRun =>
          typeof run === 'object' &&
          run !== null &&
          typeof (run as GhostRun).levelId === 'string' &&
          Array.isArray((run as GhostRun).pts),
      );
    } catch {
      return [];
    }
  }

  start(levelId: string): void {
    this.levelId = levelId;
    this.pts = [];
    this.acc = GHOST.sampleMs;
  }

  /** Call every frame; samples at a fixed rate. */
  sample(deltaMs: number, x: number, y: number, angle: number, flipX: boolean): void {
    this.acc += deltaMs;
    if (this.acc < GHOST.sampleMs) return;
    this.acc = 0;
    if (this.pts.length >= GHOST.maxSamples * 4) return;
    this.pts.push(Math.round(x), Math.round(y), Math.round(angle), flipX ? 1 : 0);
  }

  /** Samples of the run in progress (used as the last-resort ghost). */
  current(): GhostRun {
    return { levelId: this.levelId, end: 'quit', pts: [...this.pts] };
  }

  /** Store the run in progress. Too-short runs are dropped. */
  finish(end: GhostRun['end']): void {
    if (this.pts.length >= GHOST.minSamples * 4) {
      this.stored.push({ levelId: this.levelId, end, pts: this.pts });
      // A long session in one level must not push out the others: the last
      // level replays runs from all of them.
      const mine = this.stored.filter((run) => run.levelId === this.levelId);
      const extra = mine.length - GHOST.perLevel;
      if (extra > 0) {
        const drop = new Set(mine.slice(0, extra));
        this.stored = this.stored.filter((run) => !drop.has(run));
      }
      this.stored = this.stored.slice(-GHOST.maxRuns);
      try {
        this.storage?.setItem(GHOST_KEY, JSON.stringify(this.stored));
      } catch {
        // Quota / private mode: ghosts simply stay in memory for this session.
      }
    }
    this.pts = [];
  }

  /** Every stored previous run, oldest first. */
  runs(): GhostRun[] {
    return this.stored.map((run) => ({ ...run, pts: [...run.pts] }));
  }

  reset(): void {
    this.stored = [];
    this.pts = [];
    try {
      this.storage?.removeItem(GHOST_KEY);
    } catch {
      // ignore
    }
  }
}

/** Position of a ghost at `timeMs` into its recording (clamped, interpolated). */
export function ghostAt(
  run: GhostRun,
  timeMs: number,
): { x: number; y: number; angle: number; flipX: boolean } | null {
  const count = Math.floor(run.pts.length / 4);
  if (count === 0) return null;
  const f = Math.min(count - 1, Math.max(0, timeMs / GHOST.sampleMs));
  const i = Math.floor(f);
  const j = Math.min(count - 1, i + 1);
  const t = f - i;
  const a = i * 4;
  const b = j * 4;
  return {
    x: run.pts[a] + (run.pts[b] - run.pts[a]) * t,
    y: run.pts[a + 1] + (run.pts[b + 1] - run.pts[a + 1]) * t,
    angle: run.pts[a + 2],
    flipX: run.pts[a + 3] === 1,
  };
}

export function ghostDurationMs(run: GhostRun): number {
  return Math.max(0, Math.floor(run.pts.length / 4) - 1) * GHOST.sampleMs;
}

export const ghosts = new GhostRecorder();
