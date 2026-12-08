import type Phaser from 'phaser';

/**
 * Winter pixel art, **generated at runtime** with the canvas 2D API — same idea
 * as `textures.ts`, just a bigger set. Everything faces RIGHT.
 *
 * Multi-frame textures are horizontal strips sliced into numeric frames
 * (0, 1, 2 …), so `sprite.setFrame(1)` or an animation with
 * `generateFrameNumbers` both work.
 */
export const ART = {
  tileSnowTop: 'tile-snow-top',
  tileSnowDirt: 'tile-snow-dirt',
  tileRockTop: 'tile-rock-top',
  tileRockDirt: 'tile-rock-dirt',
  wolf: 'wolf',
  boar: 'boar',
  bunny: 'bunny',
  bird: 'bird',
  crow: 'crow',
  snowmanBody: 'snowman-body',
  snowmanHead: 'snowman-head',
  pine: 'pine',
  deadTree: 'dead-tree',
  log: 'log',
  chip: 'chip',
  fire: 'fire',
  box: 'mystery-box',
  boxUsed: 'mystery-box-used',
  iconLifebuoy: 'icon-lifebuoy',
  iconCycle: 'icon-cycle',
  iconSkate: 'icon-skate',
  iconPlane: 'icon-plane',
  iconShield: 'icon-shield',
  cycle: 'cycle',
  skateboard: 'skateboard',
  plane: 'plane',
  shield: 'shield',
  archer: 'archer',
  sentinel: 'sentinel',
  arrow: 'arrow',
  bolt: 'bolt',
  icicle: 'icicle',
  jet: 'fire-jet',
  flame: 'jet-flame',
  staticBot: 'static-bot',
  staticBotDark: 'static-bot-dark',
  beast: 'beast',
  eyes: 'beast-eyes',
  checkpoint: 'checkpoint',
  lamp: 'lamp',
  finish: 'finish',
  branch: 'branch',
  snowflake: 'snowflake',
  ember: 'ember',
  spark: 'spark',
  smoke: 'smoke',
  dust: 'dust',
  medalGold: 'medal-gold',
  medalSilver: 'medal-silver',
  medalBronze: 'medal-bronze',
  vignette: 'vignette',
  observer: 'observer',
  observerFace: 'observer-face',
  memoryCore: 'memory-core',
  iconCore: 'icon-core',
  tileArchiveTop: 'tile-archive-top',
  tileArchiveFill: 'tile-archive-fill',
  archiveGate: 'archive-gate',
  fadePlatform: 'fade-platform',
  signalPlatform: 'signal-platform',
  signalLamp: 'signal-lamp',
  fragment: 'memory-fragment',
  beam: 'energy-beam',
  firewall: 'firewall',
  memoryArch: 'memory-arch',
  pillar: 'archive-pillar',
  dataMote: 'data-mote',
} as const;

type Ctx = CanvasRenderingContext2D;
type Draw = (ctx: Ctx, frame: number) => void;

interface SheetOptions {
  /** Outline colour traced around the opaque pixels. `null` = no outline. */
  ink?: string | null;
  /** Extra layer drawn after the outline (glows, strings, flames). */
  over?: Draw;
}

const INK = '#1b2430';
const SNOW = '#f6f9fd';
const SNOW_SHADE = '#c6d7ea';
const ICE = '#bfe6fb';
const ICE_DARK = '#74bfee';
const METAL = '#3a4150';
const METAL_DARK = '#272c38';
const METAL_LIGHT = '#8d99ae';
const WOOD = '#6b4423';
const WOOD_DARK = '#4a2d16';
const WOOD_LIGHT = '#d9a066';
const NO_INK: SheetOptions = { ink: null };

/* ---------------------------------------------------------------- plumbing */

function makeCanvas(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (ctx: Ctx) => void,
): void {
  if (scene.textures.exists(key)) return;
  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) return;
  const ctx = texture.getContext();
  ctx.imageSmoothingEnabled = false;
  draw(ctx);
  texture.refresh();
}

function addFrames(
  scene: Phaser.Scene,
  key: string,
  count: number,
  frameW: number,
  frameH: number,
): void {
  if (!scene.textures.exists(key)) return;
  const texture = scene.textures.get(key);
  for (let i = 0; i < count; i++) {
    if (texture.has(String(i))) continue;
    texture.add(i, 0, i * frameW, 0, frameW, frameH);
  }
}

/** Draws `count` frames side by side (each in its own local coordinates). */
function sheet(
  scene: Phaser.Scene,
  key: string,
  frameW: number,
  frameH: number,
  count: number,
  draw: Draw,
  options: SheetOptions = {},
): void {
  const ink = options.ink === undefined ? INK : options.ink;
  makeCanvas(scene, key, frameW * count, frameH, (ctx) => {
    const layer = (frame: number, fn: Draw) => {
      ctx.save();
      ctx.translate(frame * frameW, 0);
      ctx.beginPath();
      ctx.rect(0, 0, frameW, frameH);
      ctx.clip();
      fn(ctx, frame);
      ctx.restore();
    };
    for (let f = 0; f < count; f++) {
      layer(f, draw);
      if (ink) outline(ctx, f * frameW, 0, frameW, frameH, ink);
      if (options.over) layer(f, options.over);
    }
  });
  if (count > 1) addFrames(scene, key, count, frameW, frameH);
}

/* -------------------------------------------------------------- primitives */

function px(ctx: Ctx, color: string, x: number, y: number, w = 1, h = 1): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/** Hard-edged filled circle (no anti-aliasing). */
function disc(ctx: Ctx, color: string, cx: number, cy: number, r: number): void {
  ctx.fillStyle = color;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    const dy = y + 0.5 - cy;
    if (Math.abs(dy) > r) continue;
    const half = Math.sqrt(r * r - dy * dy);
    const x0 = Math.round(cx - half);
    const x1 = Math.round(cx + half);
    if (x1 > x0) ctx.fillRect(x0, y, x1 - x0, 1);
  }
}

/** Hard-edged hollow circle between radius r0 and r1. */
function ring(ctx: Ctx, color: string, cx: number, cy: number, r0: number, r1: number): void {
  ctx.fillStyle = color;
  for (let y = Math.floor(cy - r1); y <= Math.ceil(cy + r1); y++) {
    for (let x = Math.floor(cx - r1); x <= Math.ceil(cx + r1); x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d > r0 && d <= r1) ctx.fillRect(x, y, 1, 1);
    }
  }
}

/** Pixel line made of t×t squares (top-left anchored). */
function line(
  ctx: Ctx,
  color: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  t = 1,
): void {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  ctx.fillStyle = color;
  for (let i = 0; i <= steps; i++) {
    const x = Math.round(x0 + ((x1 - x0) * i) / steps);
    const y = Math.round(y0 + ((y1 - y0) * i) / steps);
    ctx.fillRect(x, y, t, t);
  }
}

/** Hard-edged filled polygon, sampled at pixel centres (even-odd rule). */
function poly(ctx: Ctx, color: string, points: readonly (readonly [number, number])[]): void {
  const ys = points.map(([, y]) => y);
  ctx.fillStyle = color;
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    const cy = y + 0.5;
    const xs: number[] = [];
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length] ?? [ax, ay];
      if (ay <= cy === by <= cy) return;
      xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
    });
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.round(xs[i] ?? 0);
      const x1 = Math.round(xs[i + 1] ?? 0);
      if (x1 > x0) ctx.fillRect(x0, y, x1 - x0, 1);
    }
  }
}

/** Paints an ASCII bitmap: each character looks up a colour, '.' is empty. */
function bitmap(
  ctx: Ctx,
  rows: readonly string[],
  palette: Record<string, string>,
  x = 0,
  y = 0,
): void {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const color = palette[row.charAt(i)];
      if (color) px(ctx, color, x + i, y + j);
    }
  });
}

/** Rows hold several frames separated by a space; pick one of them. */
function pick(rows: readonly string[], frame: number): string[] {
  return rows.map((row) => row.split(' ')[frame] ?? '');
}

/** Traces a 1px outline around every opaque pixel inside the given rect. */
function outline(ctx: Ctx, x0: number, y0: number, w: number, h: number, color: string): void {
  const data = ctx.getImageData(x0, y0, w, h).data;
  const solid = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < w && y < h && (data[(y * w + x) * 4 + 3] ?? 0) > 100;
  ctx.fillStyle = color;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (solid(x, y)) continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
        ctx.fillRect(x0 + x, y0 + y, 1, 1);
      }
    }
  }
}

/** Flame tongue: pointed tip at `tipY`, full width `w` lower down, swaying. */
function blaze(
  ctx: Ctx,
  color: string,
  cx: number,
  tipY: number,
  baseY: number,
  w: number,
  phase: number,
): void {
  for (let y = tipY; y <= baseY; y++) {
    const t = (y - tipY) / Math.max(1, baseY - tipY);
    const half = (w / 2) * Math.min(1, Math.pow(t * 2.2, 0.75));
    const sway = Math.sin(y * 0.45 + phase) * 2 * (1 - t);
    px(ctx, color, Math.round(cx + sway - half), y, Math.max(1, Math.round(half * 2)), 1);
  }
}

/** Tiny deterministic random so speckles are identical on every load. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------- tiles */

function speckle(ctx: Ctx, seed: number, color: string, count: number, w: number, h: number): void {
  const rnd = seeded(seed);
  for (let i = 0; i < count; i++) {
    px(ctx, color, Math.floor(rnd() * (32 - w)), Math.floor(rnd() * (32 - h)), w, h);
  }
}

function drawSnowDirt(ctx: Ctx): void {
  px(ctx, '#5d4a3e', 0, 0, 32, 32);
  speckle(ctx, 11, '#4f3e34', 10, 3, 2);
  speckle(ctx, 23, '#6f5c50', 7, 2, 2);
  speckle(ctx, 37, '#c9d4e0', 5, 1, 1);
}

function drawSnowTop(ctx: Ctx): void {
  drawSnowDirt(ctx);
  // eight 4px columns of snow, each a slightly different depth
  [9, 10, 10, 8, 9, 11, 10, 8].forEach((depth, i) => {
    px(ctx, 'rgba(0, 0, 0, 0.25)', i * 4, depth, 4, 1);
    px(ctx, '#ffffff', i * 4, 0, 4, depth - 2);
    px(ctx, '#cfe0f2', i * 4, depth - 2, 4, 2);
  });
  px(ctx, '#e3eefa', 5, 3, 3, 1);
  px(ctx, '#e3eefa', 20, 2, 2, 1);
  px(ctx, '#e3eefa', 13, 5, 2, 1);
}

function drawRockDirt(ctx: Ctx): void {
  px(ctx, '#2b2540', 0, 0, 32, 32);
  speckle(ctx, 5, '#342d4d', 8, 5, 3);
  speckle(ctx, 9, '#231e36', 7, 4, 2);
  const crack = '#17132a';
  line(ctx, crack, 5, 6, 10, 12);
  line(ctx, crack, 10, 12, 8, 18);
  line(ctx, crack, 22, 16, 27, 21);
  line(ctx, crack, 27, 21, 25, 27);
  line(ctx, crack, 17, 3, 20, 7);
}

