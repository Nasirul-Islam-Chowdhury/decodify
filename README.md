# Decodify: Frozen Signal

**Decodify** is a 2D platformer built with Phaser 3 + TypeScript for the **Decode December: Online Preliminary Hackathon**. This build keeps the two starter levels and adds two new ones that tell one small story:

> A happy snow world slowly goes wrong. Your radio friend **STATIC** starts out cheerful, gets nervous, and ends up saying things like _"You have done this before..."_. At the end you find out why: the canyon is full of ghosts, and they are replays of **your own earlier runs**.

Everything you see and hear is generated in code. No image, sound or font files were added, and the game needs no network.

## Quickstart

Needs **Node 22.12+** (`node -v`).

```bash
npm install
```

```bash
npm run dev
```

Open the printed URL, press Enter, pick a level. On Windows PowerShell use `npm.cmd` if `npm` is blocked.

**Judges:** on Level Select press **`U`** to unlock every level, then **`3`** or **`4`** to jump straight to the new ones.

## Levels

| #   | Name                        | What it is                                                                                                                                                                        |
| :-- | :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1-1 | First Steps                 | Starter level, unchanged                                                                                                                                                          |
| 1-2 | The Toolkit                 | Starter level, unchanged                                                                                                                                                          |
| 1-3 | **Whispering Pines** (new)  | Sunny snow forest that slides into sunset. Flips, mystery boxes, a race against AI rivals, a hidden coin room, and a wolf pack that hunts you to the exit.                        |
| 1-4 | **The Hollow Canyon** (new) | Dark, drained and foggy. Archers and laser sentinels you beat with a parry shield, an aeroplane flight over a huge gap, a shadow that hunts you, and the hall of your own ghosts. |

### 1-3 Whispering Pines, zone by zone

1. **Sunny Trail**: learn the flip. Bunnies run, birds fly off, snowmen watch you.
2. **Mystery Clearing**: mystery boxes. A lifebuoy saves you from the first big pit, a skateboard speeds you up, a low branch teaches the slide.
3. **Rival Run**: a rolling-start race against three AI rivals.
4. **Ember Woods**: campfires turn the snow into embers. A patrol wolf, and a secret coin room behind a curtain of falling snow.
5. **The Hunt**: a wolf pack chases you. Grab the bicycle and smash through the logs.

### 1-4 The Hollow Canyon, zone by zone

1. **Silent Entrance**: crows, shaking icicles, fire jets that glow before they burst.
2. **Archer Pass**: get a shield, block arrows, or parry them straight back.
3. **The Gap**: an aeroplane. Fly, loop, and read the message written in sky coins.
4. **Shadow Run**: the music stops. Eyes first, then the body. Laser sentinels on the way.
5. **Hall of Echoes**: the ending.

## Custom mechanics

| Mechanic                    | How it works                                                                                                                                                                                                                                                                                                            |
| :-------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Flip + combo**            | Jump again in the air to flip (it also makes you untouchable for a moment). Two flips in a chain give a speed boost.                                                                                                                                                                                                    |
| **Slide**                   | Hold Down while running to slide under branches and lunges.                                                                                                                                                                                                                                                             |
| **Mystery boxes**           | Slot-machine spin, then one of: Bicycle, Skateboard, Lifebuoy, Shield, Aeroplane. A timer bar shows what is left.                                                                                                                                                                                                       |
| **Lifebuoy**                | Stored until you fall in a pit, then pulls you out: "SAVED!", no life lost.                                                                                                                                                                                                                                             |
| **Bicycle / Skateboard**    | Timed speed rides. The bicycle smashes logs.                                                                                                                                                                                                                                                                            |
| **Shield, block and parry** | Hold the shield to block (3 hits, it cracks). Tap it just before impact to **parry**: the shot flies back and takes out whoever fired it.                                                                                                                                                                               |
| **Aeroplane**               | Steer up and down, Space loops the loop, lands you safely on the far side.                                                                                                                                                                                                                                              |
| **Rear chase**              | Wolves (1-3) and the Shadow (1-4) stay behind you. They close in when you slow down and warn with "!!" before a lunge. Flip over it, slide under it, outrun it, or turn and block or parry. A miss is a "CLOSE CALL!". After a bite they back off so you can recover.                                                   |
| **Race vs AI rivals**       | Three computer-controlled racers with live positions, progress dots, a finish line and a winner banner. This is **not** online multiplayer: the rivals run locally and are labelled "AI".                                                                                                                               |
| **Checkpoints**             | Flags that save your place, give back one life, and keep the coins you already banked.                                                                                                                                                                                                                                  |
| **Medals**                  | Gold / silver / bronze from time, lives lost and coins. Best medal and time show on Level Select.                                                                                                                                                                                                                       |
| **Ghost replays**           | The game records your position during every attempt at 1-4. The ending replays those real recordings. If there are none yet, it says so and shows only your current run. Nothing is faked.                                                                                                                              |
| **Living world**            | Sky, tint, music and weather blend across each level. After the ending the title screen stays corrupted (press `R` twice there to reset everything).                                                                                                                                                                    |
| **2.5D depth pass**         | The new levels are still 2D to play, but they are drawn with depth: the ground has a visible top face, everything casts a soft shadow, fires and lamps cut real pools of light into the dark, far tree lines and a foreground layer are out of focus, and clouds rush past the aeroplane. It never changes a collision. |

