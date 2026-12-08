import { describe, expect, it } from 'vitest';
import {
  CAUSE_LABEL,
  HINTS,
  HintTracker,
  fallbackHint,
  hintTurn,
  type FailCause,
} from '@/ai/hints';
import { STORY_KEY, StoryMemory, type LiveState } from '@/ai/storyMemory';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const CAUSES = Object.keys(HINTS) as FailCause[];

/** How many events StoryMemory keeps, and how many it hands to the model. */
const MAX_EVENTS = 16;
const CONTEXT_EVENTS = 8;

const live = (over: Partial<LiveState> = {}): LiveState => ({
  level: 5,
  zone: '5-3',
  coins: 120,
  deaths: 2,
  cores: 3,
  ...over,
});

describe('hintTurn', () => {
  it('offers nothing before the second failure', () => {
    expect(hintTurn(0)).toBeNull();
    expect(hintTurn(1)).toBeNull();
  });

  it('offers a hint on the 2nd failure, then on every 2nd after that', () => {
    expect(hintTurn(2)).toBe(0);
    expect(hintTurn(3)).toBeNull();
    expect(hintTurn(4)).toBe(1);
    expect(hintTurn(5)).toBeNull();
    expect(hintTurn(6)).toBe(2);
    expect(hintTurn(100)).toBe(49);
    expect(hintTurn(101)).toBeNull();
  });

  it('ignores counts that cannot happen', () => {
    expect(hintTurn(-2)).toBeNull();
    expect(hintTurn(-1)).toBeNull();
    expect(hintTurn(2.5)).toBeNull();
    expect(hintTurn(Number.NaN)).toBeNull();
  });
});

describe('HINTS', () => {
  it('has the three required hints, word for word', () => {
    expect(HINTS.pit).toContain('Try using your second jump to perform a flip.');
    expect(HINTS.icicle).toContain('Wait until the icicle finishes shaking.');
    expect(HINTS.core).toContain('Look for the glowing fragment above the platform.');
  });

  it('shows the required hints first', () => {
    expect(fallbackHint('pit', 0)).toBe('Try using your second jump to perform a flip.');
    expect(fallbackHint('icicle', 0)).toBe('Wait until the icicle finishes shaking.');
    expect(fallbackHint('core', 0)).toBe('Look for the glowing fragment above the platform.');
  });

  it('has at least one non-empty hint for every cause', () => {
    for (const cause of CAUSES) {
      expect(HINTS[cause].length, cause).toBeGreaterThan(0);
      for (const line of HINTS[cause]) {
        expect(line.trim(), cause).toBe(line);
        expect(line.length, cause).toBeGreaterThan(10);
      }
    }
  });

  it('never repeats a hint within one cause', () => {
    for (const cause of CAUSES) {
      expect(new Set(HINTS[cause]).size, cause).toBe(HINTS[cause].length);
    }
  });

  it('describes every cause it has a hint for, and nothing else', () => {
    expect(Object.keys(CAUSE_LABEL).sort()).toEqual([...CAUSES].sort());
    for (const cause of CAUSES) expect(CAUSE_LABEL[cause].length, cause).toBeGreaterThan(0);
  });
});

describe('fallbackHint', () => {
  it('walks through the hints of a cause in order', () => {
    expect(fallbackHint('pit', 0)).toBe(HINTS.pit[0]);
    expect(fallbackHint('pit', 1)).toBe(HINTS.pit[1]);
  });

  it('starts over when it runs out (it cycles, it does not stay on the last one)', () => {
    expect(HINTS.pit).toHaveLength(2);
    expect(fallbackHint('pit', 2)).toBe(HINTS.pit[0]);
    expect(fallbackHint('pit', 3)).toBe(HINTS.pit[1]);
    expect(fallbackHint('pit', 2000)).toBe(HINTS.pit[0]);
  });

  it('a cause with one hint always gets that hint', () => {
    expect(HINTS.spike).toHaveLength(1);
    for (let turn = 0; turn < 5; turn++) expect(fallbackHint('spike', turn)).toBe(HINTS.spike[0]);
  });

  it('has a real hint for every turn hintTurn can produce', () => {
    for (const cause of CAUSES) {
      for (let count = 0; count <= 40; count++) {
        const turn = hintTurn(count);
        if (turn === null) continue;
        expect(HINTS[cause], `${cause} #${count}`).toContain(fallbackHint(cause, turn));
      }
    }
  });
});

