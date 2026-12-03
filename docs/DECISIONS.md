# Decisions

Anything decided or cut without the owner, with the reason. The owner can veto any entry. Newest
last. Entries are tagged with the milestone they were made in.

1. *[M0]* **Rooms are 10 m wide and about 2.2x as deep (feel lab 10 x 22 m).** A portrait screen at
   the 55° pitch, showing the whole room width, sees roughly 2.3 times the width in floor depth; a
   10 x 16 m room left a dark band. The kit snaps to 2 m, so any depth works; the camera follows the
   player along longer rooms.
2. *[M0]* **The camera is narrow (30° vertical FOV) and far away.** It flattens perspective toward the
   drawn, near-orthographic Sable look and keeps far walls from looking much wider than near ones.
   `CAM_FOV_DEG`, `CAM_VIEW_WIDTH` and `CAM_PITCH_DEG` are in the feel panel.
3. *[M0]* **Ink lines come from a depth + normal pass.** Silhouettes use second differences of inverse
   depth (planar in screen space, so walls seen edge-on stay clean); creases use per-face normals baked
   into every mesh. Derivative normals were tried first and were noisy on grazing faces.
4. *[M0]* **The near wall is low and the near corners are scaled down**, so the bottom edge of the room
   never hides the player (docs/ART.md).
5. *[M0]* **The harness ignores one Chromium driver message** ("GPU stall due to ReadPixels"): headless
   Chromium's software GPU prints it for a bare WebGL2 clear on an empty page, so it is not the game.
   Every other console warning still fails a route.
6. *[M0]* **Pixel ratio is capped at 2.** iPhone 15–17 screens are 3x; rendering the ink pass at 3x
   costs 2.25 times the fill for detail nobody sees at arm's length.
7. *[M0]* **A training dummy model is a stand-in only** (it is not in the art list): the feel lab uses
   it; real rooms never do.
8. *[M0]* **Haptics are a bonus, never load-bearing.** Safari has no vibration API, so feel is carried by
   hit-stop, shake, cadence, weight and sound. M1 adds a best-effort tick (the iOS 18 switch-input
   trick, `src/app/haptics.ts`) to confirm on the phone. A native wrapper is the only route to full
   haptics (post-v1).
9. *[M1]* **Enemies only hurt with their attacks, not by touch.** Gloops hurt while lunging, Stringer
   spit hurts on contact; walking into an enemy is free. Every source of damage is telegraphed, which
   keeps "a chaotic build never hides danger" honest.
10. *[M1]* **Enemy shots use the reserved telegraph colour** (red-orange with a dark core) and draw in
    the telegraph layer, above all player effects: an enemy shot in flight is an attack you must read.
