/**
 * Builds the two Frozen Signal levels:
 *
 *   src/levels/world1/1-3.json   Whispering Pines
 *   src/levels/world1/1-4.json   The Hollow Canyon
 *
 * The levels are long (340-370 tiles), so they are described here as readable
 * code instead of hand-typed ASCII. Run `node scripts/gen-levels.mjs` after
 * changing anything; the JSON it writes is what the game loads, and
 * `npm run validate` checks it like any other level.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROWS = 19;
/** Row of the ground's top surface. Things "on the ground" sit at y = FLOOR. */
const GROUND = 15;
const FLOOR = GROUND - 1;
/** Mystery boxes float at head height so the hero bumps them by running. */
const BOX_Y = 13.5;

function level(width) {
  const grid = Array.from({ length: ROWS }, (_, y) =>
    Array.from({ length: width }, () => (y >= GROUND ? '#' : '.')),
  );
  const objects = [];
  const api = {
    width,
    objects,
    /** Remove the ground between two columns (inclusive). */
    pit(x0, x1) {
      for (let y = GROUND; y < ROWS; y++) for (let x = x0; x <= x1; x++) grid[y][x] = '.';
    },
    solid(x0, x1, y0, y1) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y][x] = '#';
    },
    clear(x0, x1, y0, y1) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) grid[y][x] = '.';
    },
    add(type, x, y = FLOOR, extra = {}) {
      objects.push({ type, x, y, ...extra });
    },
    coins(x0, x1, y = FLOOR, step = 1) {
      for (let x = x0; x <= x1; x += step) objects.push({ type: 'coin', x, y });
    },
    /** A little arc of coins over a jump. */
    arc(x0, x1, top = FLOOR - 3) {
      const mid = (x0 + x1) / 2;
      const half = Math.max(1, (x1 - x0) / 2);
      for (let x = x0; x <= x1; x++) {
        const t = (x - mid) / half;
        objects.push({ type: 'coin', x, y: Math.round((top + 2 * t * t) * 2) / 2 });
      }
    },
    say(x, text, unease) {
      objects.push({ type: 'trigger.say', x, y: FLOOR, text, unease });
    },
    hint(x, text) {
      objects.push({ type: 'trigger.hint', x, y: FLOOR, text });
    },
    map() {
      return grid.map((row) => row.join(''));
    },
  };
  return api;
}

const LEGEND = { '#': 'solid', '=': 'oneway', '^': 'spike', S: 'spring' };

/* ====================================================================== */
/*  LEVEL 3 — WHISPERING PINES                                              */
/*  Bright and cheerful at the start, uneasy by the end.                    */
/* ====================================================================== */

