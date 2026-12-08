# Master checklist: Decodify "Frozen Signal"

One list for every requested feature, with its real status and where it lives.

**Status words**

| Status                | Meaning                                                                                                                              |
| :-------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| Existing              | Shipped with the starter, kept working                                                                                               |
| Tested                | Built, and seen working: by an automated test, or by a scripted headless play-through of the real game (Chrome, zero console errors) |
| Completed             | Built, type-checked and running, but that exact behaviour was **not** individually observed                                          |
| In Progress / Missing | Not finished / not built                                                                                                             |

**How things were tested**

- `unit`: `tests/unit/*.test.ts` (88 tests, `npm test`)
- `e2e`: `tests/e2e/*.spec.ts` (7 tests, `npm run test:e2e`)
- `play`: scripted headless play-through of the real build, checking game state and screenshots
- Sound cannot be judged by a headless browser. Every sound item below is marked **Completed (not heard)**: the calls run without errors, but a human still has to listen once.

Last full gate: `npm run check` passes (identity, secret scan, validate, typecheck, 88 unit tests, build).

---

## Hackathon rules

| Rule                                                                 | Status                                                         | Where                                                                |
| :------------------------------------------------------------------- | :------------------------------------------------------------- | :------------------------------------------------------------------- |
| Name stays **Decodify** (title screen, tab, README heading, package) | Tested (`npm run check` identity step)                         | `src/scenes/BootScene.ts`, `index.html`, `README.md`, `package.json` |
| At least 2 new levels                                                | Tested (e2e)                                                   | `src/levels/world1/1-3.json`, `1-4.json`, `src/levels/worlds.ts`     |
| At least 1 custom mechanic                                           | Tested                                                         | flip combo, parry shield, chases, AI race, rides, ghosts (see below) |
| Playable Level 1 → last level, no crash / softlock                   | Tested (e2e: 1-1 → 1-2, and 1-3 → 1-4 → ending → title → menu) | `tests/e2e/smoke.spec.ts`, `tests/e2e/frozen.spec.ts`                |
| `U` on Level Select unlocks every level for judges                   | Tested (e2e)                                                   | `src/scenes/LevelSelectScene.ts`                                     |
| No API keys in `src/`, no `.env.local` / `node_modules` committed    | Tested (`npm run check` secret scan, `.gitignore`)             | n/a                                                                  |
| Works fully offline, no AI service needed                            | Tested (the game never calls `src/ai/client.ts`)               | README "AI and offline behaviour"                                    |
| README lists levels, mechanics, controls, credits, offline behaviour | Completed                                                      | `README.md`                                                          |
| 2 to 5 minute demo video                                             | **Missing** (must be recorded by a human)                      | plan in `README.md`                                                  |

## Core flow and systems

| Feature                                                                                       | Status                                | Where                                                         |
| :-------------------------------------------------------------------------------------------- | :------------------------------------ | :------------------------------------------------------------ |
| Title → Level Select → Level 3 → Results → Level 4 → Ending → Final Results → corrupted Title | Tested (e2e)                          | `src/scenes/*`                                                |
| Starter levels 1-1 and 1-2 unchanged and playable                                             | Existing, Tested (e2e)                | `src/levels/world1/1-1.json`, `1-2.json`                      |
| Pause / resume / restart / quit                                                               | Tested (play)                         | `src/scenes/PauseScene.ts`, `GameScene.ts`                    |
| Game over when lives run out                                                                  | Tested (play)                         | `GameScene.gameOver()`                                        |
| Checkpoints: respawn there, +1 life, banked coins stay banked                                 | Tested (play)                         | `src/entities/world/Triggers.ts`, `GameScene.setCheckpoint()` |
| Run stats: time, coins, flips, close calls, parries, deaths                                   | Tested (unit + play)                  | `src/systems/RunStats.ts`                                     |
| Medals from time, deaths and coins                                                            | Tested (unit + e2e)                   | `src/systems/rules.ts` (`calcMedal`)                          |
| Best medal + best time per level, shown on Level Select                                       | Tested (unit); card display Completed | `src/systems/Progress.ts`, `LevelSelectScene.ts`              |
| Controls shown on title and pause screens                                                     | Tested (play, screenshot)             | `BootScene.ts`, `PauseScene.ts`                               |
| Separate music / sound volume, mute, saved between visits                                     | Tested (play)                         | `PauseScene.ts`, `src/systems/Audio.ts`                       |
| Music moods cross-fade per zone; loops stop on pause                                          | Completed (not heard)                 | `Audio.ts`, `GameScene.updateMood()`                          |
| No sound spam (per-sound rate limit)                                                          | Completed (not heard)                 | `Audio.ts`                                                    |
| Touch controls for move / jump                                                                | Existing                              | `src/ui/TouchControls.ts`                                     |
| Touch controls for slide / shield / plane steering                                            | **Missing** (keyboard only)           | n/a                                                           |