11. *[M1]* **The Warhammer staggers.** A hit with knockback of at least `STAGGER_KNOCKBACK` (only the
    hammer's slam, for now) cancels an enemy's wind-up. It makes "plant, wait, boom" a defensive
    choice too, and gives trophies with big knockback a reason to exist.
12. *[M1]* **Hit-stop is in the sim.** The world freezes for whole ticks (25 ms bow, 15 ms daggers,
    90 ms hammer, 70 ms when hurt); the clock runs on and a flick during the freeze is held. Rendering
    stays at full rate during the freeze, so camera shake still moves.
13. *[M1]* **Enemies are GPU-instanced per model part.** A stand-in Stringer is 13 meshes; twenty of
    them as separate meshes cost 237 draw calls. Instanced per (kind, mesh), a room of any size costs
    a fixed few per kind (90 under the perf stress scene).
14. *[M1]* **First-pass frame numbers:** Longbow 10 dmg / 0.5 s, 22 m/s arrows, 14 m range; Daggers
    6 dmg / 0.16 s, 1.8 m reach, ±66° arc, only while moving; Warhammer 45 dmg AoE r 2 m, 0.8 s charge,
    2.4 m reach. Gloop 40 hp, Stringer 30 hp. All in `src/content/`, all for the playtest to move.
15. *[M1]* **Floors take lighter ink.** The Blender floor tiles are flagstones with real grooves; at
    full strength their crease lines made the ground busier than the fighters. Floor roles draw creases
    at 0.55 strength (`CALM_ROLES` in `src/render/models.ts`), and creases fade on faces seen nearly
    edge-on, where they crowd into noise.
16. *[M1]* **Kit deviations accepted from the modelling pass:** the door is a portal, not an arch (a
    1.4 x 2 m opening leaves no room for an arch in a 2.4 m wall); the stairs hole is 1 m deep (0.2 m
    read as a puddle); the trophy token is 0.3 x 0.23 m. The stairs piece replaces the floor tile in
    its cell.
17. *[M2]* **How trophies bend to frames.** Gloop: shots split, strikes fling droplets, slams spray a
    ring. Shellback: shots ricochet off walls and enemy to enemy; strikes and slams kick out bouncing
    pebbles. Wisp: shots pierce and pass walls; strikes reach 25–50% further; slams grow. Boomtoad,
    Stringer and Sparkeel act on any hit (burst, web, arc). Procs (bursts, arcs, web spread,
    shockwaves) never trigger more procs, and split shots stop splitting at generation 2.
18. *[M2]* **Trophy sound families:** Gloop squish, Shellback ping, Wisp chime, Boomtoad thunk (low),
    Stringer squish (high), Sparkeel crackle. Six trophies share five families, so Stringer and Gloop
    differ by pitch.
19. *[M2]* **Six quirks designed** beyond the doc's four (homing, burning zones, accelerating ricochet,
    taunting afterimage): Heavy, Featherweight, Hungry (kills sometimes heal), Splintering (kills burst
    into shards), Static (every fifth hit arcs), Echoing (every attack repeats once, softer).
20. *[M2]* **Monster tricks as attacks:** Gloops split into two Glooplings on death; Shellbacks charge
    along a telegraphed path that bounces off walls twice; Wisps are untargetable while drifting and
    fire orbs that pass walls; Boomtoads swell and burst inside a circle telegraph, and burst on a
    short fuse when killed (it can catch you and other monsters); Stringer spit leaves a web that slows
    you; Sparkeels zap along a line, and two near each other string a lightning fence.
21. *[M2]* **Enemy webs and bursts are in the reserved colour.** They are enemy attacks on the floor,
    so they read as danger; the player's own webs and trails use their trophy colours.
22. *[M2]* **Shots over the cap merge.** At 320 live projectiles a new shot adds its damage to the
    nearest live one instead of vanishing, as the doc asks. Pinball Storm can make one very hard shard;
    broken builds are a reward.
23. *[M2]* **One palette material per model.** Role colours live in a uniform array and each vertex
    carries its role index, so a model part is one draw call whatever its colours, and a whole room
    merges into one. The Pinball Storm stress scene went from 163 to 91 draw calls. Recolouring a role
    (biomes, mutations) is a uniform change.
24. *[M2]* **Model deviations accepted from the character pass:** player 0.56 m deep (cape hangs);
    weapons use roles `pal_wood`, `pal_grip`, `pal_string`, `pal_trim`, `pal_blade`, `pal_stone`; Boomtoad
    adds `pal_dark`, the Spore Queen `pal_trim`; the Sparkeel's `seg0` and `seg1` share the neck pivot,
    so its wave runs `seg1`–`seg5`; the Spore Queen's face is hidden under its cap from the game camera.
25. *[M3]* **Run shape:** floors of 1–3 fight rooms (more on deeper floors); campfires open floors 3 and
    6; floor 6 is a campfire then the Queen. Monsters arrive floor by floor (Gloop and Stringer, then
    Shellback, Boomtoad, Sparkeel, Wisp), waves of 3–6 emerge from the floor over 0.6 s (untouchable,
    harmless), and health scales +12% a floor and +60% a stratum. The doors seal 2.5 m into a room.
26. *[M3]* **Drop rates:** 5% a kill (+1% a floor; Glooplings at 40%), and a guaranteed drop after 16
    kills without one. The bot's stratum gives about 15 drops in 8 minutes. Quality: Pristine from 8%
    (+3% a floor), Whole 45%, otherwise Cracked; quirks 0/1/2 at 55/35/10%. The Queen always drops a
    Pristine trophy with two quirks.
