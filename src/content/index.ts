import { registerEntity } from '@/core/Registry';
import { Coin } from '@/entities/Coin';
import { Goal } from '@/entities/Goal';
import { MovingPlatform } from '@/entities/MovingPlatform';
import { Npc } from '@/entities/Npc';
import { Walker } from '@/entities/enemies/Walker';
import { ART } from '@/core/gameArt';
import { bus } from '@/core/EventBus';
import {
  Bird,
  Bunny,
  CrowFlock,
  Lamp,
  Snowman,
  Tree,
  type SnowmanMode,
} from '@/entities/world/Critters';
import { Boar, Shooter, Wolf } from '@/entities/world/Foes';
import { Branch, Fire, FireJet, Icicle, Log } from '@/entities/world/Hazards';
import { MysteryBox, boxOptions } from '@/entities/world/MysteryBox';
import {
  Checkpoint,
  FinishFlag,
  SnowCurtain,
  Trigger,
  spawnSkyText,
} from '@/entities/world/Triggers';
import { num, str } from '@/entities/world/util';
import { GAME } from '@/config/game';

/**
 * ┌──────────────────────────────────────────────────────────────────┐
 * │  YOUR GAME LIVES HERE                                            │
 * └──────────────────────────────────────────────────────────────────┘
 *
 * Every object in a level JSON is created by a factory registered below.
 * `"type": "coin"` in JSON -> the coin factory -> `new Coin(...)`.
 *
 * The built-ins are registered first. Add your own in the PARTICIPANT ZONE.
 *
 * The factory receives pixel coordinates (the level loader has already
 * converted the tile position for you).
 */

/* ------------------------------------------------------------ built-ins */

registerEntity(
  'coin',
  (scene, spec) => new Coin(scene, spec.x, spec.y, { sky: spec.sky === true }),
);

registerEntity('enemy.walker', (scene, spec) => new Walker(scene, spec.x, spec.y));

registerEntity('goal', (scene, spec) => new Goal(scene, spec.x, spec.y));

registerEntity('platform.moving', (scene, spec) => {
  return new MovingPlatform(scene, spec.x, spec.y, {
    dx: Number(spec.dx ?? 0),
    dy: Number(spec.dy ?? 0),
    speed: Number(spec.speed ?? 80),
  });
});

registerEntity('npc.keeper', (scene, spec) => {
  return new Npc(scene, spec.x, spec.y, {
    name: String(spec.name ?? 'Keeper'),
    lines: Array.isArray(spec.lines) ? spec.lines.map(String) : [],
    // Optional: `"texture": "npc-smith"` in level JSON after preloading
    // `assets/npc-smith.png`. See docs/CHARACTERS.md.
    texture: typeof spec.texture === 'string' ? spec.texture : undefined,
  });
});

/* ------------------------------------------------- PARTICIPANT ZONE ___ */

// TODO(workshop): register your NPC here (challenge 1).
// TODO(workshop): register your enemy here (challenge 2).
// TODO(workshop): register your collectible here (challenge 6).
//
// One line each. The walkthroughs are in docs/CHALLENGES.md.
//
// Pattern:
//   import { MyThing } from '@/entities/MyThing';
//   registerEntity('my.thing', (scene, spec) => new MyThing(scene, spec.x, spec.y));

/**
 * A second NPC type. Copy this pattern for your own characters.
 *
 *   import { Npc } from '@/entities/Npc';
 *
 *   registerEntity('npc.smith', (scene, spec) =>
 *     new Npc(scene, spec.x, spec.y, {
 *       name: 'Smith',
 *       lines: ['I fix things.', 'Mostly things I broke.'],
 *     }),
 *   );
 *
 * Then in any level JSON:
 *
 *   { "type": "npc.smith", "x": 12, "y": 13 }
 */

/**
 * Your first enemy. Copy `Walker` (src/entities/enemies/Walker.ts) to a new
 * file, change how it moves, then register it here.
 *
 *   import { MySlime } from '@/entities/enemies/MySlime';
 *   registerEntity('enemy.slime', (scene, spec) => new MySlime(scene, spec.x, spec.y));
 */

/* ------------------------------------------------ DECODIFY: FROZEN SIGNAL */

// Everything below is used by Level 3 (Whispering Pines) and Level 4 (The
// Hollow Canyon). Level JSON gives positions in tiles; `spec.x` / `spec.y`
// arrive here as the pixel centre of that tile. Extra fields that are tile
// distances (endX, finishX, flyTo) are converted with `px()`.

const px = (tiles: number): number => tiles * GAME.TILE_SIZE + GAME.TILE_SIZE / 2;

