# Tripo models to the model contract

Characters, creatures and bosses are generated with Tripo Studio (docs/DECISIONS.md 45). Tripo returns
a dense, smooth, textured mesh in its own orientation and scale; the game needs the model contract in
docs/ART.md: flat shading, `pal_<role>` materials without textures, one object per rigid part with its
origin at its joint under an empty `root`, `socket_*` empties, facing −Y, origin at the base centre,
metres, within the triangle budget. `convert.py` turns one into the other, so a converted model is a
drop-in replacement for the scripted model of the same name and the game needs no change.

The converter ends in `hd.finish` (tools/blender/common/hd.py), the same function every scripted
character ends in: the parts are checked against the character's `parts.json`, moved onto their
joints, parented, given their sockets, rendered to a check sheet, exported, and the written `.glb` is
verified (names, hierarchy, pivots, palette materials and colours, every role used, no textures or UVs,
budget, no reserved red-orange).

| File | What it is |
| --- | --- |
| `convert.py` | The converter (Blender, through the Blender skill's `bl.sh`) |
| `specs/<character>.json` | How one character converts: facing, scale, colour mapping, part regions, Tripo provenance |
| `make_specs.py` | Writes a starting spec from a `parts.json` (plain Python); never overwrites without `--force` |
| `review.py` | Side-by-side review render: scripted original, placed input, converted, converted by part |
| `make_fixture.py` | A synthetic Tripo-like GLB made from a scripted character, for testing without Tripo |
| `compare.py` | Scores a conversion against the scripted model (verification, size, role and part agreement) |
| `test_convert.sh` | Builds fixtures, converts them and asserts the results |
| `tripolib.py` | Shared paths, spec loading and checks, CIELAB colour, glTF Transform decode |
| `review/<character>.png` | Committed review renders of the test conversions |
| `build/` | Everything generated (git-ignored): fixtures, conversions, check sheets, reports |

Every command below runs from the repository root. `BL` is the Blender skill's runner (the same one
`tools/blender/characters/build_all.sh` finds):

```bash
BL="$(find ~/.claude/skills -path '*/blender/scripts/bl.sh' | head -n 1)"
```

## From Tripo to the game

Tripo spends the owner's credits and has no free retries, so say what a batch will cost before running
it (DECISIONS 45).

### 1. Generate

Use text-to-model with the spec's `tripo.suggested_prompt` (written from the character's `parts.json`
"read" line), or image-to-model / multiview-to-model from a front view (or a front, side and back
turnaround) of the scripted model or concept art. Image input holds the silhouette far better than
text, but a single front view leaves the back to Tripo's imagination: the player pilot from a front
render came back with a backpack radio, hose and red lamp where the cape is (DECISIONS 46). Give it the
back with multiview-to-model (front, side and back renders). What to ask for:

- **Low poly.** The budgets are 1,200 triangles for a monster, 1,800 for the player and 4,000 for the
  boss. Prefer the Smart Mesh family (`family: smart_mesh`): `model_version: Nexus-v1.0-20260214`
  (triangles only, `face_limit` 500–20,000; about 35 credits) or `Nexus-v2.0-20260801` (quads by
  default, `symmetry` available; about 100 credits). A `face_limit` of about 4–5 times the budget leaves
  the converter room to choose which detail survives; it subdivides coarse inputs before reading
  colours, so a few thousand faces is fine. The HD family (`family: hd`, e.g. `v3.5-20261108`) starts at
  20,000 triangles; it also converts, but costs reduction time for detail the budget throws away.
- **Texture on.** The converter reads the base-colour texture (`texture: true`; `pbr` may stay on, only
  the base colour is used; `texture_quality: standard` is enough). Ask for flat, matte, evenly lit
  colours; `delight: true` removes baked light from an image input. The fewer gradients, the cleaner the
  palette mapping.
- **Pose.** Standing, limbs apart from the body (A-pose for the player), nothing held in the hands: limbs
  that touch the body fuse into it and come out as one part.
- **Parts (optional).** `generate_parts: true` (or the mesh-segment task on a finished model) returns one
  mesh per part, which the spec can map to parts by name (`parts.mesh_names`), the most reliable split.
  Tripo only allows it with `texture: false`, so run the textured generation too and pass that GLB to
  the converter with `--colour-from` (step 3).

### 2. Download

