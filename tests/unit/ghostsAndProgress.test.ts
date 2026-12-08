import { describe, expect, it } from 'vitest';
import {
  GHOST,
  GHOST_KEY,
  GhostRecorder,
  ghostAt,
  ghostDurationMs,
} from '../../src/systems/GhostRecorder';
import { PROGRESS_KEY, Progress } from '../../src/systems/Progress';
import { blendMood, emberLevel, lerpColor } from '../../src/systems/mood';
import type { MoodStop } from '../../src/types';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

/** Record `seconds` of walking right at 100 px/s. */
function record(rec: GhostRecorder, levelId: string, seconds: number): void {
  rec.start(levelId);
  for (let ms = 0; ms < seconds * 1000; ms += 20) rec.sample(20, ms / 10, 400, 0, false);
}

describe('GhostRecorder', () => {
  it('has no ghosts until a run has actually been recorded', () => {
    const rec = new GhostRecorder(memoryStorage());
    expect(rec.runs()).toEqual([]);
  });

  it('samples at a fixed rate and stores the run when it ends', () => {
    const storage = memoryStorage();
    const rec = new GhostRecorder(storage);
    record(rec, '1-4', 3);
    rec.finish('death');

    const runs = rec.runs();
    expect(runs).toHaveLength(1);
    expect(runs[0].levelId).toBe('1-4');
    expect(runs[0].end).toBe('death');
    expect(runs[0].pts.length / 4).toBeCloseTo(3000 / GHOST.sampleMs, -1);
    expect(storage.data.has(GHOST_KEY)).toBe(true);
  });

  it('drops runs that are too short to mean anything', () => {
    const rec = new GhostRecorder(memoryStorage());
    record(rec, '1-4', 0.5);
    rec.finish('quit');
    expect(rec.runs()).toEqual([]);
  });

  it('keeps only the most recent runs', () => {
    const rec = new GhostRecorder(memoryStorage());
    for (let i = 0; i < GHOST.maxRuns + 3; i++) {
      record(rec, `run-${i}`, 2);
      rec.finish('death');
    }
    const runs = rec.runs();
    expect(runs).toHaveLength(GHOST.maxRuns);
    expect(runs.at(-1)?.levelId).toBe(`run-${GHOST.maxRuns + 2}`);
  });

  it('survives a reload through storage', () => {
    const storage = memoryStorage();
    const first = new GhostRecorder(storage);
    record(first, '1-4', 2);
    first.finish('complete');
    expect(new GhostRecorder(storage).runs()).toHaveLength(1);
  });

  it('ignores corrupt storage and can be reset', () => {
    const storage = memoryStorage();
    storage.setItem(GHOST_KEY, '{not json');
    const rec = new GhostRecorder(storage);
    expect(rec.runs()).toEqual([]);
    record(rec, '1-4', 2);
    rec.finish('death');
    rec.reset();
    expect(rec.runs()).toEqual([]);
    expect(storage.data.has(GHOST_KEY)).toBe(false);
  });

  it('exposes the run in progress without storing it', () => {
    const rec = new GhostRecorder(memoryStorage());
    record(rec, '1-4', 2);
    expect(rec.current().pts.length).toBeGreaterThan(0);
    expect(rec.runs()).toEqual([]);
  });

  it('ghostAt interpolates between samples and clamps at the ends', () => {
    const run = { levelId: 'x', end: 'death' as const, pts: [0, 10, 0, 0, 100, 20, 0, 1] };
    expect(ghostAt(run, 0)).toMatchObject({ x: 0, y: 10 });
    expect(ghostAt(run, GHOST.sampleMs / 2)).toMatchObject({ x: 50, y: 15 });
    expect(ghostAt(run, 99_999)).toMatchObject({ x: 100, y: 20, flipX: true });
    expect(ghostDurationMs(run)).toBe(GHOST.sampleMs);
    expect(ghostAt({ levelId: 'x', end: 'quit', pts: [] }, 0)).toBeNull();
  });
});

describe('Progress', () => {
  it('starts blank', () => {
    const p = new Progress(memoryStorage());
    expect(p.endingSeen).toBe(false);
    expect(p.medalFor('1-3')).toBeUndefined();
    expect(p.bestMsFor('1-3')).toBeUndefined();
  });

  it('keeps the better medal and the faster time', () => {
    const p = new Progress(memoryStorage());
    p.record('1-3', 'silver', 150_000);
    p.record('1-3', 'bronze', 140_000);
    expect(p.medalFor('1-3')).toBe('silver');
    expect(p.bestMsFor('1-3')).toBe(140_000);
    p.record('1-3', 'gold', 160_000);
    expect(p.medalFor('1-3')).toBe('gold');
    expect(p.bestMsFor('1-3')).toBe(140_000);
  });

  it('remembers the ending across reloads, and reset clears it', () => {
    const storage = memoryStorage();
    const p = new Progress(storage);
    p.markEndingSeen();
    expect(new Progress(storage).endingSeen).toBe(true);
    p.reset();
    expect(p.endingSeen).toBe(false);
    expect(storage.data.has(PROGRESS_KEY)).toBe(false);
  });

  it('ignores corrupt storage', () => {
    const storage = memoryStorage();
    storage.setItem(PROGRESS_KEY, 'nope');
    expect(new Progress(storage).endingSeen).toBe(false);
  });
});

describe('mood', () => {
  const stops: MoodStop[] = [
    { x: 0, sky: 0x000000, tint: 0xffffff, tintAlpha: 0, unease: 0, music: 'happy', label: 'A' },
    {
      x: 100,
      sky: 0xff8040,
      tint: 0x000000,
      tintAlpha: 0.2,
      unease: 1,
      music: 'tense',
      label: 'B',
    },
  ];

  it('returns null for a level without mood stops', () => {
    expect(blendMood(undefined, 10)).toBeNull();
    expect(blendMood([], 10)).toBeNull();
  });

  it('blends colour, tint and unease between stops', () => {
    const mid = blendMood(stops, 50);
    expect(mid?.unease).toBeCloseTo(0.5);
    expect(mid?.tintAlpha).toBeCloseTo(0.1);
    expect(mid?.sky).toBe(lerpColor(0x000000, 0xff8040, 0.5));
    expect(mid?.index).toBe(0);
    expect(mid?.music).toBe('happy');
  });

  it('switches zone (music, label) when a stop is passed, and clamps at the ends', () => {
    expect(blendMood(stops, -5)).toMatchObject({ index: 0, unease: 0 });
    expect(blendMood(stops, 100)).toMatchObject({
      index: 1,
      music: 'tense',
      label: 'B',
      unease: 1,
    });
    expect(blendMood(stops, 999)).toMatchObject({ index: 1, unease: 1 });
  });

  it('snow turns to embers only near a fire', () => {
    expect(emberLevel(0, [])).toBe(0);
    expect(emberLevel(1000, [1000])).toBe(1);
    expect(emberLevel(1000, [1210], 420)).toBeCloseTo(0.5);
    expect(emberLevel(1000, [5000])).toBe(0);
  });
});
