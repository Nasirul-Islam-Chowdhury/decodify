import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { resolveTheme } from '@/config/theme';
import type { GameScene } from '@/scenes/GameScene';
import { lerpColor } from '@/systems/mood';
import type { LevelDef } from '@/types';

/**
 * The "2.5D" pass: everything that makes the flat world read as a space with
 * depth, without touching a single collision.
 *
 *  - a top face on every ledge, so the ground is a slab you stand on
 *  - soft shadows under anything that walks, hops or floats
 *  - a darkness layer that real light sources cut holes into
 *  - out-of-focus layers far behind and right in front of the camera
 *  - clouds that rush past the aeroplane
 *
 * It is switched on per level with `"depth": true`. On other levels every
 * method is a cheap no-op, so entities can call it without checking.
 */

/** Draw order of the pieces, relative to the starter's `DEPTH` table. */
const LAYER = {
  farA: DEPTH.hills + 20,
  farB: DEPTH.hills + 21,
  haze: DEPTH.hills + 22,
  rush: DEPTH.hills + 30,
  topFace: DEPTH.tiles - 0.5,
  shadow: DEPTH.tiles + 0.5,
  coinGlow: DEPTH.items - 0.5,
  darkness: DEPTH.effects - 2,
  glow: DEPTH.effects - 1,
  rushFront: DEPTH.effects + 4,
  foreground: DEPTH.effects + 6,
} as const;

const TEX = {
  light: 'dfx-light',
  shadow: 'dfx-shadow',
  haze: 'dfx-haze',
} as const;

/** The darkness texture is a little larger than the widest camera view. */
const RT_W = 1184;
const RT_H = 704;
/** Height of the visible top face of a ledge, px. */
const FACE = 10;
/** How far the ends of a top face lean inwards, px. */
const SKEW = 7;

interface Look {
  /** True for levels that are dark to begin with. */
  dark: boolean;
  darkness: number;
  face: number;
  faceBack: number;
  faceLip: number;
  faceEdge: number;
  farA: number;
  farB: number;
  fore: number;
  cloud: number;
}

const LOOKS: Record<string, Look> = {
  pines: {
    dark: false,
    darkness: 0x140c2a,
    face: 0xf2f9ff,
    faceBack: 0xd3e5f1,
    faceLip: 0xffffff,
    faceEdge: 0x9fbdd0,
    farA: 0x9dbfce,
    farB: 0x5c8f93,
    fore: 0x16303c,
    cloud: 0xffffff,
  },
  canyon: {
    dark: true,
    darkness: 0x07040f,
    face: 0x524a70,
    faceBack: 0x3b3554,
    faceLip: 0x7a70a4,
    faceEdge: 0x1f1a2e,
    farA: 0x30284a,
    farB: 0x1c1630,
    fore: 0x05030a,
    cloud: 0xbdb3e6,
  },
  // Level 5: the archive glows from inside, so its edges are lit, not shaded.
  archive: {
    dark: true,
    darkness: 0x04061c,
    face: 0x24347c,
    faceBack: 0x18245c,
    faceLip: 0x8fe3ff,
    faceEdge: 0x0a0e2c,
    farA: 0x202a78,
    farB: 0x141a52,
    fore: 0x03041a,
    cloud: 0x9be7ff,
  },
};

export interface LightOptions {
  /** World position, or the offset from `owner` when `follow` is set. */
  x: number;
  y: number;
  radius: number;
  color?: number;
  /** 0..1: how much darkness it removes and how bright its glow is. */
  power?: number;
  /** 0..1: how much it wavers. */
  flicker?: number;
  /** Glow brightness multiplier; 0 lights the scene without a visible halo. */
  glow?: number;
  /** The light dies with this object. */
  owner?: Phaser.GameObjects.GameObject;
  /** Stay glued to `owner`. */
  follow?: boolean;
}

/** A handle the owner keeps to dim, move or switch off its light. */
export interface Light {
  x: number;
  y: number;
  radius: number;
  power: number;
  dead: boolean;
}