// --- Static, the radio robot ------------------------------------------------
registerEntity('npc.static', (scene, spec) => {
  return new Npc(scene, spec.x, spec.y, {
    name: 'Static',
    lines: Array.isArray(spec.lines) ? spec.lines.map(String) : ['...'],
    texture: spec.dark === true ? ART.staticBotDark : ART.staticBot,
  });
});

// --- enemies ----------------------------------------------------------------
registerEntity('enemy.boar', (scene, spec) => new Boar(scene, spec.x, spec.y));
registerEntity('enemy.wolf', (scene, spec) => new Wolf(scene, spec.x, spec.y));
registerEntity(
  'enemy.archer',
  (scene, spec) => new Shooter(scene, spec.x, spec.y, 'archer', num(spec.facing, -1)),
);
registerEntity(
  'enemy.sentinel',
  (scene, spec) => new Shooter(scene, spec.x, spec.y, 'sentinel', num(spec.facing, -1)),
);

// --- hazards ----------------------------------------------------------------
registerEntity('hazard.fire', (scene, spec) => new Fire(scene, spec.x, spec.y));
registerEntity('hazard.log', (scene, spec) => new Log(scene, spec.x, spec.y));
registerEntity('hazard.branch', (scene, spec) => new Branch(scene, spec.x, spec.y));
registerEntity('hazard.icicle', (scene, spec) => new Icicle(scene, spec.x, spec.y));
registerEntity(
  'hazard.jet',
  (scene, spec) => new FireJet(scene, spec.x, spec.y, num(spec.phase, 0)),
);

// --- mystery box ------------------------------------------------------------
// "reward": "lifebuoy" | "cycle" | "skate" | "plane" | "shield" | "random"
// "pool":   rewards a random box may roll        "flyTo": plane landing tile
registerEntity('box', (scene, spec) => new MysteryBox(scene, spec.x, spec.y, boxOptions(spec)));

// --- animals and scenery ------------------------------------------------------
registerEntity('critter.bunny', (scene, spec) => new Bunny(scene, spec.x, spec.y));
registerEntity('critter.bird', (scene, spec) => new Bird(scene, spec.x, spec.y));
registerEntity(
  'critter.crows',
  (scene, spec) => new CrowFlock(scene, spec.x, spec.y, num(spec.count, 5)),
);
registerEntity(
  'deco.snowman',
  (scene, spec) => new Snowman(scene, spec.x, spec.y, str(spec.mode, 'watch') as SnowmanMode),
);
registerEntity('deco.pine', (scene, spec) => new Tree(scene, spec.x, spec.y, false));
registerEntity('deco.deadTree', (scene, spec) => new Tree(scene, spec.x, spec.y, true));
registerEntity('deco.lamp', (scene, spec) => new Lamp(scene, spec.x, spec.y));

// --- checkpoints, secrets, the race flag, sky coins --------------------------
registerEntity('checkpoint', (scene, spec) => new Checkpoint(scene, spec.x, spec.y));
registerEntity(
  'secret.curtain',
  (scene, spec) => new SnowCurtain(scene, spec.x, spec.y, num(spec.height, 2)),
);
registerEntity('race.finish', (scene, spec) => new FinishFlag(scene, spec.x, spec.y));
registerEntity('coins.text', (scene, spec) =>
  spawnSkyText(scene, spec.x, spec.y, str(spec.text, 'AGAIN'), num(spec.spacing, 22)),
);

// --- triggers: invisible lines that start things -----------------------------
// Static talks over the radio (once per attempt, not again after a respawn).
registerEntity(
  'trigger.say',
  (scene, spec) =>
    new Trigger(
      scene,
      spec.x,
      (s) =>
        s.say(str(spec.text, '...'), typeof spec.unease === 'number' ? spec.unease : undefined),
      `say:${Math.round(spec.x)}`,
    ),
);
registerEntity(
  'trigger.hint',
  (scene, spec) =>
    new Trigger(
      scene,
      spec.x,
      () => bus.emit('toast', { text: str(spec.text, '') }),
      `hint:${Math.round(spec.x)}`,
    ),
);
// The thing behind you: "kind": "wolf" | "shadow", "endX": tile where it gives up.
registerEntity(
  'trigger.chase',
  (scene, spec) =>
    new Trigger(scene, spec.x, (s) =>
      s.startChase(spec.kind === 'shadow' ? 'shadow' : 'wolf', px(num(spec.endX, 0))),
    ),
);
// A race against AI rivals to the tile `finishX`.
registerEntity(
  'trigger.race',
  (scene, spec) =>
    new Trigger(scene, spec.x, (s) => s.startRace(px(num(spec.finishX, 0)), num(spec.rivals, 3))),
);
registerEntity(
  'trigger.ending',
  (scene, spec) => new Trigger(scene, spec.x, (s) => s.playEnding()),
);

// Nothing else needed: importing this file runs the registrations.
