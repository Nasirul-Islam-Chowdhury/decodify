import type { Theme, ThemeName } from '@/types';

/**
 * Visual themes. A level picks one with `"theme": "cave"`.
 *
 * Colours are plain numbers so you can pass them straight to Phaser.
 * Add a theme here and it is instantly usable in any level JSON.
 */
export const THEMES: Record<ThemeName, Theme> = {
  // TODO(workshop): add your own theme here (challenge 7).
  meadow: {
    sky: 0x7dc4e8,
    hillFar: 0x9fd39a,
    hillNear: 0x6fb56a,
    cloud: 0xf6fbff,
    accent: 0x3f8f4a,
  },
  cave: {
    sky: 0x191a2b,
    hillFar: 0x2b2d46,
    hillNear: 0x3a3d5c,
    cloud: 0x4b4e73,
    accent: 0x8f7bd8,
  },
  dusk: {
    sky: 0x3b2b57,
    hillFar: 0x5b3f74,
    hillNear: 0x7c4f7e,
    cloud: 0xf0b8a8,
    accent: 0xe38f5c,
  },
  // Level 3: bright snowy forest. The mood stops in the level JSON repaint
  // the sky as you travel, so these are only the starting colours.
  pines: {
    sky: 0x8fd3f4,
    hillFar: 0xdcecf7,
    hillNear: 0xb9d6e8,
    cloud: 0xffffff,
    accent: 0x2f6f5a,
  },
  // Level 4: a dead canyon under a dark purple sky.
  canyon: {
    sky: 0x2a1f44,
    hillFar: 0x2c2440,
    hillNear: 0x1f1a30,
    cloud: 0x4a3f66,
    accent: 0x8a6cff,
  },
  // Level 5: the memory archive. Deep blue, lit from inside.
  archive: {
    sky: 0x0b1030,
    hillFar: 0x141a44,
    hillNear: 0x10143a,
    cloud: 0x2a3470,
    accent: 0x6cd8ff,
  },
};

export function resolveTheme(name?: string): Theme {
  if (name && name in THEMES) return THEMES[name as ThemeName];
  return THEMES.meadow;
}
