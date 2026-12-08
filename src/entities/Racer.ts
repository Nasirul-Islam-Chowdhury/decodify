import Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { TUNING } from '@/config/physics';
import { ART } from '@/core/gameArt';
import { Player, PLAYER_ANIM } from '@/entities/Player';
import { audio } from '@/systems/Audio';
import { input } from '@/systems/InputManager';
import { approach } from '@/utils/math';
import type { PlayerSpec } from '@/content/player';
import type { GameScene } from '@/scenes/GameScene';

/** Tunables for the hero's extra moves. */
export const MOVES = {
  flipMs: 430,
  /** Hazards are ignored for this long after a flip starts. */
  flipInvulnMs: 320,
  flipJump: 0.86,
  backflipJump: 0.96,
  slideMs: 480,
  slideCooldownMs: 250,
  slideMinSpeed: 150,
  shieldWalk: 0.55,
  planeSpeed: 300,
  planeClimb: 230,
  loopMs: 850,
} as const;

interface Shape {
  w: number;
  h: number;
  ox: number;
  oy: number;
}

/**
 * The Decodify hero.
 *
 * Adds, on top of the starter controller:
 *   - a mid-air flip (front, or back when you reverse direction) with a short
 *     dodge window, a trail and a combo that grants a speed boost
 *   - a ground slide (hold Down while running)
 *   - a shield that blocks and, with good timing, parries
 *   - three rides from mystery boxes: bicycle, skateboard and aeroplane
 *   - squash & stretch and dust for game feel
 *
 * Rules (durations, combo, parry window) live in src/systems/rules.ts and
 * src/systems/PowerUps.ts; this class is only about motion and visuals.
 */
export class Racer extends Player {
  shieldUp = false;
  /** Time of the last shield-key press, for the parry window. */
  shieldPressAt = -Infinity;
  /** Last spot the hero stood safely on solid ground (lifebuoy target). */
  readonly lastSafe = { x: 0, y: 0 };

  private gs: GameScene;
  private airJumps = 0;
  private flipStart = -Infinity;
  private flipDir = 1;
  private slideUntil = 0;
  private slideStart = -Infinity;
  private slideReadyAt = 0;
  private loopT = -1;
  private planeEndX = Infinity;
  private trailAt = 0;
  private dustAt = 0;
  private readonly base: Shape;
  private shape: Shape;
  private squash = { x: 1, y: 1 };
  private squashTween?: Phaser.Tweens.Tween;
  private rideSprite: Phaser.GameObjects.Image;
  private shieldSprite: Phaser.GameObjects.Sprite;
  private shownRide: string | null = null;

  constructor(scene: GameScene, x: number, y: number, spec: PlayerSpec) {
    super(scene, x, y, spec);
    this.gs = scene;
    this.base = {
      w: spec.body.width,
      h: spec.body.height,
      ox: spec.body.offsetX,
      oy: spec.body.offsetY,
    };
    this.shape = this.base;
    this.lastSafe.x = x;
    this.lastSafe.y = y;

    this.rideSprite = scene.add
      .image(x, y, ART.cycle)
      .setDepth(DEPTH.player - 1)
      .setVisible(false);
    this.shieldSprite = scene.add
      .sprite(x, y, ART.shield, 0)
      .setDepth(DEPTH.player + 1)
      .setVisible(false);

    this.once('destroy', () => {
      this.rideSprite.destroy();
      this.shieldSprite.destroy();
    });
  }

  /* ------------------------------------------------------------ queries */

  get sliding(): boolean {
    return this.scene.time.now < this.slideUntil;
  }

  get flipping(): boolean {
    return this.scene.time.now - this.flipStart < MOVES.flipMs;
  }

  get looping(): boolean {
    return this.loopT >= 0;
  }

  get flying(): boolean {
    return this.gs.power.ride === 'plane';
  }

  /** True while a flip or a loop makes the hero untouchable. */
  isDodging(time: number): boolean {
    return time - this.flipStart < MOVES.flipInvulnMs || this.looping;
  }

  /** True from the second jump until the hero touches the ground again. */
  get flipAirborne(): boolean {
    return this.airJumps >= 1 && !this.body.blocked.down;
  }