interface LightState extends Light {
  dx: number;
  dy: number;
  color: number;
  flicker: number;
  glowMul: number;
  seed: number;
  owner?: Phaser.GameObjects.GameObject & { x?: number; y?: number };
  follow: boolean;
  halo: Phaser.GameObjects.Image | null;
}

type Body = { bottom: number } | null | undefined;
type Caster = Phaser.GameObjects.GameObject & {
  x: number;
  y: number;
  displayWidth: number;
  displayHeight: number;
  originY: number;
  visible: boolean;
  alpha: number;
  body?: Body;
};

export class DepthFx {
  readonly enabled: boolean;

  private scene: GameScene;
  private look: Look;
  private lights: LightState[] = [];
  private casters: Caster[] = [];
  private shadows: Phaser.GameObjects.Image[] = [];
  private coinGlows: Phaser.GameObjects.Image[] = [];
  private stamps: Phaser.GameObjects.Image[] = [];
  private rt?: Phaser.GameObjects.RenderTexture;
  private far: Array<{ sprite: Phaser.GameObjects.TileSprite; factor: number; base: number }> = [];
  private fore?: Phaser.GameObjects.TileSprite;
  private haze?: Phaser.GameObjects.Image;
  private rushAt = 0;
  private skyShown = -1;

  constructor(scene: GameScene, def: LevelDef) {
    this.scene = scene;
    this.enabled = def.depth === true;
    this.look = LOOKS[def.theme ?? ''] ?? LOOKS.pines;
    // Lights are added while the level is being built, so textures come first.
    if (this.enabled) makeTextures(scene, def.theme && def.theme in LOOKS ? def.theme : 'pines');
  }

  /** Call once, after the level and the hero exist. */
  build(): void {
    if (!this.enabled) return;
    const scene = this.scene;

    this.buildTopFaces();
    this.buildLayers();

    this.rt = scene.add
      .renderTexture(0, 0, RT_W, RT_H)
      .setOrigin(0)
      .setDepth(LAYER.darkness)
      .setVisible(false);

    // The hero always carries a little light, so the dark is never unfair.
    this.addLight({
      x: 0,
      y: -6,
      radius: 240,
      color: 0xfff1d6,
      power: 0.9,
      glow: 0.3,
      owner: scene.player,
      follow: true,
    });

    const goal = scene.level.goal;
    if (goal) {
      this.addLight({ x: goal.x, y: goal.y - 10, radius: 150, color: 0xbfe9ff, power: 0.8 });
    }
  }

  /* -------------------------------------------------------------- lights */

  addLight(options: LightOptions): Light {
    const light: LightState = {
      x: options.x,
      y: options.y,
      dx: options.x,
      dy: options.y,
      radius: options.radius,
      power: options.power ?? 1,
      color: options.color ?? 0xffffff,
      flicker: options.flicker ?? 0,
      glowMul: options.glow ?? 1,
      seed: Math.random() * 1000,
      owner: options.owner,
      follow: options.follow === true,
      halo: null,
      dead: false,
    };
    if (!this.enabled) return light;

    if (light.glowMul > 0) {
      light.halo = this.scene.add
        .image(light.x, light.y, TEX.light)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setTint(light.color)
        .setDepth(LAYER.glow)
        .setAlpha(0);
    }
    this.lights.push(light);
    return light;
  }

  /** Something without a physics group of its own that should cast a shadow. */
  addCaster(object: Phaser.GameObjects.GameObject): void {
    if (this.enabled) this.casters.push(object as Caster);
  }

  /** What is currently on screen: for the end-to-end tests and devtools. */
  get stats(): { lights: number; shadows: number; coinGlows: number; dark: boolean } {
    return {
      lights: this.lights.length,
      shadows: this.shadows.filter((shadow) => shadow.visible).length,
      coinGlows: this.coinGlows.filter((glow) => glow.visible).length,
      dark: this.rt?.visible === true,
    };
  }

  /* -------------------------------------------------------------- update */