## Level 3: Whispering Pines

| Feature                                                                                               | Status                                                          | Where                                          |
| :---------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- | :--------------------------------------------- |
| Jump / land dust, squash and stretch                                                                  | Completed (drawn every jump; not checked frame by frame)        | `src/entities/Racer.ts`, `src/systems/Fx.ts`   |
| Flip (second jump in the air): trail + "FLIP!"                                                        | Tested (e2e + play)                                             | `Racer.ts`, `GameScene.onFlip()`               |
| Flip combo: 2 flips in a chain = speed boost                                                          | Tested (unit + play)                                            | `rules.ts` (`FlipCombo`)                       |
| Coin sparkle + pitch rises with the streak                                                            | Tested (unit for pitch; sparkle by screenshot; sound not heard) | `rules.ts` (`CoinStreak`), `GameScene`         |
| Sky fades sunny → golden → sunset → dusk                                                              | Tested (unit for the blend; play screenshots)                   | `src/systems/mood.ts`, level `mood` stops      |
| Snow turns to embers near fires                                                                       | Tested (unit for the level; play screenshot)                    | `mood.ts` (`emberLevel`), `src/ui/ScreenFx.ts` |
| Bunnies run away                                                                                      | Tested (play)                                                   | `src/entities/world/Critters.ts`               |
| Birds fly off when you land nearby                                                                    | Tested (play)                                                   | `Critters.ts`                                  |
| Snowmen turn to watch, each differently (still / watch / late / away)                                 | Tested (play)                                                   | `Critters.ts`                                  |
| Trees sway                                                                                            | Completed                                                       | `Critters.ts` (`Tree`)                         |
| Mystery Box: slot-machine spin, then reveal                                                           | Tested (play)                                                   | `src/entities/world/MysteryBox.ts`             |
| Rewards: Bicycle, Lifebuoy, Skateboard (fixed and random boxes)                                       | Tested (unit + play)                                            | `src/systems/PowerUps.ts`                      |
| Power-up lifecycle: grant, swap, countdown bar, expiry                                                | Tested (unit); HUD bar by screenshot                            | `PowerUps.ts`, `src/scenes/HudScene.ts`        |
| Lifebuoy: pit rescue, "SAVED!" + splash, no life lost                                                 | Tested (e2e + play)                                             | `GameScene.fellOut()`                          |
| Bicycle: faster, skid marks + dust, smashes logs                                                      | Tested (play: speed and log smashing); skid marks Completed     | `Racer.ts`, `src/entities/world/Hazards.ts`    |
| Skateboard: speed ride                                                                                | Tested (play)                                                   | `PowerUps.ts`, `Racer.ts`                      |
| Slide under low branches                                                                              | Tested (play)                                                   | `Racer.ts`, `Hazards.ts` (`Branch`)            |
| Boar: warns, charges, rests; can be stomped                                                           | Tested (play)                                                   | `src/entities/world/Foes.ts`                   |
| Patrol wolf: crouch warning, pounce                                                                   | Completed (same pattern as boar; leash Tested)                  | `Foes.ts`                                      |
| Race against 3 **AI rivals** (labelled "AI", never "online") with positions, progress, finish, winner | Tested (unit for ranking; play: finished 2nd of 4)              | `src/entities/world/Race.ts`, `HudScene.ts`    |
| Wolf chase: howl, camera pulls back, red edge glow, heartbeat                                         | Tested (play: start, zoom, glow); howl / heartbeat not heard    | `src/entities/world/Chaser.ts`, `ScreenFx.ts`  |
| Chase is fair: stays behind, closes in when you slow down, backs off after a bite                     | Tested (unit + play)                                            | `rules.ts` (`chaserSpeed`), `Chaser.ts`        |
| "CLOSE CALL!" when a lunge misses (flip, slide or out of reach)                                       | Tested (unit + play: flip and slide)                            | `rules.ts` (`resolveStrike`), `Chaser.ts`      |
| Hidden coin room behind a curtain of falling snow                                                     | Tested (play)                                                   | `Triggers.ts` (`SnowCurtain`)                  |
| NPC Static: cheerful lines here, nervous later                                                        | Tested (play, radio panel)                                      | `HudScene.ts`, level `trigger.say`             |
| Result: Time, Total Coins, Total Flips, Close Calls, Medal                                            | Tested (e2e + play screenshot)                                  | `src/scenes/ResultScene.ts`                    |

