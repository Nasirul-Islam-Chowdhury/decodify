import type { StorageLike } from '@/systems/SaveManager';

/**
 * Story memory: the small, structured record of what the player has done.
 *
 * It has two jobs:
 *   1. give the AI companion a compact context to react to
 *      (`{"level":5,"coins":120,"deaths":2,"memory_cores":3,"completed_levels":[3,4]}`)
 *   2. feed the final results screen (which levels were finished).
 *
 * It holds gameplay facts only: numbers, level numbers and short event tags.
 * No name, no free text, nothing that identifies the person playing. This is
 * the only thing ever sent to a language model besides the scripted lines.
 */
export const STORY_KEY = 'decodify.story.v1';

/** What the model is told about the run. */
export interface StoryContext {
  level: number;
  /** Zone id such as "5-3", or "" before the first zone banner. */
  zone: string;
  coins: number;
  deaths: number;
  memory_cores: number;
  completed_levels: number[];
  /** Most recent story events, oldest first, e.g. "escaped_wolves". */
  events: string[];
}

/** The live numbers the game scene supplies; the rest comes from storage. */
export interface LiveState {
  level: number;
  zone: string;
  coins: number;
  deaths: number;
  cores: number;
}

interface StoryData {
  events: string[];
  completed: number[];
}

const MAX_EVENTS = 16;
const CONTEXT_EVENTS = 8;
const EVENT_SHAPE = /^[a-z0-9_]{2,32}$/;

function blank(): StoryData {
  return { events: [], completed: [] };
}

function detectStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export class StoryMemory {
  private data: StoryData;

  constructor(private storage: StorageLike | null = detectStorage()) {
    this.data = this.load();
  }

  private load(): StoryData {
    try {
      const raw = this.storage?.getItem(STORY_KEY);
      if (!raw) return blank();
      const parsed = JSON.parse(raw) as Partial<StoryData>;
      return {
        events: Array.isArray(parsed.events)
          ? parsed.events
              .filter((e): e is string => typeof e === 'string' && EVENT_SHAPE.test(e))
              .slice(-MAX_EVENTS)
          : [],
        completed: Array.isArray(parsed.completed)
          ? [
              ...new Set(parsed.completed.filter((n): n is number => Number.isInteger(n) && n > 0)),
            ].sort((a, b) => a - b)
          : [],
      };
    } catch {
      return blank();
    }
  }

  private persist(): void {
    try {
      this.storage?.setItem(STORY_KEY, JSON.stringify(this.data));
    } catch {
      // Private mode / quota: the memory simply lasts for this session.
    }
  }

  /** Record a story event. Tags are short machine words, never free text. */
  mark(event: string): void {
    if (!EVENT_SHAPE.test(event)) return;
    // Moving a repeated event to the end keeps "most recent" meaningful.
    this.data.events = [...this.data.events.filter((e) => e !== event), event].slice(-MAX_EVENTS);
    this.persist();
  }

  has(event: string): boolean {
    return this.data.events.includes(event);
  }

  get events(): string[] {
    return [...this.data.events];
  }

  /** A level was finished (1-based level number). */
  complete(level: number): void {
    if (!Number.isInteger(level) || level <= 0 || this.data.completed.includes(level)) return;
    this.data.completed = [...this.data.completed, level].sort((a, b) => a - b);
    this.persist();
  }

  get completedLevels(): number[] {
    return [...this.data.completed];
  }

  /** The structured context handed to the AI companion. */
  context(live: LiveState): StoryContext {
    const whole = (n: number): number => Math.max(0, Math.round(Number.isFinite(n) ? n : 0));
    return {
      level: whole(live.level),
      zone: /^[0-9]-[0-9]$/.test(live.zone) ? live.zone : '',
      coins: whole(live.coins),
      deaths: whole(live.deaths),
      memory_cores: whole(live.cores),
      completed_levels: this.completedLevels,
      events: this.data.events.slice(-CONTEXT_EVENTS),
    };
  }

  reset(): void {
    this.data = blank();
    try {
      this.storage?.removeItem(STORY_KEY);
    } catch {
      // ignore
    }
  }
}

export const storyMemory = new StoryMemory();
