# Hollowdelve — Plan

Portrait, one-thumb 3D dungeon crawler where every monster's trick becomes loot. Shipped as an
installable PWA for iPhone. Spec: the "Hollowdelve: Game Concept" doc (snapshotted to
`docs/DESIGN.md` in M0). This file is the plan and the status board.

Status key: `[ ]` not started, `[~]` in progress, `[x]` done.

## Decisions (owner, 2026-12-02)

| Topic | Decision |
| --- | --- |
| Engine | Three.js + TypeScript + Vite, PWA. Replaces the doc's "Godot 4 or Unity". |
| v1 scope | The doc's vertical slice, polished: 1 biome, 3 frames, 6 monsters + boss, 10 quirks, 2 relics, camp, mutations. |
| Models | Authored in Blender, exported as glTF. Built through the owner's Blender skill (arriving shortly). |
| Art style | Sable-true: flat colour, ink contour and crease lines, hatched shadow shapes. |
| Palette | Muted Moebius dungeon: dusky limited palettes per biome; saturated build effects; reserved red-orange telegraphs. |
| Audio | CC0 sound effects and music (sourced files, not synthesized). |
| Hosting | GitHub Pages. |
| Deploy flow | `main` is seeded with the scaffold; one PR per milestone; merging deploys. |
| Playtests | Each milestone deploys with a test script; building continues and feedback is folded in when it arrives. |
| Test device | iPhone 15 / 16 / 17 class. |
| Shmoove | Reuse its foundations (see below). |

## What the iPhone PWA target changes

These are platform facts the design has to absorb, not open questions.

- **No vibration API on iOS Safari.** "Your build lives in your thumb" has to be carried by hit-stop,
  shake, cadence, movement weight and sound. M1 spikes the one known workaround (the iOS switch-input
  haptic tick); nothing depends on it. Real haptics would need a native wrapper (post-v1 option).
- **Audio.** Unlocks on first touch, stops when backgrounded, and the ring/silent switch mutes Web
  Audio unless the audio session is set to playback. Files ship as AAC/MP3, decoded up front.
- **No orientation lock.** The manifest's `orientation` is ignored on iOS, so landscape shows a
  "rotate back" card and pauses.
- **Safe areas and gestures.** `viewport-fit=cover`, HUD inside the safe-area insets, the stick zone
  kept clear of the home indicator, scroll / zoom / selection / long-press callouts all disabled.
- **Frame pacing.** Safari may deliver 60 or 120 Hz, and Low Power Mode drops to 30. The sim runs a
  fixed 60 Hz step and rendering interpolates, so feel is identical at any refresh rate.
- **Storage.** A home-screen install is exempt from Safari's 7-day eviction. Saves go to IndexedDB,
  ask for persistence, and can always be exported as a code.
- **Updates.** A service worker precaches the whole game for offline play and shows a "new version"
  prompt rather than swapping mid-run.

## Carried over from Shmoove

Shmoove (SKITCH) is the same stack, so its foundations port rather than get rebuilt:

- **Port nearly as is:** the `gate` script (typecheck, lint, test, build, e2e, pwa, perf), ESLint
  sim-purity rules, deterministic math and seeded RNG, the fixed-step main loop with interpolation,
  service-worker and icon generators, the PWA update prompt, the Playwright harness at 390x844 with
  scripted touch, the perf harness and budgets file, the `?debug` live feel panel, the test hook,
  the save module's versioning pattern, the Pages workflow, the implementer / verifier agent
  definitions and the brief format.
- **Adapt:** `gestures.ts` (tick-clocked recogniser → floating stick plus flick-dodge), `camera.ts`
  (portrait framing and smoothing → fixed 55° room camera with shake and hit-stop hooks), `look.ts`
  (flat ink colour and depth-edge ink lines → Sable-true, adding crease/ID edges and hatching,
  dropping the halftone and misregistration).
- **Not carried over:** the "no assets, everything generated in code" rule. Hollowdelve loads Blender
  glTF models and CC0 audio, so it needs an asset pipeline Shmoove never had.

Working conventions also carry over: `src/sim` is pure and deterministic, all feel constants live in
one table and appear in the debug panel, no per-frame allocation in hot paths, a milestone is done
only when the gate is green, and anything decided without the owner is logged in `docs/DECISIONS.md`.
Shmoove's model split (lead does architecture, controller, camera, look and integration; subagents
take contract-bound tasks from briefs) is assumed here too unless the owner says otherwise.

## Architecture