## Level 4: The Hollow Canyon

| Feature                                                                                                                                                               | Status                                                      | Where                                                                                    |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------- | :--------------------------------------------------------------------------------------- |
| Shield from a box, 3 hits, cracks with each block, screen shake                                                                                                       | Tested (unit + play: 3 → 2 → 1 → 0, no life lost)           | `PowerUps.ts`, `GameScene.guardStrike()`                                                 |
| Parry: tap shield just before impact → freeze-frame, white flash, "PARRY!", shot flies back and removes the shooter                                                   | Tested (unit + play)                                        | `rules.ts` (`resolveBlock`), `Foes.ts` (`Projectile.reflect`)                            |
| Enemies shoot from the front, with a visible warning first                                                                                                            | Tested (play: archer "!" and sentinel laser)                | `Foes.ts` (`Shooter`)                                                                    |
| Flickering lamps + screen glitch                                                                                                                                      | Tested (play screenshot)                                    | `Critters.ts` (`Lamp`), `ScreenFx.ts`                                                    |
| Colours drain, fog, dark purple sky                                                                                                                                   | Tested (play screenshot)                                    | `GameScene.setupColourDrain()`, `addFog()`                                               |
| Crows all take off together                                                                                                                                           | Tested (play)                                               | `Critters.ts` (`CrowFlock`)                                                              |
| Icicles shake before they fall                                                                                                                                        | Tested (play)                                               | `Hazards.ts` (`Icicle`)                                                                  |
| Fire jets glow before they burst                                                                                                                                      | Tested (play)                                               | `Hazards.ts` (`FireJet`)                                                                 |
| Aeroplane: smoke trail, steer, Jump = loop-the-loop, safe landing                                                                                                     | Tested (play); engine sound not heard                       | `Racer.ts`, `GameScene.grantReward()` / `endPlane()`                                     |
| Sky coins spell a hidden message ("AGAIN")                                                                                                                            | Tested (unit for letter shapes; play screenshot)            | `rules.ts` (`textCells`), `Triggers.ts` (`spawnSkyText`)                                 |
| Parallax stars and clouds                                                                                                                                             | Tested (play screenshot)                                    | `src/core/background.ts`                                                                 |
| Shadow chase: music stops, wind + footsteps, eyes appear before the body, edges darken                                                                                | Tested (play: eyes, body, dark edges); sound not heard      | `Chaser.ts`                                                                              |
| Shadow answers: jump-flip, slide, or turn and block / parry with the shield                                                                                           | Tested (unit + play: block, parry, and being hit when idle) | `rules.ts` (`resolveStrike`), `Chaser.ts`                                                |
| Sentinel: red laser sight, locks, then fires                                                                                                                          | Tested (play)                                               | `Foes.ts`                                                                                |
| Static turns strange: "You've been here before...", "I remember this place...", "Why does this feel familiar?", "Something is wrong.", "You have done this before..." | Tested (play, radio panel)                                  | level `trigger.say`, `HudScene.ts`                                                       |
| Final twist: ghosts of the player's **real recorded** earlier runs                                                                                                    | Tested (unit + play)                                        | `src/systems/GhostRecorder.ts`, `src/entities/world/Ghosts.ts`, `GameScene.playEnding()` |
| No fake ghosts: with nothing recorded it says so and shows only the current run                                                                                       | Tested (unit + play)                                        | `GameScene.playEnding()`                                                                 |
| Title screen is corrupted after the ending; the menu still works                                                                                                      | Tested (e2e + play)                                         | `BootScene.ts` (`TitleScene`)                                                            |
| Result: Time, Successful Parries, Total Coins, Total Deaths, Medal, dark style                                                                                        | Tested (play screenshot)                                    | `ResultScene.ts`                                                                         |

