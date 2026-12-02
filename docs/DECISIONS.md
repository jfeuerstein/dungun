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
8. *[M0]* **Haptics: none on iOS.** Safari has no vibration API. Feel is carried by hit-stop, shake,
   cadence, weight and sound. A native wrapper is the only route to real haptics (post-v1).
