import Phaser from 'phaser';
import { SIGNAL, signalSolid, signalState } from '@/systems/signal';
import type { FailCause } from '@/ai/hints';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { PLAYER_SPEC } from '@/content/player';
import { GhostActor, ghostEndX } from '@/entities/world/Ghosts';
import type { Danger } from '@/entities/world/Hazards';
import type { Touchable } from '@/entities/world/Triggers';
import { ensureAnim, tileFloor } from '@/entities/world/util';
import { getLevel } from '@/levels/worlds';
import { audio } from '@/systems/Audio';
import type { Light } from '@/systems/DepthFx';
import { ghosts } from '@/systems/GhostRecorder';
import { runStats } from '@/systems/RunStats';
import type { GameScene } from '@/scenes/GameScene';

/**
 * Everything that only exists in Level 5, the memory archive: Memory Cores,
 * the gate they open, platforms that fade or switch with a signal, two energy
 * hazards, and the windows that replay your recorded runs.
 */

/** Blue, violet, gold: one colour per core, shared by the HUD and the gate. */
export const CORE_COLORS = [0x6cd8ff, 0xb48cff, 0xffd166] as const;

export function coreColor(id: number): number {
  return CORE_COLORS[(Math.max(1, id) - 1) % CORE_COLORS.length];
}

/** True while the hero is standing on top of `body`. */
function standingOn(scene: GameScene, body: Phaser.Physics.Arcade.Body): boolean {
  const hero = scene.player?.body;
  if (!hero || !hero.blocked.down) return false;
  if (Math.abs(hero.bottom - body.top) > 6) return false;
  return hero.right > body.left && hero.left < body.right;
}

/* ----------------------------------------------------------- memory core */

/** One of the three Memory Cores. Touch it to carry it; a respawn keeps it. */
export class MemoryCore extends Phaser.Physics.Arcade.Sprite implements Touchable {
  declare body: Phaser.Physics.Arcade.StaticBody;
  readonly coreId: number;
  private taken = false;
  private light: Light;
  private ring: Phaser.GameObjects.Arc;

  constructor(scene: GameScene, x: number, y: number, id: number) {
    super(scene, x, y, ART.memoryCore, 0);
    this.coreId = id;
    const color = coreColor(id);
    this.setScale(1.25);
    scene.add.existing(this);
    scene.physics.add.existing(this, true);
    scene.groups.triggers.add(this);
    this.setDepth(DEPTH.items + 1).setTint(color);
    // Generous: brushing past it is enough.
    this.body.setSize(34, 46);

    ensureAnim(scene, 'core-spin', ART.memoryCore, [0, 1, 2, 3], 7);
    this.play('core-spin');

    this.ring = scene.add
      .circle(x, y, 22)
      .setStrokeStyle(2, color, 0.7)
      .setDepth(DEPTH.items)
      .setBlendMode(Phaser.BlendModes.ADD);
    scene.tweens.add({
      targets: this.ring,
      scale: 1.5,
      alpha: 0,
      duration: 1100,
      repeat: -1,
      ease: 'Sine.easeOut',
    });
    scene.tweens.add({
      targets: this,
      y: y - 7,
      duration: 900,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.light = scene.dfx.addLight({ x, y, radius: 170, color, power: 0.95, flicker: 0.1 });
    this.once('destroy', () => {
      this.ring.destroy();
      this.light.dead = true;
    });

    scene.registerCore();
    // Already carried (we respawned after picking it up): nothing left here.
    if (runStats.cores.has(this.key)) this.hide();
  }

  get key(): string {
    return `core-${this.coreId}`;
  }

  private hide(): void {
    this.taken = true;
    this.setVisible(false);
    this.ring.setVisible(false);
    this.light.power = 0;
    this.body.enable = false;
  }

  onPlayer(scene: GameScene): void {
    if (this.taken) return;
    const { x, y } = this;
    this.hide();
    scene.collectCore(this.coreId, x, y);
  }
}

/* ------------------------------------------------------------------ gate */

/**
 * The final gate. It is a wall until every Memory Core is carried, then it
 * opens with a rumble. Its three sockets light up as the cores are found.
 */
export class ArchiveGate extends Phaser.GameObjects.Image implements Touchable {
  private wall: Phaser.GameObjects.Rectangle;
  private sockets: Phaser.GameObjects.Arc[] = [];
  private isOpen = false;
  private saidAt = 0;
  private light: Light;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y), ART.archiveGate);
    scene.add.existing(this);
    this.setOrigin(0.5, 1).setDepth(DEPTH.items + 2);

