import Phaser from 'phaser';
import { companion, type Beat, type Tone } from '@/ai/companion';
import { storyMemory } from '@/ai/storyMemory';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import { ensureAnim, tileFloor } from '@/entities/world/util';
import { audio } from '@/systems/Audio';
import type { Light } from '@/systems/DepthFx';
import { runStats } from '@/systems/RunStats';
import type { GameScene } from '@/scenes/GameScene';

export const OBSERVER_NAME = 'THE LAST OBSERVER';

export interface ObserverOptions {
  /** Stable id of this conversation, e.g. "l3-trail". */
  beat: string;
  /** What the conversation is for; given to the AI companion as context. */
  intent: string;
  /** friendly = Level 3, ghost = Level 4, truth = Level 5. */
  form: Tone;
  /** Scripted lines: always spoken first, and the whole offline dialogue. */
  lines: string[];
  /** Scripted lines used instead once every Memory Core is carried. */
  linesAfter?: string[];
  /**
   * talk  stands and waits; greets you, then E steps through his lines
   * bark  says his lines as you run past (races and chases: nobody can stop)
   * cine  does nothing by himself; the finale drives him
   */
  mode: 'talk' | 'bark' | 'cine';
  /** Fade away once he has said his piece and you have moved on. */
  leave: boolean;
  /** Story-memory event recorded when the conversation is finished. */
  event?: string;
}

const RANGE = {
  appear: 540,
  barkAppear: 620,
  bark: 330,
  talk: 84,
  close: 200,
  wander: 300,
  leave: 250,
} as const;

const LOOK: Record<Tone, { tint: number; alpha: number; light: number; name: string }> = {
  friendly: { tint: 0xffffff, alpha: 1, light: 0xffd9a0, name: '#ffd9a0' },
  ghost: { tint: 0xc4b6ff, alpha: 0.66, light: 0xb9a6ff, name: '#c7b6ff' },
  truth: { tint: 0xdff4ff, alpha: 0.94, light: 0x9be7ff, name: '#9be7ff' },
};

/**
 * THE LAST OBSERVER: the one human in the story. The same man, in the same
 * parka, turns up in Levels 3, 4 and 5.
 *
 * He is deliberately simple. No path-finding, no physics body: he fades in
 * when you come near, turns to face you, paces a little while he waits, and
 * talks. `E` (or Enter) steps through what he has to say.
 *
 * His scripted lines come from the level JSON and are always spoken exactly
 * as written. After them he adds a remark about *this* run: written by the
 * language model when the AI companion is on and answering, and picked from
 * templates driven by the same story memory when it is not.
 */
export class Observer extends Phaser.GameObjects.Sprite {
  private gs: GameScene;
  private opts: ObserverOptions;
  private homeX: number;
  private phase: 'hidden' | 'present' | 'leaving' | 'gone' = 'hidden';
  private presence = 0;
  private fade?: Phaser.Tweens.Tween;
  private prompt: Phaser.GameObjects.Text;
  private light: Light;

  private open = false;
  private queue: string[] = [];
  private queueAi: boolean[] = [];
  private index = 0;
  private round = 0;
  private greeted = false;
  private finished = false;
  private reactUntil = 0;
  private barkTimer?: Phaser.Time.TimerEvent;
  private wanderDir = 1;
  private talking = false;

  constructor(scene: GameScene, x: number, y: number, options: ObserverOptions) {
    super(scene, x, tileFloor(y), ART.observer, 0);
    this.gs = scene;
    this.opts = options;
    this.homeX = x;
    scene.add.existing(this);
    this.setOrigin(0.5, 1).setDepth(DEPTH.npcs).setAlpha(0).setTint(LOOK[options.form].tint);

    ensureAnim(scene, 'observer-idle', ART.observer, [0, 1], 2);
    ensureAnim(scene, 'observer-walk', ART.observer, [2, 3, 4, 5], 7);
    ensureAnim(scene, 'observer-talk', ART.observer, [6, 7], 5);
    this.play('observer-idle');

    this.prompt = scene.add
      .text(x, this.y - 58, 'E  talk', {
        fontFamily: GAME.MONO,
        fontSize: '11px',
        fontStyle: 'bold',
        color: '#0d1117',
        backgroundColor: '#f4f8ffee',
        padding: { x: 6, y: 3 },
      })
      .setOrigin(0.5, 1)
      .setDepth(DEPTH.npcs + 1)
      .setVisible(false);

    // He carries a lantern, so he is never lost in the dark of the canyon.
    this.light = scene.dfx.addLight({
      x: 0,
      y: -24,
      radius: options.form === 'ghost' ? 120 : 150,
      color: LOOK[options.form].light,
      power: 0,
      flicker: 0.08,
      owner: this,
      follow: true,
    });
    if (options.form !== 'ghost') scene.dfx.addCaster(this);

    if (options.mode !== 'cine') {
      // Someone who already walked away does not come back after a respawn.
      if (options.leave && runStats.seen.has(this.goneKey)) this.phase = 'gone';
      scene.tickers.push((time) => this.tick(time));
      scene.interactables.push(this);
    }

    this.once('destroy', () => {
      this.prompt.destroy();
      this.barkTimer?.remove();
      this.light.dead = true;
      if (this.open) bus.emit('dialogue:close', {});
    });
  }