function drawRockTop(ctx: Ctx): void {
  drawRockDirt(ctx);
  px(ctx, '#4a4268', 0, 0, 32, 4);
  px(ctx, '#3a3356', 0, 4, 32, 1);
  px(ctx, '#eef8ff', 0, 0, 32, 1);
  px(ctx, '#a9cbe6', 0, 1, 32, 1);
  [3, 12, 18, 27].forEach((x) => px(ctx, '#a9cbe6', x, 2, 2, 1));
}

/* --------------------------------------------------------------- creatures */

function drawWolf(ctx: Ctx, f: number): void {
  const fur = '#8d97a6';
  const dark = '#687282';
  const light = '#c5ccd6';
  const far =
    f === 0
      ? [
          [14, 21, 10, 29],
          [30, 21, 35, 29],
        ]
      : [
          [13, 21, 18, 29],
          [31, 21, 27, 29],
        ];
  const near =
    f === 0
      ? [
          [11, 20, 5, 28],
          [33, 20, 40, 28],
        ]
      : [
          [11, 20, 14, 28],
          [33, 20, 31, 28],
        ];
  far.forEach(([a = 0, b = 0, c = 0, d = 0]) => line(ctx, dark, a, b, c, d, 2));
  // tail
  line(ctx, fur, 9, 13, 3, f === 0 ? 9 : 15, 3);
  px(ctx, light, 2, f === 0 ? 8 : 15, 3, 3);
  // body + chest
  px(ctx, fur, 9, 12, 26, 10);
  px(ctx, dark, 10, 12, 20, 2);
  px(ctx, light, 12, 20, 18, 2);
  px(ctx, fur, 30, 9, 8, 11);
  px(ctx, light, 33, 16, 4, 4);
  near.forEach(([a = 0, b = 0, c = 0, d = 0]) => line(ctx, fur, a, b, c, d, 3));
  // head, ears, snout
  px(ctx, fur, 34, 5, 9, 9);
  px(ctx, fur, 35, 2, 2, 3);
  px(ctx, dark, 39, 2, 2, 3);
  px(ctx, fur, 42, 8, 5, 4);
  px(ctx, INK, 46, 8, 1, 2);
  px(ctx, INK, 38, 6, 4, 1);
  px(ctx, '#ffd23f', 39, 7, 2, 2);
  if (f === 0) {
    px(ctx, dark, 41, 12, 5, 1);
  } else {
    px(ctx, '#8f2233', 41, 12, 4, 2);
    px(ctx, dark, 40, 14, 6, 2);
    px(ctx, '#ffffff', 44, 12, 1, 1);
    px(ctx, '#ffffff', 42, 13, 1, 1);
  }
}

function drawBoar(ctx: Ctx, f: number): void {
  const fur = '#7b4a2d';
  const dark = '#54301c';
  const far =
    f === 0
      ? [
          [12, 18, 9, 24],
          [26, 18, 29, 24],
        ]
      : [
          [11, 18, 14, 24],
          [27, 18, 24, 24],
        ];
  const near =
    f === 0
      ? [
          [8, 18, 4, 24],
          [29, 18, 33, 24],
        ]
      : [
          [8, 18, 10, 24],
          [30, 18, 28, 24],
        ];
  far.forEach(([a = 0, b = 0, c = 0, d = 0]) => line(ctx, dark, a, b, c, d, 3));
  // curly tail
  px(ctx, dark, 2, 9, 3, 1);
  px(ctx, dark, 2, 7, 1, 2);
  // barrel body with a bristly mane
  px(ctx, fur, 5, 7, 26, 13);
  px(ctx, fur, 4, 9, 1, 9);
  px(ctx, fur, 9, 5, 18, 2);
  for (let i = 0; i < 5; i++) px(ctx, dark, 9 + i * 4, 4 - (i % 2), 3, 2 + (i % 2));
  px(ctx, dark, 6, 17, 22, 3);
  near.forEach(([a = 0, b = 0, c = 0, d = 0]) => line(ctx, '#643a22', a, b, c, d, 3));
  // head, ear, snout
  px(ctx, fur, 28, 8, 8, 11);
  px(ctx, dark, 27, 5, 3, 4);
  px(ctx, fur, 34, 12, 4, 6);
  px(ctx, '#c58b76', 36, 12, 3, 5);
  px(ctx, dark, 37, 13, 1, 2);
  px(ctx, '#ffffff', 31, 10, 2, 2);
  px(ctx, INK, 32, 10, 1, 2);
  // tusks
  px(ctx, '#ffffff', 32, 17, 3, 2);
  px(ctx, '#ffffff', 34, 15, 2, 2);
}

const BUNNY = [
  '................ ................',
  '........ww.ww... .....www........',
  '........ww.wp... ......wppww.....',
  '........ww.wp... .........wwwww..',
  '........wwwwp... ....wwwwwwwkww..',
  '.......wwwwwww.. ..wwwwwwwwwwwwp.',
  '.......wwwwkww.. .wwwwwwwwwwwww..',
  '.......wwwwwwp.. .wwwwwwwwwwww...',
  '...wwwwwwwwww... .wsswwwwwwww....',
  '..wwwwwwwwwww... ..ssss..wwww....',
  '.wwwwwwwwwwww... .sss......www...',
  '.wwwwwwwwwwww... .ss........ww...',
  '.wsswwwwwwww.... ................',
  '..ssswwwswww.... ................',
  '...ssssswww..... ................',
  '................ ................',
];

const BIRD = [
  '................ ................',
  '................ ....dd..........',
  '................ ....ddd.........',
  '.........bbb.... .....ddd.bbb....',
  '........bbbbb... .....dddbbbbb...',
  '........bbkbbyy. ......ddbbkbbyy.',
  '.......bbrrrr... ......dbbrrrr...',
  '....bbbbbrrrr... ....bbbbbrrrr...',
  '...bddddbrrrr... ...bbbbbbrrrr...',
  '..bbdddddrrrr... .ddbbbbbbrrrr...',
  '.ddbbdddbwrr.... .dd.bbbbbwrr....',
  '.dd.bbbbwww..... .....bbbwww.....',
  '.....bbwww...... ......bwww......',
  '......k..k...... ................',
  '.....kk.kk...... ................',
  '................ ................',
];

const CROW = [
  '.................... ....................',
  '.................... .....hh.............',
  '.................... .....hhhh...........',
  '...........cccc..... ......hhhh.cccc.....',
  '..........cccccc.... ......hhhhcccccc....',
  '..........cccwccggg. .......hhhcccwccggg.',
  '.........ccccccgg... .......hhccccccgg...',
  '.....ccccccccccc.... .....ccccccccccc....',
  '....chhhhhccccc..... ....ccccccccccc.....',
  '...cchhhhhhcccc..... .cccccccccccccc.....',
  '..ccchhhhhcccc...... .ccc.cccccccc.......',
  '.cccc.ccccccc....... ......cccccc........',
  '.ccc....cccc........ ....................',
  '........g..g........ ....................',
  '.......gg.gg........ ....................',
  '.................... ....................',
];

function drawBunny(ctx: Ctx, f: number): void {
  bitmap(ctx, pick(BUNNY, f), { w: SNOW, s: SNOW_SHADE, p: '#f29bb2', k: INK });
}

function drawBird(ctx: Ctx, f: number): void {
  const palette = { b: '#7a5540', d: '#523626', r: '#e5483b', y: '#f2b632', w: '#f1e9dc', k: INK };
  bitmap(ctx, pick(BIRD, f), palette);
}

function drawCrow(ctx: Ctx, f: number): void {
  bitmap(ctx, pick(CROW, f), { c: '#262333', h: '#454160', g: '#6a6880', w: '#ffffff' });
}

function drawBeast(ctx: Ctx, f: number): void {
  const c = '#120d1f';
  // four thick legs: stretched out on frame 0, gathered under the belly on frame 1
  const feet = f === 0 ? [5, 22, 41, 58] : [16, 25, 38, 47];
  [15, 22, 41, 48].forEach((hip, i) => line(ctx, c, hip, 38, feet[i] ?? hip, 51, 5));
  line(ctx, c, 8, 32, 1, f === 0 ? 22 : 27, 3);
  // haunch, hunched back, chest
  disc(ctx, c, 18, 32, 11);
  disc(ctx, c, 32, 27, 15);
  disc(ctx, c, 46, 30, 11);
  // head: long snout with a hooked fang, jaw snaps open on frame 1
  disc(ctx, c, 55, 26, 7);
  px(ctx, c, 56, 22, 14, 7);
  px(ctx, c, 68, 29, 2, 2);
  if (f === 0) {
    px(ctx, c, 56, 29, 11, 3);
  } else {
    line(ctx, c, 56, 31, 64, 35, 3);
    px(ctx, c, 65, 33, 1, 2);
  }
  // ears + spikes along the spine, all swept backwards
  const spike = (x: number, y: number, h: number) => {
    for (let i = 0; i < h; i++) {
      px(ctx, c, x - Math.round((h - i) * 0.4), y - h + i, 1 + Math.round(i * 0.7), 1);
    }
  };
  const spikes = [
    [52, 20, 7],
    [58, 21, 6],
    [12, 24, 7],
    [19, 17, 9],
    [27, 13, 11],
    [35, 13, 10],
    [43, 19, 8],
  ];
  spikes.forEach(([x = 0, y = 0, h = 0]) => spike(x, y, h));
}

function drawEyes(ctx: Ctx): void {
  [1, 13].forEach((x) => {
    px(ctx, 'rgba(255, 45, 45, 0.3)', x, 1, 10, 6);
    px(ctx, '#ff2d2d', x + 1, 2, 5, 2);
    px(ctx, '#ff2d2d', x + 3, 3, 6, 2);
    px(ctx, '#ffffff', x + 3, 3, 4, 1);
  });
}

/* ----------------------------------------------------------------- snowman */

function snowball(ctx: Ctx, cx: number, cy: number, r: number): void {
  disc(ctx, SNOW_SHADE, cx, cy, r);
  disc(ctx, SNOW, cx - 1, cy - 1, r - 1.5);
}

function drawSnowmanBody(ctx: Ctx): void {
  // stick arms first so the snowballs overlap them
  line(ctx, WOOD, 9, 13, 1, 8, 2);
  line(ctx, WOOD, 4, 9, 4, 6);
  line(ctx, WOOD, 21, 13, 29, 8, 2);
  line(ctx, WOOD, 27, 9, 27, 6);
  snowball(ctx, 16, 28, 10.5);
  snowball(ctx, 16, 11.5, 8);
  px(ctx, INK, 15, 8, 2, 2);
  px(ctx, INK, 15, 13, 2, 2);
}

function drawSnowmanHead(ctx: Ctx): void {
  snowball(ctx, 9.5, 10, 7.5);
  px(ctx, INK, 8, 7, 2, 2);
  px(ctx, INK, 12, 7, 2, 2);
  // carrot nose
  px(ctx, '#f08a24', 12, 10, 5, 2);
  px(ctx, '#f08a24', 17, 10, 2, 1);
  px(ctx, '#c96a12', 12, 11, 4, 1);
  // smile
  px(ctx, INK, 7, 13, 1, 1);
  px(ctx, INK, 8, 14, 4, 1);
  px(ctx, INK, 12, 13, 1, 1);
}

/* ----------------------------------------------------------------- scenery */

