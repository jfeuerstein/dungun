# HOLLOWDELVE

Portrait, one-thumb 3D dungeon crawler where every monster's trick becomes loot. TypeScript + Three.js
+ Vite, shipped as an installable PWA for iPhone. Spec: `docs/DESIGN.md`. Plan and status:
`docs/PLAN.md`. Art and audio contract: `docs/ART.md`. Decisions: `docs/DECISIONS.md`. Human-only
tuning list: `docs/PLAYTEST.md`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Draws the icons, then the Vite dev server (add `?debug` for the feel panel; every URL parameter is in `README.md`) |
| `npm run build` | Typecheck, icons, production build to `dist/`, service worker |
| `npm run preview` | Serve `dist/` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint (includes the sim purity rules) |
| `npm test` | Vitest: unit tests + deterministic sim tests (headless, no browser) |
| `npm run e2e` | Playwright at 390x844 with touch: plays every route in `tests/e2e/routes/`, fails on a console error or warning, saves `artifacts/screens/*.png` |
| `npm run e2e:pwa` | The built app installs, works offline and updates through the "new version" ticket |
| `npm run perf` | Headless Chrome, 4x CPU throttle, autopilot in the busiest fight: frame work, sim step, draw calls, triangles, bundle and dist size vs. `tests/perf/budgets.json` |
| `npm run balance` | The run bot plays 60 mortal runs per frame (`SEEDS`, `FRAMES` env) and prints where runs end and what hurt; compare before and after a tuning change |
| `npm run gate` | typecheck, lint, test, build, e2e, e2e:pwa, perf in order, stopping at the first failure. A milestone is done only when this is green |

## Layout

- `src/sim/` deterministic simulation. Pure TypeScript. Fixed 60 Hz step, seeded RNG.
- `src/content/` pure data: rooms, frames, monsters, trophies, quirks, relics. Validated by tests.
- `src/input/` touch gestures -> `InputFrame` (floating stick, flick dodge).
- `src/render/` Three.js. Reads sim state, never writes it. The Sable look lives in `look.ts`.
- `src/audio/` Web Audio playback of the CC0 samples in `assets/audio`.
- `src/ui/` DOM overlay: HUD, screens, cards.
- `src/app/` boot, main loop, saves, settings, debug panel, PWA glue, test hook.
- `assets/models/` Blender-built `.glb` files and their manifests; `assets/audio/` CC0 sounds and `LICENSES.md`.
- `tools/blender/` model sources (Python, run headless with the Blender skill), including
  `tools/blender/tripo/` (Tripo output → the model contract); `tools/audio/` processing.
- `scripts/` the gate, the icon generator, the service-worker generator.
- `tests/unit`, `tests/sim`, `tests/e2e`, `tests/perf`.

## Conventions

- **Sim purity.** `src/sim/**` imports nothing from `three`, the DOM, `src/render`, `src/ui`,
  `src/audio`, `src/app` or `src/input`. No `Date`, `performance`, `Math.random`. No
  `Math.sin/cos/tan/atan2/asin/acos/pow/exp/log` (engine-dependent results): use `dsin/dcos/datan2/...`
  from `src/sim/math.ts`. ESLint enforces this.
- **One clock.** The sim advances only through `Sim.step(input)`; one step = 1/60 s. Hit-stop pauses
  the sim's world, not the clock. Rendering interpolates between the last two sim states.
- **Feel constants** live in `src/sim/constants.ts` (`FEEL`, live copy `feel`). Nothing feel-related is
  hard-coded elsewhere. Every constant appears in the `?debug` panel and, if only a thumb can judge it,
  in `docs/PLAYTEST.md`.
- **Loot is data.** Trophies, quirks, frames and relics are entries in `src/content/`; behaviour comes
  from the component library in `src/sim/combat/`. Adding a monster must not need engine code.
- **Reserved colour.** Enemy telegraphs own red-orange (hue 0°–35°, saturation > 0.5). Nothing else may
  use it; a content test enforces this for effects.
- **Assets.** Models are glTF that meet the contract in `docs/ART.md`. **Complicated models**
  (characters, creatures, bosses: anything organic or sculpted) are generated with the **Tripo Studio
  MCP** (`https://msapi.tripo3d.ai/mcp`, a claude.ai connector) and then converted to the contract by
  `tools/blender/tripo/` (flat palette roles, named parts at their joints, the triangle budget). Simple
  hard-surface pieces (room kit, props, camp stations, weapons) stay scripted in `tools/blender/`.
  Stand-ins live in `src/render/standins.ts` until a model exists. Tripo spends the owner's credits:
  say what a batch will cost before running it. Audio is CC0 only, every file logged in
  `assets/audio/LICENSES.md`.
- **Strict TypeScript.** No `any`, no non-null `!` on things that can be null at runtime.
- **Allocation.** No per-tick or per-frame allocation in sim or render hot paths; use pools and scratch objects.
- **Tests assert behaviour** (what the player would observe), not implementation. Never weaken a test
  to make it pass; fix the code or flag it.
- **Commits** are small and say why. Every feature change goes to `main` through its own PR, opened
  and merged as soon as `npm run gate` and CI are green (the owner's standing instruction; `main`
  deploys to Pages). Each milestone also gets a tag `mN`.
- **Docs stay current.** `docs/PLAN.md` is updated in the same commit that changes status. Anything
  cut or decided without the owner goes in `docs/DECISIONS.md`.

## Delegation

Contract-bound work (models, audio sourcing, UI screens, content data, docs, verification) can go to
subagents defined in `.claude/agents/`. Every brief states the goal, the files the agent owns, the
interfaces to match, the acceptance tests, and what to return (a short summary and the changed files,
never file contents). Independent tasks run in separate git worktrees and are merged by the lead.
The lead keeps the controller, camera, look, combat core and integration.
