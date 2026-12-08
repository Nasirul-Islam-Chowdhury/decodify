import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { TUNING } from '@/config/physics';
import { bus } from '@/core/EventBus';
import { PLAYER_SPEC } from '@/content/player';
import { audio } from '@/systems/Audio';
import { gameState } from '@/systems/GameState';
import { ordinal, raceProgress, rankRacers, type RacerProgress } from '@/systems/rules';
import { runStats } from '@/systems/RunStats';
import type { GameScene } from '@/scenes/GameScene';

const RIVALS = [
  { name: 'BOLT', tint: 0xff8f6b, pace: 1.0 },
  { name: 'PIXEL', tint: 0x8fd8ff, pace: 0.95 },
  { name: 'ZIP', tint: 0xc7a6ff, pace: 0.9 },
] as const;

/**
 * A computer-controlled racer. These are AI rivals running locally — there is
 * no network play in Decodify, and the game never claims otherwise.
 *
 * The AI is deliberately simple and honest: it runs right, and jumps when it
 * sees a wall, a pit, a log or a hazard just ahead. It obeys the same physics
 * as the hero and can fall into pits (it climbs back out after a penalty).
 */
export class Rival extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;

  finishedAtMs: number | undefined;
  readonly rivalName: string;
  private gs: GameScene;
  private label: Phaser.GameObjects.Text;
  private pace: number;
  private safe = { x: 0, y: 0 };
  private stuckMs = 0;
  private waitUntil = 0;

  constructor(scene: GameScene, x: number, y: number, index: number) {
    super(scene, x, y, PLAYER_SPEC.texture, 0);
    const spec = RIVALS[index % RIVALS.length];
    this.gs = scene;
    this.rivalName = spec.name;
    this.pace = spec.pace;
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.rivals.add(this);
    this.setDepth(DEPTH.player - 2)
      .setTint(spec.tint)
      .setAlpha(0.92);
    this.body.setSize(PLAYER_SPEC.body.width, PLAYER_SPEC.body.height);
    this.body.setOffset(PLAYER_SPEC.body.offsetX, PLAYER_SPEC.body.offsetY);
    this.body.setMaxVelocity(TUNING.maxRun * 2, TUNING.maxFall);
    this.safe.x = x;
    this.safe.y = y;
    this.play('player-run');

    this.label = scene.add
      .text(x, y - 26, `AI · ${spec.name}`, {
        fontFamily: GAME.MONO,
        fontSize: '10px',
        color: '#ffffff',
        backgroundColor: '#0b122099',
        padding: { x: 3, y: 1 },
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.player - 1);
    this.once('destroy', () => this.label.destroy());
  }

  /** `lead` is how far ahead of the player this rival is (negative = behind). */
  drive(time: number, delta: number, lead: number): void {
    this.label.setPosition(this.x, this.y - 26);
    if (this.finishedAtMs !== undefined) {
      this.setVelocityX(TUNING.maxRun * 0.5);
      return;
    }

    const level = this.gs.level;
    const body = this.body;

    // Fell in a pit: climb back out after a short penalty.
    if (this.y > level.heightPx + 60) {
      body.reset(this.safe.x, this.safe.y - 4);
      this.waitUntil = time + 900;
      this.setAlpha(0.5);
      return;
    }
    if (time < this.waitUntil) {
      this.setVelocityX(0);
      return;
    }
    this.setAlpha(0.92);

    // Gentle rubber band so the race stays a race.
    const band = lead > 260 ? 0.86 : lead < -320 ? 1.1 : 1;
    const target = TUNING.maxRun * this.pace * band;
    const vx = body.velocity.x;
    this.setVelocityX(
      vx + Math.sign(target - vx) * Math.min(Math.abs(target - vx), 1400 * (delta / 1000)),
    );

    const onGround = body.blocked.down;
    if (onGround) {
      const footY = body.bottom + 6;
      if (
        level.isSolidAt(this.x, footY) &&
        level.isSolidAt(this.x - 24, footY) &&
        level.isSolidAt(this.x + 24, footY)
      ) {
        this.safe.x = this.x;
        this.safe.y = this.y;
      }

      const pitAhead = !level.isSolidAt(this.x + 30, footY) && !level.isSolidAt(this.x + 46, footY);
      const wallAhead = level.isSolidAt(this.x + 22, body.bottom - 8);
      if (pitAhead || wallAhead || body.blocked.right || this.obstacleAhead()) {
        this.setVelocityY(-TUNING.jumpVelocity * (wallAhead || body.blocked.right ? 1 : 0.92));
      }

      this.stuckMs = Math.abs(body.velocity.x) < 20 ? this.stuckMs + delta : 0;
      if (this.stuckMs > 1200) {
        // Wedged against something: hop.
        this.setVelocityY(-TUNING.jumpVelocity);
        this.stuckMs = 0;
      }
    }

    this.play(onGround ? 'player-run' : body.velocity.y < 0 ? 'player-jump' : 'player-fall', true);
  }

  private obstacleAhead(): boolean {
    const check = (child: Phaser.GameObjects.GameObject): boolean => {
      const o = child as unknown as { x: number; y: number; active: boolean };
      if (!o.active) return false;
      const dx = o.x - this.x;
      return dx > 8 && dx < 64 && Math.abs(o.y - this.y) < 44;
    };
    return (
      this.gs.groups.breakables.getChildren().some(check) ||
      this.gs.groups.dangers.getChildren().some(check)
    );
  }
}

