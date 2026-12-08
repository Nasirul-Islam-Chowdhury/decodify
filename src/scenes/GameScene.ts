import Phaser from 'phaser';
import { companion } from '@/ai/companion';
import { hintTracker, hintTurn, type FailCause } from '@/ai/hints';
import { storyMemory, type StoryContext } from '@/ai/storyMemory';
import { DEPTH, GAME, SCENES } from '@/config/game';
import { TUNING } from '@/config/physics';
import { resolveTheme } from '@/config/theme';
import { createBackground } from '@/core/background';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { createPlayer } from '@/content/player';
import type { Coin } from '@/entities/Coin';
import type { Enemy } from '@/entities/Enemy';
import type { MovingPlatform } from '@/entities/MovingPlatform';
import type { Npc } from '@/entities/Npc';
import { PLAYER_ANIM } from '@/entities/Player';
import type { Racer } from '@/entities/Racer';
import type { Spring } from '@/entities/Spring';
import { Chaser, type ChaseKind } from '@/entities/world/Chaser';
import type { Projectile } from '@/entities/world/Foes';
import { coreColor } from '@/entities/world/Archive';
import { GhostActor, ghostEndX, ghostStartX } from '@/entities/world/Ghosts';
import type { Danger, Log } from '@/entities/world/Hazards';
import type { MysteryBox } from '@/entities/world/MysteryBox';
import { Observer, OBSERVER_NAME } from '@/entities/world/Observer';
import { RaceManager } from '@/entities/world/Race';
import type { Touchable } from '@/entities/world/Triggers';
import { getLevel, levelNumber, nextLevel } from '@/levels/worlds';
import { audio, type MusicMood } from '@/systems/Audio';
import { Fx } from '@/systems/Fx';
import { gameState } from '@/systems/GameState';
import { ghosts } from '@/systems/GhostRecorder';
import { input } from '@/systems/InputManager';
import { LevelManager } from '@/systems/LevelManager';
import { blendMood, emberLevel, type MoodNow } from '@/systems/mood';
import { PowerUpState, REWARD_LABEL, type RewardKind } from '@/systems/PowerUps';
import { progress } from '@/systems/Progress';
import { CoinStreak, FlipCombo, calcMedal, resolveBlock, type Medal } from '@/systems/rules';
import { runStats } from '@/systems/RunStats';
import { save } from '@/systems/SaveManager';
import { DepthFx } from '@/systems/DepthFx';
import { TuningPanel } from '@/ui/TuningPanel';
import type { LevelDef, RunResult } from '@/types';

export interface WorldGroups {
  coins: Phaser.Physics.Arcade.Group;
  enemies: Phaser.Physics.Arcade.Group;
  npcs: Phaser.Physics.Arcade.StaticGroup;
  springs: Phaser.Physics.Arcade.StaticGroup;
  hazards: Phaser.Physics.Arcade.StaticGroup;
  platforms: Phaser.Physics.Arcade.Group;
  /** Hurt on touch (one life + knockback) while `harmful()` is true. */
  dangers: Phaser.Physics.Arcade.Group;
  /** Solid obstacles the bicycle can smash. */
  breakables: Phaser.Physics.Arcade.StaticGroup;
  boxes: Phaser.Physics.Arcade.StaticGroup;
  /** Anything with an `onPlayer(scene)` method. */
  triggers: Phaser.Physics.Arcade.StaticGroup;
  projectiles: Phaser.Physics.Arcade.Group;
  rivals: Phaser.Physics.Arcade.Group;
}

interface GameSceneData {
  levelId?: string;
  /** True when restarting after a death: keep stats and the checkpoint. */
  respawn?: boolean;
}

const THEME_MUSIC: Record<string, MusicMood> = {
  meadow: 'happy',
  cave: 'golden',
  dusk: 'sunset',
  pines: 'happy',
  canyon: 'eerie',
  archive: 'archive',
};

/** What Static says as each Memory Core is picked up. */
const CORE_LINES = [
  'A memory core... I can hear a forest inside it.',
  'Two. This one sounds like wind in a canyon.',
  'All three! The gate... it is waking up.',
];

/** The closing card of the story. */
const FINAL_CARD = [
  'THE FINAL MEMORY',
  '',
  'Every ghost on this road was you.',
  'You were never behind them.',
  'You were only ever catching up with yourself.',
].join('\n');

/**
 * The level scene: builds the world, owns the player, and resolves every
 * interaction (collect, stomp, hurt, bounce, block, rescue, finish).
 *
 * Deliberately flat — you can read it top to bottom. Rules live in
 * `src/systems` (rules.ts, PowerUps.ts, mood.ts); entities live in
 * `src/entities`. This file wires them together.
 */
export class GameScene extends Phaser.Scene {
  groups!: WorldGroups;
  level!: LevelManager;
  player!: Racer;
  levelDef!: LevelDef;

  fx!: Fx;
  /** Shadows, lighting and depth layers. A no-op unless the level asks for it. */
  dfx!: DepthFx;
  power = new PowerUpState();
  combo = new FlipCombo();
  /** X positions of fires, so snow can turn to embers near them. */
  fireSpots: number[] = [];
  /** Per-frame callbacks for decor that has no physics body. */
  tickers: Array<(time: number, delta: number) => void> = [];
  /** Called with the hero's position whenever they land. */
  landListeners: Array<(x: number, y: number) => void> = [];
  /** 0 = cheerful, 1 = deeply wrong. Set by the level's mood stops. */
  unease = 0;
  /** The word spelled by the sky coins, if the level has one. */
  skyWord = '';
  /** Things that answer the interaction key (E / Enter): the Observer. */
  interactables: Array<{ interact(): boolean }> = [];
  /** Column ranges where a fall has a more exact cause than "a pit". */
  pitCauses: Array<{ x0: number; x1: number; cause: FailCause }> = [];
  /** Told whenever a Memory Core is picked up. */
  coreListeners: Array<(count: number, justNow: boolean) => void> = [];
  /** True while a cinematic owns the hero: input is ignored, time stands still. */
  cutscene = false;
  /** Handles for the end-to-end tests and for poking around in devtools. */
  readonly stats = runStats;
  readonly session = gameState;

  private finished = false;
  private dying = false;
  private tuning?: TuningPanel;
  /** Last-seen platform positions, so we can compute their per-frame motion. */
  private platformPrev = new Map<MovingPlatform, { x: number; y: number }>();

  private streak = new CoinStreak();
  private chaser: Chaser | null = null;
  private race: RaceManager | null = null;
  private coinTotal = 0;
  private skyTotal = 0;
  private mood: MoodNow | null = null;
  private moodIndex = -1;
  private moodEmitAt = 0;
  private powerEmitAt = 0;
  private glitchAt = 0;
  private drain?: Phaser.FX.ColorMatrix;
  private drainNow = -1;
  private smoke?: Phaser.GameObjects.Particles.ParticleEmitter;
  private echoes: GhostActor[] = [];
  private endingStarted = false;
  private medal: Medal | undefined;
  private coreTotal = 0;
  private fragmentTotal = 0;
  private finaleTimers: Phaser.Time.TimerEvent[] = [];
  private finaleEnd?: () => void;
  private finaleSkippableAt = 0;
  private offInteract?: () => void;

  constructor() {
    super(SCENES.GAME);
  }

