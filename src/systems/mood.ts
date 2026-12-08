import type { MoodStop } from '@/types';

/**
 * The emotional curve of a level, as pure maths (unit tested).
 *
 * A level lists a few `mood` stops. As the player travels, sky colour, screen
 * tint and "unease" are blended between the stop behind and the stop ahead,
 * so the world drifts from cheerful to unsettling instead of switching.
 */
export interface MoodNow {
  sky: number;
  tint: number;
  tintAlpha: number;
  unease: number;
  music: MoodStop['music'];
  /** Index of the stop the player has most recently passed. */
  index: number;
  label?: string;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Blend two 0xRRGGBB colours channel by channel. */
export function lerpColor(a: number, b: number, t: number): number {
  const k = Math.min(1, Math.max(0, t));
  const r = Math.round(lerp((a >> 16) & 0xff, (b >> 16) & 0xff, k));
  const g = Math.round(lerp((a >> 8) & 0xff, (b >> 8) & 0xff, k));
  const bl = Math.round(lerp(a & 0xff, b & 0xff, k));
  return (r << 16) | (g << 8) | bl;
}

export function blendMood(stops: MoodStop[] | undefined, xTiles: number): MoodNow | null {
  if (!stops || stops.length === 0) return null;
  const sorted = [...stops].sort((a, b) => a.x - b.x);

  let index = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].x <= xTiles) index = i;
  }
  const from = sorted[index];
  const to = sorted[index + 1];
  if (!to || xTiles <= from.x) {
    return {
      sky: from.sky,
      tint: from.tint,
      tintAlpha: from.tintAlpha,
      unease: from.unease,
      music: from.music,
      index,
      label: from.label,
    };
  }

  const t = Math.min(1, Math.max(0, (xTiles - from.x) / (to.x - from.x)));
  return {
    sky: lerpColor(from.sky, to.sky, t),
    tint: lerpColor(from.tint, to.tint, t),
    tintAlpha: lerp(from.tintAlpha, to.tintAlpha, t),
    unease: lerp(from.unease, to.unease, t),
    music: from.music,
    index,
    label: from.label,
  };
}

/** 0..1: how close `x` is to the nearest fire, within `range` pixels. */
export function emberLevel(x: number, fireSpots: number[], range = 420): number {
  let best = 0;
  for (const fx of fireSpots) {
    const d = Math.abs(fx - x);
    if (d < range) best = Math.max(best, 1 - d / range);
  }
  return best;
}