27. *[M3]* **A full satchel:** socketing a trophy sends the old one to the satchel, or back onto the
    floor if the satchel is full. Leaving a drop keeps it on the floor; it is picked up again only after
    you have walked away from it.
28. *[M3]* **The Spore Queen's kit:** spore volleys (circles on and around you that burst and leave
    slowing spores), sac shots (a ring of eight orbs), a cap slam (only when you are close), summoning
    Glooplings (up to four about). Below half health she winds up 25% faster and volleys grow from three
    circles to five. She cannot be staggered. 900 health before scaling.
29. *[M3]* **No camp yet:** surfacing ends the run with a summary of what came home; the trophy wall,
    codex and forge that keep it are M4. Delving repeats the Fungal Hollows one depth harder until
    other biomes exist.
30. *[M3]* **Dying is not instant:** the fall plays for 1.4 s before the summary.
31. *[M4]* **The trophies you take down travel with you.** Starting a run takes the camp loadout off the
    wall; what comes home goes back on it, and the run's final sockets become the camp loadout. A wall
    trophy you swap into the satchel mid-run is lost if you die before surfacing: the satchel is the risk.
32. *[M4]* **Unlocks:** sockets as in the doc's onboarding (Weapon I and Boots first; armor once you
    reach floor 3; Weapon II after the Queen). Stations: codex after a first run, forge at floor 3, the
    Rift Gate (sealed: the Daily Rift is post-v1) after the Queen.
33. *[M4]* **Forge costs:** moving a quirk consumes the donor (as the doc says); rerolling a quirk
    consumes another trophy of the same monster (the doc gives no cost; without one rerolls are free).
34. *[M4]* **Mutations with one biome:** the second trick comes from another Fungal Hollows monster.
    Gloop: splits in two on death; Shellback: its shell takes 40% off hits unless it is attacking; Wisp:
    phases out for a moment every few seconds; Boomtoad: bursts on death; Stringer: leaves webs as it
    walks; Sparkeel: pulses a telegraphed shock ring. 25% of monsters at depth 2, +20% a depth after.
35. *[M4]* **Queen's Crown at "half strength"** is the other slots' effects at Cracked quality (half of
    every number is meaningless for counts and dodge styles). A real boots trophy still decides the dodge.
36. *[M4]* **Relics equip on pickup** (no card): there are only two and you keep both once found.
37. *[M4]* **Saves repair rather than reject:** unknown or broken fields are dropped or reset field by
    field, uids are made unique, sockets pointing at missing trophies are emptied. `?e2e` keeps the save
    in memory only.
38. *[M4]* **Monsters steer round props.** A Gloop could wedge itself in a corner pocket behind a prop,
    out of the bow's line of fire, and a fight could never end. A blocked monster now tries sliding 60°
    either way.
