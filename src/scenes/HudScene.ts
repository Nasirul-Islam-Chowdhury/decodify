import Phaser from 'phaser';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { TEX } from '@/core/textures';
import { getLevel } from '@/levels/worlds';
import { gameState } from '@/systems/GameState';
import { POWER } from '@/systems/PowerUps';
import { formatTime, ordinal } from '@/systems/rules';
import { runStats } from '@/systems/RunStats';
import { CORE_COLORS } from '@/entities/world/Archive';
import { DialoguePanel } from '@/ui/DialoguePanel';
import { ScreenFx } from '@/ui/ScreenFx';
import { TouchControls } from '@/ui/TouchControls';
import type { GameEvents } from '@/types';

const RIDE_ICON = { cycle: ART.iconCycle, skate: ART.iconSkate, plane: ART.iconPlane } as const;
const RIVAL_TINTS = [0xffd166, 0xff8f6b, 0x8fd8ff, 0xc7a6ff];

/**
 * Heads-up display, running as a parallel scene above the game.
 *
 * It listens to the event bus rather than reaching into GameScene. That keeps
 * the HUD replaceable: delete this file and the game still runs.
 *
 * On top of the starter's coins / score / lives it shows the run timer, the
 * power-up slot (with a countdown bar), the race position, Static's radio
 * lines, and the full-screen mood effects (src/ui/ScreenFx.ts).
 */
export class HudScene extends Phaser.Scene {
  private coinsText!: Phaser.GameObjects.Text;
  private scoreText!: Phaser.GameObjects.Text;
  private livesText!: Phaser.GameObjects.Text;
  private timerText?: Phaser.GameObjects.Text;
  private toast!: Phaser.GameObjects.Text;
  private touch?: TouchControls;
  private screen?: ScreenFx;
  private unsubscribers: Array<() => void> = [];
  private levelId = '';
  private toastSeq = 0;

  // power-ups
  private rideIcon!: Phaser.GameObjects.Image;
  private rideBarBack!: Phaser.GameObjects.Rectangle;
  private rideBar!: Phaser.GameObjects.Rectangle;
  private buoyIcon!: Phaser.GameObjects.Image;
  private shieldIcon!: Phaser.GameObjects.Image;
  private shieldPips: Phaser.GameObjects.Rectangle[] = [];
  private boostText!: Phaser.GameObjects.Text;
  private rideFraction = 0;

  // race
  private raceText!: Phaser.GameObjects.Text;
  private raceTrack!: Phaser.GameObjects.Rectangle;
  private raceDots: Phaser.GameObjects.Arc[] = [];
  private raceHideAt = 0;
  private racePanel!: Phaser.GameObjects.Rectangle;
  private raceFlag!: Phaser.GameObjects.Image;
  private racePlace = 0;

  // radio
  private radioBox!: Phaser.GameObjects.Container;
  private radioFace!: Phaser.GameObjects.Image;
  private radioName!: Phaser.GameObjects.Text;
  private radioText!: Phaser.GameObjects.Text;
  private radioTimer?: Phaser.Time.TimerEvent;
  private radioSeq = 0;
  private radioAi!: Phaser.GameObjects.Text;

  // the Observer, memory cores, cinematics
  private dialogue?: DialoguePanel;
  private corePips: Phaser.GameObjects.Image[] = [];
  private coreLabel?: Phaser.GameObjects.Text;
  private bars: Phaser.GameObjects.Rectangle[] = [];
  private skipText?: Phaser.GameObjects.Text;
  private card?: Phaser.GameObjects.Container;

  constructor() {
    super(SCENES.HUD);
  }

  create(data: { levelId?: string }): void {
    this.levelId = data.levelId ?? gameState.currentLevelId;
    const level = getLevel(this.levelId);
    this.shieldPips = [];
    this.raceDots = [];
    this.raceHideAt = 0;
    this.racePlace = 0;
    this.rideFraction = 0;
    this.corePips = [];
    this.coreLabel = undefined;
    this.bars = [];
    this.skipText = undefined;
    this.card = undefined;

    this.screen = new ScreenFx(this);

    this.add
      .rectangle(0, 0, GAME.WIDTH, 54, 0x0b1220, 0.5)
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud - 1);

    this.add.image(30, 27, TEX.coin).setScrollFactor(0).setDepth(DEPTH.hud);