```
src/sim/        deterministic game: fixed 60 Hz, seeded RNG, no three.js, no DOM
  combat/       event bus, projectiles, damage, status, reactions, recursion guards
  behaviors/    component library: Split, Ricochet, Pierce, Explode, Chain, Tether, Trail,
                Decoy, Reflect, BlinkDodge, RollDodge, HopMovement, ...
  feel/         feel profiles and the resolver (max hit-stop, capped additive shake, ...)
  actors/       player, frames (attack rules), monster AI, boss
  dungeon/      room kits, graph generator, spawn tables, mutation rate by depth
  meta/         satchel, sockets, forge, codex, presets and build codes, save model
src/content/    pure data: frames, monsters, trophies (components per slot + feel profile),
                quirks, relics, elements, reactions, biomes, rooms. Validated at build time.
src/input/      one thumb → InputFrame (move vector, dodge flick), clocked by sim ticks
src/render/     Three.js: Sable look, instanced projectiles and effects, telegraph layer, camera
src/audio/      sample playback, sound-family layering (up to 3), biome music, stings
src/ui/         DOM overlay: HUD, drop cards, socket screen, campfire, camp, codex, forge
src/app/        boot, main loop, saves, settings, PWA glue, debug panel, test hook
assets/         models/*.glb, audio/*, and LICENSES.md (source, author, licence per file)
tools/blender/  model sources and the export pipeline (via the Blender skill)
tests/          unit, sim (bots, combo fuzzer), e2e, perf
```

The design doc's technical approach is followed directly: combat raises events (`OnAttack`,
`OnProjectileSpawn`, `OnHit`, `OnKill`, `OnDodgeStart`, `OnDodgeEnd`, `OnHurt`, `OnStill`, `OnMove`);
trophy behaviours subscribe per slot; a trophy is a data file; quirks are extra components;
mutations merge two component lists; every projectile carries a generation counter.

**Expandability is tested, not hoped for.** Adding a monster means one content file, one `.glb` and a
sound-family reference: no engine code. The codex, drop tables and build codes are generated from
the content registry. Saves and build codes are versioned with migrations. M5 ships
`docs/CONTENT.md` (how to add a monster, frame, quirk, relic, room, biome) and proves it by adding
one throwaway monster using only that guide.

**Design rules become automated checks:**

- *The feel rule:* a content test fails if any trophy, in any slot, changes no non-visual feel
  parameter (cadence, weight, knockback, hit-stop, sound).
- *Reserved telegraph colour:* a content test fails if a player effect uses the telegraph hue.
- *Runaway combos:* a fuzzer runs random loadouts through the headless sim and asserts the
  projectile cap, generation caps, step-time budget and no non-finite state.
- *Pacing:* bots play full runs and report floor length (target 60–90 s), stratum length (8–12 min)
  and seconds between meaningful trophy decisions (60–90 s).

These prove the mechanics hold. Whether it feels good is only ever settled on the phone.

## Art pipeline

- **Look:** unlit flat colour from vertex colours and palette roles (no textures), ink lines from a
  depth + normal/ID edge pass, hatched shadow shapes, one limited dusky palette per biome. Enemy
  telegraphs draw in their own layer above all player effects, in the reserved red-orange; player
  effects fade to 60% where they overlap telegraphs; a particle budget per build.
- **Models:** Blender → `.glb`. Flat-shaded low poly, strong silhouettes that show each monster's
  trick. Rigid named parts animated in code (squash, bob, swing, hop) rather than skinned rigs: far
  less Blender work per monster, and animation timing stays in the feel table. Material slots are
  named by palette role so biomes, elements and mutations recolour at runtime.
- **Builds on the body:** the three frames are distinct weapon models; trophies add shader and decal
  layers (goo drip, shell plating, wraith translucency, toad spots, web strands), never new meshes.
- **Until the Blender skill lands:** every model has a primitive stand-in behind the same asset
  loader, so M0 and M1 code is not blocked. Real models replace stand-ins one-for-one.
- **v1 model list:** player; Longbow, Twin daggers, Warhammer; Gloop, Shellback, Wisp, Boomtoad,
  Stringer, Sparkeel; the boss; Fungal Hollows room kit (floors, walls, pillars, doors, props,
  campfire, chest); drop pickups; camp stations (trophy wall, forge, codex, rift gate).
- **Audio:** CC0 only, from sources that state CC0 per file, each logged in `assets/LICENSES.md`.
  Impact families (thunk, squish, crackle, ping, chime), drop stings per tier, UI, biome music with
  an intensity layer and a relic swell.

