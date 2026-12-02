"""Sample portrait room, assembled from the exported .glb files the way the game will place them, rendered from
the game's 55-degree camera on the near side at 9:16. Saves tools/blender/kit/sample_room.png.

    bash "$BL" tools/blender/kit/sample_room.py [-- --fast]

Layout rules this script demonstrates (metres, Blender axes: x right, y away from the camera, z up):
- floor tiles are 2 x 2, centred on the grid (x, y even offsets from the room centre); the room interior is
  10 x 16 m, so tiles sit at x = -4..4, y = -7..7 with their tops at z = 0;
- a wall piece's origin is the midpoint of the room edge it stands on, pushed 0.3 m outward; rotation turns its
  inner (-y) face toward the room: far wall 0, left wall +90, right wall -90, near wall 180 degrees;
- wall_corner sits at each outer corner (+-5.3, +-8.3); doors replace a wall piece in place.
The grey figure is a 1.2 m player stand-in, not part of the kit.
"""
import math
import os
import random

import bpy
from mathutils import Vector

import blkit as bk
import kitlib as kl
import look

HALF_W, HALF_D, T = 5.0, 8.0, 0.6
SOURCES = {}


def source(name):
    """Import a piece once; later placements share its mesh data."""
    if name not in SOURCES:
        objs = bk.import_file(os.path.join(kl.MODELS, name + ".glb"))
        root = next(o for o in objs if o.type == "EMPTY" and o.parent is None)
        for o in [root] + list(root.children_recursive):
            o.hide_render = o.hide_viewport = True
        SOURCES[name] = root
    return SOURCES[name]


def place(name, x, y, rot_deg=0.0):
    src = source(name)
    root = bpy.data.objects.new("%s@%.1f,%.1f" % (name, x, y), None)
    bpy.context.scene.collection.objects.link(root)
    for c in src.children:
        o = c.copy()                       # shares the mesh
        o.hide_render = o.hide_viewport = False
        bpy.context.scene.collection.objects.link(o)
        o.parent = root
        o.matrix_parent_inverse = c.matrix_parent_inverse.copy()
    root.location = (x, y, 0)
    root.rotation_euler.z = math.radians(rot_deg)
    return root


def player_standin(x, y):
    body = bk.cylinder("standin_body", 0.24, 0.85, base=(x, y, 0), segments=8, radius_top=0.2)
    head = bk.cylinder("standin_head", 0.2, 0.33, base=(x, y - 0.02, 0.85), segments=8, radius_top=0.14)
    for o in (body, head):
        for p in o.data.polygons:
            p.use_smooth = False
    bk.assign(body, bk.material("standin_cloth", "#2e6b6b", "flat"))
    bk.assign(head, bk.material("standin_mask", "#e6dece", "flat"))


def build_room():
    rng = random.Random(7)
    stairs = (2, 5)
    variants = ["floor_2m"] * 5 + ["floor_2m_b"] * 2 + ["floor_2m_c"]     # keep the floor calm: few root tiles
    for ix in range(-4, 5, 2):
        for iy in range(-7, 8, 2):
            if (ix, iy) == stairs:
                place("stairs_down", ix, iy)
            else:
                place(rng.choice(variants), ix, iy, rng.choice((0, 90, 180, 270)))
    wy, wx = HALF_D + T / 2, HALF_W + T / 2
    for ix in range(-4, 5, 2):
        place("door_2m" if ix == 0 else "wall_2m", ix, wy, 0)        # far wall, full height, open door
        place("wall_low_2m", ix, -wy, 180)                            # near wall, low
    for iy in range(-7, 8, 2):
        place("door_sealed_2m" if iy == 3 else "wall_2m", -wx, iy, 90)   # left wall, a sealed door
        place("wall_2m", wx, iy, -90)                                     # right wall
    for sx in (-1, 1):
        for sy in (-1, 1):
            place("wall_corner", sx * wx, sy * wy)
    place("pillar", -3, 2)
    place("pillar", 3, -2)
    place("campfire", 0, -2.6)
    place("chest", -2.2, 6.4, 0)
    place("mushroom_tall", -4.15, 6.85, 20)
    place("mushroom_cluster", 4.25, 1.0, 40)
    place("mushroom_cluster", -4.3, -5.4, 200)
    place("rubble", 4.2, 6.95, 20)
    place("crate", 4.05, -5.6, 8)
    place("trophy_drop", 1.3, -0.9, 0)
    player_standin(-0.8, -6.7)


def main():
    fast = "--fast" in bk.args()
    bk.reset()
    build_room()
    size = (540, 960) if fast else (1080, 1920)
    look.setup(size, line_px=1.2 if fast else 2.2, quality="preview" if fast else "draft")
    lo = Vector((-HALF_W - T, -HALF_D - T, 0.0))
    hi = Vector((HALF_W + T, HALF_D + T, 2.4))
    bk.camera(look.view_direction(0), box=(lo, hi), lens=40, margin=1.03)
    out = os.path.join(kl.BUILD, "sample_room_fast.png") if fast else os.path.join(kl.KIT, "sample_room.png")
    bk.render(out, label="sample room 10 x 16 m, 55 deg; grey figure = 1.2 m player")
    print("[kit] sample room", out)


main()