function buildPines() {
  const L = level(374);

  // Scenery along the whole trail. Pines thin out as the mood sours.
  for (const x of [1, 9, 17, 26, 35, 43, 51, 62, 68, 76, 88, 99, 108, 118, 126, 137, 147, 161]) {
    L.add('deco.pine', x);
  }
  for (const x of [173, 189, 204, 219, 232, 252, 270, 291, 305, 331, 352]) L.add('deco.pine', x);

  // ---- 3-1 SUNNY TRAIL (0-70): learn to jump and flip --------------------
  L.say(5, 'Good morning! Static here. What a BEAUTIFUL day for a run in the pines!', 0);
  L.add('npc.static', 7, FLOOR, {
    lines: [
      "Hi! I'm Static! I'll be on your radio the whole way!",
      'Press jump again in the air to FLIP. It is SO fun!',
      'Two flips in a row gives you a speed boost!',
    ],
  });
  L.coins(10, 13);
  L.add('critter.bunny', 15);
  L.add('hazard.log', 20);
  L.arc(18, 22);
  L.add('critter.bird', 23);
  L.hint(24, 'Jump again in mid-air to FLIP.  Two flips in a row = SPEED BOOST!');
  L.pit(30, 33);
  L.arc(29, 34, FLOOR - 4);
  L.add('deco.snowman', 37, FLOOR, { mode: 'still' });
  L.add('critter.bunny', 40);
  L.coins(42, 45);
  L.add('enemy.boar', 48);
  L.add('critter.bird', 53);
  L.solid(56, 59, 13, 14);
  L.coins(56, 59, 12);
  L.add('hazard.log', 64);
  L.arc(62, 66);

  // ---- 3-2 MYSTERY CLEARING (70-130): boxes, lifebuoy, skateboard, slide --
  L.say(67, 'Ooh, a mystery box! Bump it! I LOVE surprises!', 0.05);
  L.add('box', 70, BOX_Y, { reward: 'lifebuoy' });
  L.hint(74, 'A lifebuoy rescues you from one fall for free. (Or flip across the gap!)');
  L.pit(80, 85);
  L.arc(79, 86, FLOOR - 5);
  L.add('critter.bunny', 90);
  L.add('box', 94, BOX_Y, { reward: 'skate' });
  L.coins(96, 103);
  L.pit(104, 106);
  L.arc(103, 107, FLOOR - 3);
  L.coins(107, 111);
  L.hint(109, 'Low branch ahead!  Hold DOWN while running to SLIDE under it (or hop over).');
  L.add('hazard.branch', 115);
  L.coins(114, 116, FLOOR);
  L.add('box', 120, 12, { reward: 'random', pool: ['lifebuoy', 'skate', 'cycle'] });
  L.add('deco.snowman', 123, FLOOR, { mode: 'watch' });
  L.add('checkpoint', 127);

  // ---- 3-3 RIVAL RUN (130-200): race the AI rivals ------------------------
  L.say(130, "A race! The other runners are AI, like me. Don't let them beat you!", 0.15);
  L.add('trigger.race', 133, FLOOR, { finishX: 196, rivals: 3 });
  L.coins(136, 140);
  L.add('hazard.log', 143);
  L.arc(141, 145);
  L.pit(150, 152);
  L.arc(149, 153);
  L.add('hazard.log', 159);
  L.coins(161, 165);
  L.add('deco.snowman', 166, FLOOR, { mode: 'away' });
  L.pit(169, 171);
  L.arc(168, 172);
  L.add('hazard.log', 178);
  L.solid(184, 187, 14, 14);
  L.coins(184, 187, 13);
  L.coins(190, 194);
  L.add('race.finish', 196);
  L.add('checkpoint', 200);

  // ---- 3-4 EMBER WOODS (200-265): fire, wolves, watching snowmen, secret --
  L.say(202, "Do you smell smoke? ...It's fine. It's probably fine.", 0.45);
  L.hint(205, 'Fire burns.  A FLIP passes straight through a hazard for a moment.');
  L.add('hazard.fire', 209);
  L.add('deco.snowman', 212, FLOOR, { mode: 'watch' });
  L.add('hazard.fire', 217);
  L.arc(215, 219, FLOOR - 4);
  L.add('enemy.wolf', 226);
  L.coins(222, 230, FLOOR, 2);
  L.add('deco.snowman', 233, FLOOR, { mode: 'late' });

  // Secret coin room: a hollow under the ledge, entered from the right
  // through a curtain of falling snow.
  L.solid(236, 237, 14, 14); // step up
  L.solid(238, 247, 12, 14); // the ledge
  L.clear(240, 247, 13, 14); // the room inside it
  L.coins(241, 246, 14);
  L.coins(241, 246, 13);
  L.add('secret.curtain', 247, 14, { height: 2 });
  L.coins(239, 246, 11, 2);
  L.add('critter.bird', 244, 11);
  L.say(250, 'Did that snowman just... no. Never mind. Keep going.', 0.55);
  L.add('deco.snowman', 252, FLOOR, { mode: 'watch' });
  L.add('hazard.fire', 255);
  L.add('enemy.wolf', 253);
  L.add('checkpoint', 263);

  // ---- 3-5 THE HUNT (265-374): the pack chases you to the exit ------------
  L.say(265, 'Wolves. A LOT of wolves. Run. Please run!', 0.7);
  L.add('trigger.chase', 268, FLOOR, { kind: 'wolf', endX: 358 });
  L.add('hazard.log', 276);
  L.arc(274, 278);
  L.pit(282, 284);
  L.arc(281, 285);
  L.add('hazard.fire', 290);
  L.add('hazard.log', 296);
  L.say(299, 'A bicycle?! TAKE IT! Smash through everything!', 0.8);
  L.add('box', 302, BOX_Y, { reward: 'cycle' });
  L.add('hazard.log', 311);
  L.add('hazard.log', 312);
  L.add('hazard.log', 313);
  L.coins(314, 317);
  L.add('hazard.log', 318);
  L.add('hazard.fire', 326);
  L.arc(324, 328, FLOOR - 4);
  L.pit(334, 337);
  L.arc(333, 338, FLOOR - 4);
  L.add('hazard.log', 344);
  L.add('hazard.log', 345);
  L.coins(347, 355, FLOOR, 2);
  L.say(359, 'You made it! ...Why are all the snowmen looking at us?', 0.9);
  L.add('deco.snowman', 361, FLOOR, { mode: 'watch' });
  L.add('deco.snowman', 363, FLOOR, { mode: 'late' });
  L.add('deco.snowman', 365, FLOOR, { mode: 'watch' });
  L.add('goal', 369);

  return {
    id: '1-3',
    world: 1,
    name: 'Whispering Pines',
    theme: 'pines',
    playerStart: { x: 3, y: FLOOR },
    legend: LEGEND,
    hint: 'New moves: jump again in mid-air to FLIP  ·  hold DOWN to SLIDE  ·  bump the mystery boxes!',
    snow: 0.8,
    depth: true,
    medal: { goldMs: 120000, silverMs: 180000 },
    mood: [
      {
        x: 0,
        sky: 0x8fd3f4,
        tint: 0xffffff,
        tintAlpha: 0,
        unease: 0,
        music: 'happy',
        label: '3-1   SUNNY TRAIL',
      },
      {
        x: 70,
        sky: 0x9ad6f0,
        tint: 0xfff2c4,
        tintAlpha: 0.05,
        unease: 0.1,
        music: 'happy',
        label: '3-2   MYSTERY CLEARING',
      },
      {
        x: 130,
        sky: 0xf2c58a,
        tint: 0xffc978,
        tintAlpha: 0.1,
        unease: 0.25,
        music: 'golden',
        label: '3-3   RIVAL RUN',
      },
      {
        x: 200,
        sky: 0xe5855a,
        tint: 0xff7a3c,
        tintAlpha: 0.16,
        unease: 0.5,
        music: 'sunset',
        label: '3-4   EMBER WOODS',
      },
      {
        x: 265,
        sky: 0x7a3550,
        tint: 0xb0304a,
        tintAlpha: 0.13,
        unease: 0.8,
        music: 'tense',
        label: '3-5   THE HUNT',
      },
      { x: 374, sky: 0x4a2244, tint: 0x70204a, tintAlpha: 0.18, unease: 0.95, music: 'tense' },
    ],
    map: L.map(),
    objects: L.objects,
  };
}