## Milestones

Each milestone ends with a green gate, a PR to `main`, a deploy, a tag, and a short test script in
`docs/PLAYTEST.md`. Work on the next milestone starts straight away; gate feedback is folded in.

### M0 — Foundations `[x]`

- [x] Seed `main`; scaffold ported from Shmoove (Vite, strict TS, ESLint purity rules, Vitest,
      Playwright e2e, perf harness, `npm run gate`)
- [x] PWA shell: manifest, icons, service worker, update prompt, iOS meta, safe areas, rotate card,
      audio unlock and session handling
- [x] Pages workflow (deploys on push to `main`) and a checks workflow on every push
- [x] Asset pipeline: glTF loader with stand-ins, audio loader, Blender tooling via the Blender skill
- [x] Sable look v0: flat two-tone ink material, depth + normal ink lines, paper grain
- [x] Feel lab room from the kit, player walking and dodging (floating stick, flick)
- [x] `CLAUDE.md`, `docs/DESIGN.md`, `docs/ART.md`, `docs/DECISIONS.md`, `docs/PLAYTEST.md`, agent definitions
- [x] Blender models (room kit, player, weapons, six monsters, boss) and CC0 audio (26 sound ids, 5 music tracks)

**Exit:** gate green; the app installs to the home screen from the Pages URL, runs offline, and
shows an empty room at a steady 60 fps on the test phone. *Gate green; the phone checks are the
owner's (docs/PLAYTEST.md, M0).*

### M1 — Feel lab `[x]`

- [x] Controller: floating stick on the lower two-thirds, flick-dodge with i-frames (1.5 s cooldown)
- [x] Fixed 55° portrait camera; shake and hit-stop (the sim freezes the world, dodges are held)
- [x] Feel profiles and resolver (combine rules + the feel rule as tests); `?debug` panel exposing every feel constant
- [x] Frames: Longbow (fires while still), Twin daggers (strikes while moving), Warhammer (0.8 s
      charge, slam at the densest cluster, 15% slower movement, staggers wind-ups)
- [x] One tall room, training dummies, two basic enemies with telegraphs (Gloop lunger, Stringer spitter), endless waves
- [x] Sable look v1 on everything; enemies instanced (draw calls flat in enemy count); stand-in models until Blender lands
- [x] iOS haptic workaround spike (iOS 18 switch-input tick; `?nohaptics` to disable) — to confirm on the phone
- [x] First impact sounds (CC0, five families)

**Gate — the 10-second test:** a tester tells all three frames apart within ten seconds, without UI.
Procedure in `docs/PLAYTEST.md` (M1), with `?blind` to hide the frame's name.

### M2 — Trophy pipeline `[x]`

- [x] Combat event bus (spawn, hit, hurt, dodge start/tick/end, hop, tick) and the behaviour component library
- [x] Six monsters with their tricks as AI: Gloop (splits into Glooplings), Shellback (charges a
      telegraphed path that bounces off walls), Wisp (drifts phased-out, fires orbs through walls),
      Boomtoad (swells and bursts, also when killed), Stringer (spits webs that slow you), Sparkeel
      (zaps along a line; two string a lightning fence)
- [x] 6 × 3 = 18 trophy behaviours, each bending to the frame it is on (shot, strike or slam)
- [x] Quality tiers (Cracked, Whole, Pristine) and 10 quirks
- [x] Conduct reaction (shock + goo electrifies goo)
- [x] Recursion guards (split generations, procs never proc); 320-projectile cap that merges extras; pooled, instanced effects
- [x] Readability: telegraph colour test over effects, trophies, quirks, UI and every model palette; feel-rule test; combo fuzzer
- [x] Loadout sandbox (BUILD chip: frame, four sockets, quality, quirks, five named builds); Blender monster models; CC0 sound families
- [x] Models consolidated to one palette material each (a part is one draw call; a room is one)

**Gate — combos read:** swapping a trophy changes how the fight plays, not just how it looks. The
doc's example builds (Pinball Storm, Juggernaut, Live Wire) are recognisable from their descriptions.
Procedure in `docs/PLAYTEST.md` (M2).

### M3 — Dungeon loop `[x]`

