import Phaser from 'phaser';
import { GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { lerp } from '@/systems/mood';

const LAYER = {
  tint: 10,
  weather: 20,
  vignette: 30,
  banner: 120,
  glitch: 150,
  flash: 160,
} as const;

/**
 * Full-screen feedback, drawn by the HUD scene so the game camera's zoom and
 * shake never distort it: mood tint, snow / embers, the chase vignette, flash,
 * glitch bars and zone banners. Everything is driven by events on the bus.
 */
export class ScreenFx {
  private tint: Phaser.GameObjects.Rectangle;
  private snow: Phaser.GameObjects.Particles.ParticleEmitter;
  private embers: Phaser.GameObjects.Particles.ParticleEmitter;
  private vignette: Phaser.GameObjects.Image;
  private flash: Phaser.GameObjects.Rectangle;
  private banner: Phaser.GameObjects.Text;
  private offs: Array<() => void> = [];

  private want = { alpha: 0, snow: 0, ember: 0, unease: 0 };
  private now = { alpha: 0, snow: 0, ember: 0, unease: 0 };
  private danger = { level: 0, kind: null as 'wolf' | 'shadow' | null };
  private dangerShown = 0;

  constructor(private scene: Phaser.Scene) {
    const { WIDTH: W, HEIGHT: H } = GAME;

    this.tint = scene.add.rectangle(0, 0, W, H, 0xffffff, 0).setOrigin(0).setDepth(LAYER.tint);

    this.snow = scene.add.particles(0, 0, ART.snowflake, {
      x: { min: -40, max: W + 60 },
      y: -8,
      speedY: { min: 55, max: 135 },
      speedX: { min: -45, max: 5 },
      lifespan: 6500,
      scale: { min: 0.6, max: 1.7 },
      alpha: { start: 0.95, end: 0.5 },
      frequency: 60,
      emitting: false,
    });
    this.snow.setDepth(LAYER.weather);

    this.embers = scene.add.particles(0, 0, ART.ember, {
      x: { min: 0, max: W },
      y: H + 8,
      speedY: { min: -150, max: -60 },
      speedX: { min: -35, max: 35 },
      lifespan: 3600,
      scale: { start: 1.5, end: 0.3 },
      alpha: { start: 1, end: 0 },
      tint: [0xffb347, 0xff7b3c, 0xffe08a],
      blendMode: 'ADD',
      frequency: 60,
      emitting: false,
    });
    this.embers.setDepth(LAYER.weather);

    this.vignette = scene.add
      .image(W / 2, H / 2, ART.vignette)
      .setDisplaySize(W, H)
      .setDepth(LAYER.vignette)
      .setAlpha(0);

    this.flash = scene.add.rectangle(0, 0, W, H, 0xffffff, 0).setOrigin(0).setDepth(LAYER.flash);

    this.banner = scene.add
      .text(W / 2, 148, '', {
        fontFamily: GAME.FONT,
        fontSize: '30px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0b1220',
        strokeThickness: 7,
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(LAYER.banner)
      .setAlpha(0);

    this.offs.push(
      bus.on('screen:mood', (m) => {
        this.tint.setFillStyle(m.tint, 1);
        this.want.alpha = m.alpha;
        this.want.snow = m.snow;
        this.want.ember = m.ember;
        this.want.unease = m.unease;
      }),
      bus.on('danger', (d) => {
        this.danger.level = d.level;
        this.danger.kind = d.kind ?? this.danger.kind;
        if (d.kind === null) this.danger.level = 0;
      }),
      bus.on('screen:flash', ({ color, ms }) => this.doFlash(color, ms)),
      bus.on('screen:glitch', ({ ms }) => this.doGlitch(ms)),
      bus.on('screen:banner', ({ text, color }) => this.doBanner(text, color)),
    );
  }

  update(time: number, delta: number): void {
    const k = Math.min(1, delta / 400);
    this.now.alpha = lerp(this.now.alpha, this.want.alpha, k);
    this.now.snow = lerp(this.now.snow, this.want.snow, k);
    this.now.ember = lerp(this.now.ember, this.want.ember, k);
    this.now.unease = lerp(this.now.unease, this.want.unease, k);
    this.tint.setAlpha(this.now.alpha);

    this.feed(this.snow, this.now.snow, 42);
    this.feed(this.embers, this.now.ember, 34);

    // Chase pressure wins; otherwise the edges just darken with unease.
    this.dangerShown = lerp(this.dangerShown, this.danger.level, Math.min(1, delta / 160));
    const d = this.dangerShown;
    if (d > 0.02 && this.danger.kind) {
      const wolf = this.danger.kind === 'wolf';
      const pulse = wolf ? 0.78 + 0.22 * Math.sin(time / (150 - 70 * d)) : 1;
      this.vignette.setTint(wolf ? 0xff2020 : 0x000000);
      this.vignette.setAlpha(Math.min(0.92, (wolf ? 0.1 + 0.4 * d : 0.25 + 0.45 * d) * pulse));
    } else {
      this.vignette.setTint(0x000000);
      this.vignette.setAlpha(Math.max(0, this.now.unease - 0.25) * 0.45);
    }
  }

  private feed(
    emitter: Phaser.GameObjects.Particles.ParticleEmitter,
    level: number,
    fastest: number,
  ): void {
    if (level < 0.04) {
      if (emitter.emitting) emitter.stop();
      return;
    }
    emitter.frequency = fastest / level;
    if (!emitter.emitting) emitter.start();
  }

  private doFlash(color: number, ms: number): void {
    this.scene.tweens.killTweensOf(this.flash);
    this.flash.setFillStyle(color, 1).setAlpha(0.75);
    this.scene.tweens.add({ targets: this.flash, alpha: 0, duration: ms, ease: 'Quad.easeOut' });
  }

  private doGlitch(ms: number): void {
    const { WIDTH: W, HEIGHT: H } = GAME;
    const bars: Phaser.GameObjects.Rectangle[] = [];
    const colors = [0x00ffe1, 0xff2bd6, 0xffffff, 0x1a1030];
    for (let i = 0; i < 7; i++) {
      const h = 4 + Math.random() * 26;
      const bar = this.scene.add
        .rectangle(
          (Math.random() - 0.5) * 80,
          Math.random() * H,
          W,
          h,
          colors[i % colors.length],
          0.18 + Math.random() * 0.4,
        )
        .setOrigin(0)
        .setDepth(LAYER.glitch);
      bars.push(bar);
    }
    const cam = this.scene.cameras.main;
    cam.setScroll((Math.random() - 0.5) * 14, 0);
    this.scene.time.delayedCall(ms * 0.5, () => {
      for (const bar of bars) bar.setY(Math.random() * H);
      cam.setScroll((Math.random() - 0.5) * 10, 0);
    });
    this.scene.time.delayedCall(ms, () => {
      for (const bar of bars) bar.destroy();
      cam.setScroll(0, 0);
    });
  }

  private doBanner(text: string, color: string): void {
    const banner = this.banner;
    this.scene.tweens.killTweensOf(banner);
    banner.setText(text).setColor(color).setAlpha(0).setScale(0.7);
    this.scene.tweens.add({
      targets: banner,
      alpha: 1,
      scale: 1,
      duration: 200,
      ease: 'Back.easeOut',
    });
    this.scene.tweens.add({ targets: banner, alpha: 0, delay: 2200, duration: 450 });
  }

  destroy(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }
}
