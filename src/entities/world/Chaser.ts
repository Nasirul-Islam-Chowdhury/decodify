import Phaser from 'phaser';
import { DEPTH } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { audio } from '@/systems/Audio';
import {
  resolveStrike as strikeOutcome,
  SHADOW_CHASE,
  WOLF_CHASE,
  chaserSpeed,
  dangerLevel,
  type ChaseProfile,
} from '@/systems/rules';
import { ensureAnim } from '@/entities/world/util';
import type { GameScene } from '@/scenes/GameScene';

export type ChaseKind = 'wolf' | 'shadow';

const STRIKE = {
  /** The wind-up before a bite: the player's chance to flip or sprint clear. */
  windupMs: 380,
  /** No second strike for this long after one resolves. */
  cooldownMs: 1500,
  /** Shadow: glowing eyes are shown this long before the body appears. */
  eyesMs: 2200,
} as const;

/**
 * The thing behind you.
 *
 * A chaser is not a physics body: it runs along the ground surface at a speed
 * chosen by `chaserSpeed()` (src/systems/rules.ts). It is always behind the
 * player, speeds up if they pull away, and creeps closer if they slow down or
 * stumble.
 *
 * Fairness rules:
 *  - it starts well behind, after a howl / glowing eyes
 *  - before it bites it winds up for 0.38 s with a growl and a flash
 *  - a flip's dodge window, or simply out-running it, turns the bite into a
 *    "CLOSE CALL!"
 *  - a bite costs one life (never an instant game over), then it drops back
 */
export class Chaser {
  readonly kind: ChaseKind;
  private scene: GameScene;
  private profile: ChaseProfile;
  private sprites: Phaser.GameObjects.Sprite[] = [];
  private eyes?: Phaser.GameObjects.Image;
  private x: number;
  private y: number;
  private state: 'reveal' | 'run' | 'windup' | 'leaving' = 'reveal';
  private windupAt = 0;
  private until: number;
  private readyAt = 0;
  private beatAt = 0;
  private emitAt = 0;
  private level = 0;
  private done = false;

  constructor(
    scene: GameScene,
    kind: ChaseKind,
    private endX: number,
  ) {
    this.scene = scene;
    this.kind = kind;
    this.profile = kind === 'wolf' ? WOLF_CHASE : SHADOW_CHASE;

    const player = scene.player;
    const now = scene.time.now;
    this.x = player.x - (kind === 'wolf' ? 430 : 470);
    this.y = scene.level.surfaceY(this.x) ?? player.body.bottom;

    if (kind === 'wolf') {
      ensureAnim(scene, 'wolf-run', ART.wolf, [0, 1], 8);
      // A pack of three; the leader is the one that bites.
      const offsets = [0, -46, -84];
      offsets.forEach((offset, i) => {
        const wolf = scene.add
          .sprite(this.x + offset, this.y, ART.wolf, 0)
          .setOrigin(0.5, 1)
          .setDepth(DEPTH.enemies + 1 - i)
          .setScale(i === 0 ? 1.25 : 1.05)
          .setTint(i === 0 ? 0xffffff : 0xc9d2e0);
        wolf.play({ key: 'wolf-run', frameRate: 12, startFrame: i % 2 });
        this.sprites.push(wolf);
        scene.dfx.addCaster(wolf);
      });
      audio.sfx('howl');
      audio.setMusic('tense', 500);
      scene.fx.banner('THE PACK IS COMING — RUN!', '#ff8f8f');
      this.until = now + 900;
    } else {
      ensureAnim(scene, 'beast-run', ART.beast, [0, 1], 7);
      const beast = scene.add
        .sprite(this.x, this.y, ART.beast, 0)
        .setOrigin(0.5, 1)
        .setDepth(DEPTH.enemies + 1)
        .setAlpha(0);
      beast.play('beast-run');
      this.sprites.push(beast);
      // Eyes first. The body only fades in afterwards.
      this.eyes = scene.add
        .image(this.x + 22, this.y - 36, ART.eyes)
        .setDepth(DEPTH.enemies + 2)
        .setAlpha(0);
      scene.tweens.add({ targets: this.eyes, alpha: 1, duration: 500 });
      // Its eyes are the only light it brings.
      scene.dfx.addLight({
        x: 0,
        y: 0,
        radius: 60,
        color: 0xff3030,
        power: 0.7,
        owner: this.eyes,
        follow: true,
      });
      scene.dfx.addCaster(beast);
      // The music stops. Only wind and footsteps remain.
      audio.setMusic(null, 600);
      audio.startLoop('wind', 0.7);
      audio.startLoop('footsteps', 0.15);
      scene.fx.banner('SOMETHING IS BEHIND YOU', '#c7b6ff');
      this.until = now + STRIKE.eyesMs;
    }
    this.place();
  }

  /** Distance from the leader's jaws to the player. */
  private get gap(): number {
    return this.scene.player.x - this.x;
  }