  private get goneKey(): string {
    return `observer-gone:${this.opts.beat}`;
  }

  private get beat(): Beat {
    return {
      id: this.opts.beat,
      intent: this.opts.intent,
      tone: this.opts.form,
      lines: this.script(),
    };
  }

  private script(): string[] {
    const after = this.opts.linesAfter;
    const allCores = runStats.coresTotal > 0 && runStats.cores.size >= runStats.coresTotal;
    return after && after.length > 0 && allCores ? after : this.opts.lines;
  }

  /* ------------------------------------------------------------ presence */

  /** Fade into view. */
  appear(): void {
    if (this.phase === 'present' || this.phase === 'gone') return;
    this.phase = 'present';
    this.fadeTo(1, this.opts.form === 'ghost' ? 900 : 550);
    audio.sfx('npcAppear', { volume: this.opts.form === 'friendly' ? 0.5 : 0.9 });
    if (this.opts.form === 'ghost') {
      bus.emit('screen:glitch', { ms: 130 });
      this.gs.fx.sparkle(this.x, this.y - 24, 0xb9a6ff, 10);
    } else {
      this.gs.fx.sparkle(this.x, this.y - 24, 0xffffff, 6);
    }
    // Start writing his reaction now; it is ready by the time he is spoken to.
    if (this.opts.mode === 'talk') {
      void companion.prepareLines(this.beat, this.gs.storyContext(), this.round);
    }
  }

  /** Fade out for good. */
  vanish(): void {
    if (this.phase !== 'present') return;
    this.phase = 'leaving';
    this.closeDialogue();
    this.prompt.setVisible(false);
    runStats.seen.add(this.goneKey);
    if (this.opts.form === 'ghost') bus.emit('screen:glitch', { ms: 90 });
    this.fadeTo(0, 700, () => {
      this.phase = 'gone';
      this.setVisible(false);
    });
  }

  private fadeTo(target: number, ms: number, done?: () => void): void {
    this.fade?.stop();
    this.fade = this.gs.tweens.add({
      targets: this,
      presence: target,
      duration: ms,
      ease: 'Sine.easeInOut',
      onUpdate: () => this.applyPresence(this.gs.time.now),
      onComplete: done,
    });
  }

  private applyPresence(time: number): void {
    const look = LOOK[this.opts.form];
    // A ghost never quite holds still.
    const flicker = this.opts.form === 'ghost' ? 0.86 + 0.14 * Math.sin(time / 90) : 1;
    this.setAlpha(look.alpha * this.presence * flicker);
    this.light.power = 0.7 * this.presence;
  }

  /** Used by the finale: mouth moving or not. */
  setTalking(on: boolean): void {
    this.talking = on;
    this.play(on ? 'observer-talk' : 'observer-idle', true);
  }

  /** Face a point in the world (the art faces right). */
  face(x: number): void {
    this.setFlipX(x < this.x);
  }

  /* ---------------------------------------------------------------- tick */

  private tick(time: number): void {
    if (this.phase === 'gone') return;
    const player = this.gs.player;
    if (!player || player.dead) return;
    const dx = player.x - this.x;
    const dist = Math.abs(dx);
    const bark = this.opts.mode === 'bark';

    if (this.phase === 'hidden') {
      if (dist < (bark ? RANGE.barkAppear : RANGE.appear)) this.appear();
      return;
    }
    this.applyPresence(time);
    if (this.phase !== 'present') return;

    this.prompt.setPosition(this.x, this.y - 54);

    if (bark) {
      this.face(player.x);
      if (!this.greeted && dist < RANGE.bark) this.startBark();
      // Once you are past him and he has spoken, he is gone.
      if (this.finished && dx > RANGE.leave) this.vanish();
      return;
    }

    const near = dist < RANGE.talk && Math.abs(player.y - (this.y - 20)) < 110;

    if (this.open) {
      this.face(player.x);
      if (dist > RANGE.close) this.closeDialogue();
      return;
    }

    this.prompt.setVisible(near && !this.gs.cutscene);
    if (time < this.reactUntil) return;

    if (near && !this.greeted) {
      // He notices you first; you do not have to find the key to hear him.
      this.greeted = true;
      this.face(player.x);
      this.setFrame(8);
      this.anims.stop();
      this.reactUntil = time + 320;
      this.gs.time.delayedCall(320, () => {
        if (this.phase === 'present' && !this.open) this.openDialogue();
      });
      return;
    }

    if (this.finished && this.opts.leave && dist > RANGE.leave) {
      this.vanish();
      return;
    }

    // Waiting: face you when you are close, pace a few steps when you are not.
    if (dist < RANGE.wander) {
      this.face(player.x);
      this.play('observer-idle', true);
    } else {
      const limit = 34;
      if (this.x > this.homeX + limit) this.wanderDir = -1;
      if (this.x < this.homeX - limit) this.wanderDir = 1;
      this.x += this.wanderDir * 0.35;
      this.setFlipX(this.wanderDir < 0);
      this.play('observer-walk', true);
    }
  }

