import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { TEX } from '@/core/textures';

/**
 * Small, reusable "juice" helpers for the game scene: particles, floating
 * text, hit-stop, and screen feedback. Everything here is cosmetic — removing
 * a call never changes the rules of the game.
 */
export class Fx {
  /** While `scene.time.now` is below this the world is frozen (hit-stop). */
  frozenUntil = 0;
  private lastShakeAt = 0;

  constructor(private scene: Phaser.Scene) {}

  burst(
    x: number,
    y: number,
    tint: number,
    quantity: number,
    texture: string = TEX.particle,
  ): void {
    const emitter = this.scene.add.particles(x, y, texture, {
      speed: { min: 60, max: 190 },
      angle: { min: 200, max: 340 },
      lifespan: 420,
      gravityY: 520,
      scale: { start: 0.9, end: 0 },
      alpha: { start: 1, end: 0 },
      tint,
      emitting: false,
    });
    emitter.setDepth(DEPTH.effects);
    emitter.explode(quantity);
    this.scene.time.delayedCall(700, () => emitter.destroy());
  }

  /** A soft puff at the feet. */
  dust(x: number, y: number, quantity = 5, tint = 0xffffff): void {
    const emitter = this.scene.add.particles(x, y, ART.dust, {
      speedX: { min: -70, max: 70 },
      speedY: { min: -50, max: -5 },
      lifespan: 360,
      scale: { start: 0.9, end: 0.2 },
      alpha: { start: 0.75, end: 0 },
      tint,
      emitting: false,
    });
    emitter.setDepth(DEPTH.player - 1);
    emitter.explode(quantity);
    this.scene.time.delayedCall(500, () => emitter.destroy());
  }

  sparkle(x: number, y: number, tint = 0xfff3b0, quantity = 7): void {
    const emitter = this.scene.add.particles(x, y, ART.spark, {
      speed: { min: 40, max: 150 },
      lifespan: 480,
      scale: { start: 1, end: 0 },
      rotate: { min: 0, max: 180 },
      alpha: { start: 1, end: 0 },
      tint,
      emitting: false,
    });
    emitter.setDepth(DEPTH.effects);
    emitter.explode(quantity);
    this.scene.time.delayedCall(650, () => emitter.destroy());
  }

  /** Splash ring used by the lifebuoy rescue. */
  splash(x: number, y: number): void {
    const emitter = this.scene.add.particles(x, y, TEX.particle, {
      speed: { min: 140, max: 320 },
      angle: { min: 220, max: 320 },
      lifespan: 620,
      gravityY: 700,
      scale: { start: 0.8, end: 0 },
      tint: [0x8fd8ff, 0xffffff, 0x5fb4f0],
      emitting: false,
    });
    emitter.setDepth(DEPTH.effects);
    emitter.explode(26);
    this.scene.time.delayedCall(900, () => emitter.destroy());
  }

  /** Text that pops in the world, rises and fades. */
  floatText(
    x: number,
    y: number,
    text: string,
    color = '#ffffff',
    size = 18,
    holdMs = 500,
  ): Phaser.GameObjects.Text {
    const label = this.scene.add
      .text(x, y, text, {
        fontFamily: GAME.FONT,
        fontSize: `${size}px`,
        fontStyle: 'bold',
        color,
        stroke: '#0b1220',
        strokeThickness: Math.max(3, Math.round(size / 5)),
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.effects + 2)
      .setScale(0.4);

    this.scene.tweens.add({ targets: label, scale: 1, duration: 140, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: label,
      y: y - 46,
      alpha: 0,
      delay: holdMs,
      duration: 420,
      onComplete: () => label.destroy(),
    });
    return label;
  }

  /** A fading copy of a sprite — used for the flip trail. */
  afterimage(sprite: Phaser.GameObjects.Sprite, tint: number): void {
    const ghost = this.scene.add
      .image(sprite.x, sprite.y, sprite.texture.key, sprite.frame.name)
      .setDepth(sprite.depth - 1)
      .setFlipX(sprite.flipX)
      .setAngle(sprite.angle)
      .setTint(tint)
      .setAlpha(0.55);
    this.scene.tweens.add({
      targets: ghost,
      alpha: 0,
      scale: 0.8,
      duration: 260,
      onComplete: () => ghost.destroy(),
    });
  }

  /** Rate-limited so stacked events never turn into a blur. */
  shake(ms: number, intensity: number): void {
    const now = this.scene.time.now;
    if (now - this.lastShakeAt < 90) return;
    this.lastShakeAt = now;
    this.scene.cameras.main.shake(Math.min(ms, 260), Math.min(intensity, 0.012));
  }

  /** Hit-stop: freeze physics for a few frames. */
  freeze(ms: number): void {
    const world = (this.scene as Phaser.Scene & { physics: Phaser.Physics.Arcade.ArcadePhysics })
      .physics.world;
    this.frozenUntil = this.scene.time.now + ms;
    world.pause();
    this.scene.time.delayedCall(ms, () => {
      if (this.scene.time.now >= this.frozenUntil - 1) world.resume();
    });
  }

  flash(color = 0xffffff, ms = 140): void {
    bus.emit('screen:flash', { color, ms });
  }

  banner(text: string, color = '#ffffff'): void {
    bus.emit('screen:banner', { text, color });
  }
}
