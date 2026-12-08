# Decodify: Frozen Signal

**Decodify** is a 2D platformer built with Phaser 3 + TypeScript for the **Decode December: Online Preliminary Hackathon**. This build keeps the two starter levels and adds three new ones that tell one small story:

> A happy snow world slowly goes wrong. Your radio friend **STATIC** starts out cheerful, gets nervous, and ends up saying things like _"You have done this before..."_. A lone human, **THE LAST OBSERVER**, keeps turning up ahead of you with warnings. In the canyon you meet ghosts that are replays of **your own earlier runs**, and behind them is a door to the archive where every run is kept. There you learn the truth: _you were never racing against them. You were racing against yourself._

Everything you see and hear is generated in code. No image, sound or font files were added. The game needs no network: the optional AI story companion is off by default and everything it does has a scripted fallback.

## Quickstart

Needs **Node 22.12+** (`node -v`).

```bash
npm install
```

```bash
npm run dev
```

Open the printed URL, press Enter, pick a level. On Windows PowerShell use `npm.cmd` if `npm` is blocked.

**Judges:** on Level Select press **`U`** to unlock every level, then **`3`**, **`4`** or **`5`** to jump straight to the new ones.

## Levels

| #   | Name                        | What it is                                                                                                                                                                           |
| :-- | :-------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1-1 | First Steps                 | Starter level, unchanged                                                                                                                                                             |
| 1-2 | The Toolkit                 | Starter level, unchanged                                                                                                                                                             |
| 1-3 | **Whispering Pines** (new)  | Sunny snow forest that slides into sunset. Flips, mystery boxes, a race against AI rivals, a hidden coin room, and a wolf pack that hunts you to the exit.                           |
| 1-4 | **The Hollow Canyon** (new) | Dark, drained and foggy. Archers and laser sentinels you beat with a parry shield, an aeroplane flight over a huge gap, a shadow that hunts you, and the hall of your own ghosts.    |
| 1-5 | **The Final Memory** (new)  | A deep blue and violet memory archive. Collect memory fragments, cross vanishing platforms, win three Memory Cores in three different challenges, open the gate, and hear the truth. |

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
5. **Hall of Echoes**: your recorded ghosts, and a door that leads on to 1-5.

### 1-5 The Final Memory, zone by zone

1. **Memory Gate**: a great arch, floating fragments with pictures from the earlier levels (five of them can be collected), two "memory windows" that replay your latest recorded runs of 1-3 and 1-4 (or say plainly that none is recorded), and a row of platforms that fade after you land on them.
2. **The Last Observer**: he is waiting. Walk up, press `E`, and he tells you what the archive is.
3. **Memory Core Challenge**: three cores, three skills.
   - **Core 1 (blue)**: ride a moving platform and jump for the core.
   - **Core 2 (violet)**: slide under energy beams and flip through firewalls. A scripted, clearly labelled guide trace runs the route ahead of you.
   - **Core 3 (gold)**: four platforms take turns being solid. Watch the lamp, jump when the next one lights up.
   - With all three, the sealed gate opens with its own animation and sound, and the Observer has new things to say.
4. **The Final Truth**: a short cinematic (about 16 seconds, skip with `E`, `Enter` or `Space`). Your real recorded ghosts run past, the Observer and STATIC say the last lines, then the final results screen and back to the (still corrupted) title.

### The Last Observer

One human character, the same design in all three new levels (winter exploration outfit, goggles, lantern; idle, walk, talk and reaction frames).

| Level | How he appears                                                              | What he does                                                                                                                                 |
| :---- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| 1-3   | Friendly traveller, once in each of the five zones                          | Small talk that turns into clues; watches the race; warns you before the wolf hunt                                                           |
| 1-4   | Pale and half-transparent; fades in and out                                 | "You came back." Explains the AGAIN stone (one scratch per stored run of the level) and the Shadow, and points to the door behind the echoes |
| 1-5   | Solid again, in the archive and at the gate; appears in the final cinematic | Reveals his purpose and the truth                                                                                                            |