39. *[M5]* **Balance pass from the bot sweep** (`npm run balance`: the run bot plays 60 mortal runs per
    frame and reports where they end and what hurt). Before → after, Queen beaten per 60 runs:
    longbow 1 → 4, daggers 20 → 30, warhammer 2 → 3; median floor reached 4/5/4 → 5/6/4. Changes:
    - Taking the stairs mends one heart (the doc heals between floors; we keep two full-heal campfires
      and add this small mend so a bad floor 2 does not end the run on floor 3).
    - Longbow damage 10 → 13: it was the weakest frame on paper (20 single-target damage a second, and
      only while still, against the daggers' 37 multi-target while moving).
    - Shellback charge 1.2 s → 1.0 s (12 m of path → 10 m), and its path stays marked while the charge
      runs, each lane fading as the shell leaves it. It caused the most hits for every frame: the
      second bounce came back across the room unmarked.
    - Boomtoad death fuse 0.5 s → 0.65 s, so walking out of the burst is possible, not just dodging.
    The bot is a stand-in for a player (it dodges telegraphs late and never positions cleverly), so these
    are starting points for the thumb test, not verdicts. The warhammer still struggles in the sweep
    (Stringers kite it); left for the playtest to judge.
40. *[M5]* **The run summary names what felled you** ("Felled by a Shellback"): every hit on the player
    carries the monster that dealt it, which also makes the balance sweep's attribution exact.
41. *[M5]* **Handedness** is a playing-thumb setting that mirrors the HUD (pause on the thumb's side) and
    sheet headers; the stick is anywhere-on-screen already, so it needs no mirroring.
42. *[M5]* **Launch screens:** iOS shows a white flash at launch from the home screen unless it has an
    `apple-touch-startup-image` for that exact screen; the icon script now also draws one per current
    iPhone size (six, about 22 kB each).
43. *[M5]* **Audio mix:** the files were loudness-normalised at build, but short sounds still measured
    from -27 to -13 dB mean, 3–5 dB apart within a family; the dagger swish (six times a second) was the
    loudest sound in the game. Every file is now levelled to -19 dB from a measured table, with hurt and
    telegraph sounds 2–3 dB above it. The unused `stairs` sound now plays on a new floor.
44. *[M5]* **The camp scene:** the camp screen's tabs and buttons moved into a bottom panel so the home
    camp shows above it (the camera is shifted up to frame it). The forge, codex lectern and Rift Gate
    stand in the camp only once they open, so the camp fills up as you go; the tent and the trophy wall
    are there from the start, and the wall carries your best twelve trophies, tinted by monster. The
    camp plays the camp tune. Campfires (home and mid-run) got a flickering gold flame: they had none.
45. *[M5, owner]* **Tripo Studio for complicated models.** The owner asked for the Tripo Studio MCP to be
    used for any complicated model. Read as: characters, creatures and bosses (the player, the six
    monsters, the Spore Queen and anything like them later); hard-surface pieces stay scripted in
    Blender. Tripo's output (dense, textured, one mesh) is converted to the model contract by
    `tools/blender/tripo/`, which keeps the flat palette look and the named, jointed parts the code
    animates, so a Tripo model is a drop-in replacement. Tripo spends the owner's credits (no free
    retries), so a batch's cost is stated before it runs.
46. *[M5, owner]* **Tripo trial: the scripted characters stay.** Five Smart Mesh generations (Nexus v1,
    about 35 credits each by Tripo's reference rates): text-to-model for the player (twice), the gloop
    and the shellback, then, on the owner's choice, image-to-model from a render of the scripted player.
    The text prompts missed the layouts (the gloop was no splitting blob; the player's hood hid the mask
    from the game camera and its legs were stubs). The image-guided player matched the front closely, but
    from one front view Tripo invented the back: a backpack radio with a hose and a red lamp (the
    reserved telegraph colour) where the cape should be. Converted to the budget and the flat palette,
    none read better than the scripted models from the game camera, so, by the owner's rule for the
    pilot, nothing was installed and the other characters were not generated. The converter gained a
    fuse step for Smart Mesh output (many open, overlapping shells) and stays ready; a multiview request
    (front, side and back renders of the scripted model) would stop Tripo inventing the back if a later
    character needs it.
47. *[M5]* **iOS home-screen layout.** The owner saw, installed to the home screen, a solid band at the
    bottom and the top of the screen cut off. Some iOS versions lay a home-screen page out a status
    bar's height shorter than the screen (`100%`, `innerHeight` and `100dvh` stop short; `100vh` does
    not) and can report a top safe-area inset of 0 (WebKit bugs 237961, 254868, 301994, open). In
    standalone mode the page, canvas and overlay are now at least `100vh` tall, and on iOS the top
    inset is at least the measured shortfall (`src/app/viewport.ts`). Where iOS gets it right the
    shortfall is 0 and nothing changes. Headless Chromium cannot lay a page out short, so `e2e:pwa`
    fakes the short viewport and checks the HUD and the layers; the band itself is checked on the
    phone (PLAYTEST 7).
48. *[owner]* **A PR per feature change.** Every feature change is opened as a PR to `main` and merged
    once the gate and CI are green, so the deployed game (Pages builds from `main`) always has it.