/* ====================================================================== */
/*  LEVEL 4 — THE HOLLOW CANYON                                             */
/*  Something is wrong from the first step.                                 */
/* ====================================================================== */

function buildCanyon() {
  const L = level(342);

  for (const x of [11, 27, 41, 55, 70, 89, 109, 124, 136, 208, 222, 243, 263, 281, 310, 322, 333]) {
    L.add('deco.deadTree', x);
  }
  for (const x of [6, 20, 34, 48, 66, 98, 132, 146, 206, 218, 304, 316, 328]) L.add('deco.lamp', x);

  // ---- 4-1 SILENT ENTRANCE (0-60): icicles and fire jets ------------------
  L.say(5, "...Oh. It's you. You've been here before...", 0.9);
  L.add('npc.static', 8, FLOOR, {
    dark: true,
    lines: [
      "You've been here before...",
      'I remember this place...',
      'Mind the lights. They do that.',
    ],
  });
  L.coins(11, 14);
  L.add('critter.crows', 16, FLOOR, { count: 5 });
  L.hint(19, 'Icicles shake before they fall.  Do not stop underneath them.');
  L.solid(22, 30, 9, 10); // rock shelf with icicles under it
  for (const x of [23, 25, 27, 29]) L.add('hazard.icicle', x, 11);
  L.coins(23, 29, FLOOR, 2);
  L.hint(34, 'Vents glow before they burst.  Wait for the flame to drop, then go.');
  L.add('hazard.jet', 38, FLOOR, { phase: 0 });
  L.add('hazard.jet', 43, FLOOR, { phase: 1500 });
  L.coins(40, 41);
  L.add('critter.crows', 46, FLOOR, { count: 6 });
  L.pit(50, 52);
  L.arc(49, 53);
  L.add('checkpoint', 57);

  // ---- 4-2 ARCHER PASS (60-130): the shield, blocking and parrying --------
  L.say(61, 'I remember this place... the archers. They always shoot first.', 0.9);
  L.add('box', 64, BOX_Y, { reward: 'shield' });
  L.coins(67, 72);
  L.add('enemy.archer', 79);
  L.pit(84, 86);
  L.arc(83, 87);
  L.add('enemy.archer', 95);
  L.add('box', 100, BOX_Y, { reward: 'shield' });
  L.add('hazard.jet', 104, FLOOR, { phase: 700 });
  L.say(106, 'Why does this feel familiar?', 0.92);
  L.coins(107, 110);
  L.add('enemy.archer', 113);
  L.add('enemy.archer', 117);
  L.add('box', 121, 12, { reward: 'random', pool: ['shield', 'lifebuoy'] });
  L.add('checkpoint', 127);

  // ---- 4-3 THE GAP (130-215): the aeroplane and the sky message -----------
  L.say(131, 'There is no bridge. There never was one. Take the box.', 0.95);
  L.coins(134, 138);
  L.add('box', 141, BOX_Y, { reward: 'plane', flyTo: 207 });
  L.pit(150, 203);
  // A rising trail that leads the plane up to the message.
  for (let i = 0; i < 6; i++) L.add('coin', 146 + i * 2, 11 - i * 1.1, { sky: true });
  // Sky coins that spell a word. Five letters, 20 tiles wide.
  L.add('coins.text', 158.5, 4, { text: 'AGAIN', spacing: 22 });
  // ...and a falling trail down to the landing strip.
  for (let i = 0; i < 9; i++) {
    L.add('coin', 181 + i * 2.5, 6 + Math.sin(i * 0.9) * 1.5 + i * 0.55, { sky: true });
  }
  L.coins(207, 209);
  L.add('checkpoint', 211);

  // ---- 4-4 SHADOW RUN (215-300): it is behind you -------------------------
  L.say(216, 'Something is wrong.', 1);
  L.add('trigger.chase', 220, FLOOR, { kind: 'shadow', endX: 296 });
  L.add('box', 225, BOX_Y, { reward: 'lifebuoy' });
  L.add('box', 231, BOX_Y, { reward: 'shield' });
  L.coins(233, 237);
  L.add('enemy.sentinel', 242);
  L.pit(247, 250);
  L.arc(246, 251, FLOOR - 4);
  L.solid(255, 261, 9, 10);
  for (const x of [256, 258, 260]) L.add('hazard.icicle', x, 11);
  L.coins(256, 260, FLOOR, 2);
  L.add('hazard.jet', 267, FLOOR, { phase: 300 });
  L.add('enemy.sentinel', 277);
  L.pit(284, 286);
  L.arc(283, 287);
  L.coins(289, 294);
  L.add('checkpoint', 299);

  // ---- 4-5 HALL OF ECHOES (300-342): the twist ----------------------------
  L.add('trigger.ending', 303);
  L.add('goal', 337);

  return {
    id: '1-4',
    world: 1,
    name: 'The Hollow Canyon',
    theme: 'canyon',
    playerStart: { x: 3, y: FLOOR },
    legend: LEGEND,
    hint: 'Shield: hold K (or X / Shift) to BLOCK.  Tap it just before a shot lands to PARRY it back.',
    snow: 0.18,
    depth: true,
    echoes: true,
    medal: { goldMs: 150000, silverMs: 220000 },
    mood: [
      {
        x: 0,
        sky: 0x3a2a5c,
        tint: 0x2a1a4a,
        tintAlpha: 0.08,
        unease: 0.55,
        music: 'eerie',
        label: '4-1   SILENT ENTRANCE',
      },
      {
        x: 60,
        sky: 0x33244f,
        tint: 0x2a1a4a,
        tintAlpha: 0.1,
        unease: 0.65,
        music: 'eerie',
        label: '4-2   ARCHER PASS',
      },
      {
        x: 130,
        sky: 0x2a1f44,
        tint: 0x24143c,
        tintAlpha: 0.12,
        unease: 0.72,
        music: 'eerie',
        label: '4-3   THE GAP',
      },
      {
        x: 215,
        sky: 0x1c1430,
        tint: 0x180c2c,
        tintAlpha: 0.15,
        unease: 0.9,
        music: 'tense',
        label: '4-4   SHADOW RUN',
      },
      {
        x: 300,
        sky: 0x0e0a1a,
        tint: 0x0c0618,
        tintAlpha: 0.18,
        unease: 1,
        music: 'eerie',
        label: '4-5   HALL OF ECHOES',
      },
    ],
    map: L.map(),
    objects: L.objects,
  };
}

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../src/levels/world1');
for (const def of [buildPines(), buildCanyon()]) {
  writeFileSync(resolve(out, `${def.id}.json`), JSON.stringify(def, null, 2) + '\n');
  console.log(
    `wrote ${def.id}.json  (${def.map[0].length}x${def.map.length}, ${def.objects.length} objects)`,
  );
}
