import Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { ART } from '@/core/gameArt';
import { audio } from '@/systems/Audio';
import { ensureAnim, tileFloor } from '@/entities/world/util';
import type { FailCause } from '@/ai/hints';
import type { Light } from '@/systems/DepthFx';
import type { GameScene } from '@/scenes/GameScene';

/**
 * Anything in `scene.groups.dangers` hurts on touch (one life, with knockback)
 * unless `harmful()` says otherwise. A flip's dodge window passes through.
 */
export interface Danger {
  harmful(): boolean;
  /** What this is, for the adaptive hints. */
  readonly cause?: FailCause;
}

/* ------------------------------------------------------------------ fire */

/** A campfire. Flip through the flames, or jump clean over. */
export class Fire extends Phaser.Physics.Arcade.Sprite implements Danger {
  declare body: Phaser.Physics.Arcade.Body;
  readonly cause: FailCause = 'fire';

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ART.fire, 0);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.dangers.add(this);
    this.setDepth(DEPTH.hazards);
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    this.body.setSize(18, 20);
    this.body.setOffset(7, 12);

    ensureAnim(scene, 'fire-burn', ART.fire, [0, 1, 2], 9);
    this.play({ key: 'fire-burn', startFrame: Math.floor(Math.random() * 3) });

    const glow = scene.add.circle(x, y + 4, 34, 0xff9a3c, 0.16).setDepth(DEPTH.hazards - 1);
    scene.tweens.add({
      targets: glow,
      alpha: 0.07,
      scale: 1.15,
      duration: 260 + Math.random() * 200,
      yoyo: true,
      repeat: -1,
    });
    this.once('destroy', () => glow.destroy());
    scene.fireSpots.push(x);
    scene.dfx.addLight({
      x,
      y: y - 4,
      radius: 190,
      color: 0xff9a3c,
      power: 0.95,
      flicker: 0.22,
      owner: this,
    });
  }

  harmful(): boolean {
    return true;
  }
}

/* ------------------------------------------------------------------- log */

/**
 * A log barricade. Solid: jump it on foot, or smash straight through it on
 * the bicycle.
 */
export class Log extends Phaser.Physics.Arcade.Image {
  declare body: Phaser.Physics.Arcade.StaticBody;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ART.log);
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    scene.groups.breakables.add(this);
    this.setDepth(DEPTH.hazards);
  }

  smash(scene: GameScene, dir: number): void {
    if (!this.active) return;
    audio.sfx('smash');
    scene.fx.shake(90, 0.005);
    const emitter = scene.add.particles(this.x, this.y, ART.chip, {
      speedX: { min: dir * 60, max: dir * 380 },
      speedY: { min: -360, max: -60 },
      rotate: { min: 0, max: 360 },
      lifespan: 700,
      gravityY: 900,
      scale: { start: 1.6, end: 0.6 },
      emitting: false,
    });
    emitter.setDepth(DEPTH.effects);
    emitter.explode(12);
    scene.time.delayedCall(900, () => emitter.destroy());
    scene.fx.floatText(this.x, this.y - 28, 'SMASH!', '#ffcf99', 16);
    this.destroy();
  }
}

/* ---------------------------------------------------------------- branch */

/** A low snowy bough at chest height. Slide under it or hop over it. */
export class Branch extends Phaser.Physics.Arcade.Image implements Danger {
  declare body: Phaser.Physics.Arcade.Body;
  readonly cause: FailCause = 'branch';

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y) - 25, ART.branch);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.dangers.add(this);
    this.setDepth(DEPTH.hazards);
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    this.body.setSize(56, 12);
    this.body.setOffset(4, 4);
  }

  harmful(): boolean {
    return true;
  }
}

/* --------------------------------------------------------------- icicle */

/**
 * Hangs from a ceiling. When the hero walks underneath it shakes (the
 * warning), then drops. Only the falling icicle hurts.
 */
export class Icicle extends Phaser.Physics.Arcade.Image implements Danger {
  declare body: Phaser.Physics.Arcade.Body;
  readonly cause: FailCause = 'icicle';