## 2.5D depth pass (both new levels)

The game is still 2D to play. This pass only changes how it is drawn; no collision changed. It is on for 1-3 and 1-4 (`"depth": true`) and off for the starter levels.

| Feature                                                                                                                          | Status                                                                                            | Where                                                          |
| :------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------ | :------------------------------------------------------------- |
| Ground has a visible top face (a slab, not a line); decor stands behind it, actors in front                                      | Tested (play screenshot)                                                                          | `src/systems/DepthFx.ts` (`buildTopFaces`)                     |
| Soft shadows under the hero, enemies, rivals, chasers, critters and floating boxes; they shrink with height and vanish over pits | Tested (e2e + play screenshot)                                                                    | `DepthFx.updateShadows`, `LevelManager.groundBelow`            |
| Dynamic lighting: a darkness layer that fires, lamps, fire jets, boxes, checkpoints, shots, the goal and the hero cut light into | Tested (e2e + play screenshot)                                                                    | `DepthFx.updateLights`, lights added in `src/entities/world/*` |
| Lamps flicker their light; fire jets light up as they warn and burst; the shadow's eyes and ghosts glow                          | Tested for lamps, fires and ghosts (play screenshot); jets, shots and the shadow's eyes Completed | `Critters.ts`, `Hazards.ts`, `Chaser.ts`, `Ghosts.ts`          |
| Coins and embers glow                                                                                                            | Tested (e2e + play screenshot)                                                                    | `DepthFx.updateCoinGlows`, `src/ui/ScreenFx.ts`                |
| Out-of-focus far tree lines / rock spires that take on the sky colour, plus a mist band                                          | Tested (play screenshot)                                                                          | `DepthFx.buildLayers`                                          |
| Out-of-focus foreground layer that passes in front of the camera, pinned during camera zoom                                      | Tested (play screenshot)                                                                          | `DepthFx.updateLayers`                                         |
| Aeroplane: clouds and speed lines rush out of the distance past the plane                                                        | Tested (play screenshot)                                                                          | `DepthFx.spawnRush`                                            |
| Starter levels 1-1 and 1-2 are not affected                                                                                      | Tested (e2e)                                                                                      | `tests/e2e/frozen.spec.ts`                                     |
| Frame rate                                                                                                                       | Tested only in headless Chrome (60 fps); not measured on a slow laptop                            | n/a                                                            |

## Things a human should still check

1. **Sound.** Play both levels once with speakers on (music moods, howl, heartbeat, wind, engine).
2. **Feel.** Chase and parry timing were tuned by script, not by hand.
3. **Video.** Record the 2 to 5 minute demo (plan in the README).
4. **Phones.** New moves are keyboard only.
5. **Darkness.** Level 4 is deliberately dark outside the light pools. Check it is still readable on your screen.