## Controls

| Action                           | Keys                                                    |
| :------------------------------- | :------------------------------------------------------ |
| Move                             | `A` / `D` or Left / Right                               |
| Jump                             | `Space`, `W`, `Z` or Up                                 |
| **Flip**                         | Jump again while in the air                             |
| **Slide**                        | `S` or Down while running                               |
| **Shield: block**                | Hold `K`, `X` or `Shift` (needs a shield from a box)    |
| **Shield: parry**                | Tap the shield key just before the hit lands, facing it |
| **Aeroplane**                    | Up / Down to steer, `Space` or `Z` to loop              |
| Pause                            | `Esc` or `P`                                            |
| In pause: music volume           | `[` and `]`                                             |
| In pause: sound volume           | `-` and `=`                                             |
| In pause: mute                   | `M`                                                     |
| Restart level                    | `R`                                                     |
| Unlock all levels (Level Select) | `U`                                                     |
| Tuning panel                     | `~` (backtick)                                          |
| Erase saved progress             | `R` twice on the title screen                           |

Touch devices still get the starter's on-screen move and jump buttons. The new moves (slide, shield, aeroplane steering) are keyboard only.

## AI and offline behaviour

- The game uses **no AI service and no network at all**. The optional starter client in `src/ai/client.ts` is left in place but is never called, so there is nothing to switch off and nothing to fall back from.
- "AI rivals" are small local rule-based racers (`src/entities/world/Race.ts`).
- No API keys exist anywhere in the project.

## Asset credits

