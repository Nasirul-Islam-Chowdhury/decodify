import { expect, test, type Page } from '@playwright/test';

/**
 * End-to-end checks for the Frozen Signal levels (1-3, 1-4 and 1-5).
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

test('level select lists five levels and U unlocks them all', async ({ page }) => {
  const errors = collectErrors(page);
  await startLevel(page, 3);
  const info = await page.evaluate(() => {
    const game = (window as { __DECODIFY__?: any }).__DECODIFY__;
    const save = JSON.parse(localStorage.getItem('decodify.save.v1') ?? 'null');
    return { level: game.scene.getScene('Game').levelDef.id, unlocked: save?.unlocked ?? [] };
  });
  expect(info.level).toBe('1-3');
  expect(info.unlocked).toEqual(expect.arrayContaining(['1-1', '1-2', '1-3', '1-4', '1-5']));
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

/** Wait until the Game scene is running level `id`. */
async function waitForLevel(page: Page, id: string): Promise<void> {
  await page.waitForFunction(
    (levelId) => {
      const game = (window as { __DECODIFY__?: any }).__DECODIFY__;
      return game.scene.isActive('Game') && game.scene.getScene('Game')?.levelDef?.id === levelId;
    },
    id,
    { timeout: 8000 },
  );
  await page.waitForTimeout(600);
}

/** Put the hero on the ground at tile column `tx`. */
async function standAt(page: Page, tx: number): Promise<void> {
  await page.evaluate((x) => {
    const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
    scene.player.body.reset(x * 32 + 16, 13 * 32 + 16);
  }, tx);
  await page.waitForTimeout(500);
}

/** Touch each Memory Core in turn (the hero is moved onto it). */
async function collectCores(page: Page): Promise<number> {
  for (let id = 1; id <= 3; id++) {
    await page.evaluate((coreId) => {
      const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
      const core = scene.groups.triggers
        .getChildren()
        .find((object: any) => object.coreId === coreId && object.active);
      scene.player.body.reset(core.x, core.y);
    }, id);
    await page.waitForTimeout(350);
  }
  return page.evaluate(
    () => (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game').stats.cores.size,
  );
}

test('1-3 -> 1-4 -> 1-5 -> finale -> final results -> title -> menu', async ({ page }) => {
  const errors = collectErrors(page);
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/llm/')) requests.push(request.url());
  });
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
  await waitForLevel(page, '1-4');

  await touchGoal(page);
  const canyon = await page.evaluate(() => {
    const result = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Result').result;
    const progress = JSON.parse(localStorage.getItem('decodify.progress.v1') ?? 'null');
    return { result, progress };
  });
  expect(canyon.result.outcome).toBe('complete');
  expect(canyon.result.levelId).toBe('1-4');
  expect(canyon.progress?.endingSeen).toBe(true);
  expect(canyon.progress?.medals?.['1-4']).toBeTruthy();

  // The canyon's ending now leads on: Enter starts The Final Memory.
  await page.keyboard.press('Enter');
  await waitForLevel(page, '1-5');

  // The gate is sealed until all three Memory Cores are carried.
  await standAt(page, 205);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1200);
  await page.keyboard.up('ArrowRight');
  const blocked = await page.evaluate(() => {
    const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
    return { x: scene.player.x / 32, cores: scene.stats.cores.size };
  });
  expect(blocked.cores).toBe(0);
  expect(blocked.x).toBeLessThan(208.5);

  expect(await collectCores(page)).toBe(3);

  // With the cores the gate opens and the hero can walk through.
  await standAt(page, 205);
  await page.waitForTimeout(1800);
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1800);
  await page.keyboard.up('ArrowRight');
  const through = await page.evaluate(
    () => (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game').player.x / 32,
  );
  expect(through).toBeGreaterThan(209.5);

  // The final cinematic starts at the chamber and can be skipped.
  await standAt(page, 228);
  await page.waitForFunction(
    () => Boolean((window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game').cutscene),
    null,
    { timeout: 5000 },
  );
  await page.waitForTimeout(700);
  await page.keyboard.press('e');
  await waitForScene(page, 'Result');

  const last = await page.evaluate(() => {
    const result = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Result').result;
    const story = JSON.parse(localStorage.getItem('decodify.story.v1') ?? 'null');
    return { result, story };
  });
  expect(last.result.outcome).toBe('complete');
  expect(last.result.levelId).toBe('1-5');
  expect(last.result.stats.cores).toBe(3);
  expect(last.result.completedLevels).toEqual(expect.arrayContaining([3, 4, 5]));
  expect(last.story?.completed).toEqual(expect.arrayContaining([3, 4, 5]));

  // After the finale, Enter returns to the (still corrupted) title...
  await page.keyboard.press('Enter');
  await waitForScene(page, 'Title');
  await page.waitForTimeout(2600); // let one logo glitch play
  // ...and the menu still works.
  await page.keyboard.press('Enter');
  await waitForScene(page, 'LevelSelect');

  // The AI companion is off by default: the whole run made no model requests.
  expect(requests).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('The Last Observer talks with E, works offline, and remembers the meeting', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await startLevel(page, 5);

  const dialogue = () =>
    page.evaluate(() => {
      const hud = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Hud');
      return hud.dialogue.state as { visible: boolean; name: string; text: string; ai: boolean };
    });

  // Walking up to him starts the conversation on its own.
  await standAt(page, 82);
  await page.waitForTimeout(1600);
  const greeting = await dialogue();
  expect(greeting.visible).toBe(true);
  expect(greeting.name).toBe('THE LAST OBSERVER');
  expect(greeting.text).toContain('You finally made it.');
  expect(greeting.ai).toBe(false);

  // E walks through the scripted lines in order.
  const heard: string[] = [];
  for (let i = 0; i < 2; i++) {
    await page.keyboard.press('e');
    await page.waitForTimeout(1900);
    heard.push((await dialogue()).text);
  }
  expect(heard[0]).toContain('I have watched every race.');
  expect(heard[1]).toContain('You keep coming back, but you never remember why.');

  // Press on until he has nothing more to say; the panel closes.
  for (let i = 0; i < 6 && (await dialogue()).visible; i++) {
    await page.keyboard.press('e');
    await page.waitForTimeout(700);
  }
  expect((await dialogue()).visible).toBe(false);

  const story = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('decodify.story.v1') ?? 'null'),
  );
  expect(story?.events).toContain('met_observer_archive');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('repeated failures at the same hazard bring an adaptive hint', async ({ page }) => {
  const errors = collectErrors(page);
  await startLevel(page, 5);

  // Fall into the first pit twice (columns 31-34).
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => {
      const scene = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game');
      scene.player.body.reset(32.5 * 32, 16 * 32);
    });
    await page.waitForFunction(
      (count) =>
        (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Game')?.stats?.deaths >=
        count,
      i + 1,
      { timeout: 6000 },
    );
    await page.waitForTimeout(2600);
  }
  await page.waitForFunction(
    () => {
      const hud = (window as { __DECODIFY__?: any }).__DECODIFY__.scene.getScene('Hud');
      return String(hud?.radioText?.text ?? '').includes('second jump');
    },
    null,
    { timeout: 8000 },
  );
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
