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