  update(time: number): void {
    if (!this.enabled) return;
    const scene = this.scene;
    const view = scene.cameras.main.worldView;

    this.updateLayers();
    this.updateLights(time, view);
    this.updateShadows(view);
    this.updateCoinGlows(time, view);
    if (scene.power.ride === 'plane' && time >= this.rushAt) {
      this.rushAt = time + 95;
      this.spawnRush();
    }
  }

  /** How dark the world is right now, 0..1. */
  private ambient(): number {
    const unease = this.scene.unease;
    return this.look.dark ? 0.34 + 0.16 * unease : Math.max(0, unease - 0.45) * 0.6;
  }

  private updateLights(time: number, view: Phaser.Geom.Rectangle): void {
    const rt = this.rt;
    if (!rt) return;
    const ambient = this.ambient();
    const lit = ambient > 0.02;
    const left = Math.round(view.x - (RT_W - view.width) / 2);
    const top = Math.round(view.y - (RT_H - view.height) / 2);

    let used = 0;
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const light = this.lights[i];
      const owner = light.owner;
      if (light.dead || (owner && !owner.active)) {
        light.halo?.destroy();
        this.lights.splice(i, 1);
        continue;
      }
      if (light.follow && owner) {
        light.x = (owner.x ?? 0) + light.dx;
        light.y = (owner.y ?? 0) + light.dy;
      }

      const reach = light.radius;
      const seen =
        light.power > 0.01 &&
        light.x > view.x - reach &&
        light.x < view.right + reach &&
        light.y > view.y - reach &&
        light.y < view.bottom + reach;

      // Two sine waves out of step read as a living flame, not a blink.
      const waver =
        light.flicker > 0
          ? 1 -
            light.flicker *
              (0.5 +
                0.3 * Math.sin(time / 83 + light.seed) +
                0.2 * Math.sin(time / 31 + light.seed * 2))
          : 1;
      const power = light.power * waver;

      if (light.halo) {
        const show = seen && light.glowMul > 0;
        light.halo.setVisible(show);
        if (show) {
          light.halo
            .setPosition(light.x, light.y)
            .setScale((reach * 1.5 * (0.9 + 0.1 * waver)) / 128)
            .setAlpha(Math.min(0.6, power * light.glowMul * (0.07 + 0.34 * ambient)));
        }
      }

      if (lit && seen) {
        let stamp = this.stamps[used];
        if (!stamp) {
          stamp = this.scene.make.image({ key: TEX.light, add: false });
          this.stamps[used] = stamp;
        }
        stamp
          .setPosition(light.x - left, light.y - top)
          .setScale((reach * 2) / 128)
          .setAlpha(Math.min(1, power));
        used += 1;
      }
    }