function drawPine(ctx: Ctx): void {
  px(ctx, WOOD, 28, 90, 8, 21);
  px(ctx, WOOD_DARK, 33, 90, 3, 21);
  const tier = (y0: number, y1: number, maxW: number) => {
    for (let y = y0; y < y1; y++) {
      const t = (y - y0) / (y1 - y0 - 1);
      const half = Math.max(1, Math.round((maxW / 2) * t));
      px(ctx, t > 0.85 ? '#1c5236' : '#2f7d4f', 32 - half, y, half * 2, 1);
      if (t > 0.85) continue;
      // snow lies thick near the tip and thins out down the slope
      const snow = Math.min(half, 3 + Math.round(5 * (1 - t)));
      px(ctx, '#ffffff', 32 - half, y, snow, 1);
      px(ctx, SNOW_SHADE, 32 + half - snow, y, snow, 1);
    }
  };
  tier(58, 98, 58);
  tier(32, 70, 44);
  tier(6, 42, 30);
  // a few clumps resting on the boughs
  [
    [22, 84],
    [38, 78],
    [27, 58],
    [36, 30],
  ].forEach(([x = 0, y = 0]) => {
    px(ctx, '#ffffff', x, y, 5, 2);
    px(ctx, SNOW_SHADE, x + 1, y + 2, 3, 1);
  });
}

function drawDeadTree(ctx: Ctx): void {
  const bark = '#1e1830';
  const lit = '#3a2f52';
  // trunk + roots
  px(ctx, bark, 24, 107, 16, 4);
  line(ctx, bark, 27, 102, 28, 60, 9);
  line(ctx, bark, 29, 60, 30, 30, 6);
  // right limb
  line(ctx, bark, 33, 64, 46, 48, 4);
  line(ctx, bark, 46, 48, 57, 50, 3);
  line(ctx, bark, 47, 48, 51, 34, 2);
  // left limb
  line(ctx, bark, 28, 74, 14, 58, 4);
  line(ctx, bark, 14, 58, 5, 61, 3);
  line(ctx, bark, 14, 58, 10, 42, 2);
  // crown
  line(ctx, bark, 30, 32, 23, 14, 3);
  line(ctx, bark, 23, 14, 19, 5, 2);
  line(ctx, bark, 33, 34, 42, 17, 3);
  line(ctx, bark, 42, 17, 49, 11, 2);
  // moonlit edge + a hollow
  line(ctx, lit, 28, 102, 29, 62, 2);
  line(ctx, lit, 30, 60, 31, 32, 1);
  px(ctx, '#0f0b1a', 31, 84, 3, 5);
}

function logEnd(ctx: Ctx, cx: number, cy: number): void {
  disc(ctx, WOOD_DARK, cx, cy, 8);
  disc(ctx, WOOD_LIGHT, cx, cy, 6.5);
  ring(ctx, '#b97a3f', cx, cy, 3.4, 4.6);
  disc(ctx, '#b97a3f', cx, cy, 1.5);
}

function drawLog(ctx: Ctx): void {
  px(ctx, INK, 0, 0, 32, 32);
  px(ctx, '#33200f', 1, 1, 30, 30);
  logEnd(ctx, 8.5, 8.5);
  logEnd(ctx, 23.5, 8.5);
  logEnd(ctx, 8.5, 23.5);
  logEnd(ctx, 23.5, 23.5);
  // dusting of snow on the top pair
  px(ctx, SNOW, 4, 1, 9, 2);
  px(ctx, SNOW, 19, 1, 9, 2);
  px(ctx, SNOW_SHADE, 6, 3, 5, 1);
  px(ctx, SNOW_SHADE, 21, 3, 5, 1);
}

function drawChip(ctx: Ctx): void {
  line(ctx, WOOD_LIGHT, 1, 4, 5, 1, 2);
  px(ctx, '#b97a3f', 1, 5, 2, 1);
}

function drawFire(ctx: Ctx, f: number): void {
  const tip = [5, 2, 7][f] ?? 5;
  blaze(ctx, '#f2711c', 16, tip, 26, 20, f * 2.1);
  blaze(ctx, '#ffb627', 16, tip + 7, 26, 12, f * 2.1 + 1);
  blaze(ctx, '#fff3b0', 16, tip + 14, 26, 5, f * 2.1 + 2);
  px(ctx, '#ffb627', [8, 23, 12][f] ?? 8, [7, 10, 3][f] ?? 7, 2, 2);
  // two logs
  px(ctx, INK, 3, 25, 15, 7);
  px(ctx, WOOD, 4, 26, 13, 5);
  px(ctx, WOOD_DARK, 4, 29, 13, 2);
  px(ctx, WOOD_LIGHT, 4, 27, 2, 3);
  px(ctx, INK, 14, 24, 15, 8);
  px(ctx, WOOD, 15, 25, 13, 6);
  px(ctx, WOOD_DARK, 15, 29, 13, 2);
  px(ctx, WOOD_LIGHT, 26, 26, 2, 3);
}

function drawBranch(ctx: Ctx): void {
  px(ctx, '#5a3a22', 1, 7, 62, 9);
  px(ctx, '#3f2716', 1, 13, 62, 3);
  [8, 21, 30, 44, 55].forEach((x) => px(ctx, '#3f2716', x, 10, 5, 1));
  px(ctx, '#3f2716', 37, 9, 3, 3);
  // stub of a snapped twig on the right
  px(ctx, '#5a3a22', 56, 16, 3, 3);
  // snow cap, 4px columns of varying depth
  [4, 5, 6, 5, 4, 5, 6, 6, 5, 4, 5, 6, 5, 4, 5].forEach((depth, i) => {
    px(ctx, '#ffffff', 2 + i * 4, 3, 4, depth);
    px(ctx, SNOW_SHADE, 2 + i * 4, 3 + depth - 1, 4, 1);
  });
}

function drawIcicle(ctx: Ctx): void {
  for (let y = 0; y < 31; y++) {
    const w = Math.max(1, Math.round(12 * Math.pow(1 - y / 31, 1.2)));
    const x = 8 - Math.ceil(w / 2);
    px(ctx, ICE, x, y, w, 1);
    if (w > 3) px(ctx, '#ffffff', x + 1, y, 1, 1);
    if (w > 2) px(ctx, ICE_DARK, x + w - Math.ceil(w / 3), y, Math.ceil(w / 3), 1);
  }
  px(ctx, '#ffffff', 2, 0, 12, 1);
}

function drawLamp(ctx: Ctx): void {
  px(ctx, METAL, 7, 14, 2, 30);
  px(ctx, METAL, 5, 43, 6, 4);
  px(ctx, METAL_LIGHT, 7, 14, 1, 29);
  px(ctx, METAL, 5, 19, 6, 1);
  // lantern head
  px(ctx, METAL, 7, 1, 2, 2);
  px(ctx, METAL, 4, 3, 8, 2);
  px(ctx, '#e8f1ff', 5, 5, 6, 7);
  px(ctx, '#ffffff', 6, 6, 3, 4);
  px(ctx, METAL, 4, 12, 8, 2);
}

function drawLampGlow(ctx: Ctx): void {
  disc(ctx, 'rgba(215, 232, 255, 0.22)', 8, 8.5, 7.5);
}

function drawCheckpoint(ctx: Ctx, f: number): void {
  // post + foot
  px(ctx, WOOD, 11, 18, 3, 21);
  px(ctx, WOOD_DARK, 13, 18, 1, 21);
  px(ctx, WOOD_DARK, 8, 37, 9, 2);
  // lantern
  px(ctx, METAL, 11, 2, 3, 2);
  px(ctx, METAL, 7, 4, 11, 2);
  px(ctx, f === 1 ? '#ffd166' : '#2b3340', 8, 6, 9, 9);
  px(ctx, f === 1 ? '#fff3b0' : '#3b4656', 10, 8, 5, 5);
  px(ctx, METAL, 8, 6, 1, 9);
  px(ctx, METAL, 16, 6, 1, 9);
  px(ctx, METAL, 7, 15, 11, 2);
  px(ctx, METAL, 11, 17, 3, 1);
}

function drawCheckpointGlow(ctx: Ctx, f: number): void {
  if (f !== 1) return;
  disc(ctx, 'rgba(255, 209, 102, 0.2)', 12.5, 10.5, 11);
  disc(ctx, 'rgba(255, 224, 138, 0.25)', 12.5, 10.5, 7.5);
}

function drawFinish(ctx: Ctx): void {
  px(ctx, '#b9c2cc', 4, 5, 3, 57);
  px(ctx, '#e8eef4', 4, 5, 1, 57);
  px(ctx, '#6c757d', 1, 60, 9, 3);
  disc(ctx, '#ffd166', 5.5, 4, 2.5);
  // 6×5 checks with a gentle wave
  const wave = [0, 1, 2, 1, 0, 1];
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 5; j++) {
      px(
        ctx,
        (i + j) % 2 === 0 ? '#ffffff' : '#1b2430',
        7 + i * 4,
        7 + j * 4 + (wave[i] ?? 0),
        4,
        4,
      );
    }
  }
}

/* ------------------------------------------------------------------- boxes */

const QUESTION = [
  '..XXXXXX..',
  '.XXXXXXXX.',
  'XXX....XXX',
  'XXX....XXX',
  '.......XXX',
  '.....XXXX.',
  '....XXXX..',
  '....XXX...',
  '....XXX...',
  '..........',
  '....XXX...',
  '....XXX...',
  '....XXX...',
];

function drawBox(ctx: Ctx, used: boolean): void {
  const rim = used ? '#5a5249' : '#b3610f';
  px(ctx, INK, 0, 0, 32, 32);
  px(ctx, rim, 1, 1, 30, 30);
  px(ctx, used ? '#7d7468' : '#f5a623', 4, 4, 24, 24);
  px(ctx, used ? '#8f867a' : '#ffc857', 4, 4, 24, 2);
  [2, 28].forEach((x) => [2, 28].forEach((y) => px(ctx, used ? '#8f867a' : '#ffe29a', x, y, 2, 2)));
  if (used) {
    // lid gone: dark empty inside with a lit far wall
    px(ctx, '#2e2a26', 6, 6, 20, 20);
    px(ctx, '#1f1c19', 6, 6, 20, 5);
    px(ctx, '#49423b', 6, 22, 20, 4);
    return;
  }
  bitmap(ctx, QUESTION, { X: rim }, 12, 10);
  bitmap(ctx, QUESTION, { X: '#ffffff' }, 11, 9);
}

/* ------------------------------------------------------------------- icons */

function drawIconLifebuoy(ctx: Ctx): void {
  for (let y = 0; y < 20; y++) {
    for (let x = 0; x < 20; x++) {
      const dx = x - 9.5;
      const dy = y - 9.5;
      const d = Math.hypot(dx, dy);
      if (d > 8.6 || d < 3.4) continue;
      const band = Math.abs(Math.abs(dx) - Math.abs(dy)) < 2.2;
      px(ctx, band ? '#ffffff' : '#e63946', x, y);
    }
  }
}

function drawIconCycle(ctx: Ctx): void {
  ring(ctx, INK, 4.5, 13.5, 2.4, 3.8);
  ring(ctx, INK, 15.5, 13.5, 2.4, 3.8);
  const red = '#e63946';
  line(ctx, red, 4, 12, 7, 7, 2);
  line(ctx, red, 7, 7, 13, 7, 2);
  line(ctx, red, 9, 12, 13, 8, 2);
  line(ctx, red, 7, 8, 9, 12, 2);
  // fork, handlebar, seat
  line(ctx, INK, 14, 5, 15, 13);
  px(ctx, INK, 12, 4, 4, 1);
  px(ctx, INK, 5, 5, 5, 2);
}

