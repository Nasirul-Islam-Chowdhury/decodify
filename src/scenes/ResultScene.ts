import Phaser from 'phaser';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { allLevels, getLevel, nextLevel } from '@/levels/worlds';
import { audio } from '@/systems/Audio';
import { gameState } from '@/systems/GameState';
import { formatTime, ordinal, type Medal } from '@/systems/rules';
import { save } from '@/systems/SaveManager';
import { Button } from '@/ui/Button';
import type { RunResult } from '@/types';

const MEDAL_ART: Record<Medal, string> = {
  gold: ART.medalGold,
  silver: ART.medalSilver,
  bronze: ART.medalBronze,
};
const MEDAL_COLOR: Record<Medal, string> = {
  gold: '#ffd166',
  silver: '#dfe7f1',
  bronze: '#e0a070',
};

/**
 * End-of-level / game-over screen.
 *
 * Levels that define `medal` targets get the detailed statistics view: every
 * number shown comes from RunStats for the attempt that just ended.
 */
export class ResultScene extends Phaser.Scene {
  private result!: RunResult;
  private isEnding = false;

  constructor() {
    super(SCENES.RESULT);
  }

  create(data: RunResult): void {
    this.result = data;
    const complete = data.outcome === 'complete';
    const level = getLevel(data.levelId);
    const next = nextLevel(data.levelId);
    const best = save.bestFor(data.levelId);
    const archive = level?.theme === 'archive';
    const dark = level?.theme === 'canyon' || archive;
    const detailed = Boolean(level?.medal && data.stats);
    // The story ends in Level 5. Level 4's hall of echoes now leads on to it.
    this.isEnding = complete && Boolean(level?.finale);

    audio.stopAllLoops();
    audio.setMusic(complete ? (archive ? 'archive' : dark ? 'eerie' : 'golden') : null, 800);

    const bg = dark ? 0x0a0612 : complete ? 0x10251c : 0x26141a;
    this.cameras.main.setBackgroundColor(dark ? 0x05030a : 0x0d1117);
    this.add
      .rectangle(0, 0, GAME.WIDTH, GAME.HEIGHT, bg, 0.92)
      .setOrigin(0)
      .setDepth(DEPTH.background);
    if (dark) {
      this.add
        .image(GAME.WIDTH / 2, GAME.HEIGHT / 2, ART.vignette)
        .setDisplaySize(GAME.WIDTH, GAME.HEIGHT)
        .setTint(0x000000)
        .setAlpha(0.9)
        .setDepth(DEPTH.background + 1);
    }

    const titleText = this.isEnding ? 'FINAL RESULTS' : complete ? 'LEVEL COMPLETE' : 'GAME OVER';
    const title = this.add
      .text(GAME.WIDTH / 2, detailed ? 70 : 118, titleText, {
        fontFamily: GAME.FONT,
        fontSize: detailed ? '46px' : '54px',
        fontStyle: 'bold',
        color: dark ? '#c7b6ff' : complete ? '#b7f0c8' : '#ffb4b4',
        stroke: '#0b1220',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);
    if (dark) {
      // The dark screen cannot quite hold still.
      this.time.addEvent({
        delay: 1700,
        loop: true,
        callback: () => {
          title.setX(GAME.WIDTH / 2 + (Math.random() - 0.5) * 10);
          this.time.delayedCall(70, () => title.setX(GAME.WIDTH / 2));
        },
      });
    }

    this.add
      .text(GAME.WIDTH / 2, detailed ? 112 : 172, level?.name ?? data.levelId, {
        fontFamily: GAME.FONT,
        fontSize: '20px',
        color: dark ? '#a89cc8' : '#eaf3ff',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    if (detailed) this.drawStats(data, dark, complete);
    else this.drawBasic(data, complete, best);

    const buttonY = detailed ? 418 : 392;
    if (this.isEnding) {
      new Button(this, GAME.WIDTH / 2 - 130, buttonY, 'Return to title', {
        primary: true,
        onClick: () => this.toTitle(),
      });
      new Button(this, GAME.WIDTH / 2 + 130, buttonY, 'Play it again', {
        onClick: () => this.retry(),
      });
    } else if (complete && next) {
      new Button(this, GAME.WIDTH / 2 - (detailed ? 130 : 0), buttonY, `Next: ${next.name}`, {
        primary: true,
        onClick: () => this.startNext(next.id),
      });
      new Button(
        this,
        GAME.WIDTH / 2 + (detailed ? 130 : 0),
        detailed ? buttonY : 452,
        'Retry this level',
        { onClick: () => this.retry() },
      );
    } else {
      new Button(
        this,
        GAME.WIDTH / 2 - (detailed ? 130 : 0),
        buttonY,
        complete ? 'Back to level select' : 'Try again',
        {
          primary: !complete,
          onClick: () => (complete ? this.toSelect() : this.retry()),
        },
      );
      new Button(
        this,
        GAME.WIDTH / 2 + (detailed ? 130 : 0),
        detailed ? buttonY : 452,
        'Level select',
        {
          onClick: () => this.toSelect(),
        },
      );
    }

    this.add
      .text(
        GAME.WIDTH / 2,
        GAME.HEIGHT - 26,
        this.isEnding
          ? 'ENTER  return to title      R  play again      ESC  level select'
          : complete && next
            ? 'ENTER  next      R  retry      ESC  level select'
            : 'ENTER / ESC  level select      R  retry',
        { fontFamily: GAME.MONO, fontSize: '12px', color: '#c9d6e8' },
      )
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    this.input.keyboard?.on('keydown-ENTER', () => {
      if (this.isEnding) this.toTitle();
      else if (complete && next) this.startNext(next.id);
      else this.toSelect();
    });
    this.input.keyboard?.on('keydown-ESC', () => this.toSelect());
    this.input.keyboard?.on('keydown-R', () => this.retry());
  }

  /** The starter's original three lines, for levels without medal targets. */
  private drawBasic(
    data: RunResult,
    complete: boolean,
    best: { coins: number; score: number } | undefined,
  ): void {
    const lines = complete
      ? [
          `Coins collected   ${data.coins}`,
          `Score             ${data.score}`,
          `Lives remaining   ${data.lives}`,
        ]
      : [`Coins collected   ${data.coins}`, `Score             ${data.score}`];

    this.add
      .text(GAME.WIDTH / 2, 236, lines.join('\n'), {
        fontFamily: GAME.MONO,
        fontSize: '17px',
        color: '#dbe7ff',
        align: 'center',
        lineSpacing: 8,
      })
      .setOrigin(0.5, 0)
      .setDepth(DEPTH.overlay);

    if (complete && best) {
      this.add
        .text(
          GAME.WIDTH / 2,
          316,
          `best on this level   ${best.coins} coins  ·  ${best.score} pts`,
          {
            fontFamily: GAME.MONO,
            fontSize: '13px',
            color: '#9fb4cc',
          },
        )
        .setOrigin(0.5)
        .setDepth(DEPTH.overlay);
    }
  }

  private drawStats(data: RunResult, dark: boolean, complete: boolean): void {
    const stats = data.stats;
    const level = getLevel(data.levelId);
    if (!stats || !level?.medal) return;

    const coins = `${stats.coins} / ${stats.totalCoins}`;
    const done = data.completedLevels ?? [];
    // Each level reports the numbers its own mechanics produce.
    const rows: Array<[string, string]> = level.finale
      ? [
          ['Completion time', formatTime(stats.timeMs)],
          ['Total coins', coins],
          ['Total flips', `${stats.flips}`],
          ['Successful parries', `${stats.parries}`],
          ['Total deaths', `${stats.deaths}`],
          ['Memory Cores', `${stats.cores} / ${stats.coresTotal}`],
          [
            'Levels completed',
            done.length > 0
              ? `${done.length} of ${allLevels().length}   (${done.map((n) => `1-${n}`).join(', ')})`
              : '-',
          ],
        ]
      : dark
        ? [
            ['Completion time', formatTime(stats.timeMs)],
            ['Successful parries', `${stats.parries}`],
            ['Total coins', coins],
            ['Total deaths', `${stats.deaths}`],
          ]
        : [
            ['Completion time', formatTime(stats.timeMs)],
            ['Total coins', coins],
            ['Total flips', `${stats.flips}`],
            ['Close calls', `${stats.closeCalls}`],
          ];
    if (stats.skyTotal > 0) rows.push(['Sky coins', `${stats.skyCoins} / ${stats.skyTotal}`]);
    if (stats.racePlace !== null) {
      rows.push(['Race vs AI rivals', `${ordinal(stats.racePlace)} of ${stats.raceTotal}`]);
    }
    if (!complete) rows[0] = ['Time survived', formatTime(stats.timeMs)];

    const labelX = 470;
    const valueX = 800;
    // Seven rows (the final results) sit a little closer together.
    const rowH = rows.length > 6 ? 28 : 34;
    let y = rows.length > 6 ? 146 : 160;
    const panelH = rows.length * rowH + 26;
    this.add
      .rectangle(labelX - 26, y - 14, valueX - labelX + 56, panelH, dark ? 0x140c24 : 0x0b1220, 0.7)
      .setOrigin(0)
      .setStrokeStyle(1, dark ? 0x8a6cff : 0xffffff, 0.25)
      .setDepth(DEPTH.overlay - 1);

    rows.forEach(([label, value], i) => {
      const rowY = y + 12 + i * rowH;
      const left = this.add
        .text(labelX, rowY, label, {
          fontFamily: GAME.FONT,
          fontSize: '18px',
          color: dark ? '#b3a6d6' : '#c9d6e8',
        })
        .setOrigin(0, 0.5)
        .setDepth(DEPTH.overlay)
        .setAlpha(0);
      const right = this.add
        .text(valueX, rowY, value, {
          fontFamily: GAME.MONO,
          fontSize: '19px',
          fontStyle: 'bold',
          color: dark ? '#e6dcff' : '#ffffff',
        })
        .setOrigin(1, 0.5)
        .setDepth(DEPTH.overlay)
        .setAlpha(0);
      // Rows count in one by one.
      this.tweens.add({ targets: [left, right], alpha: 1, duration: 200, delay: 250 + i * 160 });
      if (complete) {
        this.time.delayedCall(250 + i * 160, () => audio.sfx('boxTick', { pitch: 1 + i * 0.08 }));
      }
    });
    y += panelH;

    // --- medal ------------------------------------------------------------
    const medalX = 250;
    const medalY = 226;
    const medal = stats.medal;
    if (complete && medal) {
      const delay = 250 + rows.length * 160 + 200;
      const icon = this.add
        .image(medalX, medalY, MEDAL_ART[medal])
        .setScale(0)
        .setDepth(DEPTH.overlay);
      this.tweens.add({ targets: icon, scale: 4, duration: 420, delay, ease: 'Back.easeOut' });
      this.time.delayedCall(delay, () => audio.sfx('reveal'));
      this.add
        .text(medalX, medalY + 112, `${medal.toUpperCase()} MEDAL`, {
          fontFamily: GAME.FONT,
          fontSize: '24px',
          fontStyle: 'bold',
          color: MEDAL_COLOR[medal],
          stroke: '#0b1220',
          strokeThickness: 5,
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.overlay);
    } else {
      this.add
        .text(medalX, medalY, 'NO MEDAL\nfinish the level\nto earn one', {
          fontFamily: GAME.FONT,
          fontSize: '18px',
          color: '#9fb4cc',
          align: 'center',
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.overlay);
    }

    this.add
      .text(
        GAME.WIDTH / 2,
        372,
        `gold ≤ ${formatTime(level.medal.goldMs)} with half the coins   ·   silver ≤ ${formatTime(level.medal.silverMs)}   ·   3+ deaths drops one tier`,
        { fontFamily: GAME.MONO, fontSize: '12px', color: dark ? '#8478a8' : '#9fb4cc' },
      )
      .setOrigin(0.5)
      .setDepth(DEPTH.overlay);

    const quote = this.isEnding
      ? 'STATIC:  "See you next time. You always come back."'
      : complete && level.echoes
        ? 'STATIC:  "There is a door behind the echoes. It was never there before."'
        : null;
    if (quote) {
      this.add
        .text(GAME.WIDTH / 2, 462, quote, {
          fontFamily: GAME.FONT,
          fontSize: '15px',
          fontStyle: 'italic',
          color: '#c7a6ff',
        })
        .setOrigin(0.5)
        .setDepth(DEPTH.overlay);
    }
  }

  private startNext(levelId: string): void {
    // A new level always starts with a full set of lives.
    gameState.lives = Math.max(gameState.lives, 3);
    gameState.startLevel(levelId);
    this.scene.start(SCENES.GAME, { levelId });
  }

  private retry(): void {
    gameState.startRun(this.result.levelId);
    this.scene.start(SCENES.GAME, { levelId: this.result.levelId });
  }

  private toSelect(): void {
    bus.emit('toast', { text: '' });
    gameState.reset();
    this.scene.start(SCENES.LEVEL_SELECT);
  }

  /** After the ending the title screen is no longer quite right. */
  private toTitle(): void {
    gameState.reset();
    this.scene.start(SCENES.TITLE);
  }
}