    // The part that actually blocks the way: one tall invisible wall.
    const height = 320;
    this.wall = scene.add.rectangle(x, this.y - height / 2, 30, height, 0x000000, 0);
    scene.physics.add.existing(this.wall, true);
    scene.level.solids.add(this.wall);

    // A sensor just in front, so the gate can say what it is waiting for.
    scene.physics.add.existing(this, true);
    const body = this.body as Phaser.Physics.Arcade.StaticBody;
    body.setSize(120, 160);
    body.setOffset(-78, 0);
    scene.groups.triggers.add(this);

    for (let i = 0; i < 3; i++) {
      const socket = scene.add
        .circle(x, this.y - 160 + 40 + i * 40, 6, 0x1b2244, 1)
        .setStrokeStyle(1, 0x6cd8ff, 0.5)
        .setDepth(DEPTH.items + 3);
      this.sockets.push(socket);
    }
    this.light = scene.dfx.addLight({
      x,
      y: this.y - 80,
      radius: 170,
      color: 0x6cd8ff,
      power: 0.6,
    });
    this.once('destroy', () => {
      this.sockets.forEach((socket) => socket.destroy());
      this.light.dead = true;
    });

    scene.coreListeners.push((_count, justNow) => this.refresh(justNow));
    scene.events.once('update', () => this.refresh(false));
  }

  get opened(): boolean {
    return this.isOpen;
  }

  private refresh(animate: boolean): void {
    const scene = this.scene as GameScene;
    this.sockets.forEach((socket, i) => {
      const lit = runStats.cores.has(`core-${i + 1}`);
      socket.setFillStyle(lit ? coreColor(i + 1) : 0x1b2244, 1);
      socket.setScale(lit ? 1.25 : 1);
    });
    const ready = runStats.coresTotal > 0 && runStats.cores.size >= runStats.coresTotal;
    if (!ready || this.isOpen) return;
    this.isOpen = true;
    if (animate) this.openUp(scene);
    else this.clearWay();
  }

  private clearWay(): void {
    (this.wall.body as Phaser.Physics.Arcade.StaticBody).enable = false;
    this.setAlpha(0.18);
    this.sockets.forEach((socket) => socket.setAlpha(0.3));
    this.light.power = 0.3;
  }

  private openUp(scene: GameScene): void {
    scene.onGateOpening(this.x, this.y - 80);
    scene.tweens.add({
      targets: this,
      x: this.x + 2,
      duration: 50,
      yoyo: true,
      repeat: 14,
    });
    scene.tweens.add({
      targets: this,
      alpha: 0.18,
      scaleY: 0.2,
      duration: 900,
      delay: 600,
      ease: 'Cubic.easeIn',
    });
    scene.tweens.add({
      targets: this.sockets,
      y: this.y - 168,
      alpha: 0.3,
      duration: 900,
      delay: 600,
      ease: 'Cubic.easeIn',
    });
    scene.time.delayedCall(1300, () => {
      (this.wall.body as Phaser.Physics.Arcade.StaticBody).enable = false;
      this.light.power = 0.3;
      scene.fx.sparkle(this.x, this.y - 60, 0x9be7ff, 18);
    });
  }

  onPlayer(scene: GameScene): void {
    if (this.isOpen) return;
    const now = scene.time.now;
    if (now < this.saidAt) return;
    this.saidAt = now + 2600;
    const have = runStats.cores.size;
    const need = runStats.coresTotal;
    audio.sfx('block', { volume: 0.5, pitch: 0.7 });
    scene.fx.floatText(
      this.x - 30,
      this.y - 120,
      `SEALED   ${have} / ${need} MEMORY CORES`,
      '#9be7ff',
      15,
      1400,
    );
    bus.emit('toast', {
      text: `The gate needs all ${need} Memory Cores. You carry ${have}. They are back along the path.`,
    });
  }
}

/* --------------------------------------------------------- fade platform */

const FADE = { warnMs: 700, goneMs: 1700 } as const;

/**
 * A pane of glass. It holds until you land on it, blinks a warning, and is
 * gone. It comes back a moment later, so a missed jump can be tried again.
 */
