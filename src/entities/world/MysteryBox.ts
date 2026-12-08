import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { ART } from '@/core/gameArt';
import { audio } from '@/systems/Audio';
import { POWER, REWARDS, REWARD_LABEL, pickReward, type RewardKind } from '@/systems/PowerUps';
import type { GameScene } from '@/scenes/GameScene';

export const REWARD_ICON: Record<RewardKind, string> = {
  lifebuoy: ART.iconLifebuoy,
  cycle: ART.iconCycle,
  skate: ART.iconSkate,
  plane: ART.iconPlane,
  shield: ART.iconShield,
};

export interface MysteryBoxOptions {
  /** A fixed reward, or `random` to draw from `pool`. */
  reward: RewardKind | 'random';
  pool: RewardKind[];
  /** Aeroplane landing point in pixels (only used when the reward is a plane). */
  flyToPx?: number;
}

/**
 * A mystery box. Touch it and its icons spin like a slot machine, slow down,
 * and reveal the reward.
 *
 * Boxes a level *depends* on use a fixed reward so a random roll can never
 * leave the player stuck; `random` boxes are for optional bonuses.
 */
export class MysteryBox extends Phaser.Physics.Arcade.Image {
  declare body: Phaser.Physics.Arcade.StaticBody;

  private phase: 'ready' | 'spinning' | 'used' = 'ready';
  private icon: Phaser.GameObjects.Image;
  private gs: GameScene;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    private options: MysteryBoxOptions,
  ) {
    super(scene, x, y, ART.box);
    this.gs = scene;
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    this.setDepth(DEPTH.items);
    scene.groups.boxes.add(this);
    scene.dfx.addLight({ x, y, radius: 95, color: 0xffd76a, power: 0.65, owner: this });

    this.icon = scene.add
      .image(x, y - 34, ART.iconLifebuoy)
      .setDepth(DEPTH.effects)
      .setVisible(false);

    scene.tweens.add({
      targets: this,
      y: y - 3,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.once('destroy', () => this.icon.destroy());
  }

  /** Called by the scene when the hero touches the box. */
  open(): void {
    if (this.phase !== 'ready') return;
    this.phase = 'spinning';
    const scene = this.gs;

    const power = scene.power;
    const result: RewardKind =
      this.options.reward === 'random'
        ? pickReward(this.options.pool.length > 0 ? this.options.pool : REWARDS, Math.random, {
            lifebuoy: power.lifebuoy,
            shieldFull: power.shieldHits >= POWER.shieldHits,
          })
        : this.options.reward;

    audio.sfx('boxHit');
    scene.tweens.killTweensOf(this);
    scene.tweens.add({ targets: this, scale: 1.25, duration: 90, yoyo: true });
    scene.fx.burst(this.x, this.y, 0xffd166, 6);

    // Slot machine: ticks get slower, then land on the result.
    this.icon.setVisible(true).setScale(1.3).setAlpha(1);
    const order = REWARDS;
    // Short enough that the reward always lands before the next obstacle
    // (levels keep ~9 tiles between a box and whatever it is needed for).
    const ticks = result === 'plane' ? 6 : 8;
    let delay = 0;
    for (let i = 0; i < ticks; i++) {
      delay += 45 + i * 9;
      scene.time.delayedCall(delay, () => {
        if (!this.active) return;
        this.icon.setTexture(REWARD_ICON[order[i % order.length]]);
        audio.sfx('boxTick', { pitch: 1 + i * 0.03 });
      });
    }
    scene.time.delayedCall(delay + 90, () => this.reveal(result));
  }

  private reveal(result: RewardKind): void {
    if (!this.active) return;
    const scene = this.gs;
    this.phase = 'used';
    this.setTexture(ART.boxUsed);
    this.icon.setTexture(REWARD_ICON[result]);

    audio.sfx('reveal');
    scene.fx.sparkle(this.icon.x, this.icon.y, 0xfff3b0, 12);
    scene.fx.floatText(
      this.icon.x,
      this.icon.y - 26,
      `${REWARD_LABEL[result]}!`,
      '#ffe9a8',
      20,
      800,
    );
    scene.tweens.add({
      targets: this.icon,
      scale: 2.6,
      duration: 220,
      ease: 'Back.easeOut',
      yoyo: true,
      hold: 380,
      onComplete: () => {
        scene.tweens.add({ targets: this.icon, alpha: 0, y: this.icon.y - 16, duration: 260 });
      },
    });

    scene.grantReward(result, { flyToPx: this.options.flyToPx });
  }
}

export function boxOptions(
  spec: Record<string, unknown>,
  tileSize = GAME.TILE_SIZE,
): MysteryBoxOptions {
  const reward = typeof spec.reward === 'string' ? spec.reward : 'random';
  const known = (value: unknown): value is RewardKind =>
    typeof value === 'string' && (REWARDS as string[]).includes(value);
  return {
    reward: known(reward) ? reward : 'random',
    pool: Array.isArray(spec.pool) ? spec.pool.filter(known) : [],
    flyToPx: typeof spec.flyTo === 'number' ? spec.flyTo * tileSize : undefined,
  };
}
