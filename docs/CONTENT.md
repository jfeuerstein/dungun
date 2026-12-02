# Adding content

Hollowdelve's loot, monsters and rooms are data. This guide is the whole recipe for each kind of
content; `tests/sim/content.test.ts` follows it to add a throwaway monster without touching engine code,
and must keep passing.

After any change: `npm run gate` (the content tests check the feel rule, the reserved colour, every
component kind having a behaviour, room layouts, and that a fight with the new content runs clean).

## A monster and its trophy

1. **The body** — `src/content/monsters.ts`, an entry in `MONSTERS`:
   `id`, `name`, `model` (a model name, see 3), `archetype` (one of `lunger`, `spitter`, `charger`,
   `phaser`, `bomber`, `zapper`: the attack pattern), `hp`, `radius`, `speed`, `windup`, `attackTime`,
   `recover`, `cooldown`, `attackSpeed`, `reach`, `keepAway` (ranged archetypes), `damage`, and
   `trophy` (its trophy id, usually its own id). Optional: `splitsInto` (spawns on death),
   `deathBurst` (bursts after a fuse), `scale` (drawn smaller or larger).
   Every attack is telegraphed for its `windup`; keep windups at 0.45 s or more so a dodge can answer.
2. **The trophy** — `src/content/trophies.ts`, an entry in `TROPHIES` with `weapon`, `armor` and
   `boots` effects. Each effect lists `components` (kinds from the library in
   `src/sim/combat/behaviors.ts`, with parameters; `[cracked, whole, pristine]` arrays scale with
   quality), a `feel` contribution, and a one-line `text`. Rules the tests enforce:
   - **The feel rule:** every slot's `feel` changes at least one non-visual parameter (hit-stop,
     knockback, cadence, movement weight, sound family or sound rate).
   - **Quality matters:** each slot has at least one parameter that differs between Cracked and Pristine.
   - **Colour:** `color` is never red-orange (hue 0°–35° at saturation over 0.5): that belongs to
     enemy telegraphs.
   Add the id to `TROPHY_ORDER` so it can drop, appear in the sandbox and encode in build codes
   (append at the end: codes store the index).
3. **The model** — build it in Blender from a script in `tools/blender/` following `docs/ART.md`
   (faces -Y, origin at the base, named parts with pivots at their joints, `pal_<role>` materials) and
   export it to `assets/models/<name>.glb` with a manifest entry. Until then, add a primitive stand-in
   to `src/render/standins.ts` with the same name and parts. Add the name to `MODELS` in
   `src/app/main.ts` so it loads.
4. **Where it appears** — add the id to a floor's pool in `FLOOR_POOLS` (`src/sim/run.ts`) and, for the
   feel lab, to `HOLLOWS_ROSTER` (`src/content/monsters.ts`; append: saves key the codex by id).
5. **Animation** (optional) — `src/render/enemyView.ts` animates parts by archetype; a new archetype
   gets a branch there. Death colour: `goreOf` in `src/app/world.ts`.
6. **Sound** — the trophy's `feel.sound` picks impact families from `assets/audio/manifest.json`.

## A new behaviour component

When no existing kind does it: add the kind to `ComponentKind` in `src/content/trophies.ts`, then a
handler set in `BEHAVIORS` (`src/sim/combat/behaviors.ts`) on the hooks it needs (`spawn`, `hit`,
`hurt`, `dodgeStart`/`dodgeTick`/`dodgeEnd`, `hopLand`, `tick`, `apply`). Use the shared effects on
`Combat` (`burst`, `chainFrom`, `boltsFrom`, `addZone`, `addDecoy`, `tether`, `spawnPlayerShot`).
Respect the recursion guards: procs never proc (`damageEnemy(..., 'proc')`), split shots carry `gen`.
Write a test in `tests/sim/trophies.test.ts` that shows what a player would see.

## A quirk

`src/content/quirks.ts`: an entry in `QUIRKS` (name, a verb-like `text`, a `feel` contribution, an
`accent` colour), append its id to `QuirkKind`. Its behaviour goes where it acts in
`src/sim/combat/combat.ts` (they read `this.quirk('<id>')`). Append only: build codes store the index.

## A room

`src/content/rooms.ts`: a text grid of 2 m cells, 5 wide, taller than wide, one `@` (where you stand
when the doors seal), `e` spawn marks, props from `CELL_CODES` in `src/sim/room.ts`. Keep a path from
the near door to the far door, and avoid pockets a monster could hide in behind a prop. Add it to
`HOLLOWS_ROOMS` to put it in the generator's pool.

## A weapon frame

`src/content/frames.ts`: an entry in `FRAMES` with an attack `rule` (`still`, `moving` or `charge`
today; a new rule needs a branch in `Combat.stepFrame`), its numbers, a `feel` profile and the models
held in each hand. Append to `FRAME_ORDER`. Then the frame needs the 10-second test (docs/PLAYTEST.md).

## A relic

`src/content/relics.ts`: an entry in `RELICS` and `RELIC_ORDER` (append). Its rule lives where it acts:
`compileLoadout` (`src/sim/combat/loadout.ts`) for loadout-shaping relics, `Combat` for in-fight rules.

## A named build

`src/content/builds.ts`: a name, a one-sentence pitch (the playtest asks whether it plays like that),
and a loadout. It appears in the sandbox.
