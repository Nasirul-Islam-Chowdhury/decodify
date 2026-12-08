import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { Coin } from '@/entities/Coin';
import { storyMemory } from '@/ai/storyMemory';
import { audio } from '@/systems/Audio';
import { textCells } from '@/systems/rules';
import { runStats } from '@/systems/RunStats';
import { tileFloor } from '@/entities/world/util';
import type { GameScene } from '@/scenes/GameScene';

/** Anything in `scene.groups.triggers` gets `onPlayer` when the hero touches it. */
export interface Touchable {
  onPlayer(scene: GameScene): void;
}

/* --------------------------------------------------------------- trigger */

/**
 * An invisible full-height line across the level. Walking through it runs
 * `action` once per life. Pass `key` to make it once per *level attempt*
 * instead (story beats should not repeat after a respawn).
 */
export class Trigger extends Phaser.GameObjects.Zone implements Touchable {
  private fired = false;

  constructor(
    scene: GameScene,
    x: number,
    private action: (scene: GameScene) => void,
    private key?: string,
  ) {
    super(scene, x, scene.level.heightPx / 2, 24, scene.level.heightPx * 2);
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    scene.groups.triggers.add(this);
  }

  onPlayer(scene: GameScene): void {
    if (this.fired) return;
    this.fired = true;
    if (this.key) {
      if (runStats.seen.has(this.key)) return;
      runStats.seen.add(this.key);
    }
    this.action(scene);
  }
}

/* ------------------------------------------------------------ checkpoint */

/** A beacon. Touch it to respawn here, and to get one life back. */
export class Checkpoint extends Phaser.Physics.Arcade.Sprite implements Touchable {
  declare body: Phaser.Physics.Arcade.StaticBody;
  private lit = false;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y) - 20, ART.checkpoint, 0);
    scene.dfx.addLight({
      x,
      y: tileFloor(y) - 30,
      radius: 120,
      color: 0x9be7ff,
      power: 0.7,
    });
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    scene.groups.triggers.add(this);
    this.setDepth(DEPTH.items);
    this.body.setSize(24, 200);
    this.body.setOffset(0, -160);

    // Already the active checkpoint (we respawned here): show it lit.
    const cp = runStats.checkpoint;
    if (cp && Math.abs(cp.x - x) < 4) {
      this.lit = true;
      this.setFrame(1);
    }
  }

  onPlayer(scene: GameScene): void {
    if (this.lit) return;
    this.lit = true;
    this.setFrame(1);
    scene.setCheckpoint(this.x, this.y - 6);
    scene.fx.sparkle(this.x, this.y - 16, 0x9be7ff, 12);
    scene.tweens.add({ targets: this, scaleY: 1.25, duration: 110, yoyo: true });
  }
}

/* --------------------------------------------------------- snow curtain */

/**
 * A waterfall of snow hiding the entrance to a secret room. It looks solid
 * until the hero walks into it.
 */
export class SnowCurtain extends Phaser.GameObjects.Rectangle implements Touchable {
  private found = false;
  private emitter: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor(scene: GameScene, x: number, y: number, heightTiles = 2) {
    const h = heightTiles * scene.level.tileSize;
    super(scene, x, tileFloor(y) - h / 2, scene.level.tileSize, h, 0xf4f9ff, 0.96);
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    scene.groups.triggers.add(this);
    this.setDepth(DEPTH.player + 3);

    this.emitter = scene.add.particles(x, this.y - h / 2, ART.snowflake, {
      x: { min: -15, max: 15 },
      speedY: { min: 90, max: 170 },
      lifespan: (h / 130) * 1000,
      frequency: 30,
      scale: { min: 0.8, max: 1.7 },
      alpha: { start: 1, end: 0.5 },
    });
    this.emitter.setDepth(DEPTH.player + 4);
    this.once('destroy', () => this.emitter.destroy());

    if (runStats.seen.has(this.seenKey)) this.reveal(false);
  }

  private get seenKey(): string {
    return `secret:${Math.round(this.x)}`;
  }

  onPlayer(scene: GameScene): void {
    if (this.found) return;
    runStats.seen.add(this.seenKey);
    storyMemory.mark('found_secret');
    this.reveal(true);
    audio.sfx('reveal');
    scene.fx.sparkle(this.x, this.y, 0xffffff, 14);
    bus.emit('toast', { text: 'Secret found: a room behind the snowfall!' });
  }

  private reveal(animate: boolean): void {
    this.found = true;
    if (animate) this.scene.tweens.add({ targets: this, alpha: 0.12, duration: 350 });
    else this.setAlpha(0.12);
    this.emitter.setAlpha(0.35);
  }
}

/* ------------------------------------------------------------ finish flag */

/** The race finish line. Visual only — RaceManager watches the x position. */
export class FinishFlag extends Phaser.GameObjects.Image {
  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y), ART.finish);
    scene.add.existing(this);
    this.setOrigin(0.5, 1).setDepth(DEPTH.items - 1);
    const line = scene.add
      .rectangle(x, tileFloor(y) - 1, 6, 3, 0xffffff, 0.8)
      .setDepth(DEPTH.items - 1)
      .setScale(5, 1);
    this.once('destroy', () => line.destroy());
  }
}

/* -------------------------------------------------------------- sky coins */

/**
 * Coins laid out as a word in the sky, to be collected from the aeroplane.
 * Returns the first coin (the registry needs one object back).
 */
export function spawnSkyText(
  scene: GameScene,
  x: number,
  y: number,
  text: string,
  spacing = 22,
): Phaser.GameObjects.GameObject {
  const cells = textCells(text);
  let first: Coin | null = null;
  for (const cell of cells) {
    const coin = new Coin(scene, x + cell.cx * spacing, y + cell.cy * spacing, { sky: true });
    first ??= coin;
  }
  scene.skyWord = text.toUpperCase();

  // The word itself hangs faintly behind the coins, and burns brighter with
  // every one collected: by the end of the flight it cannot be missed.
  if (cells.length > 0) {
    const xs = cells.map((cell) => cell.cx);
    const ys = cells.map((cell) => cell.cy);
    const left = x + Math.min(...xs) * spacing;
    const right = x + Math.max(...xs) * spacing;
    const top = y + Math.min(...ys) * spacing;
    const bottom = y + Math.max(...ys) * spacing;
    const echo = scene.add
      .text((left + right) / 2, (top + bottom) / 2, text.toUpperCase(), {
        fontFamily: GAME.MONO,
        fontSize: `${Math.round((bottom - top) * 1.45)}px`,
        fontStyle: 'bold',
        color: '#c7a6ff',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.items - 2)
      .setAlpha(0.05)
      .setBlendMode('ADD');
    echo.setScale(Math.min(1.6, (right - left + spacing) / Math.max(1, echo.width)), 1);
    scene.tickers.push(() => {
      if (!echo.active) return;
      const got = runStats.skyTotal > 0 ? runStats.skyCoins / runStats.skyTotal : 0;
      const pulse = 0.85 + 0.15 * Math.sin(scene.time.now / 300);
      echo.setAlpha((0.05 + 0.4 * got) * pulse);
    });
  }
  return first ?? scene.add.zone(x, y, 1, 1);
}

/* ---------------------------------------------------------- static (npc) */

/** Little idle bob for Static, the radio robot. */
export function animateStatic(scene: GameScene, sprite: Phaser.GameObjects.Sprite): void {
  scene.tweens.add({
    targets: sprite,
    y: sprite.y - 3,
    duration: 800,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
  });
}