He stands still and talks; there is no pathfinding or combat AI. Walk near him and he greets you, `E` continues, walking away closes the panel.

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
| **Ghost replays**           | The game records your position during every attempt at the new levels (the three most recent runs of each level are kept). The 1-4 ending, the memory windows in 1-5 and the final cinematic replay those real recordings. If there are none yet, it says so. Nothing is faked.                                         |
| **Talking to people**       | The Last Observer greets you when you walk up. `E` (or `Enter`) continues. A dialogue panel shows his portrait, name and typed-out text.                                                                                                                                                                                |
| **Memory Cores and gate**   | Three cores (HUD pips top right) each sit behind a different challenge. Carrying all three opens the archive gate. Cores stay collected if you lose a life.                                                                                                                                                             |
| **Archive hazards**         | Platforms that fade after you land, platforms that take turns on a signal, energy beams (slide under), firewalls (flip through: once your second jump is spent the wall cannot burn you until you land).                                                                                                                |
| **Adaptive hints**          | Fail twice at the same kind of obstacle in a level and STATIC gives a hint for exactly that obstacle (a second, different hint after four failures).                                                                                                                                                                    |
| **Escape moments**          | Outrunning the wolf pack or the Shadow ends in a short slow-motion "ESCAPED!" beat; a near miss gives a hit-stop "CLOSE CALL!".                                                                                                                                                                                         |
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
| **Talk / continue dialogue**     | `E` or `Enter` near The Last Observer                   |
| **Skip the final cinematic**     | `E`, `Enter` or `Space`                                 |
| Pause                            | `Esc` or `P`                                            |
| In pause: music volume           | `[` and `]`                                             |
| In pause: sound volume           | `-` and `=`                                             |
| In pause: mute                   | `M`                                                     |
| Restart level                    | `R`                                                     |
| Unlock all levels (Level Select) | `U`                                                     |
| AI story companion on / off      | `I` on the title screen or in the pause menu            |
| Tuning panel                     | `~` (backtick)                                          |
| Erase saved progress             | `R` twice on the title screen                           |

Touch devices still get the starter's on-screen move and jump buttons. The new moves (slide, shield, aeroplane steering) are keyboard only; the dialogue panel can be tapped to continue.

## AI and offline behaviour

**Short version for judges: with no `.env.local` and no keys the game makes zero network requests and every feature below still works from scripted content.** The AI companion is an optional layer on top.

### What the AI does when it is switched on

| Feature                     | What is sent                                                                                                                                                                 | What comes back                                                             | Offline / failure fallback                                                                               |
| :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- |
| **Dynamic Observer lines**  | The scene's id and purpose, the tone, his scripted lines, lines already said, and the story memory below                                                                     | 1 or 2 extra lines he says _after_ his scripted lines, reacting to your run | A templated line picked from your run's numbers (falls, coins, cores, events), then a fixed closing line |
| **Adaptive hints (STATIC)** | What beat you, how often, the scripted hint for it, and the story memory                                                                                                     | The same hint reworded in STATIC's voice                                    | The scripted hint itself, e.g. _"Try using your second jump to perform a flip."_                         |
| **Story memory**            | A small structured object, e.g. `{"level":5,"zone":"5-3","coins":120,"deaths":2,"memory_cores":3,"completed_levels":[3,4],"events":["met_observer_pines","escaped_wolves"]}` | (context only)                                                              | Kept locally in `localStorage`; used by the templated fallback lines too                                 |

Story-critical lines (the clues, the reveal, the ending) are always scripted, so the story is the same with or without a model. Lines written by a model carry a small **AI** tag in the dialogue panel and on STATIC's radio; scripted and templated lines never do.

### How it is wired

- `src/ai/companion.ts` uses the starter's `askJson()` from `src/ai/client.ts` (unchanged). Requests are made **in the background when the Observer comes into view or right after a failure**; the game loop only ever reads a cache, so a slow or dead model cannot stall a frame.
- Each request has a 7 second budget. Two failures (or two unusable replies) in a row pause all requests for 45 seconds. At most two requests are in flight.
- Every reply is validated before it is shown: JSON shape, length (3 to 110 characters), no markup, brackets, URLs, emoji or stage directions, no banned phrases, no repeat of anything already said. Anything that fails is dropped and the fallback is used.
- **No personal data is sent.** The payload is the structured story memory above plus the scene's own scripted lines: gameplay numbers and event tags only.
- **Keys:** nothing is hardcoded. Put the key in `.env.local` as `AI_API_KEY` (no `VITE_` prefix): the Vite dev/preview proxy adds it on the server side, so it is never in the browser bundle. `.env.local` is git-ignored. See `.env.example`.
- **Switching it on:** set `VITE_AI_BASE_URL` in `.env.local` (see [docs/AI.md](docs/AI.md) for the gateway), or press `I` on the title screen or in the pause menu. The pause menu shows the honest status: off, waiting, live, or "no answer from the model, using scripted lines".

### What was tested, and what was not