describe('HintTracker', () => {
  it('counts failures and returns the new total', () => {
    const tracker = new HintTracker();
    expect(tracker.count('1-3', 'pit')).toBe(0);
    expect(tracker.record('1-3', 'pit')).toBe(1);
    expect(tracker.record('1-3', 'pit')).toBe(2);
    expect(tracker.record('1-3', 'pit')).toBe(3);
    expect(tracker.count('1-3', 'pit')).toBe(3);
  });

  it('keeps a separate count per level and per cause', () => {
    const tracker = new HintTracker();
    tracker.record('1-3', 'pit');
    tracker.record('1-3', 'pit');
    tracker.record('1-3', 'wolf');
    tracker.record('1-4', 'pit');

    expect(tracker.count('1-3', 'pit')).toBe(2);
    expect(tracker.count('1-3', 'wolf')).toBe(1);
    expect(tracker.count('1-4', 'pit')).toBe(1);
    expect(tracker.count('1-4', 'wolf')).toBe(0);
    expect(tracker.count('1-5', 'core')).toBe(0);
  });

  it('record() only counts: `pending` is left for the caller to set', () => {
    const tracker = new HintTracker();
    expect(tracker.pending).toBeNull();
    // The 2nd and 4th failures are hint turns, yet record() never sets `pending`.
    for (let i = 0; i < 4; i++) {
      tracker.record('1-3', 'pit');
      expect(tracker.pending).toBeNull();
    }
  });

  it('with the count from record(), hintTurn says when a hint is due', () => {
    // The glue GameScene uses: record, then set `pending` on hint turns only.
    const tracker = new HintTracker();
    const offered: Array<number | null> = [];
    for (let i = 0; i < 6; i++) {
      tracker.pending = null;
      const turn = hintTurn(tracker.record('1-3', 'icicle'));
      if (turn !== null) tracker.pending = { levelId: '1-3', cause: 'icicle', turn };
      offered.push(tracker.pending ? tracker.pending.turn : null);
    }
    expect(offered).toEqual([null, 0, null, 1, null, 2]);
  });

  it('reset clears the counts and any pending hint', () => {
    const tracker = new HintTracker();
    tracker.record('1-3', 'pit');
    tracker.record('1-3', 'pit');
    tracker.pending = { levelId: '1-3', cause: 'pit', turn: 0 };

    tracker.reset();

    expect(tracker.count('1-3', 'pit')).toBe(0);
    expect(tracker.pending).toBeNull();
    expect(tracker.record('1-3', 'pit')).toBe(1);
  });
});

describe('StoryMemory events', () => {
  it('starts empty', () => {
    const memory = new StoryMemory(memoryStorage());
    expect(memory.events).toEqual([]);
    expect(memory.completedLevels).toEqual([]);
    expect(memory.has('won_race')).toBe(false);
  });

  it('records well-formed event tags in order', () => {
    const memory = new StoryMemory(memoryStorage());
    memory.mark('escaped_wolves');
    memory.mark('won_race');
    memory.mark('core_2');
    expect(memory.events).toEqual(['escaped_wolves', 'won_race', 'core_2']);
    expect(memory.has('won_race')).toBe(true);
  });

  it('rejects anything that is not a short machine tag', () => {
    const storage = memoryStorage();
    const memory = new StoryMemory(storage);
    const bad = [
      '',
      'a',
      'Escaped_Wolves',
      'escaped wolves',
      'escaped-wolves',
      'someone@example.com',
      'the player said: hello',
      '<script>',
      'x'.repeat(33),
      'won_race\n',
    ];
    for (const tag of bad) memory.mark(tag);

    expect(memory.events).toEqual([]);
    // Nothing was written for a rejected tag either.
    expect(storage.data.has(STORY_KEY)).toBe(false);
  });

  it('accepts the shortest and the longest allowed tag', () => {
    const memory = new StoryMemory(memoryStorage());
    memory.mark('ab');
    memory.mark('x'.repeat(32));
    expect(memory.events).toEqual(['ab', 'x'.repeat(32)]);
  });

  it('a repeated event is kept once and moves to the end', () => {
    const memory = new StoryMemory(memoryStorage());
    memory.mark('won_race');
    memory.mark('escaped_wolves');
    memory.mark('won_race');
    expect(memory.events).toEqual(['escaped_wolves', 'won_race']);
  });

  it('keeps only the most recent events', () => {
    const memory = new StoryMemory(memoryStorage());
    for (let i = 0; i < MAX_EVENTS + 5; i++) memory.mark(`event_${i}`);

    expect(memory.events).toHaveLength(MAX_EVENTS);
    expect(memory.events[0]).toBe('event_5');
    expect(memory.events.at(-1)).toBe(`event_${MAX_EVENTS + 4}`);
    expect(memory.has('event_0')).toBe(false);
  });

  it('hands out copies, so callers cannot edit the memory', () => {
    const memory = new StoryMemory(memoryStorage());
    memory.mark('won_race');
    memory.complete(3);
    memory.events.push('not_recorded');
    memory.completedLevels.push(99);
    expect(memory.events).toEqual(['won_race']);
    expect(memory.completedLevels).toEqual([3]);
  });
});

