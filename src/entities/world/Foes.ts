import Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { ART } from '@/core/gameArt';
import { Enemy } from '@/entities/Enemy';
import { audio } from '@/systems/Audio';
import { ensureAnim } from '@/entities/world/util';
import type { GameScene } from '@/scenes/GameScene';

/* ------------------------------------------------------------------ boar */

/** Patrolling animals turn back this far from where they were placed, px. */
const LEASH = 128;

/**
 * Patrols, and charges when it sees the hero in front of it. The charge is
 * announced by a short snort-and-stamp, so it can always be jumped.
 * Stomp it like any other enemy.
 */
export class Boar extends Enemy {
  private gs: GameScene;
  private home: number;
  private dir = -1;
  private phase: 'walk' | 'warn' | 'charge' | 'rest' = 'walk';
  private until = 0;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ART.boar, 0);
    this.gs = scene;
    this.home = x;
    this.body.setSize(30, 20);
    this.body.setOffset(5, 7);
    this.speed = 55;
    this.points = 150;
    this.cause = 'boar';
    ensureAnim(scene, 'boar-run', ART.boar, [0, 1], 8);
    this.play('boar-run');
    scene.groups.enemies.add(this);
  }

  protected tick(time: number): void {
    const level = this.gs.level;
    const player = this.gs.player;
    const aheadX = this.x + this.dir * (this.body.halfWidth + 6);
    const blocked =
      (this.dir < 0 ? this.body.blocked.left : this.body.blocked.right) ||
      !level.isSolidAt(aheadX, this.body.bottom + 4);

    switch (this.phase) {
      case 'walk': {
        if (blocked) this.dir *= -1;
        else if (Math.abs(this.x - this.home) > LEASH) this.dir = this.x < this.home ? 1 : -1;
        this.setVelocityX(this.dir * this.speed);
        const dx = player ? player.x - this.x : 9999;
        const sees =
          player &&
          Math.sign(dx) === this.dir &&
          Math.abs(dx) < 230 &&
          Math.abs(player.y - this.y) < 48;
        if (sees) {
          this.phase = 'warn';
          this.until = time + 420;
          this.setVelocityX(0);
          this.setTint(0xffb0a0);
          audio.sfx('growl', { pitch: 1.5, volume: 0.6 });
          this.gs.fx.floatText(this.x, this.y - 26, '!', '#ff8f6b', 22, 260);
        }
        break;
      }
      case 'warn':
        // Stamp in place: the warning.
        this.setVelocityX(0);
        this.x += Math.sin(time / 24) * 0.6;
        if (time >= this.until) {
          this.phase = 'charge';
          this.until = time + 1100;
        }
        break;
      case 'charge':
        this.setVelocityX(this.dir * 250);
        if (blocked || time >= this.until) {
          this.phase = 'rest';
          this.until = time + 900;
          this.clearTint();
          this.setVelocityX(0);
        }
        break;
      case 'rest':
        this.setVelocityX(0);
        if (time >= this.until) this.phase = 'walk';
        break;
    }
    this.setFlipX(this.dir < 0);
  }
}

/* ------------------------------------------------------------------ wolf */

/**
 * A lone wolf on patrol (the pack that hunts you is `Chaser`). Crouches for a
 * beat when the hero is near, then pounces in an arc. Stomp it mid-crouch.
 */
export class Wolf extends Enemy {
  private gs: GameScene;
  private home: number;
  private dir = -1;
  private phase: 'prowl' | 'crouch' | 'pounce' | 'rest' = 'prowl';
  private until = 0;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ART.wolf, 0);
    this.gs = scene;
    this.home = x;
    this.body.setSize(34, 20);
    this.body.setOffset(7, 11);
    this.speed = 70;
    this.points = 200;
    this.cause = 'wolf';
    ensureAnim(scene, 'wolf-run', ART.wolf, [0, 1], 8);
    this.play('wolf-run');
    scene.groups.enemies.add(this);
  }

  protected tick(time: number): void {
    const level = this.gs.level;
    const player = this.gs.player;
    const onGround = this.body.blocked.down;
    const aheadX = this.x + this.dir * (this.body.halfWidth + 6);
    const blocked =
      (this.dir < 0 ? this.body.blocked.left : this.body.blocked.right) ||
      !level.isSolidAt(aheadX, this.body.bottom + 4);

    switch (this.phase) {
      case 'prowl': {
        if (blocked) this.dir *= -1;
        else if (Math.abs(this.x - this.home) > LEASH) this.dir = this.x < this.home ? 1 : -1;
        this.setVelocityX(this.dir * this.speed);
        const dx = player ? player.x - this.x : 9999;
        if (player && Math.abs(dx) < 170 && Math.abs(player.y - this.y) < 70 && onGround) {
          this.dir = dx < 0 ? -1 : 1;
          this.phase = 'crouch';
          this.until = time + 380;
          this.setVelocityX(0);
          this.setScale(1.08, 0.82);
          audio.sfx('growl', { volume: 0.7 });
          this.gs.fx.floatText(this.x, this.y - 28, '!', '#ff6b6b', 22, 240);
        }
        break;
      }
      case 'crouch':
        this.setVelocityX(0);
        if (time >= this.until) {
          this.phase = 'pounce';
          this.setScale(1);
          // Never leap into a pit.
          const landing = this.x + this.dir * 150;
          const safe = level.isSolidAt(landing, this.body.bottom + 4);
          this.setVelocity(this.dir * (safe ? 270 : 60), safe ? -330 : -120);
          this.until = time + 250;
        }
        break;
      case 'pounce':
        if (onGround && time >= this.until) {
          this.phase = 'rest';
          this.until = time + 800;
          this.setVelocityX(0);
        }
        break;
      case 'rest':
        this.setVelocityX(0);
        if (time >= this.until) this.phase = 'prowl';
        break;
    }
    this.setFlipX(this.dir < 0);
  }

  override kill(): void {
    this.setScale(1);
    super.kill();
  }
}

