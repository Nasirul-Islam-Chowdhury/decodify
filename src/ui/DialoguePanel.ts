import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import { bus } from '@/core/EventBus';
import { ART } from '@/core/gameArt';
import type { GameEvents } from '@/types';

const W = 452;
const H = 70;
const TYPE_MS = 18;

const TONE: Record<GameEvents['dialogue']['tone'], { name: string; edge: number; tint: number }> = {
  friendly: { name: '#ffd9a0', edge: 0xffd9a0, tint: 0xffffff },
  ghost: { name: '#c7b6ff', edge: 0x8a6cff, tint: 0xcabdff },
  truth: { name: '#9be7ff', edge: 0x6cd8ff, tint: 0xe2f6ff },
};

/**
 * The dialogue panel for human characters: portrait, name, a line that types
 * itself out, and what to press next. It sits bottom-right, mirroring
 * Static's radio panel on the left, so both can talk without covering play.
 *
 * The small "AI" tag is shown only for a line that really came back from the
 * language model. Scripted and templated lines never carry it.
 */
export class DialoguePanel {
  private box: Phaser.GameObjects.Container;
  private frame: Phaser.GameObjects.Rectangle;
  private face: Phaser.GameObjects.Image;
  private nameText: Phaser.GameObjects.Text;
  private body: Phaser.GameObjects.Text;
  private next: Phaser.GameObjects.Text;
  private aiTag: Phaser.GameObjects.Text;
  private timer?: Phaser.Time.TimerEvent;
  private seq = 0;
  private visible = false;

  constructor(private scene: Phaser.Scene) {
    this.frame = scene.add.rectangle(0, 0, W, H, 0x0b1220, 0.9).setOrigin(0);
    this.frame.setStrokeStyle(1, 0xffffff, 0.3);
    const plate = scene.add.rectangle(8, 8, 54, 54, 0x16203a, 1).setOrigin(0);
    this.face = scene.add.image(35, 35, ART.observerFace);
    this.nameText = scene.add
      .text(72, 8, '', { fontFamily: GAME.MONO, fontSize: '11px', fontStyle: 'bold' })
      .setOrigin(0, 0);
    this.body = scene.add
      .text(72, 24, '', {
        fontFamily: GAME.FONT,
        fontSize: '14px',
        color: '#ffffff',
        wordWrap: { width: W - 84 },
        lineSpacing: 1,
      })
      .setOrigin(0, 0);
    this.next = scene.add
      .text(W - 8, H - 5, '', { fontFamily: GAME.MONO, fontSize: '10px', color: '#9fb4cc' })
      .setOrigin(1, 1);
    this.aiTag = scene.add
      .text(W - 8, 7, 'AI', {
        fontFamily: GAME.MONO,
        fontSize: '10px',
        fontStyle: 'bold',
        color: '#0b1220',
        backgroundColor: '#7ef2d0',
        padding: { x: 5, y: 2 },
      })
      .setOrigin(1, 0)
      .setVisible(false);

    this.box = scene.add
      .container(GAME.WIDTH - 16 - W, GAME.HEIGHT - 14 - H, [
        this.frame,
        plate,
        this.face,
        this.nameText,
        this.body,
        this.next,
        this.aiTag,
      ])
      .setDepth(DEPTH.hud + 5)
      .setAlpha(0);
    // Touch screens have no E key: tapping the panel is "continue".
    this.box.setSize(W, H);
    this.box.setInteractive(
      new Phaser.Geom.Rectangle(W / 2, H / 2, W, H),
      Phaser.Geom.Rectangle.Contains,
    );
    this.box.on('pointerdown', () => {
      if (this.visible) bus.emit('interact', {});
    });
  }

  get shown(): boolean {
    return this.visible;
  }

  /** The text currently on the panel (for the tests). */
  get state(): { visible: boolean; name: string; text: string; ai: boolean } {
    return {
      visible: this.visible,
      name: this.nameText.text,
      text: this.body.text,
      ai: this.aiTag.visible,
    };
  }

  show(line: GameEvents['dialogue']): void {
    const seq = ++this.seq;
    const tone = TONE[line.tone];
    this.visible = true;
    this.timer?.remove();
    this.scene.tweens.killTweensOf(this.box);
    this.box.setAlpha(1);
    this.frame.setStrokeStyle(1, tone.edge, 0.55);
    this.face.setTint(tone.tint);
    this.nameText.setText(line.name).setColor(tone.name);
    this.aiTag.setVisible(line.ai);
    this.next.setText(line.auto ? '' : line.more ? 'E  ▸  continue' : 'E  ▸  close');
    this.body.setText('');

    const text = line.text;
    let shown = 0;
    this.timer = this.scene.time.addEvent({
      delay: TYPE_MS,
      repeat: Math.max(0, text.length - 1),
      callback: () => {
        shown += 1;
        this.body.setText(text.slice(0, shown));
      },
    });
    if (line.auto) {
      this.scene.time.delayedCall(TYPE_MS * text.length + 2300, () => {
        if (seq === this.seq) this.hide();
      });
    }
  }

  hide(): void {
    if (!this.visible) return;
    this.seq += 1;
    this.visible = false;
    this.timer?.remove();
    this.scene.tweens.killTweensOf(this.box);
    this.scene.tweens.add({ targets: this.box, alpha: 0, duration: 220 });
  }

  destroy(): void {
    this.timer?.remove();
    this.box.destroy();
  }
}