export class FadePlatform extends Phaser.Physics.Arcade.Image {
  declare body: Phaser.Physics.Arcade.Body;
  private phase: 'solid' | 'warn' | 'gone' = 'solid';
  private until = 0;
  private light: Light;

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, y, ART.fadePlatform);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTH.platforms);
    // Join the group first: it resets body defaults (see MovingPlatform).
    scene.groups.platforms.add(this);
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    this.body.setSize(96, 16);
    this.body.setOffset(0, 2);
    this.light = scene.dfx.addLight({ x, y, radius: 110, color: 0x9be7ff, power: 0.6, glow: 0.5 });
    this.once('destroy', () => (this.light.dead = true));
    scene.tickers.push((time) => this.tick(scene, time));
  }

  private tick(scene: GameScene, time: number): void {
    if (!this.active) return;
    if (this.phase === 'solid') {
      if (standingOn(scene, this.body)) {
        this.phase = 'warn';
        this.until = time + FADE.warnMs;
        audio.sfx('platformFade');
      }
      return;
    }
    if (this.phase === 'warn') {
      this.setAlpha(0.45 + 0.55 * Math.abs(Math.sin(time / 45)));
      if (time >= this.until) {
        this.phase = 'gone';
        this.until = time + FADE.goneMs;
        this.body.enable = false;
        this.setAlpha(0.1);
        this.light.power = 0.1;
        scene.fx.sparkle(this.x, this.y, 0x9be7ff, 8);
      }
      return;
    }
    if (time >= this.until) {
      this.phase = 'solid';
      this.body.enable = true;
      this.setAlpha(1);
      this.light.power = 0.6;
    }
  }
}

/* ------------------------------------------------------- signal platform */

/**
 * A platform that is only there while its half of the signal is lit. Two
 * groups take turns (group 0, then group 1). When the next one lights up,
 * yours blinks for a moment and is gone: that blink is the cue to jump.
 */
export class SignalPlatform extends Phaser.Physics.Arcade.Sprite {
  declare body: Phaser.Physics.Arcade.Body;
  private light: Light;
  private lit = true;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    private group: 0 | 1,
    private periodMs: number,
  ) {
    super(scene, x, y, ART.signalPlatform, 1);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTH.platforms).setTint(0xffd166);
    scene.groups.platforms.add(this);
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    this.body.setSize(64, 14);
    this.body.setOffset(0, 1);
    this.light = scene.dfx.addLight({ x, y, radius: 100, color: 0xffd166, power: 0.6, glow: 0.5 });
    this.once('destroy', () => (this.light.dead = true));
    scene.tickers.push(() => this.tick(scene));
    this.tick(scene);
  }

  private tick(scene: GameScene): void {
    if (!this.active) return;
    // Run time, not wall time: the pattern pauses with the game.
    const { on, fading } = signalSolid(this.group, runStats.timeMs, this.periodMs);
    if (on !== this.lit) {
      this.lit = on;
      this.body.enable = on;
      this.setFrame(on ? 1 : 0);
      this.light.power = on ? 0.6 : 0.08;
    }
    const blink = fading ? 0.35 + 0.65 * Math.abs(Math.sin(scene.time.now / 40)) : 1;
    this.setAlpha(on ? blink : 0.55);
  }
}

/** The lamp that shows the pattern: bright for group 0, dim for group 1. */
export class SignalLamp extends Phaser.GameObjects.Sprite {
  private shown: 0 | 1 = 0;
  private light: Light;

  constructor(scene: GameScene, x: number, y: number, periodMs: number) {
    super(scene, x, tileFloor(y), ART.signalLamp, 1);
    scene.add.existing(this);
    this.setOrigin(0.5, 1).setDepth(DEPTH.items).setScale(1.5).setTint(0xffd166);
    this.light = scene.dfx.addLight({
      x,
      y: this.y - 26,
      radius: 110,
      color: 0xffd166,
      power: 0.8,
    });
    this.once('destroy', () => (this.light.dead = true));
    scene.tickers.push(() => {
      if (!this.active) return;
      const state = signalState(runStats.timeMs, periodMs);
      if (state.active !== this.shown) {
        this.shown = state.active;
        this.setFrame(state.active === 0 ? 1 : 0);
        this.light.power = state.active === 0 ? 0.8 : 0.15;
        // The ping is the beat to cross on. Only when you can see the lamp.
        if (Math.abs(scene.player.x - x) < 620) {
          audio.sfx('signal', { pitch: state.active === 0 ? 1 : 0.75 });
        }
      }
    });
  }
}

