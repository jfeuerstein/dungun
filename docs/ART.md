# Hollowdelve — Art and audio contract

The look is **Sable-true**: flat colour regions, black ink contour and crease lines, hard-edged shadow
shapes, a limited palette per biome. The palette is **muted Moebius dungeon**: dusky teal, ochre and
plum grounds, so the saturated build effects and the reserved telegraph colour sit on top.

The renderer draws the ink lines (from depth and normals) and the two-tone shading. Models supply
only clean planes, strong silhouettes and colour roles.

## Reserved colour

Enemy attack telegraphs own **red-orange: hue 0°–35° at saturation above 0.5**. No model, player
effect, UI accent or prop may use it. A content test enforces it for effects; models are checked by
`tools/blender/check_palette.py`.

## Model contract (Blender → glTF)

| Rule | Value |
| --- | --- |
| Units | metres, real scale (player about 1.2 m tall) |
| Axes | Blender Z up; the model **faces −Y** (Blender's front view sees its face). Exported with +Y up, it faces +Z in three.js |
| Origin | base centre on the floor (z = 0), centred in x and y |
| Shading | flat (no smooth normals), low poly, no textures, no UVs needed |
| Parts | one object per rigidly moving part, named as listed below; each part's origin sits at its joint (shoulder, hip, neck...) so code can rotate it |
| Hierarchy | parts parented to `root` (an empty at the origin) or to their parent part (forearm to arm) |
| Sockets | empties named `socket_*` mark attachment points (weapons, effects) |
| Materials | named by **palette role**: `pal_<role>`. The material's base colour is the default; the game can recolour any role at runtime (biome, element, mutation) |
| Effects-only geometry | material `pal_glow` (unlit, never inked), for eyes, fungus glow, sparks |
| Animation | none in the file. Squash, bob, hop, swing and walk cycles are done in code on the named parts |
| Budget (triangles) | player 1,800; weapon 400; monster 1,200; boss 4,000; room-kit piece 600; prop 300 |
| Export | one `.glb` per model in `assets/models/`, Draco off, no cameras or lights |

Sources live in `tools/blender/` as Python scripts run headless through the Blender skill; every
scripted `.glb` is reproducible from its script (`tools/blender/build_all.sh`). The
`assets/models/manifest.*.json` files list each model's size, triangles, parts, sockets and roles, and
are what the game loads.

**Complicated models come from Tripo Studio** (owner's rule, DECISIONS 45): characters, creatures and
bosses are generated through the Tripo Studio MCP, then converted by `tools/blender/tripo/convert.py`
to this contract: the texture is quantised to the model's palette roles (so the look stays flat and
Sable-like and the game can still recolour roles), the mesh is reduced to the budget, and faces are
split into the parts listed below with their joints from the character's `parts.json`. The converted
file replaces the scripted one under the same name, so the game needs no change. Keep the Tripo source
GLB's task id and prompt in the character's `tools/blender/tripo/specs/<name>.json` so it can be
regenerated. Room kit, props, camp stations and weapons stay scripted.

Until a model exists, the game draws a primitive stand-in with the same name, size and parts.

## Model list (v1)

Sizes are bounding boxes in metres (width x depth x height).

### Player and weapons

- **`player`** (0.8 x 0.6 x 1.2): a hooded delver with a bone-white mask, short cape, chunky boots.
  Parts: `body`, `head`, `cape`, `arm_L`, `arm_R`, `leg_L`, `leg_R`. Sockets: `socket_hand_R`,
  `socket_hand_L`, `socket_back`. Roles: `pal_cloth` (deep teal), `pal_tunic` (sand), `pal_mask`
  (bone), `pal_trim` (gold), `pal_glove` (umber), `pal_dark`.
- Weapons are authored upright: origin at the grip, the working end pointing +Z.
  - **`longbow`** (0.15 x 0.25 x 1.3): limbs bow toward −Y, string toward +Y. Parts: `bow`, `string`.
  - **`dagger`** (0.08 x 0.04 x 0.45): one dagger; the game mirrors it for the left hand.
  - **`warhammer`** (0.5 x 0.3 x 1.2): heavy stone head, wrapped haft. Parts: `haft`, `head`.

### Fungal Hollows monsters

Each monster's trick must read from its silhouette.

| Model | Size | Read | Parts | Roles |
| --- | --- | --- | --- | --- |
| `gloop` | 0.8 x 0.8 x 0.6 | a slime that looks ready to split: a dome with a pinched waist | `body`, `eye_L`, `eye_R` | `pal_body` (goo green), `pal_core`, `pal_eye` |
| `shellback` | 0.9 x 1.1 x 0.6 | all shell: a domed carapace that hides head and legs | `shell`, `body`, `head`, `leg_L0..2`, `leg_R0..2` | `pal_shell` (navy), `pal_shine`, `pal_body`, `pal_dark` |
| `wisp` | 0.7 x 0.5 x 1.3 | a hovering wraith: mask, hood, a tail that tapers to nothing (drawn half transparent) | `body`, `mask`, `tail`, `arm_L`, `arm_R` | `pal_body` (pale), `pal_mask`, `pal_glow` |
| `boomtoad` | 0.9 x 0.9 x 0.7 | a fat toad with a throat sac and spots that look like fuses | `body`, `sac`, `leg_FL`, `leg_FR`, `leg_BL`, `leg_BR`, `eye_L`, `eye_R` | `pal_body` (olive), `pal_spot` (yellow), `pal_belly` |
| `stringer` | 1.2 x 1.2 x 0.6 | a long-legged spider with a spinneret | `body`, `abdomen`, `leg_L0..3`, `leg_R0..3` | `pal_body` (plum), `pal_mark` (lilac), `pal_eye` |
| `sparkeel` | 0.5 x 1.6 x 0.6 | a floating eel of segments with fin-like conductors | `seg0..seg5` (chained head to tail), `fin_L`, `fin_R` | `pal_body` (blue), `pal_belly`, `pal_fin` (electric yellow) |
| `sporequeen` (boss) | 2.6 x 2.6 x 3.0 | a fungal matriarch: wide gilled cap, crowned, spore sacs | `stem`, `cap`, `crown`, `arm_L`, `arm_R`, `sac_0..3` | `pal_cap` (mauve), `pal_gill`, `pal_stem`, `pal_spore`, `pal_glow` |

### Fungal Hollows room kit

Rooms are portrait: about 10 m wide (x) by 16 m deep. The camera looks down at 55°, so the far wall
is full height, side walls are full height, and the near wall is low so it never hides the player.

| Model | Size | Notes |
| --- | --- | --- |
| `floor_2m`, `floor_2m_b`, `floor_2m_c` | 2 x 2 x 0.2 | three variants (plain, cracked, root-veined); top at z = 0 |
| `wall_2m` | 2 x 0.6 x 2.4 | inner face toward −Y |
| `wall_low_2m` | 2 x 0.6 x 0.6 | the near wall |
| `wall_corner` | 0.6 x 0.6 x 2.4 | |
| `door_2m` | 2 x 0.6 x 2.4 | an arch with an open doorway (passable) |
| `door_sealed_2m` | 2 x 0.6 x 2.4 | the same arch, barred (rooms lock during fights) |
| `pillar` | 0.8 x 0.8 x 2.4 | blocks movement and shots |
| `stairs_down` | 2 x 2 x 0.2 | the floor exit, a hole with steps going down |
| `mushroom_tall`, `mushroom_cluster` | about 1 x 1 x 1.6 | props; `pal_glow` on gills |
| `rubble`, `crate` | about 1 x 1 x 0.6 | props, block movement |
| `campfire` | 1.2 x 1.2 x 0.6 | stones and logs; the flame is an effect |
| `chest` | 0.9 x 0.6 x 0.7 | parts `base`, `lid` (pivot at the hinge) |
| `trophy_drop` | 0.4 x 0.4 x 0.5 | a bone-white token on a cord; recoloured by tier |

Roles for the kit: `pal_floor`, `pal_floor_alt`, `pal_wall`, `pal_wall_top`, `pal_stone` (ochre
trim), `pal_wood`, `pal_cap`, `pal_glow`, `pal_dark`.

### Later (M4)

Camp stations: `trophy_wall`, `forge`, `codex_lectern`, `rift_gate`, `camp_tent`.

## Palettes

Fungal Hollows (defaults, all display sRGB):

| Role | Hex | Role | Hex |
| --- | --- | --- | --- |
| floor | `#3d4a4f` | floor_alt | `#46555a` |
| wall | `#5a5468` | wall_top | `#7a6f86` |
| stone | `#8c7b5e` | cap | `#b8a46a` |
| glow | `#7fc8b0` | wood | `#6a5a48` |
| ink | `#1d1a24` | dark | `#2a2630` |

## Camp stations

Built by `tools/blender/camp/` (numbers in `parts.json`, `build_all.sh --images` renders
`overview.png` and `camp_scene.png`), listed in `assets/models/manifest.camp.json`. Sizes w x d x h:
`trophy_wall` 3.6 x 0.6 x 2.4 (12 peg sockets `socket_peg_0..11`, rows from the top left: trophies hang
there), `forge` 1.6 x 1.2 x 1.6 (part `bellows`), `codex_lectern` 0.9 x 0.7 x 1.3 (part `book`),
`rift_gate` 2.4 x 0.8 x 3.0 (`socket_rift` at the seal), `camp_tent` 2.4 x 2.0 x 1.8 (part `flap`).
Extra roles: `pal_board`, `pal_canvas`, `pal_patch`, `pal_cover`, `pal_iron`, `pal_leather`,
`pal_page`, `pal_seal`. In the game they are room props (cell codes `W H K O T`, `src/sim/room.ts`) in
the home camp (`CAMP_ROOM`, `src/content/rooms.ts`), shown as each station opens.

## Audio contract

CC0 only, every file with its source page, author and licence in `assets/audio/LICENSES.md`.
Shipped as mono (SFX) or stereo (music) MP3, loudness-normalised. `assets/audio/manifest.json`
maps sound ids to files. Budgets: SFX under 2 MB total, music under 6 MB total.

The mix: `node tools/audio/levels.mjs` measures every SFX file's mean level into
`assets/audio/levels.json` (rerun after rebuilding the audio); `src/audio/mix.ts` brings each file to one
reference level (-19 dBFS mean), so variants match and a call-site gain of 1 is the same loudness for
every sound. Per-event gains live at the call sites (`src/app/world.ts`); deliberate exceptions
(hurt and telegraph +2–3 dB, the campfire bed -3 dB) are `FAMILY_OFFSET_DB`.

Sound families (each with 3+ variants so repeats do not machine-gun): `impact_thunk`,
`impact_squish`, `impact_crackle`, `impact_ping`, `impact_chime`; plus `bow_release`,
`dagger_swish`, `hammer_charge`, `hammer_slam`, `dodge`, `player_hurt`, `enemy_hurt`, `enemy_die`,
`telegraph`, `drop_white`, `drop_gold`, `drop_violet`, `drop_red`, `pickup`, `socket`, `ui_tap`,
`ui_back`, `door_seal`, `door_open`, `campfire_loop`, `stairs`. Music: `hollows_explore`,
`hollows_combat` (layers over explore, same tempo and key), `boss`, `camp`, `relic_swell`.