  update(time: number, delta: number): void {
    if (this.done) return;
    const scene = this.scene;
    const player = scene.player;
    const dt = Math.min(delta, 40) / 1000;

    if (this.state === 'leaving') return;

    if (player.x >= this.endX) {
      this.leave(true);
      return;
    }

    if (this.state === 'reveal') {
      // Keep pace at a distance until the reveal is over.
      const want = player.x - (this.kind === 'wolf' ? 400 : 430);
      this.x = Math.max(this.x, want - 80);
      this.x += Math.min(150, Math.max(0, want - this.x)) * dt * 2;
      if (time >= this.until) {
        this.state = 'run';
        this.readyAt = time + 700;
        if (this.kind === 'shadow') {
          scene.tweens.add({ targets: this.sprites[0], alpha: 0.92, duration: 700 });
        }
      }
    } else {
      const speed = chaserSpeed(this.gap, this.profile);
      this.x += speed * dt;
      // It can never get in front of the player.
      this.x = Math.min(this.x, player.x - 6);
    }

    // Follow the ground; glide straight across pits.
    const ground = scene.level.surfaceY(this.x);
    if (ground !== null) this.y += (ground - this.y) * Math.min(1, dt * 12);

    if (this.state === 'run' && time >= this.readyAt && this.gap < this.profile.strikeGap) {
      this.state = 'windup';
      this.until = time + STRIKE.windupMs;
      this.windupAt = time;
      audio.sfx('growl');
      scene.fx.floatText(this.x + 20, this.y - 60, '!!', '#ff5a5a', 26, 220);
      this.sprites[0].setTint(0xff7070);
    } else if (this.state === 'windup' && time >= this.until) {
      this.sprites[0].setTint(this.kind === 'wolf' ? 0xffffff : 0xffffff);
      this.resolveStrike(time);
    }

    this.level = this.state === 'reveal' ? 0.15 : dangerLevel(this.gap, this.profile);
    this.feedback(time);
    this.place();
  }

  private resolveStrike(time: number): void {
    const scene = this.scene;
    const player = scene.player;
    const outcome = strikeOutcome({
      inReach: this.gap < this.profile.strikeGap * 1.7,
      dodged: player.isDodging(time) || player.sliding || player.dodgedSince(this.windupAt),
      invulnerable: player.isInvulnerable(time),
      shieldHits: scene.power.shieldHits,
      shieldHeld: player.shieldUp,
      msSincePress: time - player.shieldPressAt,
      facingChaser: player.direction < 0,
    });

    this.state = 'run';
    this.readyAt = time + STRIKE.cooldownMs;

    if (outcome === 'miss') {
      scene.closeCall();
      // Missing costs it some ground.
      this.x = Math.min(this.x, player.x - this.profile.holdGap * 0.75);
      return;
    }

    if (outcome === 'parry' || outcome === 'block') {
      scene.guardStrike(outcome);
      // A parry throws it right back; a block only holds it off.
      if (outcome === 'parry') this.backOff();
      else this.x = Math.min(this.x, player.x - this.profile.holdGap * 0.75);
      return;
    }

    audio.sfx('growl', { pitch: 1.3 });
    scene.hurtPlayer(this.x, this.kind === 'wolf' ? 'pack' : 'shadow');
    this.backOff();
  }

  /** Drop back so the player gets room to recover. */
  backOff(): void {
    this.x = Math.min(this.x, this.scene.player.x - this.profile.resetGap);
    this.readyAt = Math.max(this.readyAt, this.scene.time.now + STRIKE.cooldownMs);
    if (this.state === 'windup') {
      this.state = 'run';
      this.sprites[0].clearTint();
    }
  }

  /** Re-start looping sounds after a pause. */
  resumeAudio(): void {
    if (this.kind === 'shadow' && !this.done && this.state !== 'leaving') {
      audio.startLoop('wind', 0.7);
      audio.startLoop('footsteps', 0.15);
    }
  }

  private feedback(time: number): void {
    if (time >= this.emitAt) {
      this.emitAt = time + 90;
      bus.emit('danger', { level: this.level, kind: this.kind });
      if (this.kind === 'shadow') audio.setLoopVolume('footsteps', 0.15 + this.level * 0.85);
    }
    // Heartbeat: faster as it closes in.
    if (this.kind === 'wolf' && this.level > 0.12 && time >= this.beatAt) {
      this.beatAt = time + 880 - 560 * this.level;
      audio.sfx('heartbeat', { volume: 0.35 + 0.65 * this.level });
    }
  }

  private place(): void {
    const bob = Math.sin(this.scene.time.now / 70) * 2;
    this.sprites.forEach((sprite, i) => {
      const offset = this.kind === 'wolf' ? [0, -46, -84][i] : 0;
      sprite.setPosition(this.x + offset, this.y + (i % 2 === 0 ? bob : -bob));
    });
    this.eyes?.setPosition(this.x + 22, this.y - 36 + bob);
  }

  /** The chase is over: the player reached safety (or the level ended). */
  leave(escaped: boolean): void {
    if (this.done || this.state === 'leaving') return;
    this.state = 'leaving';
    const scene = this.scene;
    bus.emit('danger', { level: 0, kind: null });
    audio.stopLoop('footsteps', 500);
    audio.stopLoop('wind', 1200);
    if (escaped) {
      scene.fx.banner(
        this.kind === 'wolf' ? 'YOU OUTRAN THE PACK!' : 'IT LET YOU GO...',
        '#b7f0c8',
      );
      if (this.kind === 'wolf') audio.sfx('howl', { pitch: 0.8, volume: 0.5 });
    }
    scene.tweens.add({
      targets: [...this.sprites, ...(this.eyes ? [this.eyes] : [])],
      alpha: 0,
      duration: 700,
      onComplete: () => this.destroy(),
    });
    scene.onChaseEnded(this, escaped);
  }

  destroy(): void {
    if (this.done) return;
    this.done = true;
    for (const sprite of this.sprites) sprite.destroy();
    this.eyes?.destroy();
    this.sprites = [];
  }
}
