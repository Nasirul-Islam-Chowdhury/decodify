import Phaser from 'phaser';
import { companion } from '@/ai/companion';
import { hintTracker } from '@/ai/hints';
import { storyMemory } from '@/ai/storyMemory';
import { GAME, SCENES } from '@/config/game';
import { loadTuningOverrides } from '@/config/physics';
import { resolveTheme } from '@/config/theme';
import { registerAnimations } from '@/core/animations';
import { createBackground } from '@/core/background';
import { ART, createGameArt } from '@/core/gameArt';
import { createGameTextures } from '@/core/textures';
import { PLAYER_SPEC } from '@/content/player';
import { audio } from '@/systems/Audio';
import { ghosts } from '@/systems/GhostRecorder';
import { progress } from '@/systems/Progress';
import { save } from '@/systems/SaveManager';

/**
 * Boot: build the generated art and restore tuning, then move on.
 * Nothing is drawn here — this scene exists so the rest of the game can assume
 * textures already exist. Animations are registered at the end of preload, so
 * custom spritesheets have loaded by then.
 */
export class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENES.BOOT);
  }

  create(): void {
    loadTuningOverrides();
    createGameTextures(this);
    // Decodify's own generated art (snow, wolves, boxes, rides...). No files.
    createGameArt(this);
    this.scene.start(SCENES.PRELOAD);
  }
}

/**
 * Preload: the place to load external files.
 *
 * The starter has none, so this scene is instant. It is still here because
 * every workshop participant eventually adds a sprite, and this is where it
 * goes. See docs/CHARACTERS.md for the full draw → export → load walkthrough.
 */
export class PreloadScene extends Phaser.Scene {
  constructor() {
    super(SCENES.PRELOAD);
  }

  preload(): void {
    // Ready-made examples live in public/assets/demo-*.png. Uncomment to try
    // them before drawing your own (see docs/CHARACTERS.md).
    // this.load.spritesheet('demo-hero', 'assets/demo-hero.png', {
    //   frameWidth: 32,
    //   frameHeight: 32,
    // });
    // this.load.image('demo-npc', 'assets/demo-npc.png');
    // this.load.spritesheet('demo-enemy', 'assets/demo-enemy.png', {
    //   frameWidth: 32,
    //   frameHeight: 32,
    // });
    //
    // Your hero: an 8-frame strip, 32×32 per frame (256×32 total).
    // this.load.spritesheet('my-hero', 'assets/hero.png', {
    //   frameWidth: 32,
    //   frameHeight: 32,
    // });
    //
    // NPC or single sprite: a 32×32 PNG with a transparent background.
    // this.load.image('npc-smith', 'assets/npc-smith.png');
    //
    // Then point `PLAYER_SPEC.texture` (src/content/player.ts) or the level
    // object's `"texture"` at the new key.
  }

  create(): void {
    // Animations are registered *after* preload, so a custom hero sheet is
    // guaranteed to exist when the animation frames are resolved.
    registerAnimations(this, PLAYER_SPEC);
    this.scene.start(SCENES.TITLE);
  }
}

const FOOTER = 'Decodify · Frozen Signal   ·   R resets saved progress';

/**
 * The title screen.
 *
 * Once the player has seen the ending of the last level, `progress.endingSeen`
 * is set and this screen comes back *wrong*: the sky is the canyon's, the logo
 * jitters and splits, the subtitle has changed, and Static has something to
 * say. The menu itself still works exactly the same. Pressing R twice resets
 * progress and restores the normal title.
 */