  /** True when a flip or slide was started at or after `since`. */
  dodgedSince(since: number): boolean {
    return this.flipStart >= since || this.slideStart >= since;
  }

  /* ------------------------------------------------------------- update */

  override update(time: number, delta: number): void {
    if (this.dead) return;

    if (input.consumeShieldPress()) this.shieldPressAt = time;
    this.shieldUp =
      this.gs.power.shieldHits > 0 && input.shieldHeld && !this.sliding && !this.flying;

    super.update(time, delta);
    this.afterMove(time);
  }

  protected override speedMul(): number {
    return this.gs.power.speedMul * this.gs.combo.speedMul * (this.shieldUp ? MOVES.shieldWalk : 1);
  }

  protected override jumpMul(): number {
    return this.gs.power.jumpMul;
  }

  protected override accelMul(onGround: boolean): number {
    // A slide keeps its momentum instead of braking.
    return this.sliding && onGround ? 0.04 : 1;
  }

  protected override moveDir(): number {
    return this.sliding ? 0 : super.moveDir();
  }

  protected override customMove(time: number, delta: number): boolean {
    if (this.flying) {
      this.fly(time, delta);
      return true;
    }

    const body = this.body;
    if (body.blocked.down) this.airJumps = 0;

    if (
      !this.sliding &&
      body.blocked.down &&
      input.down &&
      time >= this.slideReadyAt &&
      Math.abs(body.velocity.x) >= MOVES.slideMinSpeed &&
      !this.shieldUp
    ) {
      this.startSlide(time);
    } else if (this.slideUntil > 0 && !this.sliding) {
      this.endSlide(time);
    }
    return false;
  }

  protected override customAnimate(_onGround: boolean): boolean {
    if (!this.sliding) return false;
    this.play(PLAYER_ANIM.fall, true);
    this.setAlpha(1);
    return true;
  }

  protected override onJump(): void {
    if (this.slideUntil > 0) this.endSlide(this.scene.time.now);
    audio.sfx('jump');
    this.gs.fx.dust(this.x, this.body.bottom, 5);
    this.stretch(0.8, 1.22, 170);
  }

  protected override onLand(impactVy: number): void {
    this.airJumps = 0;
    this.flipStart = -Infinity;
    this.setAngle(0);
    if (impactVy > 220) {
      audio.sfx('land', { volume: Math.min(1, impactVy / 700) });
      this.gs.fx.dust(this.x, this.body.bottom, impactVy > 520 ? 9 : 5);
      this.stretch(1.24, 0.76, 150);
    }
    this.gs.onPlayerLanded(impactVy);
  }

  /* --------------------------------------------------------------- flip */

  protected override tryAirJump(): boolean {
    if (this.airJumps >= 1 || this.flying) return false;
    this.airJumps += 1;

    const held = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const travel = Math.sign(this.body.velocity.x);
    const back =
      held !== 0 && travel !== 0 && held !== travel && Math.abs(this.body.velocity.x) > 60;

    this.body.setVelocityY(
      -TUNING.jumpVelocity * (back ? MOVES.backflipJump : MOVES.flipJump) * this.jumpMul(),
    );
    if (back) this.body.setVelocityX(held * TUNING.maxRun * 0.55);

    const time = this.scene.time.now;
    this.flipStart = time;
    // A front flip rolls forward; a back flip rolls against the new facing.
    this.flipDir = back ? -this.facing : this.facing;
    this.trailAt = 0;
    this.gs.onFlip(back);
    return true;
  }

  /* -------------------------------------------------------------- slide */

  private startSlide(time: number): void {
    this.slideUntil = time + MOVES.slideMs;
    this.slideStart = time;
    this.setShape({ w: this.base.w, h: 12, ox: this.base.ox, oy: this.base.oy + this.base.h - 12 });
    this.gs.fx.dust(this.x - this.facing * 8, this.body.bottom, 6);
    audio.sfx('flip', { pitch: 0.7, volume: 0.6 });
  }

  private endSlide(time: number): void {
    this.slideUntil = 0;
    this.slideReadyAt = time + MOVES.slideCooldownMs;
    this.setShape(this.base);
    this.setAngle(0);
  }

  /* -------------------------------------------------------------- plane */