/**
 * Runs a race between the hero and the AI rivals: positions, a progress bar
 * for the HUD, the finish line and the winner.
 */
export class RaceManager {
  private rivals: Rival[] = [];
  private startX: number;
  private startMs: number;
  private emitAt = 0;
  private playerFinishedAt: number | undefined;
  private over = false;

  constructor(
    private scene: GameScene,
    private finishX: number,
    count: number,
  ) {
    const player = scene.player;
    this.startX = player.x;
    this.startMs = scene.time.now;
    const n = Math.max(1, Math.min(RIVALS.length, count));
    for (let i = 0; i < n; i++) {
      // Lined up just behind the hero: a rolling start, the player leads.
      this.rivals.push(new Rival(scene, player.x - 34 - i * 30, player.y - 2, i));
    }
    runStats.raceTotal = n + 1;
    runStats.racePlace = null;
    audio.sfx('select');
    scene.fx.banner(`RACE!  Beat ${n} AI rivals to the flag`, '#ffe9a8');
  }

  private standings(): string[] {
    const racers: RacerProgress[] = [
      { id: 'YOU', x: this.scene.player.x, finishedAtMs: this.playerFinishedAt },
      ...this.rivals.map((r) => ({ id: r.rivalName, x: r.x, finishedAtMs: r.finishedAtMs })),
    ];
    return rankRacers(racers);
  }

  update(time: number, delta: number): void {
    const scene = this.scene;
    const player = scene.player;
    const elapsed = time - this.startMs;

    for (const rival of this.rivals) {
      if (!rival.active) continue;
      rival.drive(time, delta, rival.x - player.x);
      if (rival.finishedAtMs === undefined && rival.x >= this.finishX) {
        rival.finishedAtMs = elapsed;
        if (!this.over)
          scene.fx.floatText(rival.x, rival.y - 40, `${rival.rivalName} finished`, '#ffd6a0', 13);
      }
    }

    if (!this.over && player.x >= this.finishX) this.finish(elapsed);

    if (time >= this.emitAt) {
      this.emitAt = time + 140;
      const order = this.standings();
      bus.emit('race:update', {
        active: !this.over,
        place: order.indexOf('YOU') + 1,
        total: this.rivals.length + 1,
        progress: [
          raceProgress(player.x, this.startX, this.finishX),
          ...this.rivals.map((r) => raceProgress(r.x, this.startX, this.finishX)),
        ],
      });
    }
  }

  private finish(elapsed: number): void {
    const scene = this.scene;
    this.over = true;
    this.playerFinishedAt = elapsed;
    const order = this.standings();
    const place = order.indexOf('YOU') + 1;
    const total = this.rivals.length + 1;
    runStats.racePlace = place;
    runStats.raceTotal = total;

    audio.sfx('finish');
    const bonus = place === 1 ? 500 : place === 2 ? 250 : 100;
    gameState.addScore(bonus);
    scene.fx.banner(
      place === 1
        ? `YOU WIN THE RACE!  1st of ${total}  +${bonus}`
        : `FINISH: ${ordinal(place)} of ${total}  ·  winner: AI ${order[0]}  +${bonus}`,
      place === 1 ? '#ffe9a8' : '#dbe7ff',
    );
    if (place === 1) scene.fx.sparkle(scene.player.x, scene.player.y - 20, 0xffd166, 18);
    bus.emit('race:update', { active: false, place, total, progress: [] });

    // Rivals jog off and fade so they never get in the way afterwards.
    scene.time.delayedCall(2600, () => {
      for (const rival of this.rivals) {
        if (!rival.active) continue;
        scene.tweens.add({
          targets: rival,
          alpha: 0,
          duration: 500,
          onComplete: () => rival.destroy(),
        });
      }
      this.rivals = [];
      scene.onRaceEnded(this);
    });
  }

  destroy(): void {
    for (const rival of this.rivals) rival.destroy();
    this.rivals = [];
    bus.emit('race:update', { active: false, place: 0, total: 0, progress: [] });
  }
}
