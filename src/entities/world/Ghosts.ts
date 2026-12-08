import type Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { PLAYER_SPEC } from '@/content/player';
import { ghostAt, ghostDurationMs, type GhostRun } from '@/systems/GhostRecorder';
import type { GameScene } from '@/scenes/GameScene';

export interface GhostActorOptions {
  /** Start this far into the recording, ms. */
  fromMs?: number;
  /** Horizontal shift applied to every sample, px. */
  dx?: number;
  /** Vertical shift applied to every sample, px. */
  dy?: number;
  /** Keep the ghost inside this band (a memory window has a frame). */
  yClamp?: { min: number; max: number };
  /** A soft glow around the ghost, so it reads clearly against the dark. */
  aura?: boolean;
  /**
   * Squeeze the run's horizontal travel around its end point (1 = true
   * positions). The hall uses a small value so a long run stays on screen:
   * the ghost repeats every recorded jump, flip and turn almost on the spot.
   */
  xScale?: number;
  /** Replay forever (with a pause between loops) instead of once. */
  loop?: boolean;
  alpha?: number;
  tint?: number;
}

/**
 * A transparent copy of the hero that replays one *recorded* run.
 *
 * It is driven only by samples from GhostRecorder — real positions the player
 * actually had. There is no invented movement here: no recording, no ghost.
 */
export class GhostActor {
  private sprite: Phaser.GameObjects.Sprite;
  private aura?: Phaser.GameObjects.Sprite;
  private dy: number;
  private yClamp?: { min: number; max: number };
  private fromMs: number;
  private durationMs: number;
  private dx: number;
  private xScale: number;
  private endX: number;
  private loop: boolean;
  private alpha: number;
  private t = 0;
  done = false;

  constructor(
    scene: GameScene,
    private run: GhostRun,
    options: GhostActorOptions = {},
  ) {
    this.fromMs = options.fromMs ?? 0;
    this.dx = options.dx ?? 0;
    this.dy = options.dy ?? 0;
    this.yClamp = options.yClamp;
    this.xScale = options.xScale ?? 1;
    this.endX = ghostEndX(run);
    this.loop = options.loop ?? false;
    this.alpha = options.alpha ?? 0.3;
    this.durationMs = Math.max(0, ghostDurationMs(run) - this.fromMs);

    this.sprite = scene.add
      .sprite(0, 0, PLAYER_SPEC.texture, 0)
      .setDepth(DEPTH.player - 3)
      .setTint(options.tint ?? 0xb9a6ff)
      .setAlpha(0);
    this.sprite.play('player-run');
    if (options.aura) {
      this.aura = scene.add
        .sprite(0, 0, PLAYER_SPEC.texture, 0)
        .setDepth(DEPTH.player - 4)
        .setTint(options.tint ?? 0xb9a6ff)
        .setBlendMode('ADD')
        .setScale(1.45)
        .setAlpha(0);
      this.aura.play('player-run');
    }
    // A ghost glows faintly, and casts no shadow.
    scene.dfx.addLight({
      x: 0,
      y: -4,
      radius: 90,
      color: 0xb9a6ff,
      power: 0.5,
      owner: this.sprite,
      follow: true,
    });
    this.update(0);
  }

  update(deltaMs: number): void {
    if (this.done) return;
    this.t += deltaMs;
    const hold = 1400;
    const cycle = this.durationMs + hold;
    let t = this.t;
    if (this.loop) t %= cycle;
    else if (t > cycle) {
      this.destroy();
      return;
    }

    const sample = ghostAt(this.run, this.fromMs + Math.min(t, this.durationMs));
    if (!sample) {
      this.destroy();
      return;
    }
    const fadeIn = Math.min(1, t / 400);
    const fadeOut = t > this.durationMs ? 1 - (t - this.durationMs) / hold : 1;
    const flicker = 0.85 + 0.15 * Math.sin(this.t / 60);
    let y = sample.y + this.dy;
    if (this.yClamp) y = Math.min(this.yClamp.max, Math.max(this.yClamp.min, y));
    const x = this.endX + (sample.x - this.endX) * this.xScale + this.dx;
    const alpha = this.alpha * fadeIn * Math.max(0, fadeOut) * flicker;
    this.sprite.setPosition(x, y).setAngle(sample.angle).setFlipX(sample.flipX).setAlpha(alpha);
    this.aura
      ?.setPosition(x, y)
      .setAngle(sample.angle)
      .setFlipX(sample.flipX)
      .setAlpha(alpha * 0.4);
  }

  destroy(): void {
    if (this.done) return;
    this.done = true;
    this.sprite.destroy();
    this.aura?.destroy();
  }
}

/** X of the last sample of a recording. */
export function ghostEndX(run: GhostRun): number {
  const count = Math.floor(run.pts.length / 4);
  return count > 0 ? run.pts[(count - 1) * 4] : 0;
}

export function ghostStartX(run: GhostRun): number {
  return run.pts.length >= 4 ? run.pts[0] : 0;
}