function drawIconSkate(ctx: Ctx): void {
  px(ctx, '#e76f51', 3, 9, 14, 3);
  px(ctx, '#e76f51', 1, 8, 3, 2);
  px(ctx, '#e76f51', 16, 8, 3, 2);
  px(ctx, '#f4a261', 3, 9, 14, 1);
  px(ctx, METAL_LIGHT, 4, 12, 3, 1);
  px(ctx, METAL_LIGHT, 13, 12, 3, 1);
  disc(ctx, '#e9ecef', 5.5, 14.5, 2);
  disc(ctx, '#e9ecef', 14.5, 14.5, 2);
}

function drawIconPlane(ctx: Ctx): void {
  const red = '#d62839';
  px(ctx, red, 2, 5, 3, 5);
  px(ctx, red, 2, 9, 13, 4);
  px(ctx, '#f1f3f5', 2, 12, 13, 1);
  px(ctx, '#c9d1d9', 14, 9, 3, 4);
  px(ctx, METAL, 17, 6, 1, 10);
  px(ctx, '#a8dadc', 9, 7, 3, 2);
  px(ctx, '#f1f3f5', 6, 11, 7, 2);
  px(ctx, METAL, 10, 14, 2, 2);
}

function drawIconShield(ctx: Ctx): void {
  for (let y = 2; y < 18; y++) {
    const half = y < 9 ? 7 : Math.max(1, Math.round(7 * Math.sqrt((18 - y) / 9)));
    px(ctx, ICE_DARK, 10 - half, y, half * 2, 1);
    px(ctx, ICE, 10 - half, y, half, 1);
  }
  px(ctx, '#ffffff', 5, 4, 2, 6);
  px(ctx, '#ffffff', 8, 4, 1, 3);
  px(ctx, '#4a90c8', 3, 2, 14, 1);
}

/* ---------------------------------------------------------------- vehicles */

function drawCycle(ctx: Ctx): void {
  [8.5, 31.5].forEach((cx) => {
    ring(ctx, METAL_DARK, cx, 15.5, 4.8, 7);
    px(ctx, METAL_LIGHT, cx - 4.5, 15, 9, 1);
    px(ctx, METAL_LIGHT, cx - 0.5, 11, 1, 9);
    px(ctx, '#e9ecef', cx - 1.5, 14, 3, 3);
  });
  const red = '#e63946';
  line(ctx, red, 8, 14, 15, 6, 2);
  line(ctx, red, 15, 6, 27, 6, 2);
  line(ctx, red, 15, 6, 18, 15, 2);
  line(ctx, red, 18, 15, 27, 6, 2);
  line(ctx, red, 8, 15, 18, 15, 2);
  line(ctx, '#c9d1d9', 27, 3, 31, 15, 2);
  // seat, handlebar, pedal
  px(ctx, METAL_DARK, 12, 3, 7, 2);
  px(ctx, METAL_DARK, 15, 5, 2, 1);
  px(ctx, METAL_DARK, 25, 1, 6, 2);
  px(ctx, METAL_DARK, 17, 16, 4, 2);
}

function drawSkateboard(ctx: Ctx): void {
  px(ctx, '#e76f51', 3, 2, 22, 2);
  px(ctx, '#e76f51', 1, 1, 3, 2);
  px(ctx, '#e76f51', 24, 1, 3, 2);
  px(ctx, '#f4a261', 4, 2, 20, 1);
  px(ctx, METAL_LIGHT, 5, 4, 3, 1);
  px(ctx, METAL_LIGHT, 20, 4, 3, 1);
  px(ctx, '#e9ecef', 5, 5, 3, 2);
  px(ctx, '#e9ecef', 20, 5, 3, 2);
}

function drawPlane(ctx: Ctx): void {
  const red = '#d62839';
  const white = '#f1f3f5';
  // tail fin + stabiliser
  px(ctx, red, 3, 5, 6, 9);
  px(ctx, white, 3, 7, 6, 2);
  px(ctx, white, 1, 14, 9, 2);
  // fuselage with a white belly stripe
  px(ctx, red, 6, 13, 40, 10);
  px(ctx, white, 6, 18, 40, 2);
  px(ctx, '#9d1c2b', 6, 21, 40, 2);
  // open cockpit: a notch for the pilot, windshield in front
  ctx.clearRect(21, 13, 13, 4);
  px(ctx, '#a8dadc', 34, 9, 2, 4);
  px(ctx, '#a8dadc', 35, 11, 2, 2);
  // engine cowling, spinner, propeller
  px(ctx, '#c9d1d9', 44, 12, 6, 12);
  px(ctx, METAL_LIGHT, 44, 21, 6, 3);
  px(ctx, METAL, 50, 16, 2, 4);
  px(ctx, '#5d6679', 52, 5, 2, 24);
  // wing + landing gear
  px(ctx, white, 17, 21, 21, 3);
  px(ctx, SNOW_SHADE, 17, 23, 21, 1);
  px(ctx, METAL, 30, 24, 2, 3);
  disc(ctx, METAL_DARK, 31, 28, 2.6);
  px(ctx, METAL_LIGHT, 30, 27, 2, 2);
  px(ctx, METAL, 8, 23, 2, 2);
}

function drawShield(ctx: Ctx, f: number): void {
  const cracks = f === 0 ? [] : f === 1 ? [13] : [4, 9, 15, 25];
  for (let y = 1; y < 31; y++) {
    if (f === 2 && (y === 20 || y === 21)) continue; // a chunk has broken away
    const t = (y - 15.5) / 15;
    const right = Math.round(10 - 5 * t * t);
    px(ctx, f === 2 ? '#a5cfe6' : ICE, right - 4, y, 4, 1);
    px(ctx, ICE_DARK, right - 4, y, 1, 1);
    px(ctx, '#ffffff', right - 1, y, 1, 1);
    // each crack runs diagonally across the thickness over three rows
    const step = cracks.map((c) => y - c).find((d) => d >= 0 && d < 3);
    if (step !== undefined) px(ctx, '#2f5f8f', right - 4 + step, y, 2, 1);
  }
}

/* ----------------------------------------------------------------- enemies */

function drawArcher(ctx: Ctx, f: number): void {
  const teal = '#1f5a5e';
  const tealDark = '#16454a';
  const tealLight = '#2e7f85';
  // quiver, legs, boots
  px(ctx, WOOD, 7, 13, 3, 10);
  px(ctx, ICE, 7, 11, 1, 2);
  px(ctx, ICE, 9, 11, 1, 2);
  px(ctx, '#16343a', 12, 30, 3, 6);
  px(ctx, '#16343a', 17, 30, 3, 6);
  px(ctx, '#3a2a20', 11, 35, 5, 4);
  px(ctx, '#3a2a20', 17, 35, 5, 4);
  // cloak
  px(ctx, teal, 10, 14, 12, 9);
  px(ctx, teal, 9, 23, 14, 9);
  px(ctx, tealDark, 10, 14, 2, 9);
  px(ctx, tealDark, 9, 23, 3, 9);
  px(ctx, '#9be7ff', 10, 22, 12, 1);
  // hood with a shadowed face and two cold eyes
  disc(ctx, teal, 15.5, 9, 6.5);
  px(ctx, teal, 10, 2, 4, 3);
  px(ctx, '#0e2428', 16, 7, 5, 6);
  px(ctx, '#9be7ff', 17, 9, 1, 2);
  px(ctx, '#9be7ff', 19, 9, 1, 2);
  // bow arm, plus the drawing arm on frame 1
  px(ctx, tealLight, 19, 17, 7, 3);
  px(ctx, '#e3c9a8', 26, 17, 2, 3);
  if (f === 1) {
    px(ctx, tealLight, 12, 17, 4, 3);
    px(ctx, '#e3c9a8', 15, 18, 2, 2);
  }
}

function drawArcherBow(ctx: Ctx, f: number): void {
  const bowX = (y: number): number => Math.round(27 - 4 * Math.pow((y - 19) / 12, 2));
  for (let y = 6; y <= 32; y++) px(ctx, INK, bowX(y) - 1, y, 4, 1);
  for (let y = 7; y <= 31; y++) px(ctx, ICE, bowX(y), y, 2, 1);
  const string = '#e8f7ff';
  if (f === 0) {
    px(ctx, string, 23, 8, 1, 23);
    return;
  }
  line(ctx, string, 23, 8, 16, 19);
  line(ctx, string, 16, 19, 23, 30);
  px(ctx, ICE, 16, 19, 13, 1);
  px(ctx, '#ffffff', 28, 18, 3, 3);
}

function drawSentinel(ctx: Ctx): void {
  // base + column
  px(ctx, METAL, 6, 40, 20, 4);
  px(ctx, METAL_DARK, 4, 44, 24, 3);
  px(ctx, METAL, 10, 19, 12, 21);
  px(ctx, METAL_DARK, 10, 25, 12, 1);
  px(ctx, METAL_DARK, 10, 32, 12, 1);
  px(ctx, METAL_LIGHT, 11, 20, 1, 20);
  px(ctx, '#e5383b', 18, 28, 2, 2);
  // head
  px(ctx, METAL_DARK, 15, 1, 2, 3);
  px(ctx, METAL, 5, 4, 22, 15);
  px(ctx, METAL_DARK, 5, 16, 22, 3);
  px(ctx, METAL_LIGHT, 6, 5, 1, 11);
  px(ctx, METAL_DARK, 9, 4, 18, 2);
  // one big red eye, looking right
  disc(ctx, INK, 19, 11.5, 5.6);
  disc(ctx, '#e5383b', 19, 11.5, 4.5);
  disc(ctx, '#ff8a80', 20, 10.5, 2);
  px(ctx, '#ffffff', 21, 9, 1, 1);
  // muzzle
  px(ctx, METAL_DARK, 27, 13, 3, 4);
  px(ctx, '#e5383b', 29, 14, 1, 2);
}

function drawArrow(ctx: Ctx): void {
  px(ctx, ICE, 2, 2, 13, 2);
  px(ctx, ICE_DARK, 1, 1, 3, 1);
  px(ctx, ICE_DARK, 1, 4, 3, 1);
  px(ctx, '#ffffff', 14, 1, 2, 4);
  px(ctx, '#ffffff', 16, 2, 3, 2);
}

function drawBolt(ctx: Ctx): void {
  px(ctx, 'rgba(255, 60, 60, 0.3)', 0, 1, 16, 6);
  px(ctx, '#ff3b3b', 1, 3, 3, 2);
  px(ctx, '#ff3b3b', 3, 2, 10, 4);
  px(ctx, '#ff3b3b', 13, 3, 2, 2);
  px(ctx, '#ffb3a7', 5, 3, 9, 2);
  px(ctx, '#ffffff', 10, 3, 4, 2);
}

function drawJet(ctx: Ctx): void {
  px(ctx, METAL, 1, 6, 30, 10);
  px(ctx, METAL_DARK, 1, 12, 30, 4);
  px(ctx, METAL_LIGHT, 1, 6, 30, 1);
  px(ctx, METAL_LIGHT, 3, 8, 2, 2);
  px(ctx, METAL_LIGHT, 27, 8, 2, 2);
  // raised nozzle with a glowing slit
  px(ctx, METAL_DARK, 6, 2, 20, 5);
  px(ctx, '#ff7b1c', 9, 2, 14, 2);
  px(ctx, '#ffd166', 11, 2, 10, 1);
}

