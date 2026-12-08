import Phaser from 'phaser';
import { DEPTH, GAME } from '@/config/game';
import type { Theme } from '@/types';

/**
 * Cheap parallax backdrop: three layers of shapes at different scroll factors.
 * No textures, no assets. Swap in tile sprites if you want a richer look.
 */
export function createBackground(
  scene: Phaser.Scene,
  theme: Theme,
  widthPx: number,
  options: { stars?: boolean } = {},
): void {
  scene.cameras.main.setBackgroundColor(theme.sky);

  if (options.stars) {
    // Two star layers at different depths: they drift apart when you fly.
    let s = 17;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (const [factor, count, alpha] of [
      [0.02, 90, 0.55],
      [0.06, 60, 0.9],
    ] as const) {
      const stars = scene.add
        .graphics()
        .setScrollFactor(factor)
        .setDepth(DEPTH.hills - 2);
      const span = widthPx * factor + GAME.WIDTH;
      for (let i = 0; i < count; i++) {
        stars.fillStyle(0xffffff, alpha * (0.4 + rnd() * 0.6));
        stars.fillRect(
          rnd() * span,
          rnd() * (GAME.HEIGHT * 0.7),
          rnd() < 0.2 ? 2 : 1,
          rnd() < 0.2 ? 2 : 1,
        );
      }
    }
  }

  // Sun / moon, pinned to the camera.
  const sun = scene.add
    .graphics()
    .setScrollFactor(0)
    .setDepth(DEPTH.hills - 1);
  sun.fillStyle(0xffffff, 0.18);
  sun.fillCircle(GAME.WIDTH - 150, 110, 80);
  sun.fillStyle(0xffffff, 0.3);
  sun.fillCircle(GAME.WIDTH - 150, 110, 52);

  const farWidth = widthPx * 0.25 + GAME.WIDTH;
  const far = scene.add.graphics().setScrollFactor(0.25).setDepth(DEPTH.hills);
  far.fillStyle(theme.hillFar, 1);
  for (let x = -80; x < farWidth + 200; x += 180) {
    far.fillEllipse(x, GAME.HEIGHT - 6, 340, 220);
  }

  const nearWidth = widthPx * 0.45 + GAME.WIDTH;
  const near = scene.add
    .graphics()
    .setScrollFactor(0.45)
    .setDepth(DEPTH.hills + 1);
  near.fillStyle(theme.hillNear, 1);
  for (let x = 40; x < nearWidth + 200; x += 240) {
    near.fillEllipse(x, GAME.HEIGHT + 18, 420, 210);
  }

  const cloudWidth = widthPx * 0.1 + GAME.WIDTH;
  const clouds = scene.add.graphics().setScrollFactor(0.1).setDepth(DEPTH.clouds);
  clouds.fillStyle(theme.cloud, 0.75);
  let seed = 3;
  for (let x = 0; x < cloudWidth + 300; x += 260) {
    const y = 70 + ((seed = (seed * 7 + 5) % 11) / 11) * 110;
    clouds.fillEllipse(x, y, 150, 34);
    clouds.fillEllipse(x + 50, y - 12, 100, 30);
  }
}