/* ------------------------------------------------------------ projectile */

/** An arrow or an energy bolt. Parry it and it flies back at whoever shot it. */
export class Projectile extends Phaser.Physics.Arcade.Image {
  declare body: Phaser.Physics.Arcade.Body;

  reflected = false;
  private gs: GameScene;
  private dieAt: number;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    texture: string,
    vx: number,
    vy: number,
    readonly owner: Shooter | null,
  ) {
    super(scene, x, y, texture);
    this.gs = scene;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.projectiles.add(this);
    this.setDepth(DEPTH.effects - 1);
    this.body.setAllowGravity(false);
    this.body.setSize(12, 6);
    this.body.setVelocity(vx, vy);
    this.setRotation(Math.atan2(vy, vx));
    this.dieAt = scene.time.now + 4200;
    scene.dfx.addLight({
      x: 0,
      y: 0,
      radius: 70,
      color: owner?.kind === 'sentinel' ? 0xff4a4a : 0xfff1d6,
      power: owner?.kind === 'sentinel' ? 0.8 : 0.35,
      owner: this,
      follow: true,
    });
  }

  /** Send it back where it came from, faster. */
  reflect(): void {
    this.reflected = true;
    this.setTint(0x9be7ff);
    const owner = this.owner;
    let vx = -this.body.velocity.x;
    let vy = -this.body.velocity.y;
    if (owner && owner.active) {
      const angle = Math.atan2(owner.y - this.y, owner.x - this.x);
      vx = Math.cos(angle) * 560;
      vy = Math.sin(angle) * 560;
    } else {
      vx *= 1.5;
      vy *= 1.5;
    }
    this.body.setVelocity(vx, vy);
    this.setRotation(Math.atan2(vy, vx));
    this.dieAt = this.gs.time.now + 3000;
  }

  /** A blocked shot spins away harmlessly. */
  deflect(): void {
    this.body.enable = false;
    this.gs.tweens.add({
      targets: this,
      x: this.x + (this.body.velocity.x > 0 ? -1 : 1) * 40,
      y: this.y - 46,
      angle: this.angle + 400,
      alpha: 0,
      duration: 320,
      onComplete: () => this.destroy(),
    });
  }

  preUpdate(time: number): void {
    if (!this.body || !this.body.enable) return;
    if (time >= this.dieAt || this.gs.level.isSolidAt(this.x, this.y)) {
      this.gs.fx.burst(this.x, this.y, this.reflected ? 0x9be7ff : 0xffd6a0, 3);
      this.destroy();
    }
  }
}

/* --------------------------------------------------------------- shooter */

export type ShooterKind = 'archer' | 'sentinel';

const SHOOTER = {
  archer: { range: 540, warnMs: 650, cooldownMs: 1900, speed: 340, points: 250 },
  // The laser sight tracks first, then locks for the last `lockMs`.
  sentinel: { range: 600, warnMs: 950, cooldownMs: 2300, speed: 430, points: 400, lockMs: 320 },
} as const;

/**
 * An enemy that shoots at the hero from the front.
 *
 * It never fires without a tell: the archer draws its bow under a "!" for
 * 0.65 s; the sentinel paints a red laser line for 0.95 s that stops moving
 * before the shot. Every shot can be jumped, slid under, flipped through,
 * blocked with the shield, or parried back at the shooter.
 */