export class TitleScene extends Phaser.Scene {
  private resetArmed = false;
  private footer!: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.TITLE);
  }

  create(): void {
    this.resetArmed = false;
    const corrupted = progress.endingSeen;
    const theme = resolveTheme(corrupted ? 'canyon' : 'pines');
    createBackground(this, theme, GAME.WIDTH, { stars: corrupted });

    const centerX = GAME.WIDTH / 2;

    // Scenery: bright pines normally; dead trees and watching eyes afterwards.
    for (const x of [34, 92, 868, 926]) {
      this.add
        .image(x, GAME.HEIGHT - 20, corrupted ? ART.deadTree : ART.pine)
        .setOrigin(0.5, 1)
        .setScale(1.2)
        .setAlpha(corrupted ? 0.9 : 1);
    }
    this.add
      .rectangle(0, GAME.HEIGHT - 22, GAME.WIDTH, 22, corrupted ? 0x1a1528 : 0xf2f8ff)
      .setOrigin(0);

    const logoStyle = {
      fontFamily: GAME.FONT,
      fontSize: '72px',
      fontStyle: 'bold',
      color: '#ffffff',
      stroke: '#1b2430',
      strokeThickness: 10,
    };

    // Colour-split copies sit behind the logo; they only show when corrupted.
    const red = this.add
      .text(centerX, 150, 'DECODIFY', { ...logoStyle, color: '#ff2bd6' })
      .setOrigin(0.5)
      .setAlpha(0);
    const cyan = this.add
      .text(centerX, 150, 'DECODIFY', { ...logoStyle, color: '#00ffe1' })
      .setOrigin(0.5)
      .setAlpha(0);
    const logo = this.add
      .text(centerX, 150, 'DECODIFY', logoStyle)
      .setOrigin(0.5)
      .setShadow(0, 6, '#00000055', 12);

    this.add
      .text(
        centerX,
        214,
        corrupted
          ? 'you have been here before'
          : 'Frozen Signal — a happy world that slowly forgets how to smile',
        {
          fontFamily: GAME.FONT,
          fontSize: '20px',
          fontStyle: corrupted ? 'italic' : 'normal',
          color: corrupted ? '#c7a6ff' : '#1b2430',
        },
      )
      .setOrigin(0.5);

    const hero = this.add.sprite(centerX, 300, PLAYER_SPEC.texture, 0).setScale(3);
    hero.play('player-run');
    this.tweens.add({
      targets: hero,
      y: 284,
      duration: 420,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });

    this.add
      .text(centerX, 388, 'Press ENTER or tap to play', {
        fontFamily: GAME.FONT,
        fontSize: '24px',
        color: '#ffd166',
      })
      .setOrigin(0.5)
      .setShadow(0, 3, '#000000aa', 6);

    const controlStyle = {
      fontFamily: GAME.MONO,
      fontSize: '12px',
      color: corrupted ? '#dbe7ff' : '#1b2430',
      backgroundColor: corrupted ? '#0b122088' : '#ffffffaa',
      padding: { x: 8, y: 3 },
    };
    this.add
      .text(
        centerX,
        432,
        'A / D or ← →  move     SPACE  jump  (again in the air = FLIP)     ↓  slide     ESC  pause',
        controlStyle,
      )
      .setOrigin(0.5);
    this.add
      .text(
        centerX,
        458,
        'K / X / Shift  shield: hold to block, tap to PARRY     aeroplane: ↑ ↓ steer, SPACE loop     ~  tuning',
        controlStyle,
      )
      .setOrigin(0.5);

    this.footer = this.add
      .text(centerX, GAME.HEIGHT - 11, FOOTER, {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: corrupted ? '#c9d6e8' : '#3a4a5c',
      })
      .setOrigin(0.5);

    if (corrupted) this.corrupt(logo, red, cyan, hero);

    // The AI story companion is optional and off unless an endpoint is set.
    const aiText = this.add
      .text(GAME.WIDTH - 12, 12, '', {
        fontFamily: GAME.MONO,
        fontSize: '11px',
        color: corrupted ? '#c9d6e8' : '#1b2430',
        backgroundColor: corrupted ? '#0b122088' : '#ffffffaa',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(1, 0);
    const showAi = (): void => {
      aiText.setText(
        companion.enabled
          ? 'I   AI story companion: ON  (falls back to scripted lines)'
          : 'I   AI story companion: OFF  (scripted lines, fully offline)',
      );
    };
    showAi();
    this.input.keyboard?.on('keydown-I', () => {
      companion.setEnabled(!companion.enabled);
      audio.sfx('select');
      showAi();
    });

    audio.setMusic(corrupted ? 'eerie' : 'happy', 800);

    this.input.keyboard?.on('keydown-ENTER', () => this.play());
    this.input.keyboard?.on('keydown-SPACE', () => this.play());
    this.input.once('pointerdown', () => this.play());
    this.input.keyboard?.on('keydown-R', () => this.resetProgress());
  }

  /** Everything that is "off" about the title after the ending. Cosmetic only. */
  private corrupt(
    logo: Phaser.GameObjects.Text,
    red: Phaser.GameObjects.Text,
    cyan: Phaser.GameObjects.Text,
    hero: Phaser.GameObjects.Sprite,
  ): void {
    const centerX = GAME.WIDTH / 2;
    hero.setTint(0xb9a6ff).setAlpha(0.85);

    // Faint copies of the hero, a step behind: the earlier runs.
    for (let i = 1; i <= 2; i++) {
      const echo = this.add
        .sprite(centerX - i * 46, 300, PLAYER_SPEC.texture, 0)
        .setScale(3)
        .setTint(0x8a6cff)
        .setAlpha(0.28 / i);
      echo.play({ key: 'player-run', startFrame: i });
      this.tweens.add({
        targets: echo,
        y: 284,
        duration: 420,
        delay: i * 110,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }

    // Eyes in the dark that open and close.
    for (const [x, y] of [
      [150, 388],
      [820, 372],
    ]) {
      const eyes = this.add.image(x, y, ART.eyes).setAlpha(0);
      this.tweens.add({
        targets: eyes,
        alpha: 1,
        duration: 600,
        hold: 1600,
        yoyo: true,
        repeat: -1,
        repeatDelay: 2600 + x * 3,
      });
    }

    const line = this.add
      .text(centerX, 246, '', {
        fontFamily: GAME.MONO,
        fontSize: '14px',
        color: '#c7a6ff',
      })
      .setOrigin(0.5);
    const lines = [
      // After the final memory, Static knows exactly what this screen is.
      ...(storyMemory.has('heard_truth') ? ['STATIC: "I remember now. Every time."'] : []),
      'STATIC: "Again?"',
      'STATIC: "I remember this place."',
      'STATIC: "You always press ENTER."',
      'STATIC: "Something is wrong with the title."',
    ];
    let index = 0;

    // The logo glitches: it jumps, splits into colours, then settles.
    this.time.addEvent({
      delay: 2300,
      loop: true,
      callback: () => {
        const dx = (Math.random() - 0.5) * 16;
        logo.setX(centerX + dx).setScale(1 + Math.random() * 0.03, 1);
        red.setPosition(centerX + dx - 7, 150 + 2).setAlpha(0.8);
        cyan.setPosition(centerX + dx + 7, 150 - 2).setAlpha(0.8);
        audio.sfx('glitch', { volume: 0.45 });
        line.setText(lines[index % lines.length]);
        index += 1;
        this.cameras.main.setScroll((Math.random() - 0.5) * 8, 0);
        this.time.delayedCall(150, () => {
          logo.setX(centerX).setScale(1);
          red.setAlpha(0);
          cyan.setAlpha(0);
          this.cameras.main.setScroll(0, 0);
        });
      },
    });
  }

  private play(): void {
    audio.unlock();
    audio.sfx('select');
    this.scene.start(SCENES.LEVEL_SELECT);
  }

  private resetProgress(): void {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.footer.setText('Press R again to erase saved progress').setColor('#ffb4b4');
      this.time.delayedCall(2500, () => {
        if (!this.resetArmed) return;
        this.resetArmed = false;
        this.footer.setText(FOOTER).setColor('#c9d6e8');
      });
      return;
    }

    // Unlocks, medals, the ending flag and every recorded ghost run.
    save.reset();
    progress.reset();
    ghosts.reset();
    storyMemory.reset();
    hintTracker.reset();
    companion.clear();
    this.scene.restart();
  }
}