Poll `tripo_get_model_task` until it succeeds, then `tripo_get_model_asset` with its `model_ids[0]`: a
triangle model's `model_url` is its native `.glb` (it may use meshopt compression, which the converter
decodes), so no export is needed. A quad model (Nexus v2's default) comes as `.fbx`; convert it with
`tripo_export_model` (`format: glb`) and read the URL from `tripo_get_model_export`. Leave
`export_orientation` at its default: the converter orients, places and scales from the spec. Fetch the
signed URL straight away (signed links expire) into the git-ignored inbox, and keep the URL out of logs
and commits:

```bash
mkdir -p tools/blender/tripo/build/inbox
curl -fL -o tools/blender/tripo/build/inbox/boomtoad.glb "<model_url>"
```

Write the task id, the request (prompt or image, model, face limit) and the date into the spec's
`tripo` block, so the model can be regenerated (docs/ART.md).

### 3. Convert

```bash
bash "$BL" tools/blender/tripo/convert.py -- tools/blender/tripo/build/inbox/boomtoad.glb boomtoad --yaw auto
```

Output goes to `tools/blender/tripo/build/boomtoad/`: `boomtoad.glb`, `sheet.png` (front, right, top and
three-quarter check views), `convert_report.json` (what was decided and measured, and every warning),
`assembly.json`, `manifest_entry.json` and `input_normalised.glb` (the textured input as placed).

Options: `--spec PATH` (another spec), `--out DIR`, `--yaw DEG|auto` (overrides the spec's facing),
`--decode auto|always|never` and `--fuse auto|always|never` (see "How it works"), `--colour-from GLB` (take colours from another file of
the same model in the same frame: the textured twin of an untextured part segmentation), `--install`.
The input can also be an FBX (a quad remesh); a `.glb` is better, since FBX textures are often external.

Read the log's `WARNING` lines (also in the report): a close auto-yaw call, a width or depth more than
`scale.size_tol` off `parts.json` after fitting the height, merged limbs, a role the texture never showed,
a part that got no faces from the rules.

### 4. Review

```bash
bash "$BL" tools/blender/tripo/review.py -- boomtoad
```

writes `tools/blender/tripo/review/boomtoad.png`: the scripted original, the Tripo input as placed, the
converted model and the converted model coloured by part, from the game's camera (55° down, from the
front) and turned round to show the back. Check that it faces the camera, that each part is the whole
limb (a leg that leaves half its thigh on the body will look wrong when it swings), and that the colour
regions read. Then look at `sheet.png` for the measured sizes.

### 5. Install

```bash
bash "$BL" tools/blender/tripo/convert.py -- tools/blender/tripo/build/inbox/boomtoad.glb boomtoad --install
```

copies the verified file over `assets/models/boomtoad.glb` and rebuilds
`assets/models/manifest.characters.json` with `tools/blender/characters/manifest.py` (the manifest is
read back from the `.glb` files, so the entry has exactly the existing format). Run the game and
`npm run e2e`, then commit the `.glb`, the manifest, the spec and the review image together. The
scripted model stays reproducible from `tools/blender/characters/<name>/build.py` if the Tripo one is
withdrawn.

## Tuning a spec

Work from the review image and `convert_report.json`, one change at a time.

- **Facing.** `--yaw auto` tries 0, 90, 180 and 270° (and the spec's own value) and keeps the turn under
  which most of the surface lands in a region whose part may carry its colour (a sideways body leaves
  faces outside every region, a back-to-front one puts the eye or cape colours where the part may not
  have them). Tripo's exports default to `export_orientation: +x` (forward along +X), so expect 90 or
  270 rather than 0, but trust the review, not the axis name. Once the review confirms it, write the
  angle into `orient.yaw_deg` (with `orient.auto_yaw` false) so later runs do not depend on the guess.
- **Scale.** The height is fitted to the scripted model's; width and depth follow the input's proportions.
  When they are far off (warning), either accept it (check the sheet) or set `scale.mode` to `box`, which
  fits all three axes (distorts the sculpt).
- **Colours.** A role that steals faces from another: lower its `colour.weights` entry (below 1) or raise
  the other's. A texture colour that means a role but is far from its hex (a red eye on a model whose
  eye role is dark): add it under `colour.anchors`, e.g. `"pal_eye": ["#c03020"]` (an input colour, so
  the reserved range does not apply). Heavy baked shading: lower `colour.lightness_weight`.
- **Parts.** Regions are evaluated in order; the first that contains a face (and accepts its role) takes
  it. Coordinates are normalized to the model's box: x and y run from −0.5 to 0.5 about the centre
  (x = +0.5 is the character's left, y = −0.5 its front), z from 0 (floor) to 1 (top). Read a position
  off the sheet's front and right views and divide by the overall size (or write `box_cm` in the
  model's own centimetres, converted with `ref_box_cm`). A part that takes too much: move it later in
  the list, shrink its box, or give it a `roles` filter. Limbs that stick out of a body: claim the body
  first (an `ellipsoid` region follows a round body's surface) and match the limbs as `island`s. A
  segmented input: map its mesh names in `parts.mesh_names` (names or glob patterns) and drop the
  regions you no longer need.
- **Triangles.** `mesh.tri_target` (share of the budget), `mesh.part_tri_weights` (more for a part whose
  shape matters, fewer for one hidden under another), `mesh.min_part_tris`. `mesh.boundary_weight`
  below 1 keeps small colour features (knees, eye slits) through the reduction, at the cost of many
  small triangles along every colour border; leave it at 1 unless a feature disappears.

`make_specs.py --force <character>` regenerates a spec from `parts.json` (and its plan in
`make_specs.py`), throwing hand edits away.

## Spec fields

| Field | Default | Meaning |
| --- | --- | --- |
| `character` | | the character's name (its `parts.json` folder) |
| `parts_json` | `tools/blender/characters/<character>/parts.json` | the target: parts, pivots, sockets, roles, budget |
| `tripo.task_id`, `tripo.prompt`, `tripo.request`, `tripo.source_glb`, `tripo.notes` | null | provenance, so the model can be regenerated |
| `tripo.suggested_prompt` | from `parts.json` | a starting prompt for text-to-model |
| `orient.yaw_deg` | 0 | degrees about +Z (counter-clockwise seen from above) that turn the input to face −Y |
| `orient.auto_yaw` | false | guess the facing (as `--yaw auto`) |
| `orient.auto_yaw_margin` | 0.02 | warn when the best and second-best facing score closer than this |
| `scale.mode` | `height` | `height`: uniform scale fitting the height; `box`: fit width, depth and height separately |
| `scale.size_tol` | 0.15 | warn when width or depth differs from `parts.json` by more than this fraction |
| `ref_box_cm` | union of the part boxes | where the geometry must sit (the scripted model's box, in cm), so the joints line up; also the frame for normalized coordinates and `box_cm` |
| `mesh.merge_dist_rel` | 1e-5 | weld vertices closer than this fraction of the model size (glTF splits them at UV seams) |
| `mesh.min_dense_tris` | 20000 | subdivide coarser inputs before reading colours |
| `mesh.fuse_voxel_rel` | 0.006 | `--fuse`: voxel size of the remesh, as a fraction of the model's largest dimension |
| `mesh.fuse_open_rel` | 0.002 | `--fuse auto`: fuse when more than this share of the edges is open (or any edge is non-manifold) |
| `mesh.tri_target` | 0.9 | fraction of `max_tris` to use |
| `mesh.min_part_tris` | 24 | no part gets fewer |
| `mesh.part_tri_weights` | {} | per-part multiplier on its share |
| `mesh.area_exponent` | 0.8 | a part's share grows with its area to this power (small parts keep enough to read) |
| `mesh.boundary_weight` | 1.0 | decimation weight of vertices where two roles meet (0 never collapses, 1 collapses freely) |
| `mesh.rim_weight` | 1.0 | decimation weight of the rim where a part was cut from its neighbour |
| `colour.lightness_weight` | 0.75 | scale on the L difference in the CIELAB distance (generated textures carry baked shading) |
| `colour.weights` | {} | per role: its distance is divided by this (above 1 attracts faces, below 1 repels) |
| `colour.anchors` | {} | per role: extra input colours (hex) that mean this role |
| `colour.samples_per_face` | 4 | texture samples per face: 1 (centre) or 4 (centre and three inner points) |
| `colour.dense_majority_passes` | 2 | majority-filter passes on the dense mesh (speckle) |
| `colour.majority_passes` | 1 | speckle passes on each reduced part (a face no neighbour agrees with) |
| `colour.default_role` | the first role | role of faces with no colour at all (no texture, vertex colours or material colour) |
| `colour.enforce_part_roles` | true | a face may only carry a role its part lists in `parts.json`; others take the nearest allowed role |
| `colour.min_role_faces` | 2 | a role the input never shows is put on this many faces nearest its colour (every role must be used) |
| `parts.default` | `body` | the part unclaimed faces go to, or `nearest` (the nearest region) |
| `parts.reach` | 0.06 | an unclaimed face this close (normalized) to a region that accepts its role joins that region |
| `parts.island_keep` | 0.25 | a stray piece of a part smaller than this fraction of its main piece joins the part around it |
| `parts.mesh_names` | {} | input mesh (object or mesh data) name or glob pattern → part; applied before the regions |
| `parts.regions[]` | | ordered rules, first match wins (below) |
| `plan_note` | | why the regions are ordered as they are (from `make_specs.py`) |

A region:

| Key | Default | Meaning |
| --- | --- | --- |
| `part` | | the part it assigns faces to |
| `box` / `boxes` | | `[[x0, y0, z0], [x1, y1, z1]]` in normalized coordinates (one box, or a list: their union) |
| `box_cm` / `boxes_cm` | | the same in the model's centimetres (as in `parts.json`) |
| `shape` | `box` | `ellipsoid`: the ellipsoid inscribed in each box (round bodies) |
| `roles` | all | only faces of these roles are claimed (generated from the part's roles in `parts.json`) |
| `match` | `box` | `island`: consecutive island regions are evaluated together on the faces still unclaimed: each connected piece goes whole to the part whose box holds most of it |
| `min_overlap` | 0.3 | island: a piece goes to a part only if at least this fraction of it lies in the part's box |
| `split_overlap` | 0.2 | island: a piece with this much in two or more boxes is merged limbs, split by distance to each limb's axis (joint to the far end of its box) |
| `note` | | free text |

## How it works

1. **Decode.** If the file uses meshopt, Draco or quantization, `--decode always` writes a plain copy with
   `npx @gltf-transform/cli@4.5.1 dequantize` (it decodes meshopt and Draco on read and writes float
   accessors with none of those extensions; the copy is checked). With the default `auto`, the file is
   imported directly and decoded only if Blender's importer refuses it (Blender 5.2 reads meshopt and
   Draco itself; 4.2 does not read meshopt).
2. **Import and join** every mesh in world space, remembering which input mesh each face came from;
   weld, drop degenerate faces, triangulate; subdivide inputs under `mesh.min_dense_tris`.
   **Fuse** a broken surface: Smart Mesh models are built from many overlapping, open pieces (knuckles,
   belt, boot cuffs) with non-manifold edges, which the part split and capping cannot handle. With the
   default `--fuse auto`, an input with any non-manifold edge, or more than `mesh.fuse_open_rel` of its
   edges open, is rebuilt by a voxel remesh (`mesh.fuse_voxel_rel`) into one closed surface, and its
   colours are projected from the original (nearest point, texture read through the original's UVs).
   Separate closed shells (the scripted fixtures) are left alone; so is an input split by mesh names or
   coloured with `--colour-from`.
3. **Colour to roles** on the dense mesh: the base-colour texture is sampled at four points per face
   (nearest texel through the face's UVs; vertex colours or the material's flat colour when there is no
   texture), each sample goes to the nearest role in CIELAB (weights, anchors, lightness weight), the face
   takes the majority, and two majority-filter passes over edge neighbours remove speckle.
4. **Face −Y** (spec yaw or the guess), **scale** to the reference height (or box), and **place** the
   bounding box where the scripted model's is: centred in x and y like it, standing on its floor (the
   hovering wisp and sparkeel keep their gap). This keeps the joints in `parts.json` on the right spots.
5. **Parts** on the dense mesh: input mesh names, then the regions in order, then reach, then the default
   part; stray pieces are tidied into the part around them, if that part may carry their colour (a
   piece smaller than a few output triangles goes regardless: it is texture speckle). So the cap seen
   through the middle of the Spore Queen's crown stays cap instead of becoming a gold disc.
6. **Split and cap.** One closed mesh per part: every hole the cut leaves is traced along its open edges
   and capped with a fan to its centre (each cap takes the role around it). Two loops that bound one
   ring-shaped hole (a crown or collar cut off a surface leaves an inner and an outer loop) are bridged
   with a strip instead, since two fans would fill the middle. Holes the input already had (an open ring,
   a hem) stay open. A flat cut rim is first moved onto its plane and relaxed, so it reduces to a few
   long edges instead of a zig-zag.
7. **Reduce** each part to its share of the budget (collapse decimation, retried until it fits). Roles are
   carried from the dense part to each reduced face by a vote of the nearest dense faces (reading the
   texture again through decimated UVs would be fragile at seams), kept to the part's allowed roles,
   and lightly despeckled; every role is made to appear at least `colour.min_role_faces` times.
8. **Refit** the size (reduction shrinks the silhouette slightly) and **finish** with `hd.finish`, which
   writes the `.glb` into the build folder (not `assets/models`) and verifies it.

## Testing

`bash tools/blender/tripo/test_convert.sh` (under two minutes on a 4-core cloud machine; `--all` for
all eight characters, about four; `--review` also refreshes the images in `review/`, about 40 s each). It needs no Tripo access: `make_fixture.py` makes a
Tripo-like input from each scripted model (the parts fused by a voxel remesh into one smooth-shaded
40,000-triangle mesh, UV-unwrapped, the palette baked into a 1024 px JPEG texture with patchy light, grain
and a warm cast, turned by a known yaw, centred and fitted to a 1 m cube, under a node scaled by 0.5),
plus a meshopt-compressed copy of the gloop and an untextured segmented player (one mesh per part,
generic names, as Tripo's part generation returns) with its textured twin for `--colour-from`. Each is
converted with `--yaw auto`, using the scripted layout's spec in `specs/fixtures/` (the specs in
`specs/` are tuned for the real Tripo models), and must pass `hd.verify` and `hd.check_palette`, match the scripted
model's size within 4 %, give at least 90 % of its faces the role of the scripted model's nearest face,
and guess the yaw that undoes the fixture's turn; the meshopt copy must go through the decode, and the
segmented player must be split by its mesh names with at least 90 % of faces on the right part.

Results (`test_convert.sh --all`, Blender 5.2.5; the triangle counts are the converted models', the
budget is `max_tris` from `parts.json`):

| Fixture | Triangles / budget | Role match (by area) | Part match (by area) | Yaw guessed |
| --- | --- | --- | --- | --- |
| gloop | 1,080 / 1,200 | 98.3 % (99.3 %) | 98.8 % (99.3 %) | 270, right |
| gloop, meshopt, decoded | 1,080 / 1,200 | 98.4 % (99.3 %) | 98.9 % (99.4 %) | 270, right |
| player | 1,613 / 1,800 | 92.8 % (93.3 %) | 90.8 % (89.3 %) | 180, right |
| player, segmented, colours from its twin | 1,616 / 1,800 | 92.0 % (92.7 %) | 99.4 % (99.0 %) | 180, right |
| stringer | 1,056 / 1,200 | 95.5 % (97.4 %) | 92.7 % (95.4 %) | 90, right |
| shellback | 1,072 / 1,200 | 93.5 % (95.8 %) | 76.7 % (68.0 %) | 270, right |
| wisp | 1,074 / 1,200 | 98.0 % (97.8 %) | 86.9 % (88.4 %) | 90, right |
| boomtoad | 1,072 / 1,200 | 93.1 % (92.9 %) | 86.9 % (86.8 %) | 180, right |
| sparkeel | 1,070 / 1,200 | 92.3 % (90.2 %) | 84.4 % (79.7 %) | 270, right (close call, warned) |
| sporequeen | 3,588 / 4,000 | 91.3 % (95.2 %) | 91.0 % (94.0 %) | 90, right |

Part agreement is reported, not asserted: a Tripo sculpt will not share the scripted model's cut lines.
Most of the role disagreement is at colour borders and on the caps inside the model (3 to 15 % of the
triangles, where "the nearest face of the original" is ambiguous). The shellback's low part match is its
dark underside slab, which is hidden under the shell and borders everything.

## Known limits

- **Poses and merged limbs.** Regions come from the scripted model's layout. A limb in a very different
  pose (arms raised, legs tucked) falls outside its box: island matching still finds it if it comes loose
  from the body as one piece and most of it overlaps the right box, otherwise the spec needs new boxes.
  Limbs fused to the body (an arm against the torso, a tail wrapped round) cannot be separated by
  position: they stay with whichever part's region covers them. Limbs fused to each other (two legs
  touching) are split by distance to each limb's axis, which suits legs radiating from a body and arms
  hanging from shoulders, not crossed limbs. Generate with limbs apart, or use part segmentation.
- **Cut lines are geometric.** A part boundary follows a box face, an ellipsoid or a colour border, not
  an anatomical crease, and adjacent parts are reduced separately, so a joint can show a small step;
  the caps keep it closed and coloured.
- **Colour.** Only the base colour is read (no normal or roughness maps). Gradients and baked shading
  quantize to whichever role is nearest; a role whose colour Tripo never painted is forced onto a few
  faces (warning) and should be fixed in the prompt or with `colour.anchors`. `KHR_texture_transform`
  (UV offset or scale) is not applied when sampling.
- **Small features.** A feature smaller than the reduced mesh's triangles (the spider's knee balls, the
  toad's pupils) can disappear; raise the part's `part_tri_weights` or lower `mesh.boundary_weight`.
- **Fixtures are kind.** They come from the scripted models, so their proportions and pose match the
  specs exactly; a real Tripo model will need the facing confirmed and probably some region tuning.
