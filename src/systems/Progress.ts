import type { Medal } from '@/systems/rules';
import type { StorageLike } from '@/systems/SaveManager';

/**
 * Story progress that sits next to the starter's save file: medals, best
 * times, and whether the ending has been seen (which corrupts the title).
 * Kept in its own key so the starter save format (and its tests) is untouched.
 */
export const PROGRESS_KEY = 'decodify.progress.v1';

interface ProgressData {
  endingSeen: boolean;
  medals: Record<string, Medal>;
  bestMs: Record<string, number>;
}

const RANK: Record<Medal, number> = { bronze: 1, silver: 2, gold: 3 };

function blank(): ProgressData {
  return { endingSeen: false, medals: {}, bestMs: {} };
}

function detectStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export class Progress {
  private data: ProgressData;

  constructor(private storage: StorageLike | null = detectStorage()) {
    this.data = this.load();
  }

  private load(): ProgressData {
    try {
      const raw = this.storage?.getItem(PROGRESS_KEY);
      if (!raw) return blank();
      const parsed = JSON.parse(raw) as Partial<ProgressData>;
      return {
        endingSeen: parsed.endingSeen === true,
        medals: parsed.medals && typeof parsed.medals === 'object' ? parsed.medals : {},
        bestMs: parsed.bestMs && typeof parsed.bestMs === 'object' ? parsed.bestMs : {},
      };
    } catch {
      return blank();
    }
  }

  private persist(): void {
    try {
      this.storage?.setItem(PROGRESS_KEY, JSON.stringify(this.data));
    } catch {
      // ignore
    }
  }

  get endingSeen(): boolean {
    return this.data.endingSeen;
  }

  markEndingSeen(): void {
    if (this.data.endingSeen) return;
    this.data.endingSeen = true;
    this.persist();
  }

  medalFor(levelId: string): Medal | undefined {
    return this.data.medals[levelId];
  }

  bestMsFor(levelId: string): number | undefined {
    return this.data.bestMs[levelId];
  }

  /** Keeps the better medal and the faster time. */
  record(levelId: string, medal: Medal, timeMs: number): void {
    const previous = this.data.medals[levelId];
    if (!previous || RANK[medal] > RANK[previous]) this.data.medals[levelId] = medal;
    const best = this.data.bestMs[levelId];
    if (best === undefined || timeMs < best) this.data.bestMs[levelId] = Math.round(timeMs);
    this.persist();
  }

  reset(): void {
    this.data = blank();
    try {
      this.storage?.removeItem(PROGRESS_KEY);
    } catch {
      // ignore
    }
  }
}

export const progress = new Progress();
