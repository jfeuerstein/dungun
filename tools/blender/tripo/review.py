"""Review render for a conversion: the scripted original, the Tripo input as the converter placed it, the
converted model, and the converted model coloured by part, side by side. Top row from the game's camera
(55 degrees down, looking up the room at the model's face); bottom row with every model turned 150
degrees, seen 35 degrees down, to show the backs where capes, abdomens and tails are. Ink lines (Freestyle) and a hard sun stand in for the game's look, as in
tools/blender/characters/overview.py.

    bash $SKILL/scripts/bl.sh tools/blender/tripo/review.py -- <character> [options]

Options:
  --converted PATH  default tools/blender/tripo/build/<character>/<character>.glb
  --input PATH      default <converted folder>/input_normalised.glb (skipped when missing)
  --original PATH   default assets/models/<character>.glb (skipped with --no-original)
  --out PATH        default tools/blender/tripo/review/<character>.png
  --width PX        image width (default 1800)
"""
import argparse
import colorsys
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

import blkit as bk

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "common"))
import hd  # noqa: E402
import tripolib as tl  # noqa: E402

# part colours for the review only: spread hues that skip the reserved telegraph range (hue 0-35 at
# saturation over 0.5), so nothing in the review reads as an enemy telegraph
PART_HUES = [190, 280, 60, 130, 230, 320, 95, 165, 255, 300, 45, 210]


def parse():
    ap = argparse.ArgumentParser(prog="review.py")
    ap.add_argument("character")
    ap.add_argument("--converted")
    ap.add_argument("--input")
    ap.add_argument("--original")
    ap.add_argument("--no-original", action="store_true")
    ap.add_argument("--out")
    ap.add_argument("--width", type=int, default=1800)
    return ap.parse_args(bk.args())


def part_colour(i):
    h = PART_HUES[i % len(PART_HUES)] / 360
    s, v = (0.55, 0.85) if i < len(PART_HUES) else (0.3, 0.7)
    r, g, b = colorsys.hsv_to_rgb(h, s, v)
    hx = "#%02x%02x%02x" % (int(r * 255), int(g * 255), int(b * 255))
    assert not hd.reserved(hx)[0], hx
    return hx


def load(path):
    objs = bk.import_file(path)
    bpy.context.view_layer.update()
    tops = [o for o in objs if o.parent is None]
    meshes = [o for o in objs if o.type == "MESH"]
    return tops, meshes


def place(tops, meshes, x):
    lo, hi = bk.bounds(meshes)
    for t in tops:
        t.location.x += x - (lo.x + hi.x) / 2
    bpy.context.view_layer.update()
    return hi.x - lo.x


def label(text, at, labels, size):
    cu = bpy.data.curves.new("lbl", "FONT")
    cu.body = text
    cu.size = size
    cu.align_x = "CENTER"
    ob = bpy.data.objects.new("lbl_" + text, cu)
    labels.objects.link(ob)
    ob.location = at
    m = bpy.data.materials.new("label")
    m.node_tree.nodes.clear()
    o = m.node_tree.nodes.new("ShaderNodeOutputMaterial")
    e = m.node_tree.nodes.new("ShaderNodeEmission")
    e.inputs["Color"].default_value = bk.rgba("#e8e2d0")
    m.node_tree.links.new(e.outputs[0], o.inputs["Surface"])
    cu.materials.append(m)


def flat_material(name, hx):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    o = nt.nodes.new("ShaderNodeOutputMaterial")
    p = nt.nodes.new("ShaderNodeBsdfPrincipled")
    p.inputs["Base Color"].default_value = bk.rgba(hx)
    p.inputs["Roughness"].default_value = 0.9
    nt.links.new(p.outputs[0], o.inputs["Surface"])
    return m


def ink(scene, labels, size_px):
    r = scene.render
    r.use_freestyle = True
    r.line_thickness_mode = "ABSOLUTE"
    r.line_thickness = max(1.0, size_px / 1200)
    ls = bpy.context.view_layer.freestyle_settings.linesets[0]
    ls.select_by_visibility = True
    ls.select_by_collection, ls.collection, ls.collection_negation = True, labels, "EXCLUSIVE"
    ls.select_silhouette, ls.select_border, ls.select_crease = True, True, True
    ls.linestyle = ls.linestyle or bpy.data.linestyles.new("ink")
    ls.linestyle.color = bk.rgba("#1d1a24")[:3]
    ls.linestyle.thickness = r.line_thickness
    bpy.context.view_layer.freestyle_settings.crease_angle = math.radians(140)