    rt.setVisible(lit);
    if (!lit) return;
    rt.setPosition(left, top);
    rt.clear();
    rt.fill(this.look.darkness, ambient);
    if (used > 0) rt.erase(this.stamps.slice(0, used));
  }

  /* ------------------------------------------------------------- shadows */

  private updateShadows(view: Phaser.Geom.Rectangle): void {
    const scene = this.scene;
    const level = scene.level;
    let used = 0;

    const cast = (object: Caster | undefined): void => {
      if (!object || !object.active || !object.visible || object.alpha < 0.3) return;
      if (object.x < view.x - 60 || object.x > view.right + 60) return;
      const feet = object.body
        ? object.body.bottom
        : object.y + object.displayHeight * (1 - object.originY);
      const ground = level.groundBelow(object.x, feet - 6);
      if (ground === null) return;

      const lift = Math.min(1, Math.max(0, ground - feet) / 260);
      const width =
        Phaser.Math.Clamp(Math.abs(object.displayWidth) * 0.8, 16, 66) * (1 - 0.45 * lift);

      let shadow = this.shadows[used];
      if (!shadow) {
        shadow = scene.add.image(0, 0, TEX.shadow).setDepth(LAYER.shadow);
        this.shadows[used] = shadow;
      }
      shadow
        .setVisible(true)
        .setPosition(object.x, ground - FACE * 0.42)
        .setDisplaySize(width, Math.min(9, width * 0.3))
        .setAlpha((this.look.dark ? 0.5 : 0.34) * (1 - 0.7 * lift));
      used += 1;
    };

    cast(scene.player as unknown as Caster);
    for (const child of scene.groups.enemies.getChildren()) cast(child as unknown as Caster);
    for (const child of scene.groups.rivals.getChildren()) cast(child as unknown as Caster);
    for (const child of scene.groups.boxes.getChildren()) cast(child as unknown as Caster);
    for (let i = this.casters.length - 1; i >= 0; i--) {
      const caster = this.casters[i];
      if (!caster.scene) this.casters.splice(i, 1);
      else cast(caster);
    }

    for (let i = used; i < this.shadows.length; i++) this.shadows[i].setVisible(false);
  }

  /* ---------------------------------------------------------- coin glows */

  private updateCoinGlows(time: number, view: Phaser.Geom.Rectangle): void {
    const scene = this.scene;
    const pulse = 0.26 + 0.07 * Math.sin(time / 260);
    let used = 0;
    for (const child of scene.groups.coins.getChildren()) {
      const coin = child as unknown as Caster & { collected?: boolean };
      if (coin.collected || !coin.visible) continue;
      if (coin.x < view.x - 30 || coin.x > view.right + 30) continue;
      if (coin.y < view.y - 30 || coin.y > view.bottom + 30) continue;

      let glow = this.coinGlows[used];
      if (!glow) {
        glow = scene.add
          .image(0, 0, TEX.light)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setTint(0xffd76a)
          .setScale(0.44)
          .setDepth(LAYER.coinGlow);
        this.coinGlows[used] = glow;
      }
      glow.setVisible(true).setPosition(coin.x, coin.y).setAlpha(pulse);
      used += 1;
    }
    for (let i = used; i < this.coinGlows.length; i++) this.coinGlows[i].setVisible(false);
  }

  /* ------------------------------------------------------------ top face */

  /**
   * A lighter strip along the top of every ledge: the surface you stand on,
   * seen slightly from above. Decor sits behind it, actors in front of it.
   */
  private buildTopFaces(): void {
    const { level } = this.scene;
    const size = level.tileSize;
    const look = this.look;
    const g = this.scene.add.graphics().setDepth(LAYER.topFace);
    const solid = (col: number, row: number) =>
      level.isSolidAt(col * size + 1, row * size + 1) && row >= 0;

    for (let row = 1; row < level.heightTiles; row++) {
      let start = -1;
      for (let col = 0; col <= level.widthTiles; col++) {
        const exposed = col < level.widthTiles && solid(col, row) && !solid(col, row - 1);
        if (exposed && start < 0) start = col;
        if (exposed || start < 0) continue;

        const x0 = start * size;
        const x1 = col * size;
        const y = row * size;
        // An end leans inwards unless a wall rises there or the map ends.
        const leanL = start === 0 || solid(start - 1, row - 1) ? 0 : SKEW;
        const leanR = col >= level.widthTiles || solid(col, row - 1) ? 0 : SKEW;
        const quad = (bottom: number, topY: number, color: number) => {
          const kb = (y - bottom) / FACE;
          const kt = (y - topY) / FACE;
          g.fillStyle(color, 1);
          g.fillPoints(
            [
              new Phaser.Geom.Point(x0 + leanL * kb, bottom),
              new Phaser.Geom.Point(x1 - leanR * kb, bottom),
              new Phaser.Geom.Point(x1 - leanR * kt, topY),
              new Phaser.Geom.Point(x0 + leanL * kt, topY),
            ],
            true,
          );
        };
        quad(y, y - FACE, look.face);
        quad(y - FACE * 0.55, y - FACE, look.faceBack);
        quad(y - FACE + 1, y - FACE, look.faceEdge);
        quad(y, y - 1, look.faceLip);
        start = -1;
      }
    }
  }

  /* -------------------------------------------------------------- layers */

  private themeKey(): string {
    const theme = this.scene.levelDef?.theme ?? '';
    if (theme in LOOKS) return theme;
    return this.look.dark ? 'canyon' : 'pines';
  }

  private buildLayers(): void {
    const scene = this.scene;
    const key = this.themeKey();
    const width = GAME.WIDTH + 320;

    const addFar = (name: string, factor: number, bottom: number, base: number, alpha: number) => {
      const sprite = scene.add
        .tileSprite(-160, bottom, width, 200, `dfx-${key}-${name}`)
        .setOrigin(0, 1)
        .setScrollFactor(0, factor)
        .setAlpha(alpha);
      sprite.setDepth(name === 'farA' ? LAYER.farA : LAYER.farB);
      this.far.push({ sprite, factor, base });
    };
    const ground = scene.level.heightPx - 4 * scene.level.tileSize;
    addFar('farA', 0.5, ground - 10, this.look.farA, 0.9);
    addFar('farB', 0.72, ground + 14, this.look.farB, 0.95);

    // A band of mist where the far layers meet the ground.
    this.haze = scene.add
      .image(GAME.WIDTH / 2, ground - 44, TEX.haze)
      .setDisplaySize(width, 190)
      .setScrollFactor(0, 0.8)
      .setDepth(LAYER.haze)
      .setAlpha(this.look.dark ? 0.5 : 0.6);

    this.fore = scene.add
      .tileSprite(-160, GAME.HEIGHT + 8, width, 96, `dfx-${key}-fore`)
      .setOrigin(0, 1)
      .setScrollFactor(0)
      .setDepth(LAYER.foreground)
      .setAlpha(0.94);
  }

  private updateLayers(): void {
    const scrollX = this.scene.cameras.main.scrollX;
    for (const layer of this.far) layer.sprite.tilePositionX = Math.round(scrollX * layer.factor);
    if (this.fore) {
      // Pinned to the lens: undo the camera zoom so it always hugs the bottom edge.
      const zoom = this.scene.cameras.main.zoom || 1;
      const cx = GAME.WIDTH / 2;
      const cy = GAME.HEIGHT / 2;
      this.fore
        .setScale(1 / zoom)
        .setPosition(cx + (-160 - cx) / zoom, cy + (GAME.HEIGHT + 8 - cy) / zoom);
      this.fore.tilePositionX = Math.round(scrollX * 1.4);
    }

    // Distant things take on the colour of the air between you and them.
    const sky = this.scene.cameras.main.backgroundColor.color;
    if (sky === this.skyShown) return;
    this.skyShown = sky;
    this.far[0]?.sprite.setTint(lerpColor(this.far[0].base, sky, 0.62));
    this.far[1]?.sprite.setTint(lerpColor(this.far[1].base, sky, 0.3));
    this.haze?.setTint(lerpColor(sky, 0xffffff, this.look.dark ? 0.12 : 0.45));
    this.fore?.setTint(lerpColor(this.look.fore, sky, 0.12));
  }

  /* ---------------------------------------------------------------- rush */

  /** One cloud flying out of the distance and past the camera. */
  private spawnRush(): void {
    const scene = this.scene;
    const front = Math.random() < 0.25;
    const fromX = GAME.WIDTH * (0.62 + Math.random() * 0.3);
    const fromY = 120 + Math.random() * 220;
    // Outwards from the vanishing point, always sweeping back past the plane.
    const angle = Phaser.Math.DegToRad(150 + Math.random() * 60);
    const reach = 900 + Math.random() * 300;
    const peak = front ? 0.22 : this.look.dark ? 0.5 : 0.65;
    const duration = 780 + Math.random() * 520;

    const cloud = scene.add
      .image(fromX, fromY, TEX.light)
      .setScrollFactor(0)
      .setTint(this.look.cloud)
      .setDepth(front ? LAYER.rushFront : LAYER.rush)
      .setScale(0.3, 0.1)
      .setAlpha(0);

    scene.tweens.add({
      targets: cloud,
      x: fromX + Math.cos(angle) * reach,
      y: fromY - Math.sin(angle) * reach * 0.35 + (fromY - 230) * 2.2,
      scaleX: 4.6 + Math.random() * 2.4,
      scaleY: 1.3 + Math.random() * 0.9,
      duration,
      ease: 'Cubic.easeIn',
      onComplete: () => cloud.destroy(),
    });
    scene.tweens.add({
      targets: cloud,
      alpha: peak,
      duration: duration * 0.6,
      ease: 'Sine.easeOut',
      yoyo: true,
      hold: duration * 0.1,
    });

    if (Math.random() < 0.55) {
      const y = 60 + Math.random() * 380;
      const streak = scene.add
        .rectangle(GAME.WIDTH + 80, y, 70 + Math.random() * 130, 2, 0xffffff, 0.45)
        .setScrollFactor(0)
        .setDepth(LAYER.rush);
      scene.tweens.add({
        targets: streak,
        x: -200,
        duration: 260 + Math.random() * 200,
        onComplete: () => streak.destroy(),
      });
    }
  }
}