    this.coinsText = this.add
      .text(48, 27, '', { fontFamily: GAME.FONT, fontSize: '18px', color: '#ffe9a8' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    this.scoreText = this.add
      .text(136, 27, '', { fontFamily: GAME.MONO, fontSize: '14px', color: '#dbe7ff' })
      .setOrigin(0, 0.5)
      .setDepth(DEPTH.hud);

    const timed = Boolean(level?.medal);
    this.add
      .text(GAME.WIDTH / 2, timed ? 7 : 16, level?.name ?? '', {
        fontFamily: GAME.FONT,
        fontSize: '17px',
        color: '#ffffff',
      })
      .setOrigin(0.5, 0)
      .setDepth(DEPTH.hud)
      .setShadow(0, 2, '#00000088', 3);

    this.timerText = timed
      ? this.add
          .text(GAME.WIDTH / 2, 30, '0:00.0', {
            fontFamily: GAME.MONO,
            fontSize: '15px',
            color: '#bfe9ff',
          })
          .setOrigin(0.5, 0)
          .setDepth(DEPTH.hud)
      : undefined;

    this.livesText = this.add
      .text(GAME.WIDTH - 62, 27, '', { fontFamily: GAME.FONT, fontSize: '20px', color: '#ff8ba5' })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH.hud);

    this.add
      .text(GAME.WIDTH - 24, 27, '❚❚', {
        fontFamily: GAME.MONO,
        fontSize: '16px',
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.pauseGame());

    this.toast = this.add
      .text(GAME.WIDTH / 2, GAME.HEIGHT - 104, '', {
        fontFamily: GAME.FONT,
        fontSize: '16px',
        color: '#ffffff',
        backgroundColor: '#0b1220cc',
        padding: { x: 14, y: 8 },
        align: 'center',
        wordWrap: { width: 620 },
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud)
      .setAlpha(0);

    this.buildPowerRow();
    this.buildRace();
    this.buildRadio();
    this.dialogue = new DialoguePanel(this);
    this.buildCinema();
    this.refreshStats();

    this.unsubscribers.push(
      bus.on('coins:changed', () => this.refreshStats()),
      bus.on('score:changed', () => this.refreshStats()),
      bus.on('lives:changed', () => this.refreshStats()),
      bus.on('toast', ({ text }) => this.showToast(text)),
      bus.on('power:changed', (p) => this.showPower(p)),
      bus.on('race:update', (r) => this.showRace(r)),
      bus.on('radio', (r) => this.showRadio(r.text, r.unease, r.ai === true)),
      bus.on('dialogue', (d) => this.dialogue?.show(d)),
      bus.on('dialogue:close', () => this.dialogue?.hide()),
      bus.on('cores:changed', (c) => this.showCores(c.count, c.total)),
      bus.on('cinema', (c) => this.showCinema(c.on, c.card)),
    );

    if (level?.hint) {
      this.time.delayedCall(400, () => this.showToast(level.hint ?? ''));
    }

    if (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches) {
      this.touch = new TouchControls(this);
    }

    this.events.once('shutdown', () => {
      this.unsubscribers.forEach((off) => off());
      this.unsubscribers = [];
      this.screen?.destroy();
      this.screen = undefined;
      this.touch?.destroy();
      this.touch = undefined;
      this.dialogue?.destroy();
      this.dialogue = undefined;
    });
  }

  override update(time: number, delta: number): void {
    this.screen?.update(time, delta);
    this.timerText?.setText(formatTime(runStats.timeMs));

    // A ride about to run out blinks, so its end is never a surprise.
    if (this.rideBar.visible) {
      const low = this.rideFraction < 0.25;
      this.rideBar.setAlpha(low ? 0.5 + 0.5 * Math.sin(time / 60) : 1);
    }
    if (this.raceHideAt > 0 && time >= this.raceHideAt) {
      this.raceHideAt = 0;
      this.setRaceVisible(false);
    }
  }

  /* ------------------------------------------------------------- power */

  private buildPowerRow(): void {
    const y = 76;
    const depth = DEPTH.hud;
    this.rideIcon = this.add.image(26, y, ART.iconCycle).setDepth(depth).setScale(1.3);
    this.rideBarBack = this.add
      .rectangle(44, y, 72, 8, 0x0b1220, 0.75)
      .setOrigin(0, 0.5)
      .setDepth(depth);
    this.rideBar = this.add.rectangle(45, y, 70, 6, 0x7ef2d0, 1).setOrigin(0, 0.5).setDepth(depth);
    this.buoyIcon = this.add.image(0, y, ART.iconLifebuoy).setDepth(depth).setScale(1.3);
    this.shieldIcon = this.add.image(0, y, ART.iconShield).setDepth(depth).setScale(1.3);
    for (let i = 0; i < POWER.shieldHits; i++) {
      this.shieldPips.push(this.add.rectangle(0, y, 7, 12, 0xbfe9ff, 1).setDepth(depth));
    }
    this.boostText = this.add
      .text(0, y, 'BOOST', {
        fontFamily: GAME.MONO,
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffd166',
        stroke: '#0b1220',
        strokeThickness: 3,
      })
      .setOrigin(0, 0.5)
      .setDepth(depth);
    this.showPower({
      ride: null,
      rideFraction: 0,
      lifebuoy: false,
      shieldHits: 0,
      boosting: false,
    });
  }

  private showPower(p: GameEvents['power:changed']): void {
    let x = 26;
    this.rideFraction = p.rideFraction;

    const ride = p.ride;
    this.rideIcon.setVisible(ride !== null);
    this.rideBarBack.setVisible(ride !== null);
    this.rideBar.setVisible(ride !== null);
    if (ride) {
      this.rideIcon.setTexture(RIDE_ICON[ride]).setX(x);
      this.rideBarBack.setX(x + 18);
      this.rideBar.setX(x + 19).setScale(Math.max(0.02, p.rideFraction), 1);
      this.rideBar.setFillStyle(p.rideFraction < 0.25 ? 0xff8f6b : 0x7ef2d0, 1);
      x += 108;
    }

    this.buoyIcon.setVisible(p.lifebuoy).setX(x);
    if (p.lifebuoy) x += 34;

    const shield = p.shieldHits > 0;
    this.shieldIcon.setVisible(shield).setX(x);
    this.shieldPips.forEach((pip, i) => {
      pip.setVisible(shield && i < p.shieldHits).setX(x + 20 + i * 10);
    });
    if (shield) x += 62;

    this.boostText.setVisible(p.boosting).setX(x - 8);
  }

  /* -------------------------------------------------------------- race */

  private buildRace(): void {
    const y = 78;
    this.racePanel = this.add
      .rectangle(GAME.WIDTH / 2, y + 1, 340, 40, 0x0b1220, 0.6)
      .setStrokeStyle(1, 0xffe9a8, 0.3)
      .setDepth(DEPTH.hud - 1);
    this.raceFlag = this.add
      .image(GAME.WIDTH / 2 + 146, y + 10, ART.finish)
      .setOrigin(0.5, 1)
      .setScale(0.32)
      .setDepth(DEPTH.hud);
    this.raceText = this.add
      .text(GAME.WIDTH / 2, y - 8, '', {
        fontFamily: GAME.MONO,
        fontSize: '14px',
        fontStyle: 'bold',
        color: '#ffe9a8',
        stroke: '#0b1220',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.hud);
    this.raceTrack = this.add
      .rectangle(GAME.WIDTH / 2, y + 10, 280, 4, 0xffffff, 0.45)
      .setDepth(DEPTH.hud);
    for (let i = 0; i < RIVAL_TINTS.length; i++) {
      this.raceDots.push(
        this.add
          .circle(0, y + 10, i === 0 ? 6 : 4, RIVAL_TINTS[i], 1)
          .setStrokeStyle(1, 0x0b1220, 1)
          .setDepth(DEPTH.hud + (i === 0 ? 1 : 0)),
      );
    }
    this.setRaceVisible(false);
  }

  private setRaceVisible(visible: boolean): void {
    this.raceText.setVisible(visible);
    this.racePanel.setVisible(visible);
    this.raceFlag.setVisible(visible);
    this.raceTrack.setVisible(visible);
    for (const dot of this.raceDots) dot.setVisible(visible);
  }

  private showRace(r: GameEvents['race:update']): void {
    if (r.total === 0) {
      this.setRaceVisible(false);
      return;
    }
    this.setRaceVisible(true);
    // A place gained or lost is felt, not just read.
    const before = this.racePlace;
    this.racePlace = r.place;
    const moved = r.active && before > 0 && r.place !== before;
    const gained = r.place < before;
    // These are AI rivals; the HUD says so.
    this.raceText.setText(
      r.active
        ? `RACE vs AI   ${moved ? (gained ? '▲ ' : '▼ ') : ''}${ordinal(r.place)} / ${r.total}`
        : `RACE FINISHED   ${ordinal(r.place)} / ${r.total}`,
    );
    this.raceText.setColor(
      !r.active ? '#ffe9a8' : r.place === 1 ? '#b7f0c8' : moved && !gained ? '#ffb4b4' : '#ffe9a8',
    );
    if (moved) {
      this.tweens.killTweensOf(this.raceText);
      this.raceText.setScale(1.35);
      this.tweens.add({ targets: this.raceText, scale: 1, duration: 260, ease: 'Back.easeOut' });
    }
    const left = GAME.WIDTH / 2 - 140;
    this.raceDots.forEach((dot, i) => {
      const value = r.progress[i];
      dot.setVisible(value !== undefined);
      if (value !== undefined) dot.setX(left + value * 280);
    });
    if (!r.active) this.raceHideAt = this.time.now + 3200;
  }

  /* ------------------------------------------------------------- radio */

  private buildRadio(): void {
    const panel = this.add.rectangle(0, 0, 470, 54, 0x0b1220, 0.82).setOrigin(0, 0.5);
    panel.setStrokeStyle(1, 0xffffff, 0.18);
    this.radioFace = this.add.image(28, 0, ART.staticBot).setScale(1.3);
    this.radioName = this.add
      .text(54, -18, 'STATIC', { fontFamily: GAME.MONO, fontSize: '11px', color: '#7ef2d0' })
      .setOrigin(0, 0.5);
    this.radioText = this.add
      .text(54, 4, '', {
        fontFamily: GAME.FONT,
        fontSize: '15px',
        color: '#ffffff',
        wordWrap: { width: 400 },
      })
      .setOrigin(0, 0.5);
    this.radioAi = this.add
      .text(462, -18, 'AI', {
        fontFamily: GAME.MONO,
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#0b1220',
        backgroundColor: '#7ef2d0',
        padding: { x: 5, y: 2 },
      })
      .setOrigin(1, 0.5)
      .setVisible(false);
    this.radioBox = this.add
      .container(16, GAME.HEIGHT - 44, [
        panel,
        this.radioFace,
        this.radioName,
        this.radioText,
        this.radioAi,
      ])
      .setDepth(DEPTH.hud + 5)
      .setAlpha(0);
  }

  /** Static's line, typed out. Its colour and portrait follow the unease. */
  private showRadio(text: string, unease: number, ai = false): void {
    const seq = ++this.radioSeq;
    // Cheerful -> nervous -> strange, as the level's unease rises.
    const strange = unease > 0.85;
    const nervous = unease > 0.35;
    const color = strange ? '#c7a6ff' : nervous ? '#ffd166' : '#7ef2d0';
    const mood = strange
      ? 'STATIC  ·  strange'
      : nervous
        ? 'STATIC  ·  nervous'
        : 'STATIC  ·  cheerful';
    this.radioName.setText(mood).setColor(color);
    // Shown only when the model wrote this line (an adaptive hint).
    this.radioAi.setVisible(ai);
    this.radioFace.setTexture(strange ? ART.staticBotDark : ART.staticBot);
    this.radioText.setText('');
    this.radioTimer?.remove();
    this.tweens.killTweensOf(this.radioBox);
    this.radioBox.setAlpha(1);

    let shown = 0;
    this.radioTimer = this.time.addEvent({
      delay: 22,
      repeat: text.length - 1,
      callback: () => {
        shown += 1;
        this.radioText.setText(text.slice(0, shown));
        // The more uneasy Static is, the more the panel trembles.
        this.radioBox.setX(16 + (unease > 0.6 ? (Math.random() - 0.5) * 3 : 0));
      },
    });
    this.time.delayedCall(22 * text.length + 4200, () => {
      if (seq !== this.radioSeq) return;
      this.tweens.add({ targets: this.radioBox, alpha: 0, duration: 400 });
    });
  }

  /* ------------------------------------------------------- memory cores */

  /** Three pips under the lives, lit in each core's own colour. */
  private showCores(count: number, total: number): void {
    if (total <= 0) return;
    if (this.corePips.length === 0) {
      this.coreLabel = this.add
        .text(GAME.WIDTH - 26 - total * 24, 78, 'CORES', {
          fontFamily: GAME.MONO,
          fontSize: '10px',
          color: '#9fb4cc',
        })
        .setOrigin(1, 0.5)
        .setDepth(DEPTH.hud);
      for (let i = 0; i < total; i++) {
        this.corePips.push(
          this.add
            .image(GAME.WIDTH - 30 - (total - 1 - i) * 24, 78, ART.iconCore)
            .setScale(1.5)
            .setDepth(DEPTH.hud),
        );
      }
    }
    this.corePips.forEach((pip, i) => {
      const lit = i < count;
      pip.setTint(lit ? CORE_COLORS[i % CORE_COLORS.length] : 0x3a4370).setAlpha(lit ? 1 : 0.7);
      if (lit && i === count - 1) {
        pip.setScale(3);
        this.tweens.add({ targets: pip, scale: 1.5, duration: 380, ease: 'Back.easeOut' });
      }
    });
  }

  /* ----------------------------------------------------------- cinematic */

  private buildCinema(): void {
    for (const top of [true, false]) {
      this.bars.push(
        this.add
          .rectangle(0, top ? 0 : GAME.HEIGHT, GAME.WIDTH, 58, 0x000000, 1)
          .setOrigin(0, top ? 0 : 1)
          .setDepth(DEPTH.hud + 2)
          .setScale(1, 0),
      );
    }
    this.skipText = this.add
      .text(GAME.WIDTH - 18, 29, 'E / ENTER   skip', {
        fontFamily: GAME.MONO,
        fontSize: '12px',
        color: '#9fb4cc',
      })
      .setOrigin(1, 0.5)
      .setDepth(DEPTH.hud + 3)
      .setAlpha(0);
  }

  /** Letterbox bars for a cinematic, and the closing story card. */
  private showCinema(on: boolean, card?: string): void {
    this.tweens.add({
      targets: this.bars,
      scaleY: on ? 1 : 0,
      duration: 450,
      ease: 'Sine.easeOut',
    });
    if (this.skipText)
      this.tweens.add({ targets: this.skipText, alpha: on ? 1 : 0, duration: 450 });
    if (!card || this.card) return;

    const veil = this.add.rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, 0x070a20, 1).setOrigin(0);
    const text = this.add
      .text(GAME.WIDTH / 2, GAME.HEIGHT / 2, card, {
        fontFamily: GAME.FONT,
        fontSize: '24px',
        color: '#e2f6ff',
        align: 'center',
        lineSpacing: 12,
        wordWrap: { width: 720 },
      })
      .setOrigin(0.5)
      .setAlpha(0);
    this.card = this.add.container(0, 0, [veil, text]).setDepth(DEPTH.hud + 10);
    veil.setAlpha(0);
    this.tweens.add({ targets: veil, alpha: 0.96, duration: 1100 });
    this.tweens.add({ targets: text, alpha: 1, duration: 900, delay: 700 });
  }

  /* ------------------------------------------------------------- basics */

  private refreshStats(): void {
    this.coinsText.setText(`${gameState.coins}`);
    this.scoreText.setText(`SCORE ${gameState.score}`);
    const filled = '♥'.repeat(gameState.lives);
    const empty = '♡'.repeat(Math.max(0, 3 - gameState.lives));
    this.livesText.setText(filled + empty);
  }

  private showToast(text: string): void {
    const seq = ++this.toastSeq;
    this.tweens.killTweensOf(this.toast);
    this.toast.setText(text).setAlpha(0);
    if (!text) return;

    this.tweens.add({ targets: this.toast, alpha: 1, duration: 180 });
    // A newer toast cancels this one's fade-out, so messages never cut each other short.
    this.time.delayedCall(4400, () => {
      if (seq !== this.toastSeq) return;
      this.tweens.add({ targets: this.toast, alpha: 0, duration: 400 });
    });
  }

  private pauseGame(): void {
    if (this.scene.isPaused(SCENES.GAME)) return;
    this.scene.pause(SCENES.GAME);
    this.scene.launch(SCENES.PAUSE, { levelId: this.levelId });
  }
}