- **Tested with a real model:** Google Gemini (`gemini-3.5-flash-lite`) through its OpenAI-compatible endpoint, using the settings shown in `.env.example`. In the real game the Observer spoke model-written lines in 1-4 and 1-5 (for example _"The darkness here keeps every shadow you leave behind."_), shown with the AI tag, and STATIC reworded a hint (_"Flip with your second jump! You got this!"_). In the same session one reply took longer than the 7 second budget and one request got an HTTP 503 from the provider; both times the game carried on with scripted lines.
- **Tested against a local stand-in server** (OpenAI wire format, canned text, not a language model) for the failure cases: over-long / URL / bracket junk, non-JSON, wrong-shape replies, HTTP 500, a 20 second delay and a dead server all fall back to scripted lines with no stall (62 fps throughout) and no crash.
- **Key handling checked:** the proxy added the key; the browser never sent it; the key is not in `dist/` or anywhere in the repository.
- Only one model was tried, for a handful of scenes. Other models may be slower or write differently; the validation above is what stands between any model and the screen.
- With the companion on and the model unreachable or overloaded, the browser itself logs "Failed to load resource" for each failed request. The game is unaffected.
- The AI needs something on the server side to add the key: the Vite proxy (`npm run dev` or `npm run preview`) or, on Vercel, the function described below. A plain static copy of `dist/` has neither, so there everything is scripted.
- "AI rivals" in the race are small local rule-based racers (`src/entities/world/Race.ts`), not a language model and not online multiplayer.

### Deploying to Vercel with the AI on

`api/llm.ts` is a small serverless function that does the Vite proxy's job on Vercel, and `vercel.json` routes `/llm/*` to it. In the Vercel project add these environment variables, then redeploy:

| Variable           | Value                               | Why                                           |
| :----------------- | :---------------------------------- | :-------------------------------------------- |
| `AI_API_KEY`       | your key                            | Used only by the function, never by the build |
| `VITE_AI_BASE_URL` | `/llm/v1beta/openai`                | Switches the companion on in the built game   |
| `VITE_AI_MODEL`    | `gemini-3.5-flash-lite`             | Shown to the client; the function decides     |
| `AI_MODEL`         | optional, same model id             | The model the function actually asks for      |
| `AI_UPSTREAM_URL`  | optional, full chat-completions URL | Defaults to Gemini's OpenAI-compatible URL    |

Do **not** add `VITE_AI_API_KEY`: anything prefixed `VITE_` ends up in the public JavaScript.

The function only accepts small chat requests, POSTed from the game's own site, for the one server-side model, with a best-effort rate limit. That limits abuse of a public endpoint; it is not authentication, so keep a quota on the key. Without `AI_API_KEY` it answers 503 and the game uses its scripted lines.

Status: the function is unit tested (17 tests) but **has not been deployed or tried on Vercel**.

## Asset credits