/* ------------------------------------------------------------- textures */

type Ctx = CanvasRenderingContext2D;

/**
 * Draws at a fraction of the size and scales back up with smoothing: a cheap,
 * everywhere-supported blur that costs nothing while the game runs.
 */
function softTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  blur: number,
  draw: (ctx: Ctx) => void,
): void {
  if (scene.textures.exists(key)) return;
  const small = document.createElement('canvas');
  small.width = Math.ceil(width / blur);
  small.height = Math.ceil(height / blur);
  const sctx = small.getContext('2d');
  const texture = scene.textures.createCanvas(key, width, height);
  if (!sctx || !texture) return;
  sctx.scale(1 / blur, 1 / blur);
  draw(sctx);
  const ctx = texture.getContext();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, width, height);
  texture.refresh();
  texture.setFilter(Phaser.Textures.FilterMode.LINEAR);
}

/** Repeatable pseudo-random numbers, so a texture looks the same every run. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

/** Draws `shape` at x and at x ± width, so the strip tiles without a seam. */
function wrapped(width: number, x: number, shape: (cx: number) => void): void {
  for (const cx of [x - width, x, x + width]) shape(cx);
}

function pine(ctx: Ctx, cx: number, base: number, height: number): void {
  const half = height * 0.26;
  ctx.fillRect(cx - height * 0.03, base - height * 0.2, height * 0.06, height * 0.2);
  for (let tier = 0; tier < 4; tier++) {
    const top = base - height + height * 0.2 * tier;
    const w = half * (0.45 + 0.2 * tier);
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx + w, top + height * 0.36);
    ctx.lineTo(cx - w, top + height * 0.36);
    ctx.closePath();
    ctx.fill();
  }
}

