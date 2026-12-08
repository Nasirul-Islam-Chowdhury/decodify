import type Phaser from 'phaser';
import { GAME } from '@/config/game';

/** Create an animation once; safe to call from every constructor. */
export function ensureAnim(
  scene: Phaser.Scene,
  key: string,
  texture: string,
  frames: number[],
  frameRate: number,
  repeat = -1,
): void {
  if (scene.anims.exists(key)) return;
  scene.anims.create({
    key,
    frames: frames.map((frame) => ({ key: texture, frame })),
    frameRate,
    repeat,
  });
}

/** Y of the floor of the tile whose centre is `y`. Entities stand on this. */
export function tileFloor(y: number): number {
  return y + GAME.TILE_SIZE / 2;
}

export function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}
