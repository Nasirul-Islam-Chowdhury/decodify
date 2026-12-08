/**
 * The timing behind the signal platforms of The Final Memory (Core 3).
 * Pure maths, no Phaser, so it can be unit-tested.
 */

export const SIGNAL = { periodMs: 2000, overlapMs: 600 } as const;

/** Which half of the pattern is lit right now, and how long ago it took over. */
export function signalState(timeMs: number, periodMs: number): { active: 0 | 1; sinceMs: number } {
  const cycle = periodMs * 2;
  const t = ((timeMs % cycle) + cycle) % cycle;
  return { active: t < periodMs ? 0 : 1, sinceMs: t % periodMs };
}

/** Is a platform of `group` solid, and is it on its way out? */
export function signalSolid(
  group: 0 | 1,
  timeMs: number,
  periodMs: number,
): { on: boolean; fading: boolean } {
  const state = signalState(timeMs, periodMs);
  if (state.active === group) return { on: true, fading: false };
  // The outgoing platform lingers for a moment after the next one lights up,
  // so there is always somewhere to jump to.
  const lingering = state.sinceMs < SIGNAL.overlapMs;
  return { on: lingering, fading: lingering };
}