function spire(ctx: Ctx, cx: number, base: number, height: number, width: number): void {
  ctx.beginPath();
  ctx.moveTo(cx - width, base);
  ctx.lineTo(cx - width * 0.55, base - height * 0.7);
  ctx.lineTo(cx - width * 0.15, base - height);
  ctx.lineTo(cx + width * 0.3, base - height * 0.82);
  ctx.lineTo(cx + width * 0.6, base - height * 0.4);
  ctx.lineTo(cx + width, base);
  ctx.closePath();
  ctx.fill();
}

function deadTree(ctx: Ctx, cx: number, base: number, height: number): void {
  ctx.lineWidth = Math.max(2, height * 0.05);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, base);
  ctx.lineTo(cx + height * 0.04, base - height);
  ctx.moveTo(cx, base - height * 0.5);
  ctx.lineTo(cx - height * 0.26, base - height * 0.78);
  ctx.moveTo(cx + height * 0.02, base - height * 0.66);
  ctx.lineTo(cx + height * 0.24, base - height * 0.92);
  ctx.stroke();
}

/** A data tower: a slab with a narrower cap and an antenna. */
function tower(ctx: Ctx, cx: number, base: number, height: number, width: number): void {
  ctx.fillRect(cx - width / 2, base - height, width, height);
  ctx.fillRect(cx - width / 4, base - height - height * 0.14, width / 2, height * 0.14);
  ctx.fillRect(cx - 1, base - height - height * 0.34, 2, height * 0.2);
}

