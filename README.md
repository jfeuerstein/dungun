# Hollowdelve

A portrait, one-thumb dungeon crawler where every monster you kill can become part of your build.
Built with Three.js and TypeScript, shipped as an installable web app for iPhone.

**Play:** https://jfeuerstein.github.io/dungun/ — open it in Safari, tap Share, then **Add to Home
Screen**. It then runs full screen and works offline.

## Controls

- **Move:** drag anywhere in the lower two-thirds of the screen.
- **Dodge:** flick (a quick swipe), or a sudden fast stroke while dragging.
- **Attack:** automatic; your weapon decides when.
- Desktop: WASD or arrows to move, Space to dodge.

## Developing

```bash
npm ci
npm run dev        # http://localhost:5173/?debug
npm run gate       # everything a milestone must pass
```

See `CLAUDE.md` for every command, the layout and the conventions; `docs/PLAN.md` for status.

## URL parameters

| Parameter | Effect |
| --- | --- |
| `debug` | The live feel panel: every tunable in `src/sim/constants.ts`, frame stats, COPY / RESET |
| `play` | Skip the title screen |
| `seed=N` | Sim seed |
| `room=ID` | Start in this room (ids in `src/content/rooms.ts`) |
| `standins` | Draw primitive stand-ins even where Blender models exist |
| `noink` | Draw without the ink pass |
| `mute` | No sound |
| `bot` | Autopilot thumb (perf runs) |
| `perf` | The busiest fight the game can make (perf runs) |
| `e2e` | Stepped by the test harness, no animation loop (implies `play` unless `title`) |
| `sw` | Register the service worker even under `e2e` |

## Credits

Models: original, built in Blender from the scripts in `tools/blender/`.
Sound and music: CC0 works listed with their authors in `assets/audio/LICENSES.md`.