- **Art:** all sprites, tiles and backgrounds are drawn at start-up on canvases in `src/core/textures.ts` (starter) and `src/core/gameArt.ts` (new).
- **Sound and music:** all synthesized live with the Web Audio API in `src/systems/Audio.ts`.
- **Fonts:** system fonts only.
- **Engine:** [Phaser 3](https://phaser.io) (MIT). Starter kit by the Decode December organizers.
- **Level 5 additions:** The Last Observer and his portrait, Memory Cores, the archive tiles, gate, arch, pillars, fragments, beams, firewalls and platforms are all drawn in code in `src/core/gameArt.ts`; the archive music loop and the core, gate, dialogue and platform sounds are synthesized in `src/systems/Audio.ts`.
- **Optional AI text:** when the companion is on, extra dialogue lines come from whatever model the player's own gateway serves. None is bundled.
- No third-party images, sounds, music or fonts.

## What changed from the starter

- Three new data-driven levels (`src/levels/world1/1-3.json`, `1-4.json`, `1-5.json`), generated by `scripts/gen-levels.mjs` and checked by the starter's validator.
- A recurring human character (`src/entities/world/Observer.ts`), a dialogue panel (`src/ui/DialoguePanel.ts`) and the Level 5 entities (`src/entities/world/Archive.ts`).
- An optional AI story companion with full offline fallback (`src/ai/companion.ts`, `hints.ts`, `storyMemory.ts`) built on the starter's AI client.
- New hero class `Racer` (extends the starter `Player`) with flip, slide, shield and rides.
- About 40 new entity types registered through the starter's entity registry (`src/content/index.ts`): foes, hazards, critters, boxes, checkpoints, triggers.
- Pure game rules in `src/systems/rules.ts`, `PowerUps.ts`, `mood.ts`, `GhostRecorder.ts`, `Progress.ts`, all unit tested.
- Screen effects in the HUD scene (`src/ui/ScreenFx.ts`), synthesized audio, richer result, pause, title and level-select screens.
- A 2.5D rendering pass (`src/systems/DepthFx.ts`), switched on per level with `"depth": true` and off for the starter levels.
- Small behaviour change for every level: coins you banked before dying stay banked.
- New level fields are documented in [docs/LEVEL_FORMAT.md](docs/LEVEL_FORMAT.md#frozen-signal-additions).

The full feature-by-feature status, including what was and was not verified, is in **[docs/CHECKLIST.md](docs/CHECKLIST.md)**.

## Team contribution summary

Solo entry.

| Who                                                     | What                                                                          |
| :------------------------------------------------------ | :---------------------------------------------------------------------------- |
| Md Nasirul Islam Chowdhury                              | Game concept and story, feature list for all new levels, direction and review |
| Claude Code (AI coding assistant, allowed by the rules) | Implementation, tests and documentation under that direction                  |

## Demo video plan (2 to 5 minutes)

1. **0:00** Title screen (name "Decodify"), Level Select, press `U`.
2. **0:10** 1-3: flip + combo boost, talk to The Last Observer (`E`), mystery box, lifebuoy "SAVED!".
3. **0:45** Race against the AI rivals, then the wolf chase: close call, bicycle through the logs, "ESCAPED!", results with medal.
4. **1:25** 1-4: the Observer as a ghost ("You came back."), shield block and a parry.
5. **1:55** Aeroplane, loop, the "AGAIN" sky coins, the tally stone.
6. **2:20** Shadow chase, Hall of Echoes with your recorded ghosts, the door.
7. **2:50** 1-5: memory fragments and windows, fading platforms, the Observer's reveal.
8. **3:20** The three Memory Cores (moving platform; slide + flip; signal platforms), the gate opening.
9. **4:00** The Final Truth cinematic, final results, the corrupted title screen.
10. **4:25** AI: pause menu `I` toggle and status; fail twice at a pit to show the adaptive hint; an Observer line with the AI tag (needs a key in `.env.local`), then switch it off with `I` and show the same scene with scripted lines.
11. **4:50** Terminal: `npm run check` passing.

## Scripts

| Command                       | What it does                                                                       |
| :---------------------------- | :--------------------------------------------------------------------------------- |
| `npm run dev`                 | Start the Vite dev server                                                          |
| `npm run check`               | Submission gate: name check, secret scan, `validate`, `typecheck`, `test`, `build` |
| `npm test`                    | Vitest unit tests (262)                                                            |
| `npm run test:e2e`            | Playwright end-to-end tests (9). Run `npx playwright install chromium` once first. |
| `npm run validate`            | Validate every level JSON                                                          |
| `npm run build`               | Type-check and build into `dist/`                                                  |
| `npm run preview`             | Serve the production build                                                         |
| `node scripts/gen-levels.mjs` | Rebuild 1-3, 1-4 and 1-5 after editing the generator                               |

## Project map

```text
src/
  main.ts                 Phaser config + scene list
  types.ts                shared, Phaser-free data types
  ai/                     client.ts (starter's client, unchanged),
                          new: companion.ts, hints.ts, storyMemory.ts
  config/                 game size, depth, physics tuning, themes
  core/                   event bus, entity registry, textures.ts + gameArt.ts
  content/                hero factory + every entity registration
  entities/               Player, Racer (new hero), Enemy, Coin, Npc, Goal, ...
  entities/world/         new: Foes, Hazards, Critters, MysteryBox, Chaser, Race, Triggers, Ghosts,
                          Observer, Archive
  levels/                 worlds.ts + world1/1-1 ... 1-5.json
  scenes/                 Boot/Title, LevelSelect, Game, HUD, Pause, Result
  systems/                input, save, run state, level builder,
                          new: rules, PowerUps, RunStats, GhostRecorder, Progress, mood, Fx, Audio, DepthFx,
                          signal
  ui/                     Button, TuningPanel, TouchControls, ScreenFx (new), DialoguePanel (new)
scripts/                  validate-levels.ts, verify-submission.ts, gen-levels.mjs (new)
tests/                    unit/ (Vitest) and e2e/ (Playwright)
docs/                     CHECKLIST.md (new), starter guides, problem statement PDF
```

## Hackathon rules this build follows

- The name **Decodify** is kept on the title screen, browser tab, this heading and `package.json`.
- The game is playable from 1-1 to the ending of 1-5 with no dead ends; `U` unlocks all levels.
- Three new levels and many custom mechanics.
- The optional AI features work offline: no key and no `.env.local` are needed to play or finish the game.
- `npm run check` passes. No keys in `src/`, no `.env.local`, no `node_modules` in the repo.
- Still to do by hand: record the 2 to 5 minute video.

Starter documentation is unchanged in `docs/` ([CHALLENGES](docs/CHALLENGES.md), [EXTENDING](docs/EXTENDING.md), [LEVEL_FORMAT](docs/LEVEL_FORMAT.md), [AI](docs/AI.md), [TUNING](docs/TUNING.md), [ASSETS](docs/ASSETS.md), [problem statement](docs/Decodify_Problem_Statement.pdf)).
