"""Composed camp: the five stations round the kit's campfire on floor_2m tiles, assembled from the exported .glb
files the way the game would place them, rendered from the game's 55-degree camera on the near side at 9:16 in the
kit's review look. Saves tools/blender/camp/camp_scene.png.

    bash "$BL" tools/blender/camp/camp_scene.py [-- --fast]

Layout (metres, Blender axes: x right, y away from the camera, z up; a station's rotation turns its front, -y,
toward the fire while keeping it readable from the camera): the trophy wall closes the back, the tent and the rift
gate stand at the back corners, the forge and the codex face the fire from the sides, and the near side stays open
for the player; kit mushrooms at the corners and a kit wall behind keep it in the
Fungal Hollows. Review-only additions, not models: the gold-and-teal flame at the campfire's socket_flame (the game
draws it as an effect), a warm point light at the fire, and the grey 1.2 m player stand-in.
"""
import math
import os
import random

import bmesh
import bpy
from mathutils import Vector

import blkit as bk
import camplib as cl
import look

STATIONS = [
    ("trophy_wall", 0.0, 7.0, 0),
    ("camp_tent", -2.45, 4.7, 25),
    ("rift_gate", 2.6, 5.0, -25),
    ("forge", -2.5, 1.5, 55),
    ("codex_lectern", 2.5, 1.3, -55),
]
FIRE = (0.0, 2.6)
PLAYER = (0.8, -0.4)
PROPS = [("mushroom_cluster", -4.2, 7.5, 30), ("mushroom_tall", 4.2, 7.3, 0), ("mushroom_cluster", -2.9, -2.8, 200)]
TILES_X = (-5, -3, -1, 1, 3, 5)
TILES_Y = (-7, -5, -3, -1, 1, 3, 5, 7)
WALL_Y = 8.3                                       # the cave wall behind the camp: kit wall_2m, inner face to -y
# The camera is fitted to this box (the camp's width), then slid toward the viewer by LIFT of the image height so
# the cave wall's top sits near the image's top edge and the open near side and the player fill the lower part;
# the floor runs on out of frame.
FRAME = ((-3.5, 2.4, 0.0), (3.5, 8.6, 2.4))
LIFT = 0.14
SOURCES = {}


def source(name):
    """Import a model once; later placements share its mesh data."""
    if name not in SOURCES:
        objs = bk.import_file(os.path.join(cl.MODELS, name + ".glb"))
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


def glow(name, hexcol):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = bk.rgba(hexcol)
    em.inputs["Strength"].default_value = 1.0
    nt.links.new(em.outputs[0], out.inputs[0])
    return m


def cone(name, base, r, h, sides, mat):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=0.0, depth=h)
    bmesh.ops.translate(bm, vec=Vector(base) + Vector((0, 0, h / 2)), verts=bm.verts)
    ob = bk.new_object(name, bm)
    for p in ob.data.polygons:
        p.use_smooth = False
    ob.data.materials.append(mat)
    return ob


def flame(x, y):
    """Stand-in for the game's flame effect at the campfire's socket_flame (12 cm up)."""
    cone("flame_outer", (x, y, 0.12), 0.2, 0.5, 5, glow("fx_flame_gold", "#f2cf5e"))
    cone("flame_core", (x, y, 0.12), 0.09, 0.66, 4, glow("fx_flame_teal", "#7fc8b0"))
    data = bpy.data.lights.new("fire_light", "POINT")
    data.energy = 140.0
    data.color = bk.rgba("#ffd58a")[:3]
    data.shadow_soft_size = 0.15
    lamp = bpy.data.objects.new("fire_light", data)
    lamp.location = (x, y, 0.7)
    bpy.context.scene.collection.objects.link(lamp)


def player_standin(x, y):
    body = bk.cylinder("standin_body", 0.24, 0.85, base=(x, y, 0), segments=8, radius_top=0.2)
    head = bk.cylinder("standin_head", 0.2, 0.33, base=(x, y - 0.02, 0.85), segments=8, radius_top=0.14)
    for o in (body, head):
        for p in o.data.polygons:
            p.use_smooth = False
    bk.assign(body, bk.material("standin_cloth", "#2e6b6b", "flat"))
    bk.assign(head, bk.material("standin_mask", "#e6dece", "flat"))


def build_camp():
    rng = random.Random(5)
    for ix in TILES_X:
        for iy in TILES_Y:
            place("floor_2m", ix, iy, rng.choice((0, 90, 180, 270)))
    for ix in TILES_X:
        place("wall_2m", ix, WALL_Y, 0)
    place("campfire", *FIRE)
    for name, x, y, rot in STATIONS + PROPS:
        place(name, x, y, rot)
    player_standin(*PLAYER)


def main():
    fast = "--fast" in bk.args()
    bk.reset()
    build_camp()
    size = (540, 960) if fast else (1080, 1920)
    sun = look.setup(size, line_px=1.2 if fast else 2.2, quality="preview" if fast else "draft")
    flame(*FIRE)         # after look.setup, which clears the scene's lights and would remove the fire light
    cam = bk.camera(look.view_direction(0), box=(Vector(FRAME[0]), Vector(FRAME[1])), lens=40, margin=1.02)
    centre = (Vector(FRAME[0]) + Vector(FRAME[1])) / 2
    dist = (cam.location - centre).length
    height = 2 * dist * (18.0 / cam.data.lens)              # image height at the aim point (portrait: sensor fits it)
    cam.location.y -= LIFT * height / math.sin(math.radians(look.CAMERA_ELEVATION))
    out = os.path.join(cl.BUILD, "camp_scene_fast.png") if fast else os.path.join(cl.CAMP, "camp_scene.png")
    bk.render(out, label="camp, 55 deg; grey = 1.2 m player, flame = stand-in")
    print("[camp] camp scene", out, sun.name)


main()
