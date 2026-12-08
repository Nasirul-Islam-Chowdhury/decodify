import { expect, test, type Page } from '@playwright/test';

/**
 * End-to-end checks for the Frozen Signal levels (1-3 and 1-4).
 *
 * Like the smoke test, these drive the real built game. Long stretches are
 * skipped by moving the hero, but every assertion is about real game state:
 * the flip counter, a lifebuoy rescue, the medal on the result screen, the
 * ending flag, and the title/menu still working afterwards.
 */

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function activeScenes(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const game = (window as { __DECODIFY__?: any }).__DECODIFY__;
    return (game?.scene.getScenes(true) ?? []).map((scene: any) => scene.scene.key as string);
  });
}

/** Boot, unlock everything with the judge shortcut (U), start level `n`. */
async function startLevel(page: Page, n: number): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() =>
    Boolean((window as { __DECODIFY__?: { isBooted?: boolean } }).__DECODIFY__?.isBooted),
  );
  await page.waitForTimeout(700);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  await page.keyboard.press('u');
  await page.waitForTimeout(500);
  await page.keyboard.press(String(n));
  await page.waitForTimeout(900);
  expect(await activeScenes(page)).toContain('Game');
}

async function waitForScene(page: Page, key: string): Promise<void> {
  await page.waitForFunction(
    (k) => (window as { __DECODIFY__?: any }).__DECODIFY__.scene.isActive(k),
    key,
    { timeout: 10_000 },
  );
}

async function touchGoal(page: Page): Promise<void> {
  await page.evaluate(() => {
    const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
    scene.player.body.reset(scene.level.goal.x, scene.level.goal.y - 30);
  });
  await waitForScene(page, 'Result');
}

test('level select lists four levels and U unlocks them all', async ({ page }) => {
  const errors = collectErrors(page);
  await startLevel(page, 3);
  const info = await page.evaluate(() => {
    const game = (window as { __DECODIFY__?: any }).__DECODIFY__;
    const save = JSON.parse(localStorage.getItem('decodify.save.v1') ?? 'null');
    return { level: game.scene.getScene('Game').levelDef.id, unlocked: save?.unlocked ?? [] };
  });
  expect(info.level).toBe('1-3');
  expect(info.unlocked).toEqual(expect.arrayContaining(['1-1', '1-2', '1-3', '1-4']));
  expect(errors, errors.join('\n')).toEqual([]);
});

test('1-3: a mid-air second jump is counted as a flip', async ({ page }) => {
  const errors = collectErrors(page);
  await startLevel(page, 3);

  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(300);
  await page.keyboard.down('Space');
  await page.waitForTimeout(220);
  await page.keyboard.up('Space');
  await page.keyboard.press('Space');
  await page.waitForTimeout(500);
  await page.keyboard.up('ArrowRight');

  const flips = await page.evaluate(
    () => (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game').stats.flips,
  );
  expect(flips).toBeGreaterThanOrEqual(1);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('1-3: a stored lifebuoy rescues a fall without costing a life', async ({ page }) => {
  const errors = collectErrors(page);
  await startLevel(page, 3);

  const before = await page.evaluate(() => {
    const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
    scene.grantReward('lifebuoy');
    const lives = scene.session.lives;
    // Drop the hero into the first pit (columns 30-33).
    scene.player.body.reset(31.5 * 32, 16 * 32);
    return lives;
  });
  await page.waitForTimeout(1500);

  const after = await page.evaluate(() => {
    const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
    return {
      lives: scene.session.lives,
      dead: scene.player.dead,
      lifebuoy: scene.power.lifebuoy,
      onGround: scene.player.body.blocked.down,
      deaths: scene.stats.deaths,
    };
  });
  expect(after.lives).toBe(before);
  expect(after.dead).toBe(false);
  expect(after.lifebuoy).toBe(false);
  expect(after.onGround).toBe(true);
  expect(after.deaths).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('1-3 -> results with a medal -> 1-4 -> ending -> title -> menu', async ({ page }) => {
  const errors = collectErrors(page);
  await startLevel(page, 3);

  await touchGoal(page);
  const first = await page.evaluate(
    () => (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Result').result,
  );
  expect(first.outcome).toBe('complete');
  expect(first.levelId).toBe('1-3');
  expect(['gold', 'silver', 'bronze']).toContain(first.stats.medal);
  expect(first.stats.totalCoins).toBeGreaterThan(0);

  // Enter starts the next level: The Hollow Canyon.
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () => {
      const game = (window as { __DECODIFY__?: any }).__DECODIFY__;
      return game.scene.isActive('Game') && game.scene.getScene('Game')?.levelDef?.id === '1-4';
    },
    null,
    { timeout: 8000 },
  );
  await page.waitForTimeout(600);

  await touchGoal(page);
  const last = await page.evaluate(() => {
    const result = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Result').result;
    const progress = JSON.parse(localStorage.getItem('decodify.progress.v1') ?? 'null');
    return { result, progress };
  });
  expect(last.result.outcome).toBe('complete');
  expect(last.result.levelId).toBe('1-4');
  expect(last.progress?.endingSeen).toBe(true);
  expect(last.progress?.medals?.['1-4']).toBeTruthy();

  // After the ending, Enter returns to the (now corrupted) title...
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Title');
  await page.waitForTimeout(2600); // let one logo glitch play
  // ...and the menu still works.
  await page.keyboard.press('Enter');
  await waitForScene(page, 'LevelSelect');

  expect(errors, errors.join('\n')).toEqual([]);
});

test('the 2.5D pass runs on the new levels and stays off on starter levels', async ({ page }) => {
  const errors = collectErrors(page);
  const depth = () =>
    page.evaluate(() => {
      const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
      return { enabled: scene.dfx.enabled as boolean, ...scene.dfx.stats };
    });

  // 1-3: bright, so no darkness yet, but shadows, lights and coin glows exist.
  await startLevel(page, 3);
  await page.waitForTimeout(400);
  const pines = await depth();
  expect(pines.enabled).toBe(true);
  expect(pines.shadows).toBeGreaterThan(0);
  expect(pines.lights).toBeGreaterThan(5);
  expect(pines.coinGlows).toBeGreaterThan(0);
  expect(pines.dark).toBe(false);

  // 1-4: the darkness layer is on and light sources cut into it.
  await startLevel(page, 4);
  await page.waitForTimeout(400);
  const canyon = await depth();
  expect(canyon.enabled).toBe(true);
  expect(canyon.dark).toBe(true);
  expect(canyon.lights).toBeGreaterThan(5);

  // 1-1: untouched starter level.
  await startLevel(page, 1);
  const starter = await depth();
  expect(starter.enabled).toBe(false);
  expect(starter).toMatchObject({ lights: 0, shadows: 0, coinGlows: 0, dark: false });

  expect(errors, errors.join('\n')).toEqual([]);
});
