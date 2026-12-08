import { describe, expect, it } from 'vitest';
import { GHOST, GHOST_KEY, GhostRecorder } from '@/systems/GhostRecorder';
import { SIGNAL, signalSolid, signalState } from '@/systems/signal';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

/** Record `seconds` of walking right, starting at `startX`, and store the run. */
function recordRun(rec: GhostRecorder, levelId: string, startX: number, seconds = 2): void {
  rec.start(levelId);
  for (let ms = 0; ms < seconds * 1000; ms += 20) rec.sample(20, startX + ms / 10, 400, 0, false);
  rec.finish('death');
}

/** The first sampled x of a stored run: identifies which recording it is. */
function firstX(run: { pts: number[] }): number {
  return run.pts[0];
}

describe('signalState', () => {
  const P = SIGNAL.periodMs;

  it('group 0 is lit for the first period, group 1 for the second', () => {
    expect(signalState(0, P)).toEqual({ active: 0, sinceMs: 0 });
    expect(signalState(P - 1, P)).toEqual({ active: 0, sinceMs: P - 1 });
    expect(signalState(P, P)).toEqual({ active: 1, sinceMs: 0 });
    expect(signalState(2 * P - 1, P)).toEqual({ active: 1, sinceMs: P - 1 });
  });

  it('repeats every two periods', () => {
    expect(signalState(2 * P, P)).toEqual(signalState(0, P));
    expect(signalState(5 * P + 123, P)).toEqual(signalState(P + 123, P));
  });

  it('handles a negative clock without leaving the cycle', () => {
    expect(signalState(-1, P)).toEqual({ active: 1, sinceMs: P - 1 });
    expect(signalState(-P, P)).toEqual({ active: 1, sinceMs: 0 });
    expect(signalState(-P - 1, P)).toEqual({ active: 0, sinceMs: P - 1 });
  });

  it('works with any period, not only the default', () => {
    expect(signalState(749, 750)).toEqual({ active: 0, sinceMs: 749 });
    expect(signalState(750, 750)).toEqual({ active: 1, sinceMs: 0 });
    expect(signalState(1500, 750)).toEqual({ active: 0, sinceMs: 0 });
  });
});

describe('signalSolid', () => {
  const P = SIGNAL.periodMs;

  it('the overlap is shorter than the period, so the platforms really do take turns', () => {
    expect(SIGNAL.overlapMs).toBeGreaterThan(0);
    expect(SIGNAL.overlapMs).toBeLessThan(SIGNAL.periodMs);
  });

  it('the lit group is solid and not fading', () => {
    expect(signalSolid(0, 0, P)).toEqual({ on: true, fading: false });
    expect(signalSolid(0, P - 1, P)).toEqual({ on: true, fading: false });
    expect(signalSolid(1, P, P)).toEqual({ on: true, fading: false });
    expect(signalSolid(1, 2 * P - 1, P)).toEqual({ on: true, fading: false });
  });

  it('the outgoing group lingers, fading, for exactly the overlap window', () => {
    // Group 0 has just handed over to group 1.
    expect(signalSolid(0, P, P)).toEqual({ on: true, fading: true });
    expect(signalSolid(0, P + SIGNAL.overlapMs - 1, P)).toEqual({ on: true, fading: true });
    expect(signalSolid(0, P + SIGNAL.overlapMs, P)).toEqual({ on: false, fading: false });
    expect(signalSolid(0, 2 * P - 1, P)).toEqual({ on: false, fading: false });
    // And the other way round.
    expect(signalSolid(1, 2 * P, P)).toEqual({ on: true, fading: true });
    expect(signalSolid(1, 2 * P + SIGNAL.overlapMs - 1, P)).toEqual({ on: true, fading: true });
    expect(signalSolid(1, 2 * P + SIGNAL.overlapMs, P)).toEqual({ on: false, fading: false });
  });

  it('there is always somewhere to stand, and both are solid only during the overlap', () => {
    const cycle = P * 2;
    let bothMs = 0;
    for (let t = 0; t < cycle * 2; t++) {
      const a = signalSolid(0, t, P);
      const b = signalSolid(1, t, P);
      const inOverlap = t % P < SIGNAL.overlapMs;

      if (!a.on && !b.on) throw new Error(`nothing is solid at ${t} ms`);
      if ((a.on && b.on) !== inOverlap) {
        throw new Error(`both solid = ${a.on && b.on} at ${t} ms, overlap = ${inOverlap}`);
      }
      // Only the group that is on its way out ever fades, and never both.
      if (a.fading && b.fading) throw new Error(`both groups fading at ${t} ms`);
      if ((a.fading || b.fading) !== inOverlap) throw new Error(`wrong fade state at ${t} ms`);
      if (a.fading && !a.on) throw new Error(`group 0 fading but not solid at ${t} ms`);
      if (b.fading && !b.on) throw new Error(`group 1 fading but not solid at ${t} ms`);
      if (a.on && b.on) bothMs += 1;
    }
    // Four hand-overs in two full cycles, one overlap window each.
    expect(bothMs).toBe(4 * SIGNAL.overlapMs);
  });

  it('the same guarantee holds for a custom period', () => {
    const period = 900;
    for (let t = 0; t < period * 4; t++) {
      const a = signalSolid(0, t, period).on;
      const b = signalSolid(1, t, period).on;
      if (!a && !b) throw new Error(`nothing is solid at ${t} ms`);
      if ((a && b) !== t % period < SIGNAL.overlapMs) throw new Error(`wrong overlap at ${t} ms`);
    }
  });

  it('at the very start of a run group 1 counts as lingering (documented quirk)', () => {
    // Time 0 looks like a hand-over from group 1 to group 0, although group 1
    // has never been lit: both groups are solid for the first overlap window.
    expect(signalSolid(1, 0, P)).toEqual({ on: true, fading: true });
    expect(signalSolid(1, SIGNAL.overlapMs, P)).toEqual({ on: false, fading: false });
  });
});

