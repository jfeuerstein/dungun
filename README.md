# Hollowdelve

A portrait, one-thumb dungeon crawler where every monster you kill can become part of your build.
Pick a weapon, delve five floors of the Fungal Hollows, take the monsters' tricks as trophies, beat the
Spore Queen, and decide whether to surface with your haul or delve deeper. Back at camp, hang your
trophies on the wall, forge them, fill the codex, and plan the next build.
Built with Three.js and TypeScript, shipped as an installable web app for iPhone.

**Play:** https://jfeuerstein.github.io/dungun/ — open it in Safari, tap Share, then **Add to Home
Screen**. It then runs full screen and works offline.

## Controls

- **Move:** drag anywhere in the lower two-thirds of the screen.
- **Dodge:** flick (a quick swipe), or a sudden fast stroke while dragging.
- **Attack:** automatic; your weapon decides when (Longbow: stand still; Twin daggers: keep moving;
  Warhammer: stand still and it charges, then slams).
- **Switch weapon (feel lab):** tap the frame chip at the top; **BUILD** opens the loadout sandbox.
- **Pause and settings:** the **II** button (shake, flashes, haptics, playing thumb, volumes, sharpness).
- Desktop: WASD or arrows to move, Space to dodge.

## Developing

```bash
npm ci
npm run dev        # http://localhost:5173/?debug
npm run gate       # everything a milestone must pass
npm run balance    # the bot plays many runs and reports where they end and what hurt
```

Adding a monster, trophy, quirk, room, frame or relic: `docs/CONTENT.md`.

See `CLAUDE.md` for every command, the layout and the conventions; `docs/PLAN.md` for status.

## URL parameters

| Parameter | Effect |
| --- | --- |
| `debug` | The live feel panel: every tunable in `src/sim/constants.ts`, frame stats, COPY / RESET |
| `play` | Skip the title screen into the feel lab |
| `run` | Skip the title screen into a run |
| `seed=N` | Sim seed |
| `room=ID` | Start in this room (ids in `src/content/rooms.ts`) |
| `frame=ID` | Start with this weapon frame: `longbow`, `daggers`, `warhammer` |
| `blind` | Hide the frame's name; the chip becomes SWAP and jumps to a random other frame (the 10-second test) |
| `nohaptics` | No haptic ticks |
| `build=ID` | Start with a named build: `pinball`, `juggernaut`, `livewire`, `cocoon`, `toadrain` |
| `roster=a,b` | Monsters the feel lab sends: any of `gloop`, `stringer`, `shellback`, `boomtoad`, `sparkeel`, `wisp` |
| `standins` | Draw primitive stand-ins even where Blender models exist |
| `noink` | Draw without the ink pass |
| `mute` | No sound |
| `bot` | Autopilot: the figure-eight thumb in the feel lab (perf), the run bot in a run |
| `botcards` | With `bot` in a run: the bot fights, but trophy cards wait for a tap (tests) |
| `perf` | The busiest fight the game can make (perf runs) |
| `e2e` | Stepped by the test harness, no animation loop (implies `play` unless `title`) |
| `sw` | Register the service worker even under `e2e` |
| `save=CODE` | With `e2e`: start from this save code (`HDSAVE1:...`, as BACK UP SAVE copies) instead of a fresh save |

## Credits

Models: original, built in Blender from the scripts in `tools/blender/`.
Sound and music: CC0 works listed with their authors in `assets/audio/LICENSES.md`.