- [x] Fungal Hollows room layouts (10 fight rooms, a campfire room, the Queen's chamber; portrait, authored as data) and the floor generator
- [x] Spawn tables (monsters introduced floor by floor, waves of 3–6 emerging from the floor); 5 floors of 1–3 rooms; the Spore Queen
- [x] Drops as events: tier beams, stings, NEW on first sight, a pity timer
- [x] One-thumb drop card (socket into any of four, stash, leave); 6-slot satchel; death and surfacing rules
- [x] Campfires before floors 3 and 6: rest (heal once), fuse duplicates, swap satchel and sockets
- [x] Surface-or-delve choice after the Queen; run summary; first-run hints; title screen with a weapon choice
- [x] Run bot and pacing report (a full stratum in 8–11 minutes); biome, campfire and boss music

**Gate — a full run is fun:** testers finish a run and start another unprompted. Procedure in
`docs/PLAYTEST.md` (M3).

### M4 — Camp and variance `[x]`

- [x] Camp screen with stations unlocking by depth (Forge after floor 3, Codex after a first run, the Rift Gate as a sealed teaser after the Queen); camp scene models in progress
- [x] Trophy wall (sorted by monster and quality); bestiary codex with silhouettes until found
- [x] Forge: fuse to raise quality, move a quirk, reroll a quirk
- [x] Loadout presets and share codes (copy in camp, paste in the feel lab's sandbox)
- [x] Mutations: from stratum 2, monsters carry a second trick (phasing, shells, webs, shock pulses,
      splitting, bursting) and drop violet two-trick trophies
- [x] Relic slot and 2 relics (Queen's Crown, Glass Idol), dropped by the Queen
- [x] Socket onboarding (one weapon socket and boots at first; armor at floor 3; the second weapon socket after the Queen)
- [x] Saves: IndexedDB with localStorage and memory fallbacks, repair-on-load migration, export / import code

**Gate — the chase works:** testers replay to hunt a specific trophy or quirk. Procedure in
`docs/PLAYTEST.md` (M4).

### M5 — Polish and v1.0 `[ ]`

- [x] Settings: shake and flash sliders, volumes, quality, handedness (pause sheet, auto-pause when hidden)
- [ ] Real-device performance pass (owner, on the phone); adaptive quality done (steps the render scale
      down after sustained long frames); audio mix pass done (every file levelled, `src/audio/mix.ts`)
- [x] Balance pass from bots (`npm run balance`, DECISIONS 39); playtest notes still to come
- [x] Icon, launch screens, install hint; offline and update flow verified in CI (`e2e:pwa`), on device by the owner
- [x] `docs/CONTENT.md`, proved by adding a throwaway monster from the guide alone (`tests/sim/content.test.ts`)
- [x] Camp scene: the five stations as Blender models in a home camp behind the camp screen, each
      appearing as it opens; your best twelve trophies hang on the wall; campfires have flames
- [x] Tripo Studio trial for the characters (player, six monsters, the Spore Queen): the converter
      `tools/blender/tripo/` is built and passes its test on Tripo-like fixtures of all eight; five
      generations (text and image-guided) were not an upgrade at the budget, so the scripted models stay
      (DECISIONS 45, 46)
- [ ] Tag `v1.0` (after the owner signs off the four gates)

**Exit:** all four gates signed off by the owner on the phone; gate green; nothing on the playtest
list marked blocking.

## After v1 (in this order unless playtests say otherwise)

1. Frostvault, with Shatter and Steam, and cross-biome mutations (the real "endless" engine)
2. Beam staff and Gauntlets
3. Cinder Forge and Drowned Archive, with Bloom and the remaining reactions
4. Mimic and the Bell (summons are the largest new system, so they come once the rest is stable)
5. More relics; Daily Rift (fixed seed); optional cloud sync
6. Optional native wrapper for App Store distribution and real haptics

## Gaps in the doc that the lead will fill (logged in DECISIONS, owner can veto)

- The boss is unnamed. Proposal: a spore queen for Fungal Hollows, tying into *Queen's Crown*.
- Only 4 of the 10 quirks are specified; the other 6 need designing to the same "verb" standard.
- Which 2 of the 3 relics ship. Proposal: *Queen's Crown* and *Glass Idol*.
- The slice has 6 monsters but the doc lists 7 starters. Proposal: Mimic waits (its best build needs
  the Bell).
- With one biome, only Conduct is reachable among the reactions.
- Enemy roles beyond the trick (health, damage, telegraph timings), floor layouts and drop rates.

## Needed from the owner

1. **GitHub Pages:** after `main` exists, set Settings → Pages → Source to "GitHub Actions". This
   cannot be done from a cloud session.
2. **The Blender skill.** Not blocking M0 or the M1 code; needed before real models replace stand-ins.
3. **Playtest notes** at each gate, on the phone, whenever convenient.
4. **A go-ahead** to start M0.