function drawJetFlame(ctx: Ctx, f: number): void {
  const tip = [2, 6, 4][f] ?? 2;
  blaze(ctx, '#f2711c', 16, tip, 63, 24, f * 2.1);
  blaze(ctx, '#ffb627', 16, tip + 13, 63, 15, f * 2.1 + 1);
  blaze(ctx, '#fff3b0', 16, tip + 28, 63, 7, f * 2.1 + 2);
}

/* -------------------------------------------------------------- static bot */

function drawStaticBot(ctx: Ctx, dark: boolean): void {
  const body = dark ? '#4a4658' : '#f2d9a0';
  const shade = dark ? '#33303f' : '#cfae6b';
  // antenna (bent on the dark one)
  if (dark) {
    line(ctx, METAL, 21, 6, 21, 9);
    line(ctx, METAL, 21, 6, 25, 3);
    disc(ctx, '#6b5560', 26, 3, 1.6);
  } else {
    px(ctx, METAL_LIGHT, 21, 4, 1, 6);
    disc(ctx, '#ff5d5d', 21.5, 3, 1.8);
  }
  // radio body, side knobs, feet
  px(ctx, body, 5, 10, 22, 17);
  px(ctx, shade, 5, 23, 22, 4);
  px(ctx, dark ? '#5d596d' : '#fff0c9', 6, 11, 20, 1);
  px(ctx, METAL_LIGHT, 3, 15, 2, 5);
  px(ctx, METAL_LIGHT, 27, 15, 2, 5);
  px(ctx, METAL, 8, 27, 6, 4);
  px(ctx, METAL, 18, 27, 6, 4);
  // two round eyes
  const eyes = dark ? ['#ff3b3b', '#20242c'] : ['#4de3ff', '#4de3ff'];
  [11.5, 20.5].forEach((cx, i) => {
    disc(ctx, '#16323a', cx, 15.5, 3.6);
    disc(ctx, eyes[i] ?? '#4de3ff', cx, 15.5, 2.5);
    if (!dark) px(ctx, '#ffffff', cx - 1.5, 14, 1, 1);
  });
  // speaker-grille mouth (a smile on the friendly one)
  px(ctx, METAL, 10, 21, 12, 4);
  if (!dark) {
    px(ctx, METAL, 9, 20, 2, 2);
    px(ctx, METAL, 21, 20, 2, 2);
  }
  [11, 14, 17, 20].forEach((x) => px(ctx, dark ? '#5d596d' : METAL_LIGHT, x, 22, 1, 2));
}

/* --------------------------------------------------------------- particles */

function drawSnowflake(ctx: Ctx): void {
  bitmap(ctx, ['..ww..', '..ww..', 'wwwwww', 'wwwwww', '..ww..', '..ww..'], { w: '#ffffff' });
}

function drawEmber(ctx: Ctx): void {
  disc(ctx, '#ff8c1a', 3, 3, 3);
  disc(ctx, '#ffe066', 3, 3, 1.6);
}

function drawSpark(ctx: Ctx): void {
  const rows = [
    '...yy...',
    '...ww...',
    '..ywwy..',
    'ywwwwwwy',
    'ywwwwwwy',
    '..ywwy..',
    '...ww...',
    '...yy...',
  ];
  bitmap(ctx, rows, { w: '#ffffff', y: '#ffe066' });
}

function drawSmoke(ctx: Ctx): void {
  disc(ctx, 'rgba(140, 146, 158, 0.45)', 6, 6, 6);
  disc(ctx, 'rgba(176, 182, 194, 0.6)', 5.5, 5.5, 4.2);
  disc(ctx, 'rgba(214, 219, 228, 0.7)', 5, 5, 2.2);
}

function drawDust(ctx: Ctx): void {
  disc(ctx, 'rgba(226, 236, 248, 0.45)', 5, 5, 5);
  disc(ctx, 'rgba(245, 250, 255, 0.8)', 4.5, 4.5, 3);
}

/* ---------------------------------------------------------------------- ui */

function drawMedal(ctx: Ctx, metal: string, dark: string, light: string): void {
  // ribbon: two strips meeting in a V
  for (let y = 1; y < 20; y++) {
    const lean = Math.round(y * 0.3);
    px(ctx, '#2f6fb5', 7 + lean, y, 6, 1);
    px(ctx, '#e9f2fb', 9 + lean, y, 2, 1);
    px(ctx, '#255a94', 19 - lean, y, 6, 1);
    px(ctx, '#c6d7ea', 21 - lean, y, 2, 1);
  }
  disc(ctx, dark, 16, 27.5, 10.5);
  disc(ctx, metal, 16, 27.5, 9);
  ring(ctx, dark, 16, 27.5, 5.8, 6.8);
  // star-ish emblem + shine
  px(ctx, light, 15, 23, 2, 9);
  px(ctx, light, 12, 26, 8, 2);
  px(ctx, light, 14, 25, 4, 4);
  px(ctx, light, 9, 22, 2, 2);
}

function drawVignette(ctx: Ctx): void {
  const w = 480;
  const h = 270;
  const reach = 255; // radius (in the stretched space) where it turns fully opaque
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(1, h / w); // squash a circular gradient into the 16:9 frame
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  gradient.addColorStop(0, 'rgba(255, 255, 255, 0)');
  gradient.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  gradient.addColorStop(0.72, 'rgba(255, 255, 255, 0.35)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 1)');
  ctx.fillStyle = gradient;
  ctx.fillRect(-w / 2, -w / 2, w, w);
  ctx.restore();
}

/* ------------------------------------------------------- the last observer */

const PARKA = '#1f6f78';
const PARKA_DARK = '#154d57';
const PARKA_LIGHT = '#36989f';
const FUR = '#f4e8cc';
const FUR_SHADE = '#cdb98f';
const SCARF = '#ee5a2a';
const SCARF_DARK = '#b83a18';
const SKIN = '#f3cba8';
const SKIN_SHADE = '#d9a580';
const BEARD = '#c2c8d0';
const BEARD_DARK = '#8b929e';
const GOGGLE = '#2a2e3a';
const AMBER = '#ffab1f';
const AMBER_LIGHT = '#ffe08a';
const TROUSER = '#2c3346';
const TROUSER_DARK = '#1f2433';
const PACK = '#8a5a30';
const MITTEN = '#7a4c26';

/** 16×16 head: hood, fur ruff, goggles pushed up on the forehead, grey beard. */
const OBSERVER_HEAD = [
  '.....tttttt.....',
  '...ttttlllttt...',
  '..tttttttllltt..',
  '.dttttggggggggg.',
  '.dttgggaaAgaaAg.',
  '.dttttgaaagaaag.',
  'ddtttfggggggggg.',
  'ddttffsssssssss.',
  'ddttffsssssswks.',
  'ddttffsssssswkss',
  'ddttffbbsssssss.',
  'ddttffbbbbbbbbb.',
  '.dttffBbbbbbbbb.',
  '.dtttffBbbbbbb..',
  '..dtttfffBBBB...',
  '...ddttffffff...',
];

const OBSERVER_PALETTE: Record<string, string> = {
  t: PARKA,
  d: PARKA_DARK,
  l: PARKA_LIGHT,
  f: FUR,
  s: SKIN,
  g: GOGGLE,
  a: AMBER,
  A: AMBER_LIGHT,
  b: BEARD,
  B: BEARD_DARK,
  w: '#ffffff',
  k: INK,
};

interface ObserverPose {
  /** The whole upper body sits this many pixels lower. */
  bob: number;
  /** Near / far leg: x of the boot and how far it is lifted off the ground. */
  near: readonly [number, number];
  far: readonly [number, number];
  /** Top-left corner of the near / far mitten. */
  nearHand: readonly [number, number];
  farHand: readonly [number, number];
  /** Tip of the scarf tail (not moved by `bob`). */
  tail: readonly [number, number];
  mouth?: boolean;
  wide?: boolean;
}

const OBSERVER_POSES: readonly ObserverPose[] = [
  // 0-1 idle
  { bob: 0, near: [11, 0], far: [16, 0], nearHand: [13, 29], farHand: [17, 28], tail: [3, 30] },
  { bob: 1, near: [11, 0], far: [16, 0], nearHand: [13, 29], farHand: [17, 28], tail: [2, 30] },
  // 2-5 walk: contact, passing, contact, passing
  { bob: 1, near: [17, 0], far: [7, 1], nearHand: [9, 27], farHand: [20, 26], tail: [1, 28] },
  { bob: 0, near: [12, 0], far: [15, 4], nearHand: [12, 29], farHand: [17, 28], tail: [2, 29] },
  { bob: 1, near: [7, 1], far: [17, 0], nearHand: [17, 26], farHand: [10, 27], tail: [1, 28] },
  { bob: 0, near: [14, 4], far: [12, 0], nearHand: [14, 29], farHand: [17, 28], tail: [2, 29] },
  // 6-7 talking
  { bob: 0, near: [11, 0], far: [16, 0], nearHand: [19, 23], farHand: [17, 28], tail: [3, 30] },
  {
    bob: 0,
    near: [11, 0],
    far: [16, 0],
    nearHand: [19, 22],
    farHand: [17, 28],
    tail: [3, 30],
    mouth: true,
  },
  // 8 surprised
  {
    bob: -1,
    near: [10, 0],
    far: [17, 0],
    nearHand: [5, 25],
    farHand: [23, 23],
    tail: [1, 27],
    mouth: true,
    wide: true,
  },
];

function drawObserver(ctx: Ctx, f: number): void {
  const pose = OBSERVER_POSES[f] ?? OBSERVER_POSES[0];
  if (!pose) return;
  const b = pose.bob;
  const leg = (
    cloth: string,
    boot: string,
    hip: number,
    [foot, lift]: readonly [number, number],
  ) => {
    line(ctx, cloth, hip, 33 + b, foot, 39 - lift, 4);
    px(ctx, boot, foot, 42 - lift, 5, 6);
    px(ctx, boot, foot + 5, 45 - lift, 2, 3);
    px(ctx, WOOD_DARK, foot, 47 - lift, 7, 1);
  };
  const arm = (sleeve: string, shoulder: number, [x, y]: readonly [number, number]) => {
    line(ctx, PARKA_DARK, shoulder - 1, 21 + b, x - 1, y + b, 3);
    line(ctx, sleeve, shoulder, 21 + b, x, y + b, 3);
    px(ctx, MITTEN, x, y + b, 3, 3);
  };
  // far side first: arm, leg
  arm(PARKA, 17, pose.farHand);
  leg(TROUSER_DARK, WOOD_DARK, 15, pose.far);
  // small backpack
  px(ctx, PACK, 7, 22 + b, 3, 9);
  px(ctx, WOOD_LIGHT, 7, 22 + b, 3, 1);
  px(ctx, WOOD_DARK, 7, 28 + b, 3, 3);
  // scarf: knot at the nape, long thin tail hanging down behind the pack
  const [tailX, tailY] = pose.tail;
  px(ctx, SCARF, 6, 19 + b, 4, 3);
  line(ctx, SCARF, 4, 21 + b, tailX, tailY, 3);
  px(ctx, SCARF_DARK, 9, 19 + b, 1, 3);
  px(ctx, SCARF_DARK, tailX, tailY, 3, 1);
  px(ctx, SCARF, tailX, tailY + 3, 1, 1);
  px(ctx, SCARF, tailX + 2, tailY + 3, 1, 1);
  leg(TROUSER, WOOD, 12, pose.near);
  // parka with a fur hem
  px(ctx, PARKA, 10, 19 + b, 12, 15);
  px(ctx, PARKA_DARK, 10, 19 + b, 2, 15);
  px(ctx, PARKA_DARK, 17, 27 + b, 4, 1);
  px(ctx, FUR, 10, 32 + b, 12, 2);
  px(ctx, FUR_SHADE, 10, 33 + b, 12, 1);
  // head, then the scarf wrapped under the beard
  bitmap(ctx, OBSERVER_HEAD, OBSERVER_PALETTE, 8, 2 + b);
  if (pose.wide) {
    px(ctx, '#ffffff', 19, 9 + b, 3, 3);
    px(ctx, INK, 21, 10 + b, 1, 1);
  }
  px(ctx, pose.mouth ? '#4a1c22' : BEARD_DARK, 19, 14 + b, 3, pose.mouth ? 2 : 1);
  px(ctx, SCARF, 10, 17 + b, 12, 3);
  px(ctx, SCARF_DARK, 10, 19 + b, 12, 1);
  px(ctx, SCARF_DARK, 14, 17 + b, 1, 2);
  px(ctx, SCARF_DARK, 18, 17 + b, 1, 2);
  arm(PARKA_LIGHT, 13, pose.nearHand);
}