describe('StoryMemory completed levels', () => {
  it('de-duplicates and sorts', () => {
    const memory = new StoryMemory(memoryStorage());
    memory.complete(4);
    memory.complete(3);
    memory.complete(4);
    memory.complete(1);
    memory.complete(3);
    expect(memory.completedLevels).toEqual([1, 3, 4]);
  });

  it('ignores level numbers that make no sense', () => {
    const memory = new StoryMemory(memoryStorage());
    for (const level of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) memory.complete(level);
    expect(memory.completedLevels).toEqual([]);
  });
});

describe('StoryMemory storage', () => {
  it('persists and reloads', () => {
    const storage = memoryStorage();
    const first = new StoryMemory(storage);
    first.mark('escaped_wolves');
    first.mark('won_race');
    first.complete(4);
    first.complete(3);
    expect(storage.data.has(STORY_KEY)).toBe(true);

    const second = new StoryMemory(storage);
    expect(second.events).toEqual(['escaped_wolves', 'won_race']);
    expect(second.completedLevels).toEqual([3, 4]);
    expect(second.has('escaped_wolves')).toBe(true);
  });

  it('stores gameplay facts only', () => {
    const storage = memoryStorage();
    const memory = new StoryMemory(storage);
    memory.mark('won_race');
    memory.complete(3);
    expect(JSON.parse(storage.data.get(STORY_KEY) ?? '')).toEqual({
      events: ['won_race'],
      completed: [3],
    });
  });

  it('corrupted JSON does not throw and starts blank', () => {
    for (const raw of [
      '{not json',
      '',
      'null',
      '"text"',
      '42',
      '[]',
      '{"events":7,"completed":"x"}',
    ]) {
      const storage = memoryStorage();
      storage.setItem(STORY_KEY, raw);
      let memory: StoryMemory | undefined;
      expect(() => (memory = new StoryMemory(storage)), raw).not.toThrow();
      expect(memory?.events, raw).toEqual([]);
      expect(memory?.completedLevels, raw).toEqual([]);
    }
  });

  it('cleans up stored data that was tampered with', () => {
    const storage = memoryStorage();
    storage.setItem(
      STORY_KEY,
      JSON.stringify({
        events: ['won_race', 'Not A Tag', 42, null, 'someone@example.com', 'escaped_wolves'],
        completed: [4, 3, 3, '5', 0, -2, 1.5, null, 4],
      }),
    );
    const memory = new StoryMemory(storage);
    expect(memory.events).toEqual(['won_race', 'escaped_wolves']);
    expect(memory.completedLevels).toEqual([3, 4]);
  });

  it('caps the events it loads as well', () => {
    const storage = memoryStorage();
    const events = Array.from({ length: MAX_EVENTS + 10 }, (_, i) => `event_${i}`);
    storage.setItem(STORY_KEY, JSON.stringify({ events, completed: [] }));
    const memory = new StoryMemory(storage);
    expect(memory.events).toEqual(events.slice(-MAX_EVENTS));
  });

  it('reset clears the memory and the stored copy', () => {
    const storage = memoryStorage();
    const memory = new StoryMemory(storage);
    memory.mark('won_race');
    memory.complete(3);

    memory.reset();

    expect(memory.events).toEqual([]);
    expect(memory.completedLevels).toEqual([]);
    expect(memory.has('won_race')).toBe(false);
    expect(storage.data.has(STORY_KEY)).toBe(false);
    expect(new StoryMemory(storage).events).toEqual([]);
  });

  it('works with no storage at all', () => {
    const memory = new StoryMemory(null);
    memory.mark('won_race');
    memory.complete(3);
    expect(memory.events).toEqual(['won_race']);
    expect(memory.completedLevels).toEqual([3]);
    expect(() => memory.reset()).not.toThrow();
    expect(memory.events).toEqual([]);
  });

  it('keeps working in memory when storage throws', () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error('denied');
      },
      setItem: (): void => {
        throw new Error('quota');
      },
      removeItem: (): void => {
        throw new Error('denied');
      },
    };
    let memory: StoryMemory | undefined;
    expect(() => (memory = new StoryMemory(broken))).not.toThrow();
    expect(() => memory?.mark('won_race')).not.toThrow();
    expect(() => memory?.complete(3)).not.toThrow();
    expect(memory?.events).toEqual(['won_race']);
    expect(memory?.completedLevels).toEqual([3]);
    expect(() => memory?.reset()).not.toThrow();
    expect(memory?.events).toEqual([]);
  });
});