describe('GhostRecorder retention', () => {
  it('keeps more runs in total than it keeps for any one level', () => {
    expect(GHOST.perLevel).toBeGreaterThan(0);
    expect(GHOST.maxRuns).toBeGreaterThanOrEqual(GHOST.perLevel * 3);
  });

  it('runs recorded on three different levels all survive', () => {
    const rec = new GhostRecorder(memoryStorage());
    recordRun(rec, '1-3', 0);
    recordRun(rec, '1-4', 1000);
    recordRun(rec, '1-5', 2000);
    expect(rec.runs().map((run) => run.levelId)).toEqual(['1-3', '1-4', '1-5']);
  });

  it('a long session on one level does not push out the other levels', () => {
    const rec = new GhostRecorder(memoryStorage());
    recordRun(rec, '1-3', 0);
    recordRun(rec, '1-4', 1000);
    // Far more attempts at 1-5 than the store keeps in total.
    for (let i = 0; i < GHOST.maxRuns + 4; i++) recordRun(rec, '1-5', 2000 + i * 100);

    const runs = rec.runs();
    expect(runs.filter((run) => run.levelId === '1-3')).toHaveLength(1);
    expect(runs.filter((run) => run.levelId === '1-4')).toHaveLength(1);
    expect(runs.filter((run) => run.levelId === '1-5')).toHaveLength(GHOST.perLevel);
    expect(runs.length).toBeLessThanOrEqual(GHOST.maxRuns);
  });

  it('one more run than the per-level limit evicts only that level’s oldest', () => {
    const storage = memoryStorage();
    const rec = new GhostRecorder(storage);
    recordRun(rec, '1-3', 0);
    recordRun(rec, '1-4', 1000);
    for (let i = 0; i < GHOST.perLevel; i++) recordRun(rec, '1-5', 2000 + i * 100);
    expect(rec.runs()).toHaveLength(2 + GHOST.perLevel);

    // The run that tips 1-5 over its limit.
    recordRun(rec, '1-5', 9000);

    const runs = rec.runs();
    expect(runs).toHaveLength(2 + GHOST.perLevel);
    expect(runs.filter((run) => run.levelId === '1-3').map(firstX)).toEqual([0]);
    expect(runs.filter((run) => run.levelId === '1-4').map(firstX)).toEqual([1000]);

    const mine = runs.filter((run) => run.levelId === '1-5').map(firstX);
    expect(mine).toHaveLength(GHOST.perLevel);
    // The oldest 1-5 run (x = 2000) is gone, the newest is last.
    expect(mine).not.toContain(2000);
    expect(mine.at(-1)).toBe(9000);
    expect(mine).toEqual([
      ...Array.from({ length: GHOST.perLevel - 1 }, (_, i) => 2000 + (i + 1) * 100),
      9000,
    ]);

    // The trimmed list is what was persisted.
    const reloaded = new GhostRecorder(storage).runs();
    expect(reloaded.map((run) => [run.levelId, firstX(run)])).toEqual(
      runs.map((run) => [run.levelId, firstX(run)]),
    );
    expect(storage.data.has(GHOST_KEY)).toBe(true);
  });

  it('the total cap still applies once enough levels have been played', () => {
    const rec = new GhostRecorder(memoryStorage());
    const levels = Math.ceil(GHOST.maxRuns / GHOST.perLevel) + 1;
    for (let level = 0; level < levels; level++) {
      for (let i = 0; i < GHOST.perLevel; i++) recordRun(rec, `lvl-${level}`, level * 1000 + i);
    }
    const runs = rec.runs();
    expect(runs).toHaveLength(GHOST.maxRuns);
    // The oldest level is the one that was pushed out.
    expect(runs.some((run) => run.levelId === 'lvl-0')).toBe(false);
    expect(runs.at(-1)?.levelId).toBe(`lvl-${levels - 1}`);
  });
});
