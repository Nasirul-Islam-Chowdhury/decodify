import Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { ART } from '@/core/gameArt';
import { audio } from '@/systems/Audio';
import { ensureAnim, tileFloor } from '@/entities/world/util';
import type { Light } from '@/systems/DepthFx';
import type { GameScene } from '@/scenes/GameScene';

const DECOR_DEPTH = DEPTH.tiles - 2;

/* ----------------------------------------------------------------- bunny */

/** Harmless. Sits until the hero comes close, then hops away. */
export class Bunny extends Phaser.GameObjects.Sprite {
  private gs: GameScene;
  private fleeing = 0;
  private baseY: number;
  private hop = 0;
  private done = false;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y) - 8, ART.bunny, 0);
    this.gs = scene;
    this.baseY = this.y;
    scene.add.existing(this);
    scene.dfx.addCaster(this);
    this.setDepth(DEPTH.enemies - 1);
    ensureAnim(scene, 'bunny-hop', ART.bunny, [0, 1], 10);
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    const player = this.gs.player;
    if (!player || this.done) return;

    if (this.fleeing === 0) {
      if (Math.abs(player.x - this.x) < 110 && Math.abs(player.y - this.y) < 90) {
        this.fleeing = player.x < this.x ? 1 : -1;
        this.setFlipX(this.fleeing < 0);
        this.play('bunny-hop');
      }
      return;
    }

    const dt = delta / 1000;
    this.hop += dt * 13;
    this.x += this.fleeing * 175 * dt;
    this.y = this.baseY - Math.abs(Math.sin(this.hop)) * 9;

    const level = this.gs.level;
    const noFloor = !level.isSolidAt(this.x + this.fleeing * 12, this.baseY + 14);
    const wall = level.isSolidAt(this.x + this.fleeing * 10, this.baseY);
    if (noFloor || wall || Math.abs(player.x - this.x) > 620) {
      this.done = true;
      this.gs.tweens.add({
        targets: this,
        alpha: 0,
        duration: 180,
        onComplete: () => this.destroy(),
      });
    }
  }
}

/* ------------------------------------------------------------------ bird */

/** Perched bird. Takes off when the hero lands nearby or walks up to it. */
export class Bird extends Phaser.GameObjects.Sprite {
  private gs: GameScene;
  private flown = false;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y) - 8, ART.bird, 0);
    this.gs = scene;
    scene.add.existing(this);
    scene.dfx.addCaster(this);
    this.setDepth(DEPTH.enemies - 1);
    this.setFlipX(Math.random() < 0.5);
    ensureAnim(scene, 'bird-flap', ART.bird, [0, 1], 14);

    scene.landListeners.push((px, py) => {
      if (Math.abs(px - this.x) < 210 && Math.abs(py - this.y) < 150) this.flyOff(px);
    });
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    const player = this.gs.player;
    if (
      !this.flown &&
      player &&
      Math.abs(player.x - this.x) < 60 &&
      Math.abs(player.y - this.y) < 70
    ) {
      this.flyOff(player.x);
    }
  }

  flyOff(fromX: number): void {
    if (this.flown || !this.active) return;
    this.flown = true;
    const dir = fromX < this.x ? 1 : -1;
    this.setFlipX(dir < 0);
    this.play('bird-flap');
    audio.sfx('flip', { pitch: 1.7, volume: 0.25 });
    this.gs.tweens.add({
      targets: this,
      x: this.x + dir * (200 + Math.random() * 120),
      y: this.y - 260 - Math.random() * 80,
      alpha: 0,
      duration: 1300,
      ease: 'Sine.easeIn',
      onComplete: () => this.destroy(),
    });
  }
}

/* ------------------------------------------------------------ crow flock */

/** A row of crows that all take off at the same moment. */
export class CrowFlock extends Phaser.GameObjects.Sprite {
  private gs: GameScene;
  private crows: Phaser.GameObjects.Sprite[] = [];
  private gone = false;

  constructor(scene: GameScene, x: number, y: number, count = 5) {
    super(scene, x, tileFloor(y) - 8, ART.crow, 0);
    this.gs = scene;
    scene.add.existing(this);
    this.setDepth(DEPTH.enemies - 1);
    ensureAnim(scene, 'crow-flap', ART.crow, [0, 1], 12);

    this.crows.push(this);
    for (let i = 1; i < count; i++) {
      const offset = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 26;
      const crow = scene.add
        .sprite(x + offset, this.y, ART.crow, 0)
        .setDepth(DEPTH.enemies - 1)
        .setFlipX(i % 3 === 0);
      this.crows.push(crow);
    }
    this.once('destroy', () => {
      for (const crow of this.crows) if (crow !== this) crow.destroy();
    });
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    const player = this.gs.player;
    if (this.gone || !player) return;
    if (Math.abs(player.x - this.x) < 190 && Math.abs(player.y - this.y) < 160) this.scatter();
  }