function drawObserverFace(ctx: Ctx): void {
  // shoulders + backpack straps
  px(ctx, PARKA, 8, 38, 32, 3);
  px(ctx, PARKA, 4, 41, 40, 7);
  px(ctx, PARKA_DARK, 4, 41, 5, 7);
  px(ctx, PARKA_LIGHT, 38, 42, 4, 6);
  px(ctx, PACK, 10, 41, 3, 7);
  px(ctx, PACK, 36, 41, 3, 7);
  // hood
  disc(ctx, PARKA_DARK, 23, 20, 18);
  disc(ctx, PARKA, 24.5, 20, 16.5);
  px(ctx, PARKA_LIGHT, 24, 3, 8, 2);
  // fur ruff around the face
  disc(ctx, FUR_SHADE, 25, 23, 14);
  disc(ctx, FUR, 25.5, 22.5, 13);
  [
    [13, 20],
    [14, 27],
    [18, 33],
    [31, 35],
    [36, 29],
    [37, 20],
  ].forEach(([x = 0, y = 0]) => px(ctx, FUR_SHADE, x, y, 2, 1));
  // face, with a short grey beard over the jaw and a moustache
  disc(ctx, SKIN, 26, 22, 10.5);
  for (let y = 19; y < 34; y++) {
    for (let x = 14; x < 38; x++) {
      const dx = x + 0.5 - 26;
      const dy = y + 0.5 - 22;
      if (Math.hypot(dx, dy) > 10.5) continue;
      if (y < 26 && Math.abs(dx) < 8) continue;
      px(ctx, y > 30 || dx < -8 ? BEARD_DARK : BEARD, x, y);
    }
  }
  px(ctx, BEARD, 22, 25, 11, 2);
  px(ctx, '#4a1c22', 25, 28, 6, 1);
  [
    [20, 29],
    [24, 30],
    [29, 30],
    [33, 28],
  ].forEach(([x = 0, y = 0]) => px(ctx, BEARD_DARK, x, y, 1, 2));
  // eyes look right, brows, nose
  [22, 30].forEach((x) => {
    px(ctx, BEARD_DARK, x - 1, 16, 5, 1);
    px(ctx, '#ffffff', x, 18, 3, 3);
    px(ctx, INK, x + 1, 18, 2, 3);
    px(ctx, '#ffffff', x + 2, 18, 1, 1);
  });
  px(ctx, SKIN_SHADE, 27, 20, 1, 4);
  px(ctx, SKIN_SHADE, 27, 24, 3, 1);
  px(ctx, '#eeb095', 19, 22, 2, 2);
  // goggles pushed up on the forehead
  px(ctx, GOGGLE, 9, 8, 30, 3);
  [14, 27].forEach((x) => {
    px(ctx, GOGGLE, x + 1, 5, 9, 9);
    px(ctx, GOGGLE, x, 6, 11, 7);
    px(ctx, AMBER, x + 1, 6, 9, 7);
    px(ctx, '#d9860f', x + 1, 11, 9, 2);
    px(ctx, AMBER_LIGHT, x + 2, 7, 4, 2);
    px(ctx, AMBER_LIGHT, x + 7, 9, 1, 1);
  });
  // scarf, knotted on his right with the tail hanging down
  px(ctx, SCARF, 12, 34, 27, 2);
  px(ctx, SCARF, 10, 36, 31, 4);
  px(ctx, SCARF_DARK, 10, 39, 31, 1);
  [17, 24, 31].forEach((x) => px(ctx, SCARF_DARK, x, 35, 1, 3));
  px(ctx, SCARF, 13, 39, 7, 9);
  px(ctx, SCARF_DARK, 13, 44, 7, 1);
  px(ctx, SCARF_DARK, 19, 40, 1, 8);
}

/* ---------------------------------------------------------- memory archive */

const NAVY = '#141a3a';
const NAVY_DARK = '#0b0f26';
const NAVY_LIGHT = '#232c5c';
const CYAN = '#3fe0f5';
const CYAN_DIM = '#1d7f9c';
const CYAN_WHITE = '#d8fbff';
const VIOLET = '#c2a6ff';
const VIOLET_DIM = '#5a48b0';

function drawMemoryCore(ctx: Ctx, f: number): void {
  const pulse = [0, 1, 2, 1][f] ?? 0;
  disc(ctx, 'rgba(255, 255, 255, 0.12)', 14, 14, 11 + pulse);
  disc(ctx, 'rgba(255, 255, 255, 0.14)', 14, 14, 8.5 + pulse * 0.5);
  // a tall octahedron: the edge between its two visible faces sweeps across as it turns
  const split = [0.5, 0.75, 1, 0.25][f] ?? 0.5;
  for (let y = 3; y < 25; y++) {
    const half = Math.max(1, Math.round(8 * (1 - Math.abs(y + 0.5 - 14) / 11.5)));
    const upper = y < 14;
    const edge = Math.round(14 - half + split * half * 2);
    px(ctx, upper ? '#eceff4' : '#d0d6e0', 14 - half, y, half * 2, 1);
    px(ctx, upper ? '#c4cbd7' : '#a5aebd', edge, y, 14 + half - edge, 1);
    px(ctx, '#ffffff', Math.min(edge, 13 + half), y, 1, 1);
    px(ctx, '#ffffff', 14 - half, y, 1, 1);
  }
  px(ctx, '#f7f9fc', 6, 13, 16, 2);
  // bright heart + two orbiting glints
  disc(ctx, '#f7f9fc', 14, 14, 3.4 + pulse * 0.5);
  disc(ctx, '#ffffff', 14, 14, 2 + pulse * 0.5);
  const orbit = [
    [3, 8],
    [8, 2],
    [23, 5],
    [24, 19],
  ][f] ?? [3, 8];
  px(ctx, '#ffffff', orbit[0] ?? 3, orbit[1] ?? 8, 1, 1);
  px(ctx, '#ffffff', 27 - (orbit[0] ?? 3), 27 - (orbit[1] ?? 8), 1, 1);
}

function drawIconCore(ctx: Ctx): void {
  for (let y = 1; y < 13; y++) {
    const half = y < 7 ? y : 13 - y;
    px(ctx, '#ffffff', 7 - half, y, half * 2, 1);
    px(ctx, y < 7 ? '#e3e8ef' : '#bcc4d1', 7, y, half, 1);
  }
  px(ctx, '#ffffff', 1, 6, 12, 1);
  px(ctx, '#ffffff', 5, 4, 1, 2);
}

function drawDataMote(ctx: Ctx): void {
  px(ctx, 'rgba(255, 255, 255, 0.3)', 0, 0, 6, 6);
  px(ctx, 'rgba(255, 255, 255, 0.55)', 1, 1, 4, 4);
  px(ctx, '#ffffff', 2, 2, 2, 2);
}

/** Glass shard outlines (pixel corners, clockwise). */
const SHARDS: readonly (readonly (readonly [number, number])[])[] = [
  [
    [5, 2],
    [24, 6],
    [22, 25],
    [2, 21],
  ],
  [
    [7, 1],
    [25, 7],
    [20, 25],
    [2, 19],
  ],
  [
    [3, 6],
    [21, 2],
    [25, 21],
    [7, 25],
  ],
];

const FRAGMENT_PINE = [
  '....gG....',
  '...wgGG...',
  '..wwgGGG..',
  '...ggGG...',
  '..wggGGG..',
  '.wwgggGGG.',
  '..gggGGG..',
  '.wgggGGGG.',
  'wwggggGGGG',
  '....bb....',
  '....bb....',
];

const FRAGMENT_SNOWMAN = [
  '...kkk...',
  '..kkkkk..',
  '...www...',
  '..wkwkw..',
  '..wwwooo.',
  '..rrrrr..',
  '.wwwwwws.',
  'wwwwkwwss',
  'wwwwwwwss',
  'wwwwkwwss',
  '.wwwwwss.',
  '..sssss..',
];

const FRAGMENT_WOLF = [
  '.ff..FF....',
  '.fff.FFF...',
  '.fffffff...',
  'fffffkkf...',
  'fffffyyffff',
  'fffffffffkk',
  'ffffffllll.',
  'FfffflFFF..',
  '.FFfflll...',
  '..FFF......',
];

const FRAGMENT_CROW = [
  '......ccc..',
  '.....ccwcyy',
  '.....cccc..',
  '..ccccccc..',
  '.chhhhccc..',
  'cchhhhhc...',
  'ccc.cccc...',
  '.....y.y...',
];

const FRAGMENT_PLANE = [
  'rr.........m',
  'rr....aa...m',
  'rrr...aaa..m',
  'rrrrrrrrrrcm',
  'wwwwwwwwwwcm',
  'rrrrrrrrrrcm',
  '...wwwwwww.m',
  '......mm...m',
  '......kk....',
];

const FRAGMENT_SHIELD = [
  'UUUUUUUUUU',
  'UuuuuvvvvU',
  'UuwuuvvvvU',
  'UuwuuvvvvU',
  'UuuuuvvvvU',
  'UuuuuvvvvU',
  'UuuuuvvvvU',
  '.UuuuvvvU.',
  '.UuuuvvvU.',
  '..UuuvvU..',
  '...UuvU...',
  '....UU....',
];

const FRAGMENT_ART = [
  FRAGMENT_PINE,
  FRAGMENT_SNOWMAN,
  FRAGMENT_WOLF,
  FRAGMENT_CROW,
  FRAGMENT_PLANE,
  FRAGMENT_SHIELD,
];

const FRAGMENT_PALETTE: Record<string, string> = {
  g: '#2f7d4f',
  G: '#1c5236',
  w: '#ffffff',
  s: '#8fb0cf',
  b: WOOD,
  k: INK,
  o: '#f08a24',
  r: '#d62839',
  f: '#8d97a6',
  F: '#687282',
  l: '#c5ccd6',
  y: '#ffb627',
  c: '#262333',
  h: '#454160',
  a: '#4a90c8',
  m: METAL,
  u: '#6db3f2',
  v: '#2f6fb5',
  U: '#1d3f73',
};