  /* ------------------------------------------------------------ dialogue */

  /** E / Enter. Returns true when this press was meant for him. */
  interact(): boolean {
    if (this.phase !== 'present' || this.opts.mode !== 'talk') return false;
    const player = this.gs.player;
    if (!this.open) {
      if (Math.abs(player.x - this.x) >= RANGE.talk) return false;
      this.greeted = true;
      this.openDialogue();
      return true;
    }
    this.advance();
    return true;
  }

  private openDialogue(): void {
    // First time: the scripted lines. Asked again: only a new remark.
    this.queue = this.round === 0 ? [...this.script()] : [];
    this.queueAi = this.queue.map(() => false);
    this.index = 0;
    this.open = true;
    this.prompt.setVisible(false);
    if (this.queue.length === 0) this.addReaction();
    this.play('observer-talk', true);
    this.showLine();
  }

  /** Append his remark about this run: the model's, or the templated one. */
  private addReaction(): void {
    const extra = companion.extraLines(this.beat, this.gs.storyContext(), this.round);
    for (const line of extra.lines) {
      this.queue.push(line);
      this.queueAi.push(extra.ai);
    }
  }

  private showLine(): void {
    const scripted = this.round === 0 ? this.script().length : 0;
    // The reaction is chosen as late as possible, to give the model time.
    if (this.index === scripted - 1 && this.queue.length === scripted) this.addReaction();

    const text = this.queue[this.index];
    companion.noteSaid(text);
    audio.sfx('npcTalk');
    bus.emit('dialogue', {
      name: OBSERVER_NAME,
      text,
      ai: this.queueAi[this.index],
      more: this.index < this.queue.length - 1,
      tone: this.opts.form,
    });
  }

  private advance(): void {
    if (this.index < this.queue.length - 1) {
      this.index += 1;
      this.showLine();
      return;
    }
    this.finishConversation();
    this.closeDialogue();
  }

  private finishConversation(): void {
    if (!this.finished) {
      this.finished = true;
      storyMemory.mark(this.opts.event ?? `met_${this.opts.beat.replace(/-/g, '_')}`);
    }
    this.round += 1;
    // If he is asked again, have something new ready.
    void companion.prepareLines(this.beat, this.gs.storyContext(), this.round);
  }

  private closeDialogue(): void {
    if (!this.open) return;
    // Walking away after the last scripted line still counts as having listened.
    if (this.index >= this.script().length - 1 && this.round === 0) this.finishConversation();
    this.open = false;
    this.play('observer-idle', true);
    bus.emit('dialogue:close', {});
  }

  /** Bark mode: the lines play by themselves while you keep running. */
  private startBark(): void {
    this.greeted = true;
    const lines = this.script();
    let i = 0;
    const say = (): void => {
      if (this.phase !== 'present') return;
      const text = lines[i];
      companion.noteSaid(text);
      audio.sfx('npcTalk');
      this.play('observer-talk', true);
      bus.emit('dialogue', {
        name: OBSERVER_NAME,
        text,
        ai: false,
        more: false,
        tone: this.opts.form,
        auto: true,
      });
      i += 1;
      if (i >= lines.length) {
        this.finished = true;
        storyMemory.mark(this.opts.event ?? `met_${this.opts.beat.replace(/-/g, '_')}`);
        return;
      }
      this.barkTimer = this.gs.time.delayedCall(2400, say);
    };
    say();
  }

  /** For the tests and devtools. */
  get debug(): {
    phase: string;
    open: boolean;
    finished: boolean;
    alpha: number;
    talking: boolean;
  } {
    return {
      phase: this.phase,
      open: this.open,
      finished: this.finished,
      alpha: this.alpha,
      talking: this.talking,
    };
  }
}