  private scatter(): void {
    this.gone = true;
    audio.sfx('crows');
    this.crows.forEach((crow, i) => {
      crow.play('crow-flap');
      const dir = i % 2 === 0 ? 1 : -1;
      crow.setFlipX(dir < 0);
      this.gs.tweens.add({
        targets: crow,
        x: crow.x + dir * (180 + i * 40),
        y: crow.y - 330 - i * 18,
        alpha: 0,
        duration: 1500 + i * 70,
        ease: 'Quad.easeIn',
        onComplete: () => {
          if (crow === this) this.setVisible(false);
          else crow.destroy();
        },
      });
    });
  }
}

/* --------------------------------------------------------------- snowman */

export type SnowmanMode = 'still' | 'watch' | 'late' | 'away';

/**
 * A snowman whose head turns to follow the hero.
 *
 *  - `still`  never moves (the cheerful ones near the start)
 *  - `watch`  turns to look as soon as the hero is near
 *  - `late`   turns slowly, a moment after the hero passes
 *  - `away`   always turns its face away from the hero
 */
export class Snowman extends Phaser.GameObjects.Image {
  private gs: GameScene;
  private head: Phaser.GameObjects.Image;
  private look = 1;
  private target = 1;
  private waitUntil = 0;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    private mode: SnowmanMode,
  ) {
    super(scene, x, tileFloor(y) - 20, ART.snowmanBody);
    this.gs = scene;
    scene.add.existing(this);
    this.setDepth(DECOR_DEPTH + 1);
    this.head = scene.add.image(x, this.y - 27, ART.snowmanHead).setDepth(DECOR_DEPTH + 2);

    // Not all identical: each starts facing its own way and turns at its own pace.
    this.look = mode === 'away' ? 1 : -1;
    this.target = this.look;
    this.head.setScale(this.look, 1);
    this.once('destroy', () => this.head.destroy());
    scene.tickers.push((time, delta) => this.tick(time, delta));
  }

  private tick(time: number, delta: number): void {
    if (!this.active || this.mode === 'still') return;
    const player = this.gs.player;
    if (!player) return;

    const dx = player.x - this.x;
    const near = Math.abs(dx) < 300;
    let want = this.target;
    if (near) {
      const toward = dx < 0 ? -1 : 1;
      // `away` refuses to look at the hero: it always turns its face from them.
      want = this.mode === 'away' ? -toward : toward;
    }

    if (want !== this.target) {
      this.target = want;
      this.waitUntil = time + (this.mode === 'late' ? 900 : 120);
    }
    if (time < this.waitUntil) return;

    const speed = this.mode === 'late' ? 0.0012 : 0.0028;
    const next = Phaser.Math.Clamp(
      this.look + Math.sign(this.target - this.look) * speed * delta,
      -1,
      1,
    );
    this.look = Math.abs(this.target - next) < 0.02 ? this.target : next;
    // Squeezing the head through zero width reads as it turning around.
    this.head.setScale(
      Math.abs(this.look) < 0.12 ? 0.12 * Math.sign(this.look || 1) : this.look,
      1,
    );
  }
}

/* ----------------------------------------------------------------- trees */

/** A tree that sways. Purely decorative. */
export class Tree extends Phaser.GameObjects.Image {
  constructor(scene: GameScene, x: number, y: number, dead = false) {
    super(scene, x, tileFloor(y), dead ? ART.deadTree : ART.pine);
    scene.add.existing(this);
    this.setOrigin(0.5, 1).setDepth(DECOR_DEPTH);
    const scale = 0.9 + Math.random() * 0.5;
    this.setScale(scale);
    const sway = dead ? 0.9 : 1.8;
    this.setAngle(-sway);
    scene.tweens.add({
      targets: this,
      angle: sway,
      duration: 1700 + Math.random() * 1300,
      delay: Math.random() * 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
  }
}

/* ------------------------------------------------------------------ lamp */

/** A lamp that flickers more the more uneasy the level has become. */
export class Lamp extends Phaser.GameObjects.Image {
  private gs: GameScene;
  private glow: Phaser.GameObjects.Arc;
  private light: Light;
  private nextAt = 0;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y), ART.lamp);
    this.gs = scene;
    scene.add.existing(this);
    this.setOrigin(0.5, 1).setDepth(DECOR_DEPTH + 1);
    this.glow = scene.add.circle(x, this.y - 40, 54, 0xffe2a0, 0.2).setDepth(DECOR_DEPTH);
    this.once('destroy', () => this.glow.destroy());
    this.light = scene.dfx.addLight({
      x,
      y: this.y - 40,
      radius: 175,
      color: 0xffe2a0,
      power: 0.9,
      owner: this,
    });
    scene.tickers.push((time) => this.tick(time));
  }

  private tick(time: number): void {
    if (!this.active || time < this.nextAt) return;
    const unease = this.gs.unease;
    const off = Math.random() < 0.25 + unease * 0.45;
    this.glow.setAlpha(off ? 0.03 : 0.16 + Math.random() * 0.1);
    this.setAlpha(off ? 0.6 : 1);
    this.light.power = off ? 0.12 : 0.75 + Math.random() * 0.2;
    this.nextAt =
      time + (off ? 40 + Math.random() * 110 : 250 + Math.random() * (2200 - unease * 1700));
  }
}