function makeTextures(scene: Phaser.Scene, theme: string): void {
  // A soft round light: bright in the middle, gone at the edge.
  softTexture(scene, TEX.light, 128, 128, 1, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.42, 'rgba(255,255,255,0.8)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.26)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });

  softTexture(scene, TEX.shadow, 64, 24, 1, (ctx) => {
    ctx.save();
    ctx.translate(32, 12);
    ctx.scale(1, 12 / 32);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.95)');
    g.addColorStop(0.6, 'rgba(0,0,0,0.6)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-32, -32, 64, 64);
    ctx.restore();
  });

  softTexture(scene, TEX.haze, 16, 128, 1, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.62, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0.2)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 128);
  });

  const W = 1024;
  const canyon = theme === 'canyon';
  const archive = theme === 'archive';
  const strip = (
    name: string,
    height: number,
    blur: number,
    seed: number,
    draw: (ctx: Ctx, rnd: () => number) => void,
  ) =>
    softTexture(scene, `dfx-${theme}-${name}`, W, height, blur, (ctx) => {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#fff';
      draw(ctx, seeded(seed));
    });

  // Far away: small, many, very soft.
  strip('farA', 200, 4, 11, (ctx, rnd) => {
    for (let x = 0; x < W; x += canyon ? 150 : archive ? 64 : 34) {
      const cx = x + rnd() * 20;
      const h = canyon ? 90 + rnd() * 80 : archive ? 50 + rnd() * 90 : 60 + rnd() * 50;
      const w = archive ? 22 + rnd() * 26 : 70 + rnd() * 50;
      wrapped(W, cx, (c) => {
        if (archive) tower(ctx, c, 200, h, w);
        else if (canyon) spire(ctx, c, 200, h, w);
        else pine(ctx, c, 200, h);
      });
    }
    ctx.fillRect(0, 186, W, 14);
  });

  // Closer: bigger, fewer, a little sharper.
  strip('farB', 200, 2.5, 23, (ctx, rnd) => {
    for (let x = 0; x < W; x += canyon ? 210 : archive ? 128 : 74) {
      const cx = x + rnd() * 40;
      const h = canyon ? 70 + rnd() * 70 : archive ? 80 + rnd() * 80 : 100 + rnd() * 80;
      const w = 46 + rnd() * 30;
      const rock = rnd() < 0.55;
      wrapped(W, cx, (c) => {
        if (archive) tower(ctx, c, 200, h, w);
        else if (!canyon) pine(ctx, c, 200, h);
        else if (rock) spire(ctx, c, 200, h, w);
        else deadTree(ctx, c, 200, h + 30);
      });
    }
    ctx.fillRect(0, 190, W, 10);
  });

  // Right in front of the lens: low, dark and badly out of focus.
  strip('fore', 96, 5, 37, (ctx, rnd) => {
    for (let x = 0; x < W; x += 128) {
      const cx = x + rnd() * 70;
      const size = 26 + rnd() * 30;
      const blades = [0, 1, 2, 3, 4].map(() => 22 + rnd() * 10);
      wrapped(W, cx, (c) => {
        if (archive) {
          ctx.fillRect(c - size, 100 - size * 0.9, size * 2, size);
          ctx.fillRect(c - size * 0.4, 100 - size * 1.5, size * 0.8, size);
          return;
        }
        if (canyon) {
          spire(ctx, c, 100, size + 14, size * 1.3);
          return;
        }
        ctx.beginPath();
        ctx.ellipse(c, 100, size * 1.7, size, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 3;
        blades.forEach((tall, i) => {
          ctx.beginPath();
          ctx.moveTo(c + (i - 2) * 9, 96 - size * 0.6);
          ctx.lineTo(c + (i - 2) * 15, 96 - size - tall);
          ctx.stroke();
        });
      });
    }
  });
}
