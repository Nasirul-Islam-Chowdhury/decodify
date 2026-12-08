# Level format

A level is one JSON file in `src/levels/world1/`. It has two halves:

1. a rectangular ASCII **map**, one character per tile;
2. a list of **objects** (coins, enemies, NPCs, the goal, …) placed by tile
   coordinate.

The engine turns the map into merged collision bodies and hands each object to
the entity registry. Nothing about a specific level is hard-coded in the
loader.

Start by copying `src/levels/world1/_template.json`.

---

## A complete, minimal level

```json
{
  "id": "1-3",
  "world": 1,
  "name": "My Level",
  "theme": "dusk",
  "playerStart": { "x": 2, "y": 10 },
  "legend": {
    "#": "solid",
    "=": "oneway",
    "^": "spike",
    "S": "spring"
  },
  "map": [
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "....................=====.......................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "................................................",
    "#########.......########........################",
    "#########.......########........################"
  ],
  "objects": [
    { "type": "goal", "x": 40, "y": 10 },
    { "type": "coin", "x": 8, "y": 10 },
    { "type": "enemy.walker", "x": 20, "y": 10 }
  ],
  "hint": "Optional one-line tip shown when the level starts."
}
```

`playerStart` decides where you appear; the map itself does not mark the spawn.
Objects are placed in tile units and may sit on empty tiles.

---

## Top-level fields

| Field         | Type                           | Required | Notes                                                      |
| ------------- | ------------------------------ | -------- | ---------------------------------------------------------- |
| `id`          | string                         | yes      | Unique. Shown on level-select cards and saved as the key.  |
| `world`       | number                         | yes      | Groups levels in level select.                             |
| `name`        | string                         | yes      | Display name.                                              |
| `theme`       | `"meadow" \| "cave" \| "dusk"` | no       | Defaults to `"meadow"`. Unknown themes fall back silently. |
| `tileSize`    | number                         | no       | Defaults to `32`. Change only if you know why.             |
| `playerStart` | `{ x, y }`                     | yes      | Tile coordinates. Must not be inside a solid tile.         |
| `legend`      | `{ "<char>": "<kind>" }`       | yes      | Maps map characters to tile kinds.                         |
| `map`         | string[]                       | yes      | Rows of equal length. Max 400×400.                         |
| `objects`     | object[]                       | no       | Everything that is not a tile.                             |
| `hint`        | string                         | no       | Toast shown for a few seconds on entry.                    |

