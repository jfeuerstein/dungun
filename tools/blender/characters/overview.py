"""Overview: every character .glb side by side at a 3/4 view from about the game's 55 degree camera, with
ink lines (Freestyle) and hard sun shadows as a rough stand-in for the game's look.
Writes tools/blender/characters/overview.png. Run through the Blender skill's bl.sh."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "common"))
import bpy  # noqa: E402
import blkit as bk  # noqa: E402
import hd  # noqa: E402
from mathutils import Vector  # noqa: E402

FRONT = ["wisp", "player", "longbow", "dagger", "warhammer", "gloop", "boomtoad"]
BACK = ["shellback", "stringer", "sparkeel", "sporequeen"]
GAP = 0.45

bk.reset()
scene = bpy.context.scene


def load(name):
    objs = bk.import_file(os.path.join(hd.MODELS, name + ".glb"))
    root = next(o for o in objs if o.name.startswith("root") and o.parent is None)
    bpy.context.view_layer.update()
    lo, hi = bk.bounds([o for o in objs if o.type == "MESH"])
    return root, objs, lo, hi


LABELS = bpy.data.collections.new("labels")
scene.collection.children.link(LABELS)


def label(text, at):
    cu = bpy.data.curves.new("lbl_" + text, "FONT")
    cu.body = text
    cu.size = 0.2
    cu.align_x = "CENTER"
    ob = bpy.data.objects.new("lbl_" + text, cu)
    LABELS.objects.link(ob)
    ob.location = at
    m = bpy.data.materials.new("label")
    m.node_tree.nodes.clear()
    o = m.node_tree.nodes.new("ShaderNodeOutputMaterial")
    e = m.node_tree.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = bk.rgba("#e8e2d0")
    m.node_tree.links.new(e.outputs[0], o.inputs["Surface"])
    cu.materials.append(m)
    return ob


def row(names, y):
    loaded = [(n,) + load(n) for n in names]
    widths = [max(hi.x - lo.x, 0.6) for _, _, _, lo, hi in loaded]     # room for each label
    x = -(sum(widths) + GAP * (len(widths) - 1)) / 2
    meshes = []
    for (n, root, objs, lo, hi), w in zip(loaded, widths):
        lift = -lo.z if lo.z < -1e-4 else 0.0          # weapons have their origin at the grip: stand them up
        root.location = Vector((x + w / 2 - (lo.x + hi.x) / 2, y, lift))
        label(n, (x + w / 2, y + lo.y - 0.3, 0.005))
        meshes += [o for o in objs if o.type == "MESH"]
        x += w + GAP
    return meshes


meshes = row(FRONT, 0.0) + row(BACK, 2.7)
bpy.context.view_layer.update()

floor = hd.box("floor", (40, 40, 0.02), (0, 0, -0.02), bk.material("floor", "#3d4a4f", "flat", roughness=1.0))
bk.world("#8a93a6", 0.55)
bk.sun(strength=3.2, elevation=58, azimuth=-40, color="#fff3dc")
scene.objects["Sun"].data.angle = math.radians(2)

bk.setup_render("CYCLES", (1920, 1080), quality="preview", look="Standard")
r = scene.render
r.use_freestyle = True
r.line_thickness_mode = "ABSOLUTE"
r.line_thickness = 1.6
ls = bpy.context.view_layer.freestyle_settings.linesets[0]
ls.select_by_visibility = True
ls.select_by_collection, ls.collection, ls.collection_negation = True, LABELS, "EXCLUSIVE"   # no ink on labels
ls.select_silhouette, ls.select_border, ls.select_crease = True, True, True
ls.linestyle = ls.linestyle or bpy.data.linestyles.new("ink")
ls.linestyle.color = bk.rgba("#1d1a24")[:3]
ls.linestyle.thickness = 1.6
bpy.context.view_layer.freestyle_settings.crease_angle = math.radians(140)

el, az = math.radians(55), math.radians(15)
view = (math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))
lo, hi = bk.bounds(meshes)
bk.camera(view, box=(lo - Vector((0, 0.45, 0)), hi), ortho=True, margin=1.02)
out = os.path.join(HERE, "overview.png")
bk._set_png(r)
bk._stamp("Hollowdelve characters - orthographic, 55 deg down, 15 deg to the side - Freestyle ink as a stand-in", 1080)
r.stamp_font_size = 20
r.filepath = out
bpy.ops.render.render(write_still=True)
print("overview:", out)