  create(data: GameSceneData): void {
    const levelId = data.levelId ?? gameState.currentLevelId;
    const def = getLevel(levelId);
    if (!def) {
      this.scene.start(SCENES.LEVEL_SELECT);
      return;
    }

    const respawn = data.respawn === true && runStats.levelId === def.id;

    this.levelDef = def;
    this.finished = false;
    this.dying = false;
    this.platformPrev.clear();
    this.fx = new Fx(this);
    this.power = new PowerUpState();
    this.combo = new FlipCombo();
    this.streak = new CoinStreak();
    this.fireSpots = [];
    this.tickers = [];
    this.landListeners = [];
    this.unease = 0;
    this.skyWord = '';
    this.chaser = null;
    this.race = null;
    this.coinTotal = 0;
    this.skyTotal = 0;
    this.mood = null;
    this.moodIndex = -1;
    this.moodEmitAt = 0;
    this.powerEmitAt = 0;
    this.glitchAt = 0;
    this.drain = undefined;
    this.drainNow = -1;
    this.smoke = undefined;
    this.echoes = [];
    this.endingStarted = false;
    this.medal = undefined;
    this.interactables = [];
    this.pitCauses = [];
    this.coreListeners = [];
    this.cutscene = false;
    this.coreTotal = 0;
    this.fragmentTotal = 0;
    this.finaleTimers = [];
    this.finaleEnd = undefined;
    this.finaleSkippableAt = 0;

    if (respawn) {
      gameState.currentLevelId = def.id;
    } else {
      // A fresh attempt: statistics, checkpoint and banked coins start over.
      runStats.begin(def.id);
      gameState.startLevel(def.id);
    }
    input.clearTransient();

    this.physics.world.gravity.y = TUNING.gravity;

    const theme = resolveTheme(def.theme);
    const widthPx = (def.map[0]?.length ?? 0) * GAME.TILE_SIZE;
    createBackground(this, theme, widthPx, {
      stars: def.theme === 'canyon' || def.theme === 'archive',
    });

    this.groups = {
      coins: this.physics.add.group({ allowGravity: false }),
      enemies: this.physics.add.group(),
      npcs: this.physics.add.staticGroup(),
      springs: this.physics.add.staticGroup(),
      hazards: this.physics.add.staticGroup(),
      platforms: this.physics.add.group({ allowGravity: false }),
      dangers: this.physics.add.group({ allowGravity: false }),
      breakables: this.physics.add.staticGroup(),
      boxes: this.physics.add.staticGroup(),
      triggers: this.physics.add.staticGroup(),
      projectiles: this.physics.add.group({ allowGravity: false }),
      rivals: this.physics.add.group(),
    };

    this.dfx = new DepthFx(this, def);
    this.level = new LevelManager(this, def);
    this.level.build();
    runStats.totalCoins = this.coinTotal;
    runStats.skyTotal = this.skyTotal;
    runStats.coresTotal = this.coreTotal;

    // Deep earth under the level, so a zoomed-out camera never shows a seam.
    this.add
      .rectangle(0, this.level.heightPx, this.level.widthPx, 400, 0x0b0f18, 1)
      .setOrigin(0)
      .setDepth(DEPTH.tiles - 1);

    this.shadePits();
    if (def.theme === 'canyon') this.addFog();
    if (def.theme === 'archive') this.addMotes();

    const start = this.level.tileToWorld(def.playerStart.x, def.playerStart.y);
    const spawn = respawn && runStats.checkpoint ? runStats.checkpoint : start;
    this.player = createPlayer(this, spawn.x, spawn.y);

    // Every life is recorded; the last level replays them as ghosts.
    ghosts.start(def.id);
    if (def.echoes) this.spawnEchoes(spawn.x);

    this.dfx.build();
    this.setupCamera();
    this.setupCollisions();
    this.setupColourDrain();

    // HUD is a parallel scene so it never scrolls or fades with the camera.
    this.scene.launch(SCENES.HUD, { levelId: def.id });
    this.scene.bringToTop(SCENES.HUD);

    bus.emit('level:started', {
      levelId: def.id,
      name: def.name,
      hint: def.hint,
      lives: gameState.lives,
      coins: gameState.coins,
      score: gameState.score,
    });

    if (!def.mood) audio.setMusic(THEME_MUSIC[def.theme ?? 'meadow'] ?? 'happy');
    this.updateMood(0, true);
    this.emitPower();
    bus.emit('cores:changed', { count: runStats.cores.size, total: runStats.coresTotal });

    this.bindKeys();
    this.offInteract = bus.on('interact', () => this.interact());
    if (def.theme === 'archive') storyMemory.mark('entered_archive');

    // A hint earned by the fall that sent us back here.
    if (hintTracker.pending?.levelId === def.id) {
      this.time.delayedCall(respawn ? 900 : 3200, () => this.showPendingHint());
    } else {
      hintTracker.pending = null;
    }

    this.events.on('pause', this.onPaused, this);
    this.events.on('resume', this.onResumed, this);
    this.events.once('shutdown', () => {
      this.events.off('pause', this.onPaused, this);
      this.events.off('resume', this.onResumed, this);
      // Leaving mid-run (restart or quit) still counts as a recorded attempt.
      if (!this.finished && !this.dying) ghosts.finish('quit');
      this.chaser?.destroy();
      this.chaser = null;
      this.race = null;
      this.offInteract?.();
      this.offInteract = undefined;
      this.restoreTime();
      bus.emit('dialogue:close', {});
      bus.emit('cinema', { on: false });
      audio.stopAllLoops();
      bus.emit('danger', { level: 0, kind: null });
      bus.emit('race:update', { active: false, place: 0, total: 0, progress: [] });
      this.scene.stop(SCENES.HUD);
      this.tuning?.destroy();
      this.tuning = undefined;
    });
  }

  override update(time: number, delta: number): void {
    if (!this.level || !this.player) return;
    this.dfx.update(time);

    // Live-tunable gravity.
    this.physics.world.gravity.y = TUNING.gravity;

    if (this.finished || this.dying) return;
    // Hit-stop (parry): the whole world holds still for a few frames.
    if (time < this.fx.frozenUntil) return;

    const step = Math.min(delta, 50);
    // A cinematic is not on the clock, and the hero stands and watches.
    if (!this.cutscene) runStats.timeMs += step;

    const expired = this.power.tick(step);
    if (expired) this.onRideExpired(expired);
    this.combo.tick(step, this.player.body.blocked.down);

    if (this.cutscene) this.holdHero();
    else this.player.update(time, delta);
    this.carryRiders();

    for (const tick of this.tickers) tick(time, delta);
    this.chaser?.update(time, delta);
    this.race?.update(time, delta);
    for (const echo of this.echoes) echo.update(step);

    this.updateMood(time, false);
    ghosts.sample(step, this.player.x, this.player.y, this.player.angle, this.player.flipX);

    if (time >= this.powerEmitAt) {
      this.powerEmitAt = time + 100;
      this.emitPower();
    }

    if (this.player.y > this.level.heightPx + 120) this.fellOut();
  }

  /* ------------------------------------------------------------- setup */