  /** Called by the scene when the aeroplane is granted. */
  startPlane(endX: number): void {
    this.planeEndX = endX;
    this.loopT = -1;
    if (this.slideUntil > 0) this.endSlide(this.scene.time.now);
    this.body.setAllowGravity(false);
    this.body.setVelocity(MOVES.planeSpeed * 0.6, -220);
    this.setFlipX(false);
    this.facing = 1;
    this.setAngle(0);
  }

  private fly(time: number, delta: number): void {
    const dt = Math.min(delta, 40) / 1000;
    const body = this.body;
    const top = 44;
    const bottom = this.gs.level.heightPx - 5.5 * this.gs.level.tileSize;

    input.consumeJump();
    if (!this.looping && input.consumeLoop()) {
      this.loopT = 0;
      audio.sfx('loop');
      this.gs.fx.floatText(this.x, this.y - 34, 'LOOP!', '#9be7ff', 18);
    }

    if (this.looping) {
      this.loopT += delta / MOVES.loopMs;
      const theta = Math.PI * 2 * Math.min(1, this.loopT);
      body.setVelocity(140 + 200 * Math.cos(theta), -340 * Math.sin(theta));
      this.setAngle(-360 * Math.min(1, this.loopT));
      if (this.loopT >= 1) {
        this.loopT = -1;
        this.setAngle(0);
      }
    } else {
      const dirY = (input.down ? 1 : 0) - (input.up ? 1 : 0);
      body.setVelocityX(approach(body.velocity.x, MOVES.planeSpeed, 900 * dt));
      body.setVelocityY(approach(body.velocity.y, dirY * MOVES.planeClimb, 1500 * dt));
      this.setAngle((body.velocity.y / MOVES.planeClimb) * 16);
    }

    if (this.y < top) {
      this.y = top;
      if (body.velocity.y < 0) body.setVelocityY(0);
    } else if (this.y > bottom) {
      this.y = bottom;
      if (body.velocity.y > 0) body.setVelocityY(0);
    }

    this.play(PLAYER_ANIM.idle, true);
    this.setAlpha(1);

    if (time >= this.trailAt) {
      this.trailAt = time + 55;
      this.gs.smokePuff(this.x - 26, this.y + 6);
    }

    if (this.x >= this.planeEndX) this.gs.endPlane();
  }

  /** Hand control back to normal platforming. */
  stopPlane(time: number): void {
    this.loopT = -1;
    this.planeEndX = Infinity;
    this.body.setAllowGravity(true);
    this.body.setVelocityY(Math.min(this.body.velocity.y, 60));
    this.setAngle(0);
    this.invulnUntil = time + 1600;
    this.airJumps = 0;
    input.clearTransient();
  }

  /* ---------------------------------------------------------------- hits */

  override hurt(fromX: number, time: number): boolean {
    if (this.isDodging(time)) return false;
    const hit = super.hurt(fromX, time);
    if (hit) {
      this.gs.combo.break();
      if (this.slideUntil > 0) this.endSlide(time);
      this.setAngle(0);
      this.flipStart = -Infinity;
    }
    return hit;
  }

  /** Brief protection after a rescue or a chase strike. */
  grantInvuln(time: number, ms: number): void {
    this.invulnUntil = Math.max(this.invulnUntil, time + ms);
  }

  override kill(): void {
    this.rideSprite.setVisible(false);
    this.shieldSprite.setVisible(false);
    this.setAngle(0);
    super.kill();
  }

  /* ------------------------------------------------------------- visuals */