/* ------------------------------------------------------------ energy beam */

/**
 * A low beam with a curtain of energy above it. Too tall to jump: slide
 * under it (hold DOWN while running), or flip straight through.
 */
export class Beam extends Phaser.Physics.Arcade.Image implements Danger {
  declare body: Phaser.Physics.Arcade.Body;
  readonly cause: FailCause = 'beam';

  constructor(scene: GameScene, x: number, y: number) {
    const floor = tileFloor(y);
    super(scene, x, floor - 25, ART.beam);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.dangers.add(this);
    this.setDepth(DEPTH.hazards + 1);
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    // From just above a sliding hero's head to far higher than any jump.
    const height = 250;
    this.body.setSize(40, height);
    this.body.setOffset(12, 18 - height);

    const curtain = scene.add
      .rectangle(x, floor - 17 - height / 2, 30, height, 0xff5ad0, 0.2)
      .setDepth(DEPTH.hazards)
      .setBlendMode(Phaser.BlendModes.ADD);
    const core = scene.add
      .rectangle(x, floor - 17 - height / 2, 4, height, 0xffc4f0, 0.5)
      .setDepth(DEPTH.hazards)
      .setBlendMode(Phaser.BlendModes.ADD);
    scene.tweens.add({
      targets: [curtain, core],
      alpha: '*=0.45',
      duration: 420,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    const light = scene.dfx.addLight({
      x,
      y: floor - 40,
      radius: 120,
      color: 0xff5ad0,
      power: 0.7,
      flicker: 0.12,
    });
    this.once('destroy', () => {
      curtain.destroy();
      core.destroy();
      light.dead = true;
    });
  }

  harmful(): boolean {
    return true;
  }
}

/* --------------------------------------------------------------- firewall */

/**
 * A wall of digital fire, taller than a single jump. Jump and then jump
 * again: the flip carries you through (or over) it. Deliberately forgiving:
 * once the second jump is spent, the wall cannot burn the hero until they
 * land, so an early or a late flip both work.
 */
export class Firewall extends Phaser.Physics.Arcade.Sprite implements Danger {
  declare body: Phaser.Physics.Arcade.Body;
  readonly cause: FailCause = 'firewall';

  constructor(scene: GameScene, x: number, y: number) {
    super(scene, x, tileFloor(y) - 64, ART.firewall, 0);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    scene.groups.dangers.add(this);
    this.setDepth(DEPTH.hazards + 1).setBlendMode(Phaser.BlendModes.ADD);
    this.body.setAllowGravity(false);
    this.body.setImmovable(true);
    this.body.setSize(12, 122);
    this.body.setOffset(6, 6);
    ensureAnim(scene, 'firewall-burn', ART.firewall, [0, 1, 2], 10);
    this.play({ key: 'firewall-burn', startFrame: Math.floor(Math.random() * 3) });
    const light = scene.dfx.addLight({
      x,
      y: this.y,
      radius: 150,
      color: 0xb48cff,
      power: 0.8,
      flicker: 0.2,
    });
    this.once('destroy', () => (light.dead = true));
  }

  harmful(): boolean {
    return !(this.scene as GameScene).player.flipAirborne;
  }
}

/* ------------------------------------------------------------------ decor */

/**
 * A drifting shard of memory with a picture from an earlier level inside.
 * Most are scenery, out of reach. The brighter ones (`collect`) can be
 * touched: a small collection for the first hall.
 */
export class MemoryFragment extends Phaser.GameObjects.Image implements Touchable {
  private taken = false;
  private light: Light;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    frame: number,
    private collectible = false,
  ) {
    super(scene, x, y, ART.fragment, ((frame % 6) + 6) % 6);
    scene.add.existing(this);
    this.setDepth(collectible ? DEPTH.items : DEPTH.items - 3)
      .setAlpha(collectible ? 1 : 0.7)
      .setScale(collectible ? 1.7 : 1.4);
    scene.tweens.add({
      targets: this,
      y: y - 9,
      angle: frame % 2 === 0 ? 7 : -7,
      duration: 1900 + (frame % 4) * 280,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut',
    });
    this.light = scene.dfx.addLight({
      x,
      y,
      radius: collectible ? 110 : 70,
      color: 0x9be7ff,
      power: collectible ? 0.75 : 0.4,
      glow: collectible ? 0.9 : 0.4,
    });
    this.once('destroy', () => (this.light.dead = true));

    if (!collectible) return;
    scene.physics.add.existing(this, true);
    (this.body as Phaser.Physics.Arcade.StaticBody).setSize(40, 44);
    scene.groups.triggers.add(this);
    scene.registerFragment();
    if (runStats.seen.has(this.key)) this.hide();
  }

  private get key(): string {
    return `fragment:${Math.round(this.x)}`;
  }

  private hide(): void {
    this.taken = true;
    this.setVisible(false);
    this.light.power = 0;
    (this.body as Phaser.Physics.Arcade.StaticBody).enable = false;
  }

  onPlayer(scene: GameScene): void {
    if (this.taken || !this.collectible) return;
    const { x, y } = this;
    runStats.seen.add(this.key);
    this.hide();
    scene.collectFragment(x, y);
  }
}

/** The big entrance arch, and the pillars that line the archive. */
export class ArchivePiece extends Phaser.GameObjects.Image {
  constructor(scene: GameScene, x: number, y: number, kind: 'arch' | 'pillar') {
    super(scene, x, tileFloor(y), kind === 'arch' ? ART.memoryArch : ART.pillar);
    scene.add.existing(this);
    this.setOrigin(0.5, 1).setDepth(kind === 'arch' ? DEPTH.items - 2 : DEPTH.tiles - 0.8);
    if (kind === 'arch') {
      this.setScale(1.5);
      const light = scene.dfx.addLight({
        x,
        y: this.y - 150,
        radius: 230,
        color: 0x6cd8ff,
        power: 0.8,
      });
      this.once('destroy', () => (light.dead = true));
    } else {
      this.setAlpha(0.85);
    }
  }
}

/* ----------------------------------------------------------- memory window */

/**
 * A window onto an earlier level. If a run of that level was recorded on
 * this device, its last seconds are replayed here as a ghost. If nothing was
 * recorded, the window says so and stays empty: no invented ghosts.
 */
export function spawnMemoryWindow(
  scene: GameScene,
  x: number,
  y: number,
  levelId: string,
): Phaser.GameObjects.GameObject {
  const floor = tileFloor(y);
  const name = getLevel(levelId)?.name ?? levelId;
  const run = ghosts
    .runs()
    .filter((candidate) => candidate.levelId === levelId)
    .at(-1);

  const frame = scene.add
    .rectangle(x, floor - 62, 150, 112, 0x6cd8ff, 0.05)
    .setStrokeStyle(1, 0x6cd8ff, run ? 0.5 : 0.22)
    .setDepth(DEPTH.items - 4);
  scene.add
    .text(
      x,
      floor - 126,
      run ? `MEMORY\n${name}\nyour recorded run` : `MEMORY\n${name}\nno run recorded here`,
      {
        fontFamily: GAME.MONO,
        fontSize: '10px',
        color: run ? '#9be7ff' : '#5f6f9c',
        align: 'center',
      },
    )
    .setOrigin(0.5, 1)
    .setDepth(DEPTH.items - 4);

  if (run) {
    const samples = Math.floor(run.pts.length / 4);
    const tailMs = 8000;
    const fromMs = Math.max(0, (samples - 1) * 100 - tailMs);
    // The recording's own floor height may differ from this spot.
    const endY = run.pts[(samples - 1) * 4 + 1] ?? floor;
    const actor = new GhostActor(scene, run, {
      fromMs,
      dx: x - ghostEndX(run),
      dy: floor - 14 - endY,
      xScale: 0.06,
      yClamp: { min: floor - 112, max: floor - 12 },
      loop: true,
      alpha: 0.5,
      tint: 0x9be7ff,
    });
    scene.tickers.push((_time, delta) => actor.update(delta));
    frame.once('destroy', () => actor.destroy());
  }
  return frame;
}

/* -------------------------------------------------------------- the guide */

interface TraceMove {
  x: number;
  move: 'slide' | 'flip';
}

/**
 * A pale outline that runs the obstacle course ahead of you, over and over,
 * showing where to slide and where to flip. It is a scripted guide, not one
 * of your recordings, and it is labelled as such.
 */
export class GuideTrace extends Phaser.GameObjects.Sprite {
  private t = 0;
  private label: Phaser.GameObjects.Text;