Validation rules are enforced by `npm run validate`; see
[Validator](#validator) below.

---

## The map

- One character per tile, left to right, top to bottom.
- **Every row must be the same length.** This is the single most common mistake.
- Empty characters are `.`, a space, or `_`. They never need a legend entry.
- Any other character must appear in `legend`, or validation fails.
- The level's pixel size is `width × tileSize` by `height × tileSize`.

### Built-in tile kinds

| Kind     | Default char | Collision                                  | Drawn as          |
| -------- | ------------ | ------------------------------------------ | ----------------- |
| `solid`  | `#`          | Solid on all sides.                        | Grass-topped dirt |
| `oneway` | `=`          | Solid only from above. Jump up through it. | Thin platform     |
| `spike`  | `^`          | No collision; kills on overlap.            | Spikes            |
| `spring` | `S`          | No collision; launches the player upward.  | Bounce pad        |

The character is yours to choose. `legend` is what gives it meaning, so you can
use `X` for solid and `~` for spikes if that reads better to you.

```json
"legend": { "X": "solid", "~": "spike" }
```

`spike` and `spring` become real entities when the level is built, so they
already behave correctly without object entries.

### Authoring tips

- Use a monospace font in your editor so columns line up.
- Keep a full row of `#` at the bottom as a floor and a row of `#` at the left
  as a wall until the map feels right.
- Because all rows must match, build the map by copy/pasting a blank row and
  editing it, rather than typing rows from scratch.
- `npm run validate` gives the row number when a row is the wrong length.

---

## Objects

Each object has a `type` (a string looked up in the entity registry) and tile
coordinates `x`, `y`.

```json
{ "type": "coin", "x": 12, "y": 9 }
```

The loader converts the tile coordinate to the centre of that tile in pixels
before calling the factory. Beyond `type`, `x`, and `y`, every other field is
passed through untouched — that is how each type gets its own options.

### Built-in types

| Type              | Extra fields        | Behaviour                                            |
| ----------------- | ------------------- | ---------------------------------------------------- |
| `coin`            | —                   | Collectible worth 10 points. Bobs.                   |
| `goal`            | —                   | Level exit. **Every level needs exactly one.**       |
| `enemy.walker`    | —                   | Patrols, turns at walls and ledges. Stomp to defeat. |
| `npc.keeper`      | `name`, `lines[]`   | Friendly NPC. Bumps into them to read dialogue.      |
| `platform.moving` | `dx`, `dy`, `speed` | Glides back and forth. `dx`/`dy` are in tiles.       |

Example with options:

```json
{
  "type": "npc.keeper",
  "x": 5,
  "y": 13,
  "name": "Keeper",
  "lines": ["Welcome.", "The spring is your friend.", "Mind the spikes."]
}
```

```json
{ "type": "platform.moving", "x": 23, "y": 13, "dx": 5, "dy": 0, "speed": 90 }
```

### Where an object sits

Most objects are centred on their tile. Two useful exceptions:

- `goal` is anchored at its **bottom** and is 96 px tall, so place it in the
  empty tile above the floor. A goal at `y: 13` stands on a floor at row 14.
- `npc.keeper` stands centred, with its name label below its feet.

### Unknown types do not crash

If a level references a type that is not registered, the loader logs a warning
and skips it. That keeps a participant's typo from making the level
unplayable. The warning lists every registered type.

---

## Validator

```bash
npm run validate
```

It checks every JSON file under `src/levels/`, except files beginning with `_`
(templates). It reports:

**Errors**

- missing or invalid `id`, `name`, `world`
- `map` not a non-empty array of strings
- rows of different lengths
- characters not covered by `legend`
- unknown tile kinds
- `playerStart` outside the map or inside a solid tile
- objects without `type`/`x`/`y`
- no `goal` object
- duplicate level ids across files

**Warnings**

- objects outside the map bounds
- more than one goal (only the first is used)

The same validator runs in the unit tests, so `npm test` protects it too.

---

## Adding a level

1. Copy `src/levels/world1/_template.json` to `src/levels/world1/1-3.json`.
2. Edit `id`, `name`, map, legend, and objects.
3. Open `src/levels/worlds.ts` and add two lines:

   ```ts
   import level13 from './world1/1-3.json';
   ```

   then add it to the world's `levels` array:

   ```ts
   levels: [level11 as LevelDef, level12 as LevelDef, level13 as LevelDef],
   ```

4. Run `npm run validate`, then `npm run dev`.

Level select, the next-level button, unlocking, and saved bests all update
automatically. You do not touch any scene.

> Why the `as LevelDef` casts? JSON imports are typed structurally and the
> `legend` values come in as `string`. The validator is the real guarantee that
> the data matches the type.

---

## Levels built at runtime

A level does not have to be a file. Anything that produces a valid `LevelDef`
can be registered while the game is running — a level editor, a seed, or a
model response.

```ts
import { registerLevel } from '@/levels/worlds';
import { validateLevel } from '@/utils/validateLevel';
import type { LevelDef } from '@/types';

const candidate: LevelDef = buildMyLevel();
if (validateLevel(candidate).errors.length === 0) {
  registerLevel(candidate);
  this.scene.start('Game', { levelId: candidate.id });
}
```

Runtime levels are found by `getLevel()`, so `GameScene`, the HUD, restart, and
completion all work unchanged. They do **not** appear in level select unless
you also add them to a world's `levels` array.

**Always validate generated data first.** `validateLevel` is the same check the
CLI runs; it catches ragged rows, unknown legend characters, spawns inside
walls, and a missing goal. The AI walkthrough in [AI.md](AI.md) uses this as the
type guard for a generated level.

---

## Frozen Signal additions

Levels 1-3, 1-4 and 1-5 use a few extra optional fields and object types. Starter
levels do not need any of them. All three are written by
`scripts/gen-levels.mjs`; edit that file and run `node scripts/gen-levels.mjs`
rather than editing the JSON by hand.

### Extra top-level fields

| Field    | Type                                    | Notes                                                                                            |
| -------- | --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `theme`  | also `"pines"`, `"canyon"`, `"archive"` | Snow forest, dark canyon and memory archive tile sets.                                           |
| `mood`   | stop[]                                  | `{ x, sky, tint, tintAlpha, unease, music, label }`, blended along x.                            |
| `medal`  | `{ goldMs, silverMs }`                  | Turns on the timer, medals and the detailed result screen.                                       |
| `snow`   | number 0..1                             | Snowfall strength.                                                                               |
| `echoes` | boolean                                 | Record and replay the player's own runs (ending level).                                          |
| `depth`  | boolean                                 | Turn on the 2.5D pass: shadows, lighting, depth layers.                                          |
| `finale` | boolean                                 | The last level: ghosts are recorded, and finishing shows FINAL RESULTS and returns to the title. |

### Extra object types

| Type                                                                        | Extra fields                                                              | Behaviour                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `box`                                                                       | `reward`, `pool`, `flyTo`                                                 | Mystery box. `reward: "random"` picks from `pool`.                                                                                                                                                                                                                                                                                                                               |
| `checkpoint`                                                                | none                                                                      | Saves the respawn point, gives back one life.                                                                                                                                                                                                                                                                                                                                    |
| `enemy.boar`, `enemy.wolf`                                                  | none                                                                      | Patrol; warn, then charge / pounce.                                                                                                                                                                                                                                                                                                                                              |
| `enemy.archer`, `enemy.sentinel`                                            | `facing`                                                                  | Shoot at a player in front of them, after a warning.                                                                                                                                                                                                                                                                                                                             |
| `hazard.fire`, `hazard.log`, `hazard.branch`, `hazard.icicle`, `hazard.jet` | `phase` (jet)                                                             | Fire, breakable log, slide-under branch, falling icicle, timed fire jet.                                                                                                                                                                                                                                                                                                         |
| `critter.bunny`, `critter.bird`, `critter.crows`                            | `count` (crows)                                                           | Harmless animals that react to the player.                                                                                                                                                                                                                                                                                                                                       |
| `deco.snowman`, `deco.pine`, `deco.deadTree`, `deco.lamp`                   | `mode` (snowman)                                                          | Scenery. Snowman modes: `still`, `watch`, `late`, `away`.                                                                                                                                                                                                                                                                                                                        |
| `secret.curtain`                                                            | `height`                                                                  | Snow curtain that hides a secret room.                                                                                                                                                                                                                                                                                                                                           |
| `coins.text`                                                                | `text`, `spacing`                                                         | Coins laid out as letters in the sky.                                                                                                                                                                                                                                                                                                                                            |
| `race.finish`                                                               | none                                                                      | Finish flag for a race.                                                                                                                                                                                                                                                                                                                                                          |
| `trigger.say`, `trigger.hint`                                               | `text`, `unease`                                                          | A line from STATIC, or a toast.                                                                                                                                                                                                                                                                                                                                                  |
| `trigger.chase`                                                             | `kind`, `endX`                                                            | Starts the wolf or shadow chase until tile `endX`.                                                                                                                                                                                                                                                                                                                               |
| `trigger.race`                                                              | `finishX`, `rivals`                                                       | Starts a race against AI rivals.                                                                                                                                                                                                                                                                                                                                                 |
| `trigger.ending`                                                            | none                                                                      | Starts the ghost-hall ending.                                                                                                                                                                                                                                                                                                                                                    |
| `npc.observer`                                                              | `beat`, `intent`, `form`, `lines`, `linesAfter`, `mode`, `leave`, `event` | The Last Observer. `form`: `friendly`, `ghost` or `truth`. `mode`: `talk` (press E) or `bark` (speaks on his own as you pass). `lines` are always scripted; `beat` and `intent` label the scene for the optional AI companion. `linesAfter` replace `lines` once all Memory Cores are carried. `leave` makes him fade away afterwards. `event` is the story-memory tag recorded. |
| `core`                                                                      | `core` (1 to 3)                                                           | A Memory Core. Touch it to carry it.                                                                                                                                                                                                                                                                                                                                             |
| `archive.gate`                                                              | none                                                                      | A solid gate that opens when every core in the level is carried.                                                                                                                                                                                                                                                                                                                 |
| `platform.fade`                                                             | none                                                                      | Solid until stood on, then warns, vanishes and comes back.                                                                                                                                                                                                                                                                                                                       |
| `platform.signal`, `signal.lamp`                                            | `group` (0 or 1), `period`                                                | Platforms that take turns being solid, and the lamp that shows whose turn it is.                                                                                                                                                                                                                                                                                                 |
| `hazard.beam`, `hazard.firewall`                                            | none                                                                      | Slide under the beam; flip through the firewall.                                                                                                                                                                                                                                                                                                                                 |
| `deco.fragment`                                                             | `frame`, `collect`                                                        | Floating memory shard. `collect: true` makes it a pickup.                                                                                                                                                                                                                                                                                                                        |
| `deco.arch`, `deco.pillar`, `deco.tally`                                    | none                                                                      | Scenery. The tally stone shows one scratch per stored run of the level.                                                                                                                                                                                                                                                                                                          |
| `echo.memory`                                                               | `level`                                                                   | A window that replays the latest recorded run of that level, if any.                                                                                                                                                                                                                                                                                                             |
| `guide.trace`                                                               | `endX`, `moves`                                                           | A scripted, labelled guide that runs a route ahead of the player.                                                                                                                                                                                                                                                                                                                |
| `hint.zone`                                                                 | `x1`, `cause`                                                             | Names what a fall between `x` and `x1` really was, for the adaptive hints.                                                                                                                                                                                                                                                                                                       |
| `trigger.finale`, `trigger.transition`                                      | none / `text`                                                             | Starts the final cinematic / shows a short zone transition card.                                                                                                                                                                                                                                                                                                                 |
