/**
 * One global input abstraction: keyboard today, touch (and whatever you add)
 * behind the same four intents.
 *
 * Game code never asks "is Space down?" — it asks for the *intent*:
 * `input.left`, `input.right`, `input.jumpHeld`, `input.consumeJump()`.
 */

const LEFT_KEYS = ['ArrowLeft', 'KeyA'];
const RIGHT_KEYS = ['ArrowRight', 'KeyD'];
const DOWN_KEYS = ['ArrowDown', 'KeyS'];
const JUMP_KEYS = ['Space', 'KeyZ', 'KeyW', 'ArrowUp'];

const UP_KEYS = ['ArrowUp', 'KeyW'];
/** Hold to raise the shield, tap just before impact to parry. */
const SHIELD_KEYS = ['KeyK', 'KeyX', 'ShiftLeft', 'ShiftRight'];
/** Loop-the-loop while flying (the "jump button" that is not a steering key). */
const LOOP_KEYS = ['Space', 'KeyZ'];

const CAPTURED = new Set([...LEFT_KEYS, ...RIGHT_KEYS, ...DOWN_KEYS, ...JUMP_KEYS, ...SHIELD_KEYS]);

class InputManager {
  private held = new Set<string>();
  private jumpQueued = false;
  private loopQueued = false;
  private shieldQueued = false;
  private touch = { left: false, right: false, jump: false };

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    if (CAPTURED.has(event.code)) {
      event.preventDefault();
      if (event.repeat) return;
      this.held.add(event.code);
      if (JUMP_KEYS.includes(event.code)) this.jumpQueued = true;
      if (LOOP_KEYS.includes(event.code)) this.loopQueued = true;
      if (SHIELD_KEYS.includes(event.code)) this.shieldQueued = true;
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    if (CAPTURED.has(event.code)) {
      event.preventDefault();
      this.held.delete(event.code);
    }
  };

  private onBlur = (): void => {
    this.held.clear();
    this.touch.left = this.touch.right = this.touch.jump = false;
  };

  get left(): boolean {
    return this.touch.left || LEFT_KEYS.some((k) => this.held.has(k));
  }

  get right(): boolean {
    return this.touch.right || RIGHT_KEYS.some((k) => this.held.has(k));
  }

  get down(): boolean {
    return DOWN_KEYS.some((k) => this.held.has(k));
  }

  /** Up intent: steers the aeroplane. */
  get up(): boolean {
    return UP_KEYS.some((k) => this.held.has(k));
  }

  /** True while a shield key is held (block). */
  get shieldHeld(): boolean {
    return SHIELD_KEYS.some((k) => this.held.has(k));
  }

  /** True exactly once per shield-key press (parry timing). */
  consumeShieldPress(): boolean {
    if (!this.shieldQueued) return false;
    this.shieldQueued = false;
    return true;
  }

  /** True exactly once per Space/Z press (aeroplane loop-the-loop). */
  consumeLoop(): boolean {
    if (!this.loopQueued) return false;
    this.loopQueued = false;
    return true;
  }

  /** True while a jump button is held — used for variable jump height. */
  get jumpHeld(): boolean {
    return this.touch.jump || JUMP_KEYS.some((k) => this.held.has(k));
  }

  /**
   * Returns true exactly once per jump press. The player calls this every
   * frame; the result feeds the jump buffer.
   */
  consumeJump(): boolean {
    if (!this.jumpQueued) return false;
    this.jumpQueued = false;
    return true;
  }

  /** Called by on-screen touch buttons. */
  setTouch(action: 'left' | 'right' | 'jump', down: boolean): void {
    this.touch[action] = down;
    if (action === 'jump' && down) this.jumpQueued = true;
  }

  /** Drop transient state between levels so a held key does not leak. */
  clearTransient(): void {
    this.jumpQueued = false;
    this.loopQueued = false;
    this.shieldQueued = false;
  }

  destroy(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}

export const input = new InputManager();