  constructor(
    scene: GameScene,
    x: number,
    y: number,
    private endX: number,
    private moves: TraceMove[],
  ) {
    super(scene, x, tileFloor(y) - 16, PLAYER_SPEC.texture, 0);
    scene.add.existing(this);
    this.setDepth(DEPTH.player - 3)
      .setTint(0x9be7ff)
      .setAlpha(0);
    this.play('player-run');
    this.label = scene.add
      .text(x, tileFloor(y) - 86, 'MEMORY TRACE  ·  a guide: follow its moves', {
        fontFamily: GAME.MONO,
        fontSize: '10px',
        color: '#9be7ff',
        backgroundColor: '#0b0f18aa',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0, 1)
      .setDepth(DEPTH.items - 2);
    this.once('destroy', () => this.label.destroy());

    const startX = x;
    const baseY = this.y;
    const speed = 235;
    const runMs = ((endX - startX) / speed) * 1000;
    scene.tickers.push((_time, delta) => {
      if (!this.active) return;
      const player = scene.player;
      // Only plays while you are there to watch it.
      const watching = player.x > startX - 520 && player.x < endX + 200;
      if (!watching) {
        this.setAlpha(0);
        this.t = 0;
        return;
      }
      this.t = (this.t + delta) % (runMs + 900);
      const px = startX + Math.min(this.t, runMs) * (speed / 1000);
      let py = baseY;
      let angle = 0;
      let squash = 1;
      for (const step of this.moves) {
        const d = px - step.x;
        if (step.move === 'slide' && Math.abs(d) < 46) {
          squash = 0.5;
          py = baseY + 8;
        }
        if (step.move === 'flip' && d > -105 && d < 105) {
          const k = (d + 105) / 210;
          py = baseY - Math.sin(k * Math.PI) * 150;
          angle = k * 720;
        }
      }
      const fade = this.t > runMs ? 1 - (this.t - runMs) / 900 : Math.min(1, this.t / 300);
      this.setPosition(px, py)
        .setAngle(angle)
        .setScale(1, squash)
        .setAlpha(0.5 * fade);
    });
  }
}

/* ------------------------------------------------------------- tally stone */

/**
 * A stone with one scratch for every run of this level that is stored on
 * this device. The number is real: it is the length of the ghost list.
 */
export function spawnTally(scene: GameScene, x: number, y: number): Phaser.GameObjects.GameObject {
  const floor = tileFloor(y);
  const count = ghosts.runs().filter((run) => run.levelId === scene.levelDef.id).length;
  const g = scene.add.graphics().setDepth(DEPTH.items - 2);
  g.fillStyle(0x2a2440, 1);
  g.fillRoundedRect(x - 46, floor - 58, 92, 58, 6);
  g.fillStyle(0x3a3358, 1);
  g.fillRoundedRect(x - 42, floor - 54, 84, 50, 4);
  g.lineStyle(2, 0xd9ccff, 0.85);
  for (let i = 0; i < count; i++) {
    const group = Math.floor(i / 5);
    const within = i % 5;
    const left = x - 34 + group * 34;
    if (within < 4) {
      g.lineBetween(left + within * 6, floor - 44, left + within * 6 - 1, floor - 20);
    } else {
      g.lineBetween(left - 4, floor - 22, left + 22, floor - 42);
    }
  }
  scene.add
    .text(
      x,
      floor - 62,
      count === 0
        ? 'no marks yet'
        : `${count} earlier run${count === 1 ? '' : 's'} of this canyon, recorded`,
      { fontFamily: GAME.MONO, fontSize: '10px', color: '#a89cc8' },
    )
    .setOrigin(0.5, 1)
    .setDepth(DEPTH.items - 2);
  return g;
}

/* --------------------------------------------------------------- hint zone */

/**
 * Not an object you can see: it tells the hint system what a fall between
 * two columns really was (missing a fading platform is not "a pit").
 */
export function addHintZone(
  scene: GameScene,
  x0: number,
  x1: number,
  cause: FailCause,
): Phaser.GameObjects.GameObject {
  scene.pitCauses.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), cause });
  return scene.add.zone(x0, 0, 1, 1);
}

export { SIGNAL, signalSolid, signalState };