  /**
   * Darken every gap in the ground so a pit reads as a drop, not as a pale
   * block of background showing through.
   */
  private shadePits(): void {
    const { tileSize, widthTiles, heightPx } = this.level;
    let runStart = -1;
    for (let col = 0; col <= widthTiles; col++) {
      const open = col < widthTiles && this.level.surfaceY(col * tileSize + 1) === null;
      if (open && runStart < 0) runStart = col;
      if (!open && runStart >= 0) {
        const left = runStart > 0 ? this.level.surfaceY((runStart - 1) * tileSize + 1) : null;
        const right = col < widthTiles ? this.level.surfaceY(col * tileSize + 1) : null;
        const top = Math.min(left ?? heightPx, right ?? heightPx, heightPx - tileSize);
        const x = runStart * tileSize;
        const w = (col - runStart) * tileSize;
        this.add
          .rectangle(x, top, w, heightPx - top, 0x05070d, 0.5)
          .setOrigin(0)
          .setDepth(DEPTH.tiles - 1);
        this.add
          .rectangle(x, top + (heightPx - top) / 2, w, (heightPx - top) / 2, 0x05070d, 0.5)
          .setOrigin(0)
          .setDepth(DEPTH.tiles - 1);
        runStart = -1;
      }
    }
  }

  /** Slow banks of ground fog drifting through the canyon. */
  private addFog(): void {
    const groundY = this.level.heightPx - 4 * this.level.tileSize;
    for (let x = 200; x < this.level.widthPx; x += 420) {
      const fog = this.add.graphics().setDepth(DEPTH.player + 2);
      for (let i = 0; i < 4; i++) {
        fog.fillStyle(0xb9b0d8, 0.035);
        fog.fillEllipse(0, 0, 520 - i * 90, 70 - i * 12);
      }
      fog.setPosition(x, groundY - 14);
      this.tweens.add({
        targets: fog,
        x: x + 150,
        alpha: 0.55,
        duration: 7000 + (x % 5) * 900,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
    }
  }

  /** Slow specks of light rising through the archive. */
  private addMotes(): void {
    const emitter = this.add.particles(0, 0, ART.dataMote, {
      x: { min: 0, max: GAME.WIDTH },
      y: { min: 80, max: GAME.HEIGHT },
      lifespan: { min: 3200, max: 5200 },
      speedY: { min: -46, max: -14 },
      speedX: { min: -8, max: 8 },
      scale: { min: 0.5, max: 1.4 },
      alpha: { start: 0.55, end: 0 },
      tint: [0x6cd8ff, 0xb48cff, 0xe2f6ff],
      frequency: 150,
      blendMode: 'ADD',
    });
    emitter.setScrollFactor(0).setDepth(DEPTH.player - 6);
  }

  private setupCamera(): void {
    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.level.widthPx, Math.max(this.level.heightPx, GAME.HEIGHT));
    cam.startFollow(this.player, true, 0.14, 0.14);
    cam.setDeadzone(150, 90);
    cam.fadeIn(220, 0, 0, 0);
  }

  private setupCollisions(): void {
    const g = this.groups;
    this.physics.add.collider(this.player, this.level.solids);
    this.physics.add.collider(this.player, this.level.oneways);
    this.physics.add.collider(this.player, g.platforms);

    this.physics.add.collider(g.enemies, this.level.solids);
    this.physics.add.collider(g.enemies, this.level.oneways);
    this.physics.add.collider(g.enemies, g.platforms);
    this.physics.add.collider(g.enemies, g.enemies);
    this.physics.add.collider(g.enemies, g.breakables);

    this.physics.add.collider(g.rivals, this.level.solids);
    this.physics.add.collider(g.rivals, this.level.oneways);
    this.physics.add.collider(g.rivals, g.breakables);

    this.physics.add.overlap(this.player, g.coins, (_p, object) => {
      this.handleCoin(object as Coin);
    });

    this.physics.add.overlap(this.player, g.enemies, (_p, object) => {
      this.handleEnemy(object as Enemy);
    });

    this.physics.add.overlap(this.player, g.hazards, () => {
      this.killPlayer('spike');
    });

    this.physics.add.overlap(this.player, g.springs, (_p, object) => {
      this.handleSpring(object as Spring);
    });

    this.physics.add.overlap(this.player, g.npcs, (_p, object) => {
      (object as Npc).talk(this.time.now);
    });

    // Fire, branches, falling icicles, fire jets.
    this.physics.add.overlap(this.player, g.dangers, (_p, object) => {
      const danger = object as unknown as Danger & { x: number };
      if (danger.harmful()) this.hurtPlayer(danger.x, danger.cause);
    });

    // Logs: solid on foot, smashed to pieces on the bicycle.
    this.physics.add.collider(this.player, g.breakables, undefined, (_p, object) => {
      if (this.power.ride !== 'cycle') return true;
      (object as unknown as Log).smash(this, this.player.direction);
      return false;
    });

    this.physics.add.overlap(this.player, g.boxes, (_p, object) => {
      (object as unknown as MysteryBox).open();
    });

    this.physics.add.overlap(this.player, g.triggers, (_p, object) => {
      (object as unknown as Touchable).onPlayer(this);
    });

    this.physics.add.overlap(this.player, g.projectiles, (_p, object) => {
      this.handleProjectile(object as Projectile);
    });

    // A parried shot flies back and takes out whoever it reaches.
    this.physics.add.overlap(g.projectiles, g.enemies, (first, second) => {
      const shot = first as Projectile;
      const enemy = second as Enemy;
      if (!shot.reflected || !enemy.alive) return;
      enemy.kill();
      gameState.addScore(enemy.points);
      this.fx.burst(enemy.x, enemy.y, 0x9be7ff, 12);
      this.fx.floatText(enemy.x, enemy.y - 34, 'RETURNED!', '#9be7ff', 16);
      audio.sfx('smash', { pitch: 1.3 });
      shot.destroy();
    });

    if (this.level.goal) {
      this.physics.add.overlap(this.player, this.level.goal, () => {
        this.completeLevel();
      });
    }
  }

  private bindKeys(): void {
    this.input.keyboard?.on('keydown-ESC', () => this.pauseGame());
    this.input.keyboard?.on('keydown-P', () => this.pauseGame());
    this.input.keyboard?.on('keydown-R', () => {
      if (!this.finished) this.scene.restart({ levelId: this.levelDef.id });
    });
    // Talk to someone / continue a conversation / skip a cinematic.
    const handled = new WeakSet<KeyboardEvent>();
    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      if (event.repeat || handled.has(event)) return;
      handled.add(event);
      if (event.code === 'KeyE' || event.code === 'Enter') this.interact();
      else if (event.code === 'Space' && this.cutscene) this.interact();
    });
    this.input.keyboard?.on('keydown-BACKTICK', () => {
      if (!this.tuning) this.tuning = new TuningPanel(this);
      this.tuning.toggle();
    });
  }

  /* ------------------------------------------------------- interaction */

  /** The interaction key: skip a cinematic, or talk to whoever is in reach. */
  interact(): void {
    if (this.finished || this.dying) return;
    if (this.cutscene) {
      if (this.finaleEnd && this.time.now >= this.finaleSkippableAt) this.finaleEnd();
      return;
    }
    for (const thing of this.interactables) {
      if (thing.interact()) return;
    }
  }

  /** Called by every coin as it spawns. True = already banked this attempt. */
  trackCoin(coin: Coin): boolean {
    this.coinTotal += 1;
    if (coin.sky) this.skyTotal += 1;
    return runStats.collected.has(coin.key);
  }

  private handleCoin(coin: Coin): void {
    if (!coin.collect()) return;
    gameState.addCoin();
    runStats.coins += 1;
    runStats.collected.add(coin.key);
    if (coin.sky) runStats.skyCoins += 1;

    // Each coin in a streak rings a little higher; a gap resets it.
    const pitch = this.streak.collect(this.time.now);
    audio.sfx('coin', { pitch });
    this.fx.sparkle(coin.x, coin.y, 0xfff3b0, 6);
    if (this.streak.count >= 5 && this.streak.count % 5 === 0) {
      this.fx.floatText(coin.x, coin.y - 22, `STREAK x${this.streak.count}`, '#ffe9a8', 14);
    }
  }

  private handleEnemy(enemy: Enemy): void {
    if (!enemy.alive) return;

    const player = this.player;
    const stomping = player.body.velocity.y > 40 && player.body.bottom <= enemy.body.top + 18;

    if (stomping) {
      enemy.kill();
      player.bounce();
      gameState.addScore(enemy.points);
      this.fx.burst(enemy.x, enemy.y, 0x9a6cff, 8);
      this.fx.shake(70, 0.0035);
      audio.sfx('smash', { pitch: 1.5, volume: 0.6 });
      return;
    }

    this.hurtPlayer(enemy.x, enemy.cause as FailCause);
  }

  private handleSpring(spring: Spring): void {
    const player = this.player;
    // Only launch when not already travelling upward: avoids re-triggering.
    if (player.body.velocity.y < -50 || !spring.canTrigger()) return;
    spring.trigger();
    player.springBounce();
    this.fx.burst(spring.x, spring.y - 8, 0xff8ba5, 6);
    audio.sfx('jump', { pitch: 1.4 });
  }

  /**
   * A shot reaches the hero. `resolveBlock` (rules.ts) decides:
   *   parry — shield raised within the timing window: it flies back
   *   block — shield raised: the shield takes the hit and cracks
   *   hit   — one life lost
   * A flip passes straight through.
   */
  private handleProjectile(shot: Projectile): void {
    if (shot.reflected || !shot.active || !shot.body?.enable) return;
    if (this.finished || this.dying) return;
    const player = this.player;
    const now = this.time.now;
    if (player.isDodging(now) || player.isInvulnerable(now)) return;

    const towards = Math.sign(shot.body.velocity.x || -player.direction);
    const outcome = resolveBlock({
      shieldHits: this.power.shieldHits,
      shieldHeld: player.shieldUp,
      msSincePress: now - player.shieldPressAt,
      facingShot: towards !== player.direction,
    });

    if (outcome === 'parry') {
      shot.reflect();
      this.guardStrike('parry');
      return;
    }

    if (outcome === 'block') {
      shot.deflect();
      this.guardStrike('block');
      return;
    }

    const fromX = shot.x;
    const cause: FailCause = shot.owner?.kind === 'sentinel' ? 'laser' : 'arrow';
    shot.destroy();
    this.hurtPlayer(fromX, cause);
  }

  /** The shield stops an attack: a perfect parry, or a block that cracks it. */
  guardStrike(outcome: 'parry' | 'block'): void {
    const player = this.player;
    if (outcome === 'parry') {
      runStats.parries += 1;
      storyMemory.mark('parried');
      gameState.addScore(50);
      audio.sfx('parry');
      this.fx.flash(0xffffff, 130);
      this.fx.floatText(player.x, player.y - 42, 'PARRY!', '#ffffff', 28, 520);
      this.fx.sparkle(player.x + player.direction * 14, player.y, 0xffffff, 10);
      this.fx.freeze(90);
      return;
    }

    const left = this.power.hitShield();
    audio.sfx('block');
    this.fx.shake(130, 0.008);
    this.fx.burst(player.x + player.direction * 14, player.y, 0xbfe9ff, 5);
    if (left === 0) {
      audio.sfx('shieldBreak');
      this.fx.floatText(player.x, player.y - 40, 'SHIELD BROKEN', '#ffb4b4', 16);
      this.fx.burst(player.x + player.direction * 14, player.y, 0xffffff, 14);
    } else {
      this.fx.floatText(player.x, player.y - 40, 'BLOCKED', '#bfe9ff', 16);
    }
    this.emitPower();
  }

  /** One life lost, with knockback. Returns false when nothing happened. */
  hurtPlayer(fromX: number, cause?: FailCause): boolean {
    if (this.finished || this.dying || this.cutscene) return false;
    if (!this.player.hurt(fromX, this.time.now)) return false;
    runStats.deaths += 1;
    audio.sfx('hurt');
    this.fx.burst(this.player.x, this.player.y, 0xff6b6b, 5);
    this.fx.shake(110, 0.006);
    if (!gameState.loseLife()) {
      ghosts.finish('death');
      this.gameOver();
    }
    if (cause) this.noteFailure(cause);
    return true;
  }

  /* ---------------------------------------------- story memory and hints */

  /** The structured context the AI companion is given. Gameplay facts only. */
  storyContext(): StoryContext {
    return storyMemory.context({
      level: levelNumber(this.levelDef.id),
      zone: this.zoneId(),
      coins: runStats.coins,
      deaths: runStats.deaths,
      cores: runStats.cores.size,
    });
  }

  /** "5-3" from the current zone banner, or "" when the level has no zones. */
  private zoneId(): string {
    const label = this.levelDef.mood?.[Math.max(0, this.moodIndex)]?.label ?? '';
    return /^\d-\d/.exec(label)?.[0] ?? '';
  }

  /**
   * The hero was beaten by `cause`. The second time the same thing wins (and
   * every second time after), Static offers a hint about exactly that.
   */
  private noteFailure(cause: FailCause): void {
    const id = this.levelDef.id;
    const count = hintTracker.record(id, cause);
    // One failure ahead of the hint, ask the model for its wording of it.
    const next = hintTurn(count + 1);
    if (next !== null) void companion.prepareHint(id, cause, next, this.storyContext());

    const turn = hintTurn(count);
    if (turn === null) return;
    hintTracker.pending = { levelId: id, cause, turn };
    // Dying restarts the scene; the hint is then shown after the respawn.
    if (!this.dying) this.time.delayedCall(700, () => this.showPendingHint());
  }

  private showPendingHint(): void {
    const pending = hintTracker.pending;
    if (!pending || pending.levelId !== this.levelDef.id) return;
    if (this.finished || this.dying || this.cutscene) return;
    hintTracker.pending = null;
    const hint = companion.hint(pending.levelId, pending.cause, pending.turn);
    companion.noteSaid(hint.text);
    this.say(hint.text, Math.min(this.unease, 0.3), hint.ai);
  }

  /* -------------------------------------------------------- memory cores */

  /** Called by every Memory Core as it spawns. */
  registerCore(): void {
    this.coreTotal += 1;
  }

  /** A Memory Core was touched. It stays carried through a respawn. */
  collectCore(id: number, x: number, y: number): void {
    const key = `core-${id}`;
    if (runStats.cores.has(key) || this.finished || this.dying) return;
    runStats.cores.add(key);
    const count = runStats.cores.size;
    const total = runStats.coresTotal;
    const all = count >= total;
    const color = coreColor(id);

    gameState.addScore(500);
    storyMemory.mark(`memory_core_${count}`);
    audio.sfx(all ? 'coreAll' : 'core');
    this.fx.sparkle(x, y, color, 22);
    this.fx.burst(x, y, 0xffffff, 10);
    this.fx.floatText(x, y - 40, `MEMORY CORE  ${count} / ${total}`, '#e2f6ff', 22, 900);
    bus.emit('screen:flash', { color, ms: 200 });
    if (all) this.fx.banner('ALL MEMORY CORES FOUND  ·  the gate is waking', '#9be7ff');
    bus.emit('cores:changed', { count, total });
    for (const listener of this.coreListeners) listener(count, true);
    this.time.delayedCall(700, () => {
      if (!this.finished && !this.dying) this.say(CORE_LINES[Math.min(count, 3) - 1], 0.2);
    });
  }

  /** Called by every collectible memory fragment as it spawns. */
  registerFragment(): void {
    this.fragmentTotal += 1;
  }

  /** A memory fragment was touched. */
  collectFragment(x: number, y: number): void {
    const count = [...runStats.seen].filter((key) => key.startsWith('fragment:')).length;
    gameState.addScore(150);
    audio.sfx('core', { pitch: 1.5, volume: 0.5 });
    this.fx.sparkle(x, y, 0x9be7ff, 12);
    this.fx.floatText(
      x,
      y - 30,
      `MEMORY FRAGMENT  ${count} / ${this.fragmentTotal}`,
      '#9be7ff',
      15,
      800,
    );
    if (count >= this.fragmentTotal) {
      storyMemory.mark('all_fragments');
      bus.emit('toast', {
        text: 'Every memory fragment in the hall. It is starting to come back.',
      });
    }
  }

  /** The final gate starts to open in front of the hero. */
  onGateOpening(x: number, y: number): void {
    storyMemory.mark('gate_open');
    audio.sfx('gateOpen');
    this.fx.shake(1100, 0.005);
    this.fx.banner('THE FINAL GATE OPENS', '#9be7ff');
    bus.emit('screen:flash', { color: 0x9be7ff, ms: 260 });
    this.fx.sparkle(x, y, 0x9be7ff, 26);
    // Hold still for a moment: this is worth watching.
    this.cutscene = true;
    this.time.delayedCall(1400, () => {
      if (!this.endingStarted) this.cutscene = false;
      input.clearTransient();
    });
  }

  /** Cinematic: the hero stops where they stand. */
  private holdHero(): void {
    const player = this.player;
    player.body.setVelocityX(0);
    if (player.body.blocked.down) {
      player.setAngle(0);
      player.play(PLAYER_ANIM.idle, true);
    }
  }

  /* ----------------------------------------------------------- power-ups */

  /** Called by a mystery box when its reward is revealed. */
  grantReward(kind: RewardKind, options: { flyToPx?: number } = {}): void {
    if (this.finished || this.dying) return;
    const player = this.player;
    const result = this.power.grant(kind);
    if (!result.accepted) {
      // The only refusal: nothing replaces an aeroplane mid-flight.
      this.fx.floatText(player.x, player.y - 40, 'ALREADY FLYING', '#dbe7ff', 14);
      return;
    }

    audio.sfx('powerup');
    if (result.replaced) {
      this.fx.floatText(
        player.x,
        player.y - 62,
        `${REWARD_LABEL[result.replaced]} swapped out`,
        '#c9d6e8',
        12,
      );
    }

    const tip = (key: string, text: string): void => {
      if (runStats.seen.has(key)) return;
      runStats.seen.add(key);
      bus.emit('toast', { text });
    };

    switch (kind) {
      case 'plane': {
        const fallback = Math.min(this.level.widthPx - 320, player.x + 1500);
        input.clearTransient();
        player.startPlane(options.flyToPx ?? fallback);
        audio.startLoop('engine', 0.6);
        this.fx.banner('AEROPLANE!   ↑ ↓ steer   ·   SPACE loop-the-loop', '#9be7ff');
        break;
      }
      case 'cycle':
        tip('tip:cycle', 'Bicycle: faster, and it smashes straight through logs.');
        break;
      case 'skate':
        tip('tip:skate', 'Skateboard: extra speed for a while. Keep the flow going!');
        break;
      case 'lifebuoy':
        tip('tip:lifebuoy', 'Lifebuoy stored: your next fall into a pit is rescued for free.');
        break;
      case 'shield':
        tip(
          'tip:shield',
          'Shield: hold K (or X / Shift) to block. Tap it just before impact to PARRY the shot back.',
        );
        break;
    }
    this.emitPower();
  }

  private onRideExpired(kind: RewardKind): void {
    audio.sfx('expire');
    this.fx.floatText(
      this.player.x,
      this.player.y - 40,
      `${REWARD_LABEL[kind]} ran out`,
      '#c9d6e8',
      13,
    );
    this.fx.dust(this.player.x, this.player.body.bottom, 6);
    this.emitPower();
  }

  /** The aeroplane reached its landing zone. Called every frame until it lands. */
  endPlane(): void {
    if (this.power.ride !== 'plane') return;
    const player = this.player;
    // Safe return: never drop the hero unless there is ground to land on.
    const ground =
      this.level.surfaceY(player.x) !== null && this.level.surfaceY(player.x + 96) !== null;
    if (!ground && player.x < this.level.widthPx - 200) return;

    this.power.endRide();
    player.stopPlane(this.time.now);
    audio.stopLoop('engine', 400);
    audio.sfx('expire', { pitch: 1.3 });
    this.fx.floatText(player.x, player.y - 44, 'LANDING!', '#9be7ff', 18);
    for (let i = 0; i < 4; i++) this.smokePuff(player.x - 20 - i * 10, player.y + 6);

    if (runStats.skyTotal > 0) {
      const word = this.skyWord.split('').join(' ');
      bus.emit('toast', {
        text: `Sky coins: ${runStats.skyCoins} / ${runStats.skyTotal}.  The trail spelled:  ${word}`,
      });
      storyMemory.mark('read_again');
      this.time.delayedCall(1800, () => {
        this.say(`Those coins spelled a word... "${this.skyWord}". Why would it say that?`, 0.95);
      });
    }
    this.emitPower();
  }

  private emitPower(): void {
    bus.emit('power:changed', {
      ride: this.power.ride,
      rideFraction: this.power.rideFraction,
      lifebuoy: this.power.lifebuoy,
      shieldHits: this.power.shieldHits,
      boosting: this.combo.boosting,
    });
  }

  /* ------------------------------------------------- hooks from the hero */

  onFlip(back: boolean): void {
    runStats.flips += 1;
    const wasBoosting = this.combo.boosting;
    const boosted = this.combo.flip();
    audio.sfx('flip', { pitch: back ? 0.85 : 1 });
    const player = this.player;
    this.fx.floatText(
      player.x,
      player.y - 34,
      back ? 'BACKFLIP!' : 'FLIP!',
      back ? '#ffb4f0' : '#9be7ff',
      18,
      300,
    );
    if (boosted) {
      if (!wasBoosting) audio.sfx('boost');
      this.fx.floatText(
        player.x,
        player.y - 58,
        `COMBO x${this.combo.chain}  SPEED BOOST!`,
        '#ffd166',
        15,
        500,
      );
    }
  }

  onPlayerLanded(_impactVy: number): void {
    for (const listener of this.landListeners) listener(this.player.x, this.player.y);
  }

  /** Aeroplane exhaust. */
  smokePuff(x: number, y: number): void {
    if (!this.smoke) {
      this.smoke = this.add.particles(0, 0, ART.smoke, {
        lifespan: 800,
        speedX: { min: -70, max: -20 },
        speedY: { min: -18, max: 18 },
        scale: { start: 0.7, end: 2.2 },
        alpha: { start: 0.6, end: 0 },
        emitting: false,
      });
      this.smoke.setDepth(DEPTH.player - 2);
    }
    this.smoke.emitParticleAt(x, y, 1);
  }

  /** Bicycle tyre mark on the ground. */
  skidMark(x: number, y: number): void {
    const mark = this.add.rectangle(x, y - 1, 12, 3, 0x2b3442, 0.55).setDepth(DEPTH.tiles + 2);
    this.tweens.add({ targets: mark, alpha: 0, duration: 1300, onComplete: () => mark.destroy() });
  }

  /** Static speaks over the radio (shown by the HUD). `ai` marks a model-written line. */
  say(text: string, unease = this.unease, ai = false): void {
    audio.sfx('radio', { volume: 0.6 });
    bus.emit('radio', { text, unease, ai });
  }

  setCheckpoint(x: number, y: number): void {
    runStats.checkpoint = { x, y };
    audio.sfx('checkpoint');
    const healed = gameState.gainLife();
    bus.emit('toast', { text: healed ? 'Checkpoint!  +1 life' : 'Checkpoint!' });
  }

  /* ---------------------------------------------------------------- chase */

  startChase(kind: ChaseKind, endXPx: number): void {
    if (this.chaser || this.finished || this.dying) return;
    this.chaser = new Chaser(this, kind, endXPx);
    // Pull the camera back, and let it lead: more road ahead, the hunter
    // still in the corner of the eye.
    const cam = this.cameras.main;
    cam.zoomTo(0.88, 700, 'Sine.easeInOut');
    cam.setFollowOffset(-70, 0);
  }

  onChaseEnded(chaser: Chaser, escaped = false): void {
    if (this.chaser !== chaser) return;
    const kind = chaser.kind;
    this.chaser = null;
    const cam = this.cameras.main;
    cam.setFollowOffset(0, 0);
    if (!this.endingStarted) audio.setMusic(this.mood?.music ?? null, 1500);

    const live = escaped && !this.finished && !this.dying && !this.endingStarted;
    if (!live) {
      cam.zoomTo(1, 900, 'Sine.easeInOut');
      return;
    }
    storyMemory.mark(kind === 'wolf' ? 'escaped_wolves' : 'escaped_shadow');
    this.escapeMoment(kind);
  }

  /**
   * The escape: for half a second the world slows, the camera punches in on
   * the hero, and then lets go.
   */
  private escapeMoment(kind: ChaseKind): void {
    const cam = this.cameras.main;
    const player = this.player;
    this.physics.world.timeScale = 2.4; // Arcade: above 1 is slower
    this.tweens.timeScale = 0.45;
    this.anims.globalTimeScale = 0.45;
    cam.zoomTo(1.16, 260, 'Cubic.easeOut');
    this.fx.flash(kind === 'wolf' ? 0xfff3b0 : 0xd9ccff, 160);
    audio.sfx('closeCall', { pitch: 0.7 });
    this.fx.floatText(
      player.x,
      player.y - 74,
      'ESCAPED!',
      kind === 'wolf' ? '#b7f0c8' : '#d9ccff',
      34,
      1100,
    );
    this.fx.sparkle(player.x, player.y - 10, 0xffffff, 16);
    this.time.delayedCall(620, () => {
      this.restoreTime();
      cam.zoomTo(1, 1000, 'Sine.easeInOut');
    });
  }

  private restoreTime(): void {
    // Also called while the scene shuts down, when the physics world is already gone.
    if (this.physics?.world) this.physics.world.timeScale = 1;
    if (this.tweens) this.tweens.timeScale = 1;
    if (this.anims) this.anims.globalTimeScale = 1;
  }

  closeCall(): void {
    runStats.closeCalls += 1;
    gameState.addScore(100);
    audio.sfx('closeCall');
    const player = this.player;
    this.fx.floatText(player.x, player.y - 60, 'CLOSE CALL!', '#fff3b0', 26, 600);
    this.fx.flash(0xffffff, 90);
    // A beat of hit-stop and a ring of sparks where the jaws shut.
    this.fx.freeze(70);
    this.fx.sparkle(player.x - player.direction * 20, player.y, 0xfff3b0, 12);
  }

  /* ----------------------------------------------------------------- race */

  startRace(finishXPx: number, rivals: number): void {
    if (this.race || this.finished || this.dying) return;
    this.race = new RaceManager(this, finishXPx, rivals);
  }

  onRaceEnded(race: RaceManager): void {
    if (this.race !== race) return;
    this.race = null;
    if (runStats.racePlace !== null) {
      storyMemory.mark(runStats.racePlace === 1 ? 'won_race' : 'lost_race');
    }
  }

  /* --------------------------------------------------------------- ghosts */

  /**
   * Earlier attempts at this level, replayed where they really happened.
   * Only runs that started from this same spawn point are shown, so a ghost
   * always begins beside the player.
   */
  private spawnEchoes(spawnX: number): void {
    const runs = ghosts
      .runs()
      .filter(
        (run) => run.levelId === this.levelDef.id && Math.abs(ghostStartX(run) - spawnX) < 160,
      )
      .slice(-3);
    for (const run of runs) {
      this.echoes.push(new GhostActor(this, run, { alpha: 0.22 }));
    }
  }

  /**
   * The final twist: every recorded run of this level walks into the hall.
   *
   * If earlier runs were stored they are replayed. If none exist (a flawless
   * first attempt) the only recording is the run in progress, and the hall
   * shows exactly that one — the game never invents ghosts.
   */
  playEnding(): void {
    if (this.endingStarted || this.finished || this.dying) return;
    this.endingStarted = true;
    this.chaser?.leave(false);
    storyMemory.mark('saw_echoes');

    const hallX = this.player.x;
    const goalX = this.level.goal?.x ?? hallX + 600;
    const stored = ghosts.runs().filter((run) => run.levelId === this.levelDef.id);
    const onlyThisRun = stored.length === 0;
    const runs = onlyThisRun ? [ghosts.current()] : stored;

    audio.setMusic(null, 900);
    audio.startLoop('wind', 0.5);
    this.cameras.main.zoomTo(1, 600);
    bus.emit('screen:glitch', { ms: 260 });
    audio.sfx('glitch');

    // The ghosts gather within one screen of where the hall begins.
    const span = Math.min(440, Math.max(120, goalX - hallX - 220));
    const first = hallX + 60;
    runs.forEach((run, i) => {
      const anchor = first + (span * (i + 0.5)) / runs.length;
      const tailMs = 9000;
      const count = Math.floor(run.pts.length / 4);
      const fromMs = Math.max(0, (count - 1) * 100 - tailMs);
      this.time.delayedCall(500 + i * 450, () => {
        if (this.finished) return;
        this.echoes.push(
          new GhostActor(this, run, {
            fromMs,
            dx: anchor - ghostEndX(run),
            xScale: 0.07,
            loop: true,
            alpha: 0.62,
            tint: 0xd9ccff,
            aura: true,
          }),
        );
      });
    });

    const caption = onlyThisRun
      ? 'ECHO: this run. The only one recorded... so far.'
      : `ECHOES: ${runs.length} recorded run${runs.length === 1 ? '' : 's'} of this canyon. All of them yours.`;
    const label = this.add
      .text(first + span / 2, this.player.y - 150, caption, {
        fontFamily: GAME.MONO,
        fontSize: '14px',
        color: '#d9ccff',
        backgroundColor: '#0b0f18cc',
        padding: { x: 10, y: 6 },
        align: 'center',
        wordWrap: { width: 380 },
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.effects)
      .setAlpha(0);
    this.tweens.add({ targets: label, alpha: 1, duration: 900, delay: 1400 });
    this.say('You have done this before...', 1);
    this.time.delayedCall(4200, () => {
      if (!this.finished) this.say('I remember this place. I remember you. Every time.', 1);
    });
  }

  /**
   * Level 5, the last chamber: the truth.
   *
   * The hero stops. Every run recorded on this device — the pines, the
   * canyon, the archive, and the run in progress — walks in as a ghost. The
   * Observer and Static say the four lines the whole story was heading for,
   * the chamber fades to the closing card, and the level completes.
   *
   * It lasts about fifteen seconds and E / Enter / Space skips straight to
   * the results. Nothing here is invented: with no stored runs, the only
   * ghost is the run that just happened.
   */
  playFinale(): void {
    if (this.endingStarted || this.finished || this.dying) return;
    this.endingStarted = true;
    this.cutscene = true;
    this.finaleSkippableAt = this.time.now + 400;
    input.clearTransient();
    bus.emit('dialogue:close', {});
    bus.emit('cinema', { on: true });

    const player = this.player;
    const cam = this.cameras.main;
    const floorY = player.body.bottom;
    const here = player.x;
    cam.zoomTo(1.1, 1400, 'Sine.easeInOut');
    bus.emit('screen:glitch', { ms: 220 });
    audio.sfx('glitch', { volume: 0.6 });

    let ended = false;
    const end = (): void => {
      if (ended) return;
      ended = true;
      for (const timer of this.finaleTimers) timer.remove();
      this.finaleTimers = [];
      this.finaleEnd = undefined;
      storyMemory.mark('heard_truth');
      bus.emit('dialogue:close', {});
      this.cutscene = false;
      this.completeLevel();
    };
    this.finaleEnd = end;
    const at = (ms: number, run: () => void): void => {
      this.finaleTimers.push(
        this.time.delayedCall(ms, () => {
          if (!ended && !this.finished) run();
        }),
      );
    };

    // --- the ghosts: real recordings only ---------------------------------
    const stored = ghosts.runs().slice(-6);
    const current = ghosts.current();
    const runs = [...stored, ...(current.pts.length >= 48 ? [current] : [])];
    const span = 560;
    runs.forEach((run, i) => {
      const anchor = here - 250 + (span * (i + 0.5)) / runs.length;
      const count = Math.floor(run.pts.length / 4);
      const fromMs = Math.max(0, (count - 1) * 100 - 9000);
      at(300 + i * 320, () => {
        this.echoes.push(
          new GhostActor(this, run, {
            fromMs,
            dx: anchor - ghostEndX(run),
            xScale: 0.07,
            // Runs come from three different levels; keep them on this floor.
            yClamp: { min: floorY - 210, max: floorY - 12 },
            loop: true,
            alpha: 0.6,
            tint: run.levelId === '1-3' ? 0xbfe9ff : run.levelId === '1-4' ? 0xd9ccff : 0x9be7ff,
            aura: true,
          }),
        );
      });
    });
    const names = [...new Set(runs.map((run) => getLevel(run.levelId)?.name ?? run.levelId))];
    const caption =
      runs.length === 0
        ? 'No run was recorded on this device.'
        : `${runs.length} recorded run${runs.length === 1 ? '' : 's'}  ·  ${names.join('  ·  ')}\nAll of them yours.`;
    const label = this.add
      .text(here + 30, floorY - 250, caption, {
        fontFamily: GAME.MONO,
        fontSize: '13px',
        color: '#bfe9ff',
        backgroundColor: '#0b0f18cc',
        padding: { x: 10, y: 6 },
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(DEPTH.effects)
      .setAlpha(0);
    this.tweens.add({ targets: label, alpha: 1, duration: 800, delay: 1500 });

    // --- the Observer and Static -----------------------------------------
    const observer = new Observer(this, here + 120, floorY - this.level.tileSize / 2, {
      beat: 'l5-truth',
      intent: 'The final truth.',
      form: 'truth',
      lines: [],
      mode: 'cine',
      leave: false,
    });
    observer.face(here);
    const observerSays = (text: string): void => {
      observer.setTalking(true);
      audio.sfx('npcTalk');
      bus.emit('dialogue', {
        name: OBSERVER_NAME,
        text,
        ai: false,
        more: false,
        tone: 'truth',
        auto: true,
      });
    };

    at(900, () => observer.appear());
    at(1900, () => observerSays('You were never racing against them.'));
    at(4700, () => observerSays('You were racing against yourself.'));
    at(7400, () => {
      observer.setTalking(false);
      this.say('I remember now.', 0.2);
    });
    at(9700, () => this.say('Every road. Every race. Every time.', 0.2));
    at(12200, () => {
      // The chamber lets go: everything fades into the last card.
      audio.sfx('memory');
      audio.setMusic(null, 2600);
      cam.zoomTo(1.2, 3200, 'Sine.easeIn');
      this.tweens.add({ targets: observer, alpha: 0, duration: 1600 });
      bus.emit('cinema', { on: true, card: FINAL_CARD });
    });
    at(16400, end);
  }

  /* ----------------------------------------------------------------- mood */

  private setupColourDrain(): void {
    if (this.levelDef.theme !== 'canyon') return;
    try {
      if (this.game.renderer.type === Phaser.WEBGL) {
        this.drain = this.cameras.main.postFX.addColorMatrix();
      }
    } catch {
      this.drain = undefined; // Canvas renderer: the purple tint does the job.
    }
  }

  private updateMood(time: number, force: boolean): void {
    const def = this.levelDef;
    const mood = blendMood(def.mood, this.player.x / this.level.tileSize);
    this.mood = mood;
    if (!mood) return;

    this.unease = mood.unease;
    this.cameras.main.setBackgroundColor(mood.sky);

    if (mood.index !== this.moodIndex) {
      this.moodIndex = mood.index;
      // A chase owns the soundtrack while it lasts.
      if (!this.chaser && !this.endingStarted) audio.setMusic(mood.music, 1600);
      const key = `zone:${mood.index}`;
      if (mood.label && !runStats.seen.has(key)) {
        runStats.seen.add(key);
        this.fx.banner(mood.label, '#ffffff');
      }
    }

    if (force || time >= this.moodEmitAt) {
      this.moodEmitAt = time + 120;
      // Snow turns to embers near a fire.
      const ember = emberLevel(this.player.x, this.fireSpots);
      const snow = (def.snow ?? 0) * (1 - ember);
      bus.emit('screen:mood', {
        tint: mood.tint,
        alpha: mood.tintAlpha,
        snow,
        ember,
        unease: mood.unease,
      });
    }

    // Colours drain away as the canyon gets worse.
    if (this.drain) {
      const amount = Math.round(mood.unease * 100) / 100;
      if (amount !== this.drainNow) {
        this.drainNow = amount;
        this.drain.saturate(-0.6 * amount);
      }
    }

    // Occasional glitch once things are clearly wrong.
    if (def.theme === 'canyon' && mood.unease > 0.5 && !this.endingStarted) {
      if (this.glitchAt === 0) this.glitchAt = time + 5000;
      if (time >= this.glitchAt) {
        this.glitchAt = time + 6000 + Math.random() * 8000 * (1.4 - mood.unease);
        bus.emit('screen:glitch', { ms: 140 + Math.random() * 120 });
        audio.sfx('glitch', { volume: 0.5 });
      }
    }
  }

  /* ------------------------------------------------------------- state */

  /** The hero dropped out of the bottom of the level. */
  private fellOut(): void {
    if (this.dying || this.finished) return;
    // Some gaps are a puzzle, not just a hole: name what was really missed.
    const col = this.player.x / this.level.tileSize;
    const cause = this.pitCauses.find((z) => col >= z.x0 && col <= z.x1)?.cause ?? 'pit';
    if (!this.power.useLifebuoy()) {
      this.killPlayer(cause);
      return;
    }
    this.noteFailure(cause);

    // Lifebuoy: no life lost. Back to the last safe ground with a splash.
    const player = this.player;
    const pitX = player.x;
    const safe = player.lastSafe;
    this.fx.splash(pitX, this.level.heightPx - 8);
    player.body.reset(safe.x, safe.y - 10);
    player.grantInvuln(this.time.now, 1800);
    this.chaser?.backOff();
    input.clearTransient();

    audio.sfx('saved');
    this.fx.flash(0x9be7ff, 220);
    this.fx.banner('SAVED!', '#9be7ff');
    this.fx.floatText(safe.x, safe.y - 50, 'SAVED!', '#9be7ff', 30, 800);
    this.fx.splash(safe.x, safe.y + 12);
    const ring = this.add
      .image(safe.x, safe.y, ART.iconLifebuoy)
      .setDepth(DEPTH.effects)
      .setScale(1);
    this.tweens.add({
      targets: ring,
      scale: 4,
      alpha: 0,
      angle: 180,
      duration: 700,
      onComplete: () => ring.destroy(),
    });
    this.emitPower();
  }

  private killPlayer(cause?: FailCause): void {
    if (this.dying || this.finished) return;
    this.dying = true;
    if (cause) this.noteFailure(cause);

    runStats.deaths += 1;
    ghosts.finish('death');
    this.chaser?.leave(false);
    audio.stopAllLoops();
    audio.sfx('death');

    this.player.kill();
    const alive = gameState.loseLife();
    this.cameras.main.shake(140, 0.009);

    this.time.delayedCall(780, () => {
      if (alive) this.scene.restart({ levelId: this.levelDef.id, respawn: true });
      else this.finishRun('gameover');
    });
  }

  private gameOver(): void {
    if (this.finished) return;
    this.dying = true;
    this.chaser?.leave(false);
    audio.stopAllLoops();
    this.player.kill();
    this.time.delayedCall(700, () => this.finishRun('gameover'));
  }

  private completeLevel(): void {
    if (this.finished || this.dying) return;
    this.finished = true;
    const def = this.levelDef;

    this.player.body.setVelocity(0, 0);
    this.player.body.enable = false;
    this.chaser?.leave(false);
    audio.stopAllLoops();
    ghosts.finish('complete');

    save.recordBest(def.id, {
      coins: gameState.levelCoins,
      score: gameState.score,
    });

    const next = nextLevel(def.id);
    if (next) save.unlock(next.id);

    // The medal comes straight from this attempt's real statistics.
    if (def.medal) {
      const medal = calcMedal(
        {
          timeMs: runStats.timeMs,
          deaths: runStats.deaths,
          coinRatio: runStats.totalCoins > 0 ? runStats.coins / runStats.totalCoins : 1,
        },
        def.medal,
      );
      this.medal = medal;
      progress.record(def.id, medal, runStats.timeMs);
    }
    // Level 4's hall of echoes and Level 5's final memory both leave a mark
    // on the title screen.
    if (def.echoes || def.finale) progress.markEndingSeen();
    storyMemory.complete(levelNumber(def.id));

    bus.emit('level:complete', {
      levelId: def.id,
      coins: gameState.levelCoins,
      score: gameState.score,
      lives: gameState.lives,
    });

    audio.sfx('win');
    this.fx.burst(this.player.x, this.player.y - 24, 0x7ef2d0, 18);
    this.cameras.main.flash(180, 255, 255, 255);

    this.time.delayedCall(550, () => this.finishRun('complete'));
  }

  private finishRun(outcome: RunResult['outcome']): void {
    if (this.finished && outcome === 'gameover') return;
    this.finished = true;
    if (outcome === 'gameover') audio.sfx('lose');

    const result: RunResult = {
      outcome,
      levelId: this.levelDef.id,
      coins: gameState.coins,
      score: gameState.score,
      lives: outcome === 'gameover' ? 0 : gameState.lives,
      stats: { ...runStats.snapshot(), medal: outcome === 'complete' ? this.medal : undefined },
      completedLevels: storyMemory.completedLevels,
    };

    this.scene.stop(SCENES.HUD);
    this.scene.start(SCENES.RESULT, result);
  }

  private pauseGame(): void {
    if (this.finished || this.dying) return;
    this.scene.pause();
    this.scene.launch(SCENES.PAUSE, { levelId: this.levelDef.id });
  }

  private onPaused(): void {
    audio.stopAllLoops();
  }

  private onResumed(): void {
    input.clearTransient();
    if (this.power.ride === 'plane') audio.startLoop('engine', 0.6);
    this.chaser?.resumeAudio();
    if (this.endingStarted) audio.startLoop('wind', 0.5);
  }

  /* -------------------------------------------------------- platform ride */

  /**
   * Carry whoever stands on a moving platform by its per-frame motion.
   *
   * We cannot use `platform.body.deltaX()` here: Arcade resets its delta after
   * the physics step, so by the time the scene's `update` runs it is always 0.
   * Instead we remember where each platform was last frame and move the rider
   * by the difference.
   */
  private carryRiders(): void {
    const body = this.player.body;
    const seen = new Set<MovingPlatform>();

    for (const child of this.groups.platforms.getChildren()) {
      const platform = child as MovingPlatform;
      const platformBody = platform.body;
      if (!platformBody || !platformBody.enable) continue;

      seen.add(platform);
      const prev = this.platformPrev.get(platform);
      const dx = prev ? platform.x - prev.x : 0;
      const dy = prev ? platform.y - prev.y : 0;
      this.platformPrev.set(platform, { x: platform.x, y: platform.y });
      if (dx === 0 && dy === 0) continue;

      if (!body.blocked.down) continue;
      if (Math.abs(body.bottom - platformBody.top) > 8) continue;
      if (body.right <= platformBody.left || body.left >= platformBody.right) continue;

      this.player.x += dx;
      this.player.y += dy;
    }

    for (const platform of this.platformPrev.keys()) {
      if (!seen.has(platform)) this.platformPrev.delete(platform);
    }
  }
}