def view_dir(elev_deg, azim_deg):
    """Direction from the subject to the camera: azimuth 0 is in front of the model (-Y side)."""
    el, az = math.radians(elev_deg), math.radians(azim_deg)
    return (math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))


def main():
    a = parse()
    name = a.character
    pj = tl.load_json(tl.parts_json_path(name))
    conv = a.converted or os.path.join(tl.BUILD, name, name + ".glb")
    inp = a.input or os.path.join(os.path.dirname(conv), "input_normalised.glb")
    orig = None if a.no_original else (a.original or os.path.join(tl.MODELS, name + ".glb"))
    out = a.out or os.path.join(HERE, "review", name + ".png")
    panels = []
    if orig:
        panels.append(("original (scripted)", orig, None))
    if os.path.exists(inp):
        panels.append(("Tripo input, placed", inp, None))
    panels.append(("converted", conv, None))
    panels.append(("converted: parts", conv, "parts"))

    bk.reset()
    scene = bpy.context.scene
    labels = bpy.data.collections.new("labels")
    scene.collection.children.link(labels)
    size = Vector(pj["overall_cm"]) * 0.01
    reach = max(size.x, size.y)                 # a panel's room: the model may be turned for the rear row
    gap = reach * 0.25
    lsize = min(max(0.055 * max(reach, size.z), 0.05), 0.22)
    label_y = -0.55 * reach - 1.2 * lsize
    x = 0.0
    meshes_all = []
    legend = []
    turn = []          # (top-level objects, panel centre) for the rear row
    for title, path, mode in panels:
        tops, meshes = load(path)
        if mode == "parts":
            order = [p["name"] for p in pj["parts"]]
            for o in meshes:
                k = order.index(o.name.split(".")[0]) if o.name.split(".")[0] in order else len(order)
                m = flat_material("part_" + o.name, part_colour(k))
                o.data.materials.clear()
                o.data.materials.append(m)
            legend = order
        lo, hi = bk.bounds(meshes)
        w = max(hi.x - lo.x, hi.y - lo.y, reach)
        place(tops, meshes, x + w / 2)
        turn.append((tops, x + w / 2))
        label(title, (x + w / 2, label_y, 0.002), labels, lsize)
        meshes_all += meshes
        x += w + gap
    floor = hd.box("floor", (x * 3, x * 3, 0.01), (x / 2, 0, -0.011),
                   bk.material("floor", "#3d4a4f", "flat", roughness=1.0))
    floor.hide_select = True
    bk.world("#8a93a6", 0.55)
    bk.sun(strength=3.2, elevation=58, azimuth=-40, color="#fff3dc")
    scene.objects["Sun"].data.angle = math.radians(2)
    hd.glow_for_render(True)

    height = int(a.width * 0.42)
    bk.setup_render("CYCLES", (a.width, height), quality="preview", look="Standard")
    ink(scene, labels, a.width)
    shots = []
    for tag, d, note in (("game", view_dir(55, 0), "game camera: 55 deg down, from the front"),
                         ("rear", view_dir(35, 0), "turned to show the back, 35 deg down")):
        if tag == "rear":   # turn each model about its own centre (the labels stay readable)
            rz = Matrix.Rotation(math.radians(150), 4, "Z")
            for tops, cx in turn:
                for t in tops:
                    t.matrix_world = (Matrix.Translation((cx, 0, 0)) @ rz @ Matrix.Translation((-cx, 0, 0))
                                      @ t.matrix_world)
            bpy.context.view_layer.update()
        lo, hi = bk.bounds(meshes_all)
        lo.y = min(lo.y, label_y - lsize)       # keep the labels in frame
        bk.camera(d, box=(lo, hi), ortho=True, margin=1.04)
        p = os.path.join(tl.BUILD, "review_" + name + "_" + tag + ".png")
        bk._set_png(scene.render)
        bk._stamp("%s - %s - parts left to right: %s" % (name, note, ", ".join(legend)), height)
        scene.render.stamp_font_size = max(14, a.width // 110)
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        shots.append(p)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    bk.sheet(shots, out, cols=1, cell=(a.width, height), pad=4)
    print("review:", out)


main()