- **Art:** all sprites, tiles and backgrounds are drawn at start-up on canvases in `src/core/textures.ts` (starter) and `src/core/gameArt.ts` (new).
- **Sound and music:** all synthesized live with the Web Audio API in `src/systems/Audio.ts`.
- **Fonts:** system fonts only.
- **Engine:** [Phaser 3](https://phaser.io) (MIT). Starter kit by the Decode December organizers.
- No third-party images, sounds, music or fonts.

## What changed from the starter

- Two new data-driven levels (`src/levels/world1/1-3.json`, `1-4.json`), generated by `scripts/gen-levels.mjs` and checked by the starter's validator.
- New hero class `Racer` (extends the starter `Player`) with flip, slide, shield and rides.
- About 25 new entity types registered through the starter's entity registry (`src/content/index.ts`): foes, hazards, critters, boxes, checkpoints, triggers.
- Pure game rules in `src/systems/rules.ts`, `PowerUps.ts`, `mood.ts`, `GhostRecorder.ts`, `Progress.ts`, all unit tested.
- Screen effects in the HUD scene (`src/ui/ScreenFx.ts`), synthesized audio, richer result, pause, title and level-select screens.
- A 2.5D rendering pass (`src/systems/DepthFx.ts`), switched on per level with `"depth": true` and off for the starter levels.
- Small behaviour change for every level: coins you banked before dying stay banked.
- New level fields are documented in [docs/LEVEL_FORMAT.md](docs/LEVEL_FORMAT.md#frozen-signal-additions).

The full feature-by-feature status, including what was and was not verified, is in **[docs/CHECKLIST.md](docs/CHECKLIST.md)**.

## Team contribution summary

Solo entry.

| Who                                                     | What                                                                       |
| :------------------------------------------------------ | :------------------------------------------------------------------------- |
| Md Nasirul Islam Chowdhury                              | Game concept and story, feature list for both levels, direction and review |
| Claude Code (AI coding assistant, allowed by the rules) | Implementation, tests and documentation under that direction               |

## Demo video plan (2 to 5 minutes)

1. **0:00** Title screen (name "Decodify"), Level Select, press `U`.
2. **0:15** 1-3: flip + combo boost, coin streak, bunny / birds / snowmen.
3. **0:45** Mystery box spin, lifebuoy "SAVED!", skateboard, slide under the branch.
4. **1:15** Race against the AI rivals, finish banner.
5. **1:40** Ember woods, secret snow-curtain room.
6. **2:00** Wolf chase: close call, bicycle through the logs, results with medal.
7. **2:30** 1-4: crows, icicles, fire jets, shield block, then a parry.
8. **3:10** Aeroplane, loop, the "AGAIN" sky coins.
9. **3:35** Shadow chase and sentinel laser.
10. **4:10** Hall of Echoes with your recorded ghosts, final results, corrupted title screen.
11. **4:40** Terminal: `npm run check` passing.

## Scripts

| Command                       | What it does                                                                       |
| :---------------------------- | :--------------------------------------------------------------------------------- |
| `npm run dev`                 | Start the Vite dev server                                                          |
| `npm run check`               | Submission gate: name check, secret scan, `validate`, `typecheck`, `test`, `build` |
| `npm test`                    | Vitest unit tests (88)                                                             |
| `npm run test:e2e`            | Playwright end-to-end tests (7). Run `npx playwright install chromium` once first. |
| `npm run validate`            | Validate every level JSON                                                          |
| `npm run build`               | Type-check and build into `dist/`                                                  |
| `npm run preview`             | Serve the production build                                                         |
| `node scripts/gen-levels.mjs` | Rebuild 1-3 and 1-4 after editing the generator                                    |

## Project map

```text
src/
  main.ts                 Phaser config + scene list
  types.ts                shared, Phaser-free data types
  ai/client.ts            starter's optional AI client (not used by this game)
  config/                 game size, depth, physics tuning, themes
  core/                   event bus, entity registry, textures.ts + gameArt.ts
  content/                hero factory + every entity registration
  entities/               Player, Racer (new hero), Enemy, Coin, Npc, Goal, ...
  entities/world/         new: Foes, Hazards, Critters, MysteryBox, Chaser, Race, Triggers, Ghosts
  levels/                 worlds.ts + world1/1-1 ... 1-4.json
  scenes/                 Boot/Title, LevelSelect, Game, HUD, Pause, Result
  systems/                input, save, run state, level builder,
                          new: rules, PowerUps, RunStats, GhostRecorder, Progress, mood, Fx, Audio, DepthFx
  ui/                     Button, TuningPanel, TouchControls, ScreenFx (new)
scripts/                  validate-levels.ts, verify-submission.ts, gen-levels.mjs (new)
tests/                    unit/ (Vitest) and e2e/ (Playwright)
docs/                     CHECKLIST.md (new), starter guides, problem statement PDF
```

## Hackathon rules this build follows

- The name **Decodify** is kept on the title screen, browser tab, this heading and `package.json`.
- The game is playable from 1-1 to the ending with no dead ends; `U` unlocks all levels.
- At least two new levels and many custom mechanics.
- `npm run check` passes. No keys in `src/`, no `.env.local`, no `node_modules` in the repo.
- Still to do by hand: record the 2 to 5 minute video.

Starter documentation is unchanged in `docs/` ([CHALLENGES](docs/CHALLENGES.md), [EXTENDING](docs/EXTENDING.md), [LEVEL_FORMAT](docs/LEVEL_FORMAT.md), [AI](docs/AI.md), [TUNING](docs/TUNING.md), [ASSETS](docs/ASSETS.md), [problem statement](docs/Decodify_Problem_Statement.pdf)).
