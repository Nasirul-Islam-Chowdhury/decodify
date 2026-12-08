/**
 * Shared, framework-free types.
 *
 * Everything here is data only. Nothing in this file imports Phaser, which is
 * why the level validator and the unit tests can use it in plain Node.
 */

/** The kinds of tile the level loader understands. */
export type TileKind = 'solid' | 'oneway' | 'spike' | 'spring';

/** A point in **tile** units (fractional values are allowed). */
export interface TilePoint {
  x: number;
  y: number;
}

/**
 * One thing to place in a level. `type` is looked up in the entity registry,
 * so participants add new object types without touching the loader.
 */
export interface SpawnSpec {
  type: string;
  x: number;
  y: number;
  [key: string]: unknown;
}

/**
 * A level is plain JSON: a rectangular ASCII map plus a list of objects.
 * See docs/LEVEL_FORMAT.md for a guided tour.
 */
export interface LevelDef {
  id: string;
  world: number;
  name: string;
  /** Visual theme. Defaults to `meadow`. */
  theme?: ThemeName;
  /** Optional override; defaults to GAME.TILE_SIZE (32). */
  tileSize?: number;
  /** Where the player appears, in tile units. */
  playerStart: TilePoint;
  /** Maps single characters in `map` to a tile kind. Unlisted chars are empty. */
  legend: Record<string, TileKind>;
  /** Equal-length rows of characters. */
  map: string[];
  /** Enemies, coins, NPCs, the goal, platforms… */
  objects?: SpawnSpec[];
  /** Short line shown when the level starts. */
  hint?: string;
  /** Mood stops along the level; the world blends between them as you travel. */
  mood?: MoodStop[];
  /** Completion-time targets for the medal. */
  medal?: { goldMs: number; silverMs: number };
  /**
   * The story's final level: replays the player's recorded runs as ghosts and
   * marks the ending as seen when completed.
   */
  echoes?: boolean;
  /** Turn on the 2.5D pass: shadows, lighting, depth layers (see DepthFx). */
  depth?: boolean;
  /** Base snowfall on screen, 0..1. */
  snow?: number;
  /**
   * The last level of the story: its `trigger.finale` plays the closing
   * cinematic and the result screen becomes the final results.
   */
  finale?: boolean;
}

export type ThemeName = 'meadow' | 'cave' | 'dusk' | 'pines' | 'canyon' | 'archive';

/**
 * One point on a level's emotional curve. `x` is in tiles. Colours are plain
 * numbers (0xRRGGBB written as decimal in JSON). See docs/LEVEL_FORMAT.md.
 */
export interface MoodStop {
  x: number;
  /** Camera background colour. */
  sky: number;
  /** Full-screen tint laid over the world. */
  tint: number;
  tintAlpha: number;
  /** 0 = cheerful, 1 = deeply wrong. Drives snowmen, glitches, colour drain. */
  unease: number;
  music: 'happy' | 'golden' | 'sunset' | 'tense' | 'eerie' | 'archive';
  /** Zone title shown once when the player enters it. */
  label?: string;
}

/** Theme colours + which tile textures to draw. */
export interface Theme {
  sky: number;
  hillFar: number;
  hillNear: number;
  cloud: number;
  accent: number;
}

/** Payloads for the global event bus. Add your own events here. */
export interface GameEvents {
  'coins:changed': { coins: number };
  'lives:changed': { lives: number };
  'score:changed': { score: number };
  'level:started': {
    levelId: string;
    name: string;
    hint?: string;
    lives: number;
    coins: number;
    score: number;
  };
  'level:complete': { levelId: string; coins: number; score: number; lives: number };
  'game:over': { levelId: string; coins: number; score: number };
  toast: { text: string };
  'tuning:changed': { key: string; value: number };
  /** Static talking over the radio. `unease` 0..1 colours the line. */
  radio: { text: string; unease: number; ai?: boolean };
  /** A character speaking in the dialogue panel (the Last Observer). */
  dialogue: {
    name: string;
    text: string;
    /** True only when this exact line came back from the language model. */
    ai: boolean;
    /** More lines follow: the panel shows the "continue" prompt. */
    more: boolean;
    tone: 'friendly' | 'ghost' | 'truth';
    /** Bark: nobody has to press anything; the panel closes by itself. */
    auto?: boolean;
  };
  'dialogue:close': Record<string, never>;
  /** The interaction key, or a tap on the dialogue panel. */
  interact: Record<string, never>;
  /** Memory Cores collected in the current level. */
  'cores:changed': { count: number; total: number };
  /** Cinematic bars + the skip prompt, and the closing story card. */
  cinema: { on: boolean; card?: string };
  'power:changed': {
    ride: 'cycle' | 'skate' | 'plane' | null;
    rideFraction: number;
    lifebuoy: boolean;
    shieldHits: number;
    boosting: boolean;
  };
  'race:update': {
    active: boolean;
    place: number;
    total: number;
    /** 0..1 along the course for every racer; index 0 is the player. */
    progress: number[];
  };
  /** Chase pressure, 0..1. `kind` picks the red or the black vignette. */
  danger: { level: number; kind: 'wolf' | 'shadow' | null };
  'screen:mood': { tint: number; alpha: number; snow: number; ember: number; unease: number };
  'screen:flash': { color: number; ms: number };
  'screen:glitch': { ms: number };
  'screen:banner': { text: string; color: string };
}

/** Result handed to the ResultScene. */
export interface RunResult {
  outcome: 'complete' | 'gameover';
  levelId: string;
  coins: number;
  score: number;
  lives: number;
  /** Detailed statistics for the Frozen Signal levels. */
  stats?: import('@/systems/RunStats').RunStatsSnapshot;
  /** Story levels finished so far (level numbers), for the final results. */
  completedLevels?: number[];
}