describe('StoryMemory.context', () => {
  it('returns exactly the documented fields', () => {
    const memory = new StoryMemory(memoryStorage());
    memory.mark('escaped_wolves');
    memory.complete(4);
    memory.complete(3);

    const ctx = memory.context(live());

    expect(Object.keys(ctx).sort()).toEqual(
      ['level', 'zone', 'coins', 'deaths', 'memory_cores', 'completed_levels', 'events'].sort(),
    );
    expect(ctx).toEqual({
      level: 5,
      zone: '5-3',
      coins: 120,
      deaths: 2,
      memory_cores: 3,
      completed_levels: [3, 4],
      events: ['escaped_wolves'],
    });
  });

  it('copies nothing else from the live state', () => {
    const memory = new StoryMemory(memoryStorage());
    const noisy = {
      ...live(),
      playerName: 'Someone',
      email: 'someone@example.com',
      note: 'free text',
    } as LiveState;

    const ctx = memory.context(noisy);

    expect(Object.keys(ctx)).toHaveLength(7);
    expect(JSON.stringify(ctx)).not.toContain('@');
    expect(JSON.stringify(ctx)).not.toContain('Someone');
    expect(JSON.stringify(ctx)).not.toContain('free text');
  });

  it('only lets a well-formed zone id through', () => {
    const memory = new StoryMemory(memoryStorage());
    expect(memory.context(live({ zone: '5-3' })).zone).toBe('5-3');
    expect(memory.context(live({ zone: '0-9' })).zone).toBe('0-9');
    for (const zone of ['', '5', '5-33', '10-1', 'zone', '5_3', ' 5-3', '5-3 ', 'a-b', '5-3\n']) {
      expect(memory.context(live({ zone })).zone, JSON.stringify(zone)).toBe('');
    }
  });

  it('rounds the numbers and never lets them go negative', () => {
    const memory = new StoryMemory(memoryStorage());
    const ctx = memory.context({ level: 4.4, zone: '4-1', coins: 12.6, deaths: -3, cores: 2.5 });
    expect(ctx.level).toBe(4);
    expect(ctx.coins).toBe(13);
    expect(ctx.deaths).toBe(0);
    expect(ctx.memory_cores).toBe(3);
  });

  it('turns numbers that are not finite into 0', () => {
    const memory = new StoryMemory(memoryStorage());
    const ctx = memory.context({
      level: Number.NaN,
      zone: '',
      coins: Number.POSITIVE_INFINITY,
      deaths: Number.NEGATIVE_INFINITY,
      cores: Number.NaN,
    });
    expect(ctx).toMatchObject({ level: 0, coins: 0, deaths: 0, memory_cores: 0 });
  });

  it('passes on only the most recent events', () => {
    const memory = new StoryMemory(memoryStorage());
    for (let i = 0; i < MAX_EVENTS; i++) memory.mark(`event_${i}`);

    const ctx = memory.context(live());

    expect(ctx.events).toHaveLength(CONTEXT_EVENTS);
    expect(ctx.events[0]).toBe(`event_${MAX_EVENTS - CONTEXT_EVENTS}`);
    expect(ctx.events.at(-1)).toBe(`event_${MAX_EVENTS - 1}`);
  });

  it('gives the caller its own arrays', () => {
    const memory = new StoryMemory(memoryStorage());
    memory.mark('won_race');
    memory.complete(3);
    const ctx = memory.context(live());
    ctx.events.push('not_recorded');
    ctx.completed_levels.push(99);
    expect(memory.events).toEqual(['won_race']);
    expect(memory.completedLevels).toEqual([3]);
  });
});