  private phase: 'hanging' | 'shaking' | 'falling' | 'gone' = 'hanging';
  private gs: GameScene;
  private homeX: number;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ART.icicle);
    this.gs = scene;
    this.homeX = x;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.dangers.add(this);
    this.setDepth(DEPTH.hazards);
    this.body.setAllowGravity(false);
    this.body.setSize(10, 26);
    this.body.setOffset(3, 4);
  }

  harmful(): boolean {
    return this.phase === 'falling';
  }

  preUpdate(): void {
    const scene = this.gs;
    const player = scene.player;
    if (!player || this.phase === 'gone') return;

    if (this.phase === 'hanging') {
      const dx = Math.abs(player.x - this.x);
      if (dx < 84 && player.y > this.y) {
        this.phase = 'shaking';
        audio.sfx('icicle');
        scene.tweens.add({
          targets: this,
          x: this.homeX + 2,
          duration: 45,
          yoyo: true,
          repeat: 6,
          onComplete: () => {
            if (!this.active) return;
            this.x = this.homeX;
            this.phase = 'falling';
            this.body.setAllowGravity(true);
          },
        });
      }
      return;
    }

    if (this.phase === 'falling') {
      const level = scene.level;
      if (level.isSolidAt(this.x, this.y + 14) || this.y > level.heightPx + 60) this.shatter();
    }
  }

  private shatter(): void {
    this.phase = 'gone';
    audio.sfx('icicle', { pitch: 1.5, volume: 0.6 });
    this.gs.fx.burst(this.x, this.y, 0xbfe9ff, 7);
    this.destroy();
  }
}

/* -------------------------------------------------------------- fire jet */

/**
 * A floor vent on a steady rhythm: rest -> glow (warning) -> burst.
 * The timing never changes, so it can always be read and avoided.
 */
export class FireJet extends Phaser.Physics.Arcade.Sprite implements Danger {
  declare body: Phaser.Physics.Arcade.Body;
  readonly cause: FailCause = 'jet';

  static readonly REST = 1500;
  static readonly WARN = 750;
  static readonly BURST = 850;

  private gs: GameScene;
  private vent: Phaser.GameObjects.Image;
  private glow: Phaser.GameObjects.Ellipse;
  private light: Light;
  private phaseMs: number;
  private stage: 'rest' | 'warn' | 'burst' = 'rest';

  constructor(scene: GameScene, x: number, y: number, phaseMs = 0) {
    const floor = tileFloor(y);
    super(scene, x, floor - 8 - 32, ART.flame, 0);
    this.gs = scene;
    this.phaseMs = phaseMs;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.dangers.add(this);
    this.setDepth(DEPTH.hazards).setVisible(false);
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    this.body.setSize(18, 58);
    this.body.setOffset(7, 6);
    this.body.enable = false;

    ensureAnim(scene, 'jet-flame', ART.flame, [0, 1, 2], 14);

    this.vent = scene.add.image(x, floor - 8, ART.jet).setDepth(DEPTH.hazards + 1);
    this.glow = scene.add.ellipse(x, floor - 12, 40, 18, 0xff8a3c, 0).setDepth(DEPTH.hazards + 2);
    this.once('destroy', () => {
      this.vent.destroy();
      this.glow.destroy();
    });
    scene.fireSpots.push(x);
    this.light = scene.dfx.addLight({
      x,
      y: floor - 30,
      radius: 170,
      color: 0xff7a2c,
      power: 0,
      flicker: 0.15,
      owner: this,
    });
  }

  harmful(): boolean {
    return this.stage === 'burst';
  }

  override preUpdate(time: number, delta: number): void {
    super.preUpdate(time, delta);
    const cycle = FireJet.REST + FireJet.WARN + FireJet.BURST;
    const t = (time + this.phaseMs) % cycle;
    const next: FireJet['stage'] =
      t < FireJet.REST ? 'rest' : t < FireJet.REST + FireJet.WARN ? 'warn' : 'burst';

    if (next === 'warn') {
      // The glow ramps up and pulses faster as the burst gets closer.
      const p = (t - FireJet.REST) / FireJet.WARN;
      this.glow.setAlpha(0.25 + 0.6 * p * (0.6 + 0.4 * Math.sin(time / 40)));
      this.light.power = 0.15 + 0.4 * p;
      this.vent.setTint(Phaser.Display.Color.GetColor(255, 255 - 110 * p, 255 - 190 * p));
    }

    if (next === this.stage) return;
    this.stage = next;
    const near = Math.abs((this.gs.player?.x ?? -9999) - this.x) < 460;

    if (next === 'rest') {
      this.setVisible(false);
      this.body.enable = false;
      this.glow.setAlpha(0);
      this.light.power = 0;
      this.vent.clearTint();
    } else if (next === 'warn') {
      if (near) audio.sfx('warn', { volume: 0.5 });
    } else {
      this.setVisible(true);
      this.play('jet-flame', true);
      this.body.enable = true;
      this.glow.setAlpha(0.8);
      this.light.power = 1;
      if (near) audio.sfx('fireBurst', { volume: 0.7 });
    }
  }
}