function drawFragment(ctx: Ctx, f: number): void {
  const shard = SHARDS[f % SHARDS.length] ?? [];
  poly(
    ctx,
    'rgba(190, 240, 255, 0.6)',
    shard.map(([x, y]) => [x + 0.5, y + 0.5] as const),
  );
  shard.forEach(([x, y], i) => {
    const [nx, ny] = shard[(i + 1) % shard.length] ?? [x, y];
    line(ctx, '#e9fbff', x, y, nx, ny);
  });
  line(ctx, 'rgba(255, 255, 255, 0.75)', 6, 8, 8, 6);
  line(ctx, 'rgba(255, 255, 255, 0.75)', 19, 21, 21, 19);
  const art = FRAGMENT_ART[f] ?? [];
  const w = art[0]?.length ?? 0;
  bitmap(ctx, art, FRAGMENT_PALETTE, 14 - Math.floor(w / 2), 14 - Math.floor(art.length / 2));
}

function drawArchiveFill(ctx: Ctx): void {
  px(ctx, NAVY, 0, 0, 32, 32);
  // two courses of panels, offset like brickwork; every seam wraps cleanly
  [0, 16].forEach((y, i) => {
    px(ctx, NAVY_DARK, 0, y, 32, 1);
    px(ctx, '#1b2350', 0, y + 1, 32, 1);
    px(ctx, NAVY_DARK, i * 16, y, 1, 16);
    px(ctx, '#1b2350', i * 16 + 1, y + 2, 1, 14);
  });
  // circuit traces: one runs off the right edge and back in on the left,
  // another off the bottom and back in at the top
  px(ctx, CYAN_DIM, 5, 6, 9, 1);
  px(ctx, CYAN_DIM, 13, 6, 1, 5);
  px(ctx, CYAN_DIM, 13, 10, 6, 1);
  px(ctx, CYAN_DIM, 23, 12, 9, 1);
  px(ctx, CYAN_DIM, 0, 12, 4, 1);
  px(ctx, VIOLET_DIM, 20, 22, 9, 1);
  px(ctx, VIOLET_DIM, 20, 22, 1, 5);
  px(ctx, VIOLET_DIM, 8, 26, 1, 6);
  px(ctx, VIOLET_DIM, 8, 0, 1, 5);
  px(ctx, VIOLET_DIM, 8, 4, 4, 1);
  // tiny lit nodes
  px(ctx, '#9ff6ff', 4, 6, 1, 1);
  px(ctx, '#9ff6ff', 19, 10, 1, 1);
  px(ctx, CYAN, 22, 12, 1, 1);
  px(ctx, VIOLET, 29, 22, 1, 1);
  px(ctx, VIOLET, 20, 27, 1, 1);
  px(ctx, VIOLET, 12, 4, 1, 1);
}

function drawArchiveTop(ctx: Ctx): void {
  drawArchiveFill(ctx);
  px(ctx, NAVY_LIGHT, 0, 3, 32, 2);
  px(ctx, 'rgba(63, 224, 245, 0.3)', 0, 3, 32, 1);
  px(ctx, 'rgba(63, 224, 245, 0.12)', 0, 4, 32, 2);
  px(ctx, '#eaffff', 0, 0, 32, 1);
  px(ctx, '#62efff', 0, 1, 32, 1);
  px(ctx, '#1fb6d6', 0, 2, 32, 1);
  [4, 14, 21, 29].forEach((x) => px(ctx, '#1fb6d6', x, 3, 2, 1));
}

function drawArchiveGate(ctx: Ctx): void {
  // heavy frame, lit from the top-left
  px(ctx, '#2a3260', 1, 1, 46, 159);
  px(ctx, '#3d4885', 1, 1, 46, 2);
  px(ctx, '#3d4885', 1, 1, 2, 159);
  px(ctx, '#1c2249', 44, 3, 3, 157);
  [12, 50, 90, 130, 154].forEach((y) => {
    px(ctx, '#3d4885', 3, y, 1, 1);
    px(ctx, '#3d4885', 45, y, 1, 1);
  });
  // two door leaves with a seam down the middle
  px(ctx, NAVY, 6, 6, 36, 154);
  px(ctx, CYAN_DIM, 5, 5, 38, 1);
  px(ctx, CYAN_DIM, 5, 5, 1, 155);
  px(ctx, CYAN_DIM, 42, 5, 1, 155);
  [22, 60, 100, 140].forEach((y) => {
    px(ctx, NAVY_DARK, 6, y, 36, 1);
    px(ctx, NAVY_LIGHT, 6, y + 1, 36, 1);
  });
  px(ctx, NAVY_LIGHT, 22, 6, 4, 154);
  px(ctx, NAVY_DARK, 23, 6, 2, 154);
  [12, 150].forEach((y) => {
    px(ctx, CYAN_DIM, 10, y, 8, 1);
    px(ctx, CYAN_DIM, 30, y, 8, 1);
  });
  // three empty sockets
  [40, 80, 120].forEach((cy) => {
    disc(ctx, '#3d4885', 24, cy, 9);
    disc(ctx, '#232c5c', 24, cy + 0.5, 8);
    disc(ctx, '#05070f', 24, cy, 6);
    px(ctx, '#161d40', 21, cy + 3, 6, 1);
    px(ctx, CYAN_DIM, 13, cy, 2, 1);
    px(ctx, CYAN_DIM, 33, cy, 2, 1);
  });
}

function drawFadePlatform(ctx: Ctx): void {
  px(ctx, 'rgba(200, 242, 252, 0.75)', 0, 3, 96, 13);
  px(ctx, 'rgba(150, 214, 236, 0.75)', 0, 16, 96, 4);
  px(ctx, '#ffffff', 0, 0, 96, 2);
  px(ctx, '#c6f7ff', 0, 2, 96, 1);
  px(ctx, 'rgba(255, 255, 255, 0.9)', 0, 3, 1, 17);
  px(ctx, 'rgba(255, 255, 255, 0.9)', 95, 3, 1, 17);
  // glints running diagonally through the glass
  [12, 18, 46, 70, 76].forEach((x) => line(ctx, 'rgba(255, 255, 255, 0.6)', x, 14, x + 9, 5));
  [0, 95].forEach((x) => {
    ctx.clearRect(x, 0, 1, 1);
    ctx.clearRect(x, 19, 1, 1);
  });
}

function drawSignalPlatform(ctx: Ctx, f: number): void {
  if (f === 0) {
    // "off": just a dotted ghost of where the slab will be
    px(ctx, 'rgba(255, 255, 255, 0.07)', 1, 1, 62, 14);
    const dot = 'rgba(255, 255, 255, 0.8)';
    for (let x = 0; x < 64; x += 4) {
      px(ctx, dot, x + 1, 0, 2, 1);
      px(ctx, dot, x + 1, 15, 2, 1);
    }
    for (let y = 3; y < 13; y += 4) {
      px(ctx, dot, 0, y, 1, 2);
      px(ctx, dot, 63, y, 1, 2);
    }
    return;
  }
  px(ctx, '#dbe4ee', 0, 0, 64, 16);
  px(ctx, '#ffffff', 0, 0, 64, 3);
  px(ctx, '#f1f6fb', 0, 3, 64, 2);
  px(ctx, '#b4c1d1', 0, 12, 64, 4);
  px(ctx, '#ffffff', 0, 0, 2, 12);
  px(ctx, '#ffffff', 62, 0, 2, 12);
  [9, 29, 49].forEach((x) => {
    px(ctx, '#b4c1d1', x, 7, 6, 2);
    px(ctx, '#ffffff', x + 1, 7, 2, 1);
  });
  [0, 63].forEach((x) => {
    ctx.clearRect(x, 0, 1, 1);
    ctx.clearRect(x, 15, 1, 1);
  });
}

function drawSignalLamp(ctx: Ctx, f: number): void {
  // post + foot
  px(ctx, METAL, 7, 13, 2, 8);
  px(ctx, METAL_LIGHT, 7, 13, 1, 8);
  px(ctx, METAL, 5, 20, 6, 2);
  px(ctx, METAL_DARK, 3, 22, 10, 2);
  // housing with a hood over the lens
  px(ctx, METAL, 3, 2, 10, 11);
  px(ctx, METAL_DARK, 3, 11, 10, 2);
  px(ctx, METAL_LIGHT, 3, 2, 10, 1);
  disc(ctx, INK, 8, 7, 4);
  disc(ctx, f === 1 ? '#ffffff' : '#2b3340', 8, 7, 3);
  if (f === 0) px(ctx, '#465264', 6, 5, 2, 1);
}

function drawSignalLampGlow(ctx: Ctx, f: number): void {
  if (f !== 1) return;
  disc(ctx, 'rgba(255, 255, 255, 0.22)', 8, 7, 7.5);
}

function drawBeam(ctx: Ctx): void {
  // beam through the vertical middle: glow, magenta, pink, white core
  px(ctx, 'rgba(255, 63, 200, 0.16)', 7, 4, 50, 12);
  px(ctx, 'rgba(255, 63, 200, 0.28)', 7, 6, 50, 8);
  px(ctx, '#ff3fc8', 7, 7, 50, 6);
  px(ctx, '#ff9be6', 7, 8, 50, 4);
  px(ctx, '#ffffff', 7, 9, 50, 2);
  for (let x = 14; x < 52; x += 12) {
    px(ctx, '#ffffff', x, 8, 2, 4);
    px(ctx, '#ff9be6', x - 2, 6, 2, 1);
    px(ctx, '#ff9be6', x + 3, 13, 2, 1);
  }
  // an emitter block at each end, nozzle pointing inwards
  [0, 1].forEach((side) => {
    const block = (color: string, x: number, y: number, w: number, h: number) =>
      px(ctx, color, side === 0 ? x : 64 - x - w, y, w, h);
    block(INK, 0, 2, 8, 16);
    block(INK, 8, 6, 2, 8);
    block(METAL, 1, 3, 6, 14);
    block(METAL_DARK, 1, 12, 6, 5);
    block(METAL_LIGHT, 1, 3, 6, 1);
    block(METAL_DARK, 7, 7, 2, 6);
    block('#ff3fc8', 3, 8, 2, 4);
    block('#ff9be6', 8, 8, 1, 4);
  });
}

function drawFirewall(ctx: Ctx, f: number): void {
  // 6×32 grid of 4px "pixels"; the noise scrolls upwards a third of its period per frame
  const period = 12;
  const rnd = seeded(404);
  const noise = Array.from({ length: period * 6 }, () => rnd());
  for (let row = 0; row < 32; row++) {
    const t = row / 31; // 0 = magenta tip, 1 = cyan base
    const base = [255 - 195 * t, 60 + 170 * t, 200 + 55 * t];
    for (let col = 0; col < 6; col++) {
      const n = noise[((row + f * 4) % period) * 6 + col] ?? 0;
      const side = Math.abs(col - 2.5); // 0.5 centre, 1.5 mid, 2.5 edge
      const keep = side < 1 ? 1 : side < 2 ? 0.8 : 0.4;
      if (n >= keep * Math.min(1, 0.3 + row / 6)) continue;
      const white = side < 1 ? 0.3 + n * 0.3 : 0;
      const [r = 0, g = 0, b = 0] = base.map((c) => Math.round(c + (255 - c) * white));
      const alpha = side < 1 ? 1 : side < 2 ? 0.85 : 0.55;
      px(ctx, `rgba(${r}, ${g}, ${b}, ${alpha})`, col * 4, row * 4, 4, 4);
      // loose half-size sparks off the ragged edges
      if (side > 2 && n < 0.12) px(ctx, '#ffffff', col * 4 + 1, row * 4 + 1, 2, 2);
    }
  }
}

