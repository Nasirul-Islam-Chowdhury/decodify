import Phaser from 'phaser';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { companion } from '@/ai/companion';
import { audio } from '@/systems/Audio';
import { Button } from '@/ui/Button';
import { input } from '@/systems/InputManager';

/** Pause overlay. Runs above the frozen game scene. Also holds the volume controls. */
export class PauseScene extends Phaser.Scene {
  private levelId = '1-1';
  private volumeText!: Phaser.GameObjects.Text;
  private aiText!: Phaser.GameObjects.Text;
  private handled = new WeakSet<KeyboardEvent>();

  constructor() {
    super(SCENES.PAUSE);
  }

  create(data: { levelId?: string }): void {
    this.levelId = data.levelId ?? '1-1';
    input.clearTransient();
    // Above the HUD, so a radio line or a dialogue panel never covers the menu.
    this.scene.bringToTop();

    this.add
      .rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, 0x05080d, 0.72)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(-1);

    this.add
      .text(GAME.WIDTH / 2, 92, 'PAUSED', {
        fontFamily: GAME.FONT,
        fontSize: '52px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#0b1220',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    new Button(this, GAME.WIDTH / 2, 176, 'Resume', {
      primary: true,
      onClick: () => this.resume(),
    });
    new Button(this, GAME.WIDTH / 2, 232, 'Restart level', { onClick: () => this.restart() });
    new Button(this, GAME.WIDTH / 2, 288, 'Quit to level select', { onClick: () => this.quit() });

    // --- sound ------------------------------------------------------------
    const small = { width: 44, height: 34 };
    const rowY = 352;
    new Button(this, GAME.WIDTH / 2 - 190, rowY, '−', {
      ...small,
      onClick: () => this.music(-0.1),
    });
    new Button(this, GAME.WIDTH / 2 - 140, rowY, '+', { ...small, onClick: () => this.music(0.1) });
    new Button(this, GAME.WIDTH / 2 + 140, rowY, '−', { ...small, onClick: () => this.sfx(-0.1) });
    new Button(this, GAME.WIDTH / 2 + 190, rowY, '+', { ...small, onClick: () => this.sfx(0.1) });
    new Button(this, GAME.WIDTH / 2, rowY, 'Mute', {
      width: 90,
      height: 34,
      onClick: () => this.toggleMute(),
    });

    this.volumeText = this.add
      .text(GAME.WIDTH / 2, 392, '', {
        fontFamily: GAME.MONO,
        fontSize: '14px',
        color: '#ffe9a8',
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);
    this.refreshVolume();

    this.add
      .text(
        GAME.WIDTH / 2,
        440,
        'ESC / P  resume     R  restart     Q  quit     [ ]  music     - =  sound     M  mute',
        {
          fontFamily: GAME.MONO,
          fontSize: '13px',
          color: '#c9d6e8',
        },
      )
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    this.add
      .text(
        GAME.WIDTH / 2,
        478,
        'move A/D ← →   jump SPACE (again in the air = flip)   slide ↓   shield K / X / Shift (tap = parry)   talk E',
        { fontFamily: GAME.MONO, fontSize: '11px', color: '#8fa3bb' },
      )
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    // --- AI story companion ------------------------------------------------
    this.aiText = this.add
      .text(GAME.WIDTH / 2, 510, '', {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#7ef2d0',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.toggleAi());
    this.refreshAi();

    this.input.keyboard?.on('keydown-ESC', () => this.resume());
    this.input.keyboard?.on('keydown-P', () => this.resume());
    this.input.keyboard?.on('keydown-R', () => this.restart());
    this.input.keyboard?.on('keydown-Q', () => this.quit());
    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      // Phaser can replay a key event when two keys land in the same frame.
      if (this.handled.has(event)) return;
      this.handled.add(event);
      if (event.code === 'KeyM') this.toggleMute();
      if (event.code === 'KeyI') this.toggleAi();
      if (event.code === 'BracketLeft') this.music(-0.1);
      if (event.code === 'BracketRight') this.music(0.1);
      if (event.code === 'Minus') this.sfx(-0.1);
      if (event.code === 'Equal') this.sfx(0.1);
    });
  }

  private music(step: number): void {
    audio.musicVolume = Math.round((audio.musicVolume + step) * 10) / 10;
    this.refreshVolume();
  }

  private sfx(step: number): void {
    audio.sfxVolume = Math.round((audio.sfxVolume + step) * 10) / 10;
    this.refreshVolume();
    audio.sfx('coin');
  }

  private toggleAi(): void {
    companion.setEnabled(!companion.enabled);
    this.refreshAi();
  }

  /** Says honestly what the companion is doing right now. */
  private refreshAi(): void {
    const what = {
      off: 'OFF  ·  scripted dialogue and hints, no network',
      standby: 'ON  ·  waiting for the first line',
      live: 'ON  ·  the model is answering',
      offline: 'ON  ·  no answer from the model, using scripted lines',
    }[companion.status];
    this.aiText
      .setText(`I   AI story companion:  ${what}`)
      .setColor(companion.status === 'offline' ? '#ffd166' : '#7ef2d0');
  }

  private toggleMute(): void {
    audio.muted = !audio.muted;
    this.refreshVolume();
  }

  private refreshVolume(): void {
    const bar = (v: number) => '█'.repeat(Math.round(v * 10)).padEnd(10, '░');
    this.volumeText.setText(
      audio.muted
        ? 'SOUND MUTED'
        : `MUSIC ${bar(audio.musicVolume)}        SOUND ${bar(audio.sfxVolume)}`,
    );
  }

  private resume(): void {
    this.scene.resume(SCENES.GAME);
    this.scene.stop();
  }

  private restart(): void {
    const manager = this.scene.manager;
    manager.stop(SCENES.PAUSE);
    manager.stop(SCENES.HUD);
    manager.stop(SCENES.GAME);
    manager.start(SCENES.GAME, { levelId: this.levelId });
  }

  private quit(): void {
    const manager = this.scene.manager;
    manager.stop(SCENES.PAUSE);
    manager.stop(SCENES.HUD);
    manager.stop(SCENES.GAME);
    manager.start(SCENES.LEVEL_SELECT);
  }
}