  private afterMove(time: number): void {
    const body = this.body;
    const onGround = body.blocked.down;

    // Flip rotation + trail.
    if (this.flipping && !this.flying) {
      const t = (time - this.flipStart) / MOVES.flipMs;
      this.setAngle(this.flipDir * 360 * Phaser.Math.Easing.Sine.InOut(Math.min(1, t)));
      if (time >= this.trailAt) {
        this.trailAt = time + 45;
        this.gs.fx.afterimage(this, this.gs.combo.boosting ? 0xffd166 : 0x9be7ff);
      }
    } else if (this.sliding) {
      this.setAngle(-72 * this.facing);
    } else if (!this.flying && this.angle !== 0) {
      this.setAngle(0);
    }

    // Boost trail so the speed-up is visible.
    if (this.gs.combo.boosting && !this.flying && time >= this.trailAt) {
      this.trailAt = time + 70;
      this.gs.fx.afterimage(this, 0xffd166);
    }

    // Remember safe ground for the lifebuoy.
    if (onGround) {
      const level = this.gs.level;
      const footY = body.bottom + 6;
      if (
        level.isSolidAt(this.x, footY) &&
        level.isSolidAt(this.x - 30, footY) &&
        level.isSolidAt(this.x + 30, footY)
      ) {
        this.lastSafe.x = this.x;
        this.lastSafe.y = this.y;
      }
    }

    this.syncRide(time, onGround);
    this.syncShield();
  }

  private syncRide(time: number, onGround: boolean): void {
    const ride = this.gs.power.ride;
    if (ride !== this.shownRide) {
      this.shownRide = ride;
      this.rideSprite.setVisible(ride !== null);
      if (ride === 'cycle') this.rideSprite.setTexture(ART.cycle);
      if (ride === 'skate') this.rideSprite.setTexture(ART.skateboard);
      if (ride === 'plane') this.rideSprite.setTexture(ART.plane);
    }
    if (!ride) return;

    const sprite = this.rideSprite;
    sprite.setFlipX(this.facing < 0);
    if (ride === 'plane') {
      sprite
        .setPosition(this.x, this.y + 4)
        .setAngle(this.angle)
        .setDepth(DEPTH.player + 1);
      return;
    }
    sprite.setDepth(DEPTH.player - 1).setAngle(this.angle);
    sprite.setPosition(this.x, this.body.bottom - (ride === 'cycle' ? 8 : 2));

    const speed = Math.abs(this.body.velocity.x);
    if (onGround && speed > 120 && time >= this.dustAt) {
      this.dustAt = time + (ride === 'cycle' ? 70 : 110);
      this.gs.fx.dust(
        this.x - this.facing * 16,
        this.body.bottom,
        2,
        ride === 'cycle' ? 0xe8e2d4 : 0xbfe9ff,
      );
      if (ride === 'cycle') this.gs.skidMark(this.x - this.facing * 12, this.body.bottom);
    }
  }

  private syncShield(): void {
    const hits = this.gs.power.shieldHits;
    const sprite = this.shieldSprite;
    if (hits <= 0 || this.flying) {
      sprite.setVisible(false);
      return;
    }
    sprite.setVisible(true);
    sprite.setFrame(Math.min(2, Math.max(0, 3 - hits)));
    sprite.setFlipX(this.facing < 0);
    if (this.shieldUp) {
      sprite
        .setPosition(this.x + this.facing * 13, this.y)
        .setAlpha(1)
        .setScale(1);
    } else {
      // Carried on the back: visible, but clearly not raised.
      sprite
        .setPosition(this.x - this.facing * 9, this.y + 2)
        .setAlpha(0.45)
        .setScale(0.7);
    }
  }

  /* ------------------------------------------------- squash and stretch */

  /**
   * Scaling an Arcade sprite also scales its body, which would make the hero
   * clip into floors. So the body is resized by the inverse amount: the
   * collision box stays exactly the same while the picture squashes.
   */
  private applyScale(): void {
    const { x: sx, y: sy } = this.squash;
    const s = this.shape;
    const half = this.spec.body.offsetX + this.spec.body.width / 2; // frame centre (16)
    this.setScale(sx, sy);
    this.body.setSize(s.w / sx, s.h / sy, false);
    this.body.setOffset(half + (s.ox - half) / sx, half + (s.oy - half) / sy);
  }

  private setShape(shape: Shape): void {
    this.shape = shape;
    this.applyScale();
  }

  private stretch(sx: number, sy: number, ms: number): void {
    this.squashTween?.stop();
    this.squash.x = sx;
    this.squash.y = sy;
    this.applyScale();
    this.squashTween = this.scene.tweens.add({
      targets: this.squash,
      x: 1,
      y: 1,
      duration: ms,
      ease: 'Quad.easeOut',
      onUpdate: () => {
        if (!this.dead && this.body) this.applyScale();
      },
    });
  }
}