function drawMemoryArch(ctx: Ctx): void {
  // silhouette: two pillars under an angled lintel, the middle left empty
  poly(ctx, NAVY, [
    [4, 176],
    [4, 46],
    [26, 14],
    [50, 2],
    [110, 2],
    [134, 14],
    [156, 46],
    [156, 176],
    [124, 176],
    [124, 58],
    [108, 36],
    [52, 36],
    [36, 58],
    [36, 176],
  ]);
  // everything below is mirrored left/right
  [0, 1].forEach((side) => {
    const block = (color: string, x: number, y: number, w: number, h: number) =>
      px(ctx, color, side === 0 ? x : 160 - x - w, y, w, h);
    const slope = (color: string, x0: number, y0: number, x1: number, y1: number) => {
      if (side === 0) line(ctx, color, x0, y0, x1, y1, 2);
      else line(ctx, color, 158 - x0, y0, 158 - x1, y1, 2);
    };
    // pillar: shaded outer edge, lit inner edge, panel seams, a foot that only flares outwards
    block(NAVY_DARK, 4, 48, 3, 118);
    block(NAVY_LIGHT, 33, 60, 3, 106);
    [84, 112, 140].forEach((y) => {
      block(NAVY_DARK, 4, y, 32, 1);
      block('#1b2350', 7, y + 1, 26, 1);
    });
    block(NAVY_LIGHT, 1, 164, 35, 12);
    block(NAVY_DARK, 1, 172, 35, 4);
    block('#3d4885', 1, 164, 35, 1);
    // light strip up the pillar, broken at each seam
    block(NAVY_DARK, 17, 60, 6, 100);
    block(CYAN, 18, 61, 4, 98);
    block(CYAN_WHITE, 19, 61, 2, 98);
    [84, 112, 140].forEach((y) => block(NAVY_DARK, 17, y - 1, 6, 3));
    // light strips along the shoulder and under the lintel
    slope(NAVY_DARK, 27, 24, 49, 10);
    slope(CYAN, 28, 23, 48, 11);
    slope(NAVY_LIGHT, 38, 57, 52, 38);
    block(NAVY_LIGHT, 52, 33, 28, 3);
    block(NAVY_DARK, 56, 7, 24, 4);
    block(CYAN, 57, 8, 14, 2);
    block(NAVY_DARK, 12, 50, 16, 3);
    block(CYAN_DIM, 13, 51, 14, 1);
  });
  // keystone with a glowing diamond
  px(ctx, NAVY_LIGHT, 70, 4, 20, 30);
  px(ctx, NAVY_DARK, 72, 6, 16, 26);
  for (let y = 9; y < 29; y++) {
    const half = Math.round(6 * (1 - Math.abs(y + 0.5 - 19) / 10.5)) + 1;
    px(ctx, CYAN, 80 - half, y, half * 2, 1);
    if (half > 2) px(ctx, CYAN_WHITE, 80 - half + 2, y, half * 2 - 4, 1);
  }
}

function drawMemoryArchGlow(ctx: Ctx): void {
  const glow = 'rgba(63, 224, 245, 0.16)';
  px(ctx, glow, 14, 58, 12, 104);
  px(ctx, glow, 134, 58, 12, 104);
  px(ctx, glow, 72, 6, 16, 26);
}

function drawArchivePillar(ctx: Ctx): void {
  // shaft, shaded on the left and lit on the right
  px(ctx, NAVY, 7, 9, 26, 142);
  px(ctx, NAVY_DARK, 7, 9, 3, 142);
  px(ctx, NAVY_LIGHT, 30, 9, 3, 142);
  [38, 66, 94, 122].forEach((y) => {
    px(ctx, NAVY_DARK, 7, y, 26, 1);
    px(ctx, '#1b2350', 10, y + 1, 20, 1);
  });
  // capital + base
  px(ctx, NAVY_LIGHT, 2, 1, 36, 5);
  px(ctx, '#3d4885', 2, 1, 36, 1);
  px(ctx, NAVY, 4, 6, 32, 3);
  px(ctx, NAVY, 4, 148, 32, 4);
  px(ctx, NAVY_LIGHT, 2, 152, 36, 8);
  px(ctx, '#3d4885', 2, 152, 36, 1);
  px(ctx, NAVY_DARK, 2, 157, 36, 3);
  // light strip, broken at each seam
  px(ctx, NAVY_DARK, 17, 14, 6, 130);
  px(ctx, CYAN, 18, 15, 4, 128);
  px(ctx, CYAN_WHITE, 19, 15, 2, 128);
  [38, 66, 94, 122].forEach((y) => px(ctx, NAVY_DARK, 17, y - 1, 6, 3));
  // a few status pixels
  px(ctx, CYAN_DIM, 11, 20, 3, 1);
  px(ctx, VIOLET_DIM, 26, 74, 3, 1);
  px(ctx, CYAN_DIM, 11, 104, 3, 1);
  px(ctx, VIOLET, 26, 132, 2, 1);
}

function drawArchivePillarGlow(ctx: Ctx): void {
  px(ctx, 'rgba(63, 224, 245, 0.16)', 14, 13, 12, 132);
}

/* ------------------------------------------------------------------- entry */

/** Creates every texture in {@link ART}. Safe to call more than once. */
export function createGameArt(scene: Phaser.Scene): void {
  const one = (key: string, w: number, h: number, draw: Draw, options?: SheetOptions) =>
    sheet(scene, key, w, h, 1, draw, options);

  one(ART.tileSnowDirt, 32, 32, drawSnowDirt, NO_INK);
  one(ART.tileSnowTop, 32, 32, drawSnowTop, NO_INK);
  one(ART.tileRockDirt, 32, 32, drawRockDirt, NO_INK);
  one(ART.tileRockTop, 32, 32, drawRockTop, NO_INK);

  sheet(scene, ART.wolf, 48, 32, 2, drawWolf);
  sheet(scene, ART.boar, 40, 28, 2, drawBoar);
  sheet(scene, ART.bunny, 16, 16, 2, drawBunny);
  sheet(scene, ART.bird, 16, 16, 2, drawBird);
  sheet(scene, ART.crow, 20, 16, 2, drawCrow);
  sheet(scene, ART.beast, 72, 56, 2, drawBeast, { ink: '#2a2046' });
  one(ART.eyes, 24, 8, drawEyes, NO_INK);

  one(ART.snowmanBody, 32, 40, drawSnowmanBody);
  one(ART.snowmanHead, 20, 20, drawSnowmanHead);
  one(ART.pine, 64, 112, drawPine);
  one(ART.deadTree, 64, 112, drawDeadTree);
  one(ART.log, 32, 32, drawLog, NO_INK);
  one(ART.chip, 8, 8, drawChip);
  sheet(scene, ART.fire, 32, 32, 3, drawFire, NO_INK);
  one(ART.branch, 64, 20, drawBranch);
  one(ART.icicle, 16, 32, drawIcicle);
  one(ART.lamp, 16, 48, drawLamp, { over: drawLampGlow });
  sheet(scene, ART.checkpoint, 24, 40, 2, drawCheckpoint, { over: drawCheckpointGlow });
  one(ART.finish, 32, 64, drawFinish);

  one(ART.box, 32, 32, (ctx) => drawBox(ctx, false), NO_INK);
  one(ART.boxUsed, 32, 32, (ctx) => drawBox(ctx, true), NO_INK);

  one(ART.iconLifebuoy, 20, 20, drawIconLifebuoy);
  one(ART.iconCycle, 20, 20, drawIconCycle, NO_INK);
  one(ART.iconSkate, 20, 20, drawIconSkate);
  one(ART.iconPlane, 20, 20, drawIconPlane);
  one(ART.iconShield, 20, 20, drawIconShield);

  one(ART.cycle, 40, 24, drawCycle);
  one(ART.skateboard, 28, 8, drawSkateboard);
  one(ART.plane, 56, 32, drawPlane);
  sheet(scene, ART.shield, 12, 32, 3, drawShield);

  sheet(scene, ART.archer, 32, 40, 2, drawArcher, { over: drawArcherBow });
  one(ART.sentinel, 32, 48, drawSentinel);
  one(ART.arrow, 20, 6, drawArrow);
  one(ART.bolt, 16, 8, drawBolt, NO_INK);
  one(ART.jet, 32, 16, drawJet);
  sheet(scene, ART.flame, 32, 64, 3, drawJetFlame, NO_INK);

  one(ART.staticBot, 32, 32, (ctx) => drawStaticBot(ctx, false));
  one(ART.staticBotDark, 32, 32, (ctx) => drawStaticBot(ctx, true));

  one(ART.snowflake, 6, 6, drawSnowflake, NO_INK);
  one(ART.ember, 6, 6, drawEmber, NO_INK);
  one(ART.spark, 8, 8, drawSpark, NO_INK);
  one(ART.smoke, 12, 12, drawSmoke, NO_INK);
  one(ART.dust, 10, 10, drawDust, NO_INK);

  one(ART.medalGold, 32, 40, (ctx) => drawMedal(ctx, '#ffd166', '#c98a12', '#fff3c4'));
  one(ART.medalSilver, 32, 40, (ctx) => drawMedal(ctx, '#cfd8e3', '#8d99ae', '#ffffff'));
  one(ART.medalBronze, 32, 40, (ctx) => drawMedal(ctx, '#d08a4e', '#8f5426', '#f0b98a'));

  one(ART.vignette, 480, 270, drawVignette, NO_INK);

  sheet(scene, ART.observer, 32, 48, 9, drawObserver);
  one(ART.observerFace, 48, 48, drawObserverFace);

  sheet(scene, ART.memoryCore, 28, 28, 4, drawMemoryCore, NO_INK);
  one(ART.iconCore, 14, 14, drawIconCore, NO_INK);
  sheet(scene, ART.fragment, 28, 28, 6, drawFragment, { ink: '#2b7fa6' });
  one(ART.dataMote, 6, 6, drawDataMote, NO_INK);

  one(ART.tileArchiveFill, 32, 32, drawArchiveFill, NO_INK);
  one(ART.tileArchiveTop, 32, 32, drawArchiveTop, NO_INK);
  one(ART.archiveGate, 48, 160, drawArchiveGate);
  one(ART.memoryArch, 160, 176, drawMemoryArch, { over: drawMemoryArchGlow });
  one(ART.pillar, 40, 160, drawArchivePillar, { over: drawArchivePillarGlow });

  one(ART.fadePlatform, 96, 20, drawFadePlatform, NO_INK);
  sheet(scene, ART.signalPlatform, 64, 16, 2, drawSignalPlatform, NO_INK);
  sheet(scene, ART.signalLamp, 16, 24, 2, drawSignalLamp, { over: drawSignalLampGlow });
  one(ART.beam, 64, 20, drawBeam, NO_INK);
  sheet(scene, ART.firewall, 24, 128, 3, drawFirewall, NO_INK);
}