export class Shooter extends Enemy {
  private gs: GameScene;
  private phase: 'idle' | 'aim' | 'cooldown' = 'idle';
  private until = 0;
  private aimStart = 0;
  private aim = { x: 0, y: 0 };
  private laser?: Phaser.GameObjects.Graphics;
  private facing: number;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    readonly kind: ShooterKind,
    facing = -1,
  ) {
    super(scene, x, y, kind === 'archer' ? ART.archer : ART.sentinel, 0);
    this.gs = scene;
    this.facing = facing;
    if (kind === 'archer') {
      this.body.setSize(18, 34);
      this.body.setOffset(7, 5);
    } else {
      this.body.setSize(20, 42);
      this.body.setOffset(6, 5);
      this.laser = scene.add.graphics().setDepth(DEPTH.effects - 2);
      this.once('destroy', () => this.laser?.destroy());
    }
    this.points = SHOOTER[kind].points;
    this.setFlipX(facing < 0);
    this.until = scene.time.now + 600;
    scene.groups.enemies.add(this);
  }

  private get muzzle(): { x: number; y: number } {
    return this.kind === 'archer'
      ? { x: this.x + this.facing * 14, y: this.body.bottom - 20 }
      : { x: this.x + this.facing * 10, y: this.body.top + 12 };
  }

  private canSee(): boolean {
    const player = this.gs.player;
    if (!player || player.dead || player.flying) return false;
    const dx = player.x - this.x;
    if (Math.sign(dx) !== this.facing) return false;
    if (Math.abs(dx) > SHOOTER[this.kind].range || Math.abs(dx) < 40) return false;
    return Math.abs(player.y - this.y) < (this.kind === 'archer' ? 90 : 220);
  }

  protected tick(time: number): void {
    const cfg = SHOOTER[this.kind];
    this.setVelocityX(0);

    if (this.phase === 'cooldown') {
      if (time >= this.until) this.phase = 'idle';
      return;
    }

    if (this.phase === 'idle') {
      if (time < this.until || !this.canSee()) return;
      this.phase = 'aim';
      this.aimStart = time;
      this.until = time + cfg.warnMs;
      audio.sfx(this.kind === 'archer' ? 'warn' : 'laser', { volume: 0.7 });
      if (this.kind === 'archer') {
        this.setFrame(1);
        this.gs.fx.floatText(this.x, this.body.top - 12, '!', '#ffd166', 24, cfg.warnMs - 200);
      }
      return;
    }

    // --- aiming -----------------------------------------------------------
    const player = this.gs.player;
    const muzzle = this.muzzle;
    if (this.kind === 'sentinel') {
      const left = this.until - time;
      const locked = left <= SHOOTER.sentinel.lockMs;
      if (!locked && player) {
        this.aim.x = player.x;
        this.aim.y = player.y;
      }
      const angle = Math.atan2(this.aim.y - muzzle.y, this.aim.x - muzzle.x);
      const g = this.laser;
      if (g) {
        g.clear();
        const pulse = locked ? 1 : 0.6 + 0.25 * Math.sin((time - this.aimStart) / 45);
        g.lineStyle(locked ? 4 : 2, locked ? 0xff2020 : 0xff5a5a, pulse);
        g.lineBetween(
          muzzle.x,
          muzzle.y,
          muzzle.x + Math.cos(angle) * 700,
          muzzle.y + Math.sin(angle) * 700,
        );
        g.fillStyle(0xff3b3b, pulse);
        g.fillCircle(muzzle.x, muzzle.y, locked ? 6 : 4);
        // A dot where the shot will land, so the target is unmistakable.
        g.fillCircle(this.aim.x, this.aim.y, locked ? 6 : 3);
      }
    }

    if (time < this.until) return;

    // --- fire -------------------------------------------------------------
    audio.sfx('shoot', { pitch: this.kind === 'archer' ? 1 : 0.7 });
    if (this.kind === 'archer') {
      this.setFrame(0);
      new Projectile(this.gs, muzzle.x, muzzle.y, ART.arrow, this.facing * cfg.speed, 0, this);
    } else {
      this.laser?.clear();
      const angle = Math.atan2(this.aim.y - muzzle.y, this.aim.x - muzzle.x);
      new Projectile(
        this.gs,
        muzzle.x,
        muzzle.y,
        ART.bolt,
        Math.cos(angle) * cfg.speed,
        Math.sin(angle) * cfg.speed,
        this,
      );
      this.gs.fx.burst(muzzle.x, muzzle.y, 0xff6b6b, 4);
    }
    this.phase = 'cooldown';
    this.until = time + cfg.cooldownMs;
  }

  override kill(): void {
    this.laser?.clear();
    super.kill();
  }
}
