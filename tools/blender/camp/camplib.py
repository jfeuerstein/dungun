"""Shared code for the camp stations: per-station palettes, the camp forms, build, export and file checks.

Every number comes from parts.json (centimetres). build_station.py turns one entry into assets/models/<name>.glb.
Runs inside Blender through the Blender skill's bl.sh, which puts blkit on the path.

The geometry is the room kit's (tools/blender/kit/kitlib.py: chamfered prisms, sweeps, lathes, hulls, rocks), so
camp and kit share one look. This module adds what the camp needs on top: one palette per station (pal_glow is
gold on the forge, teal on the codex, violet on the rift gate), forms for strokes, ellipses, ring stones and
cracks, moving parts whose origin is their joint, and a manifest entry that says how each joint turns in glTF.
"""
import colorsys
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

import blkit as bk

CAMP = os.path.dirname(os.path.abspath(__file__))
KIT = os.path.normpath(os.path.join(CAMP, "..", "kit"))
if KIT not in sys.path:
    sys.path.insert(0, KIT)
import kitlib as kl  # noqa: E402  (the kit's form library; it reads the kit's own parts.json, which is harmless)

REPO = os.path.normpath(os.path.join(CAMP, "..", "..", ".."))
MODELS = os.path.join(REPO, "assets", "models")
BUILD = os.path.join(CAMP, "build")
CM = 0.01

with open(os.path.join(CAMP, "parts.json")) as _f:
    SPEC = json.load(_f)

cm = kl.cm


def palette(name):
    """The station's roles: the shared camp palette with the station's own overrides (its pal_glow)."""
    pal = dict(SPEC["palette"])
    pal.update(SPEC["stations"][name].get("palette", {}))
    return pal


# ---------------------------------------------------------------------------------------------- palette
def reserved(rgb):
    """The enemy-telegraph colour: hue 0-35 degrees with saturation above 0.5, read as HSV or as HSL, so neither
    reading of the rule can pass a colour the other would fail (the characters' check is the same)."""
    h, s_v, _ = colorsys.rgb_to_hsv(*rgb)
    _, _, s_l = colorsys.rgb_to_hls(*rgb)
    return h * 360 <= 35 and max(s_v, s_l) > 0.5


def material(role, hexcol):
    """One plain material per role, named exactly `pal_<role>`, like the kit's: matte Principled at the palette
    colour; pal_glow also emits its colour (strength 1) so a viewer that ignores lights still shows it."""
    m = bpy.data.materials.get(role)
    if m is not None:
        return m
    rgb = kl.hex_to_rgb(hexcol)
    if reserved(rgb):
        raise ValueError("%s %s is in the reserved red-orange range" % (role, hexcol))
    if not role.startswith("pal_"):
        raise ValueError("material names must be pal_<role>: %s" % role)
    m = bpy.data.materials.new(role)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    col = (*[kl.srgb_to_linear(c) for c in rgb], 1.0)
    bsdf.inputs["Base Color"].default_value = col
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 0.0
    if role == "pal_glow":
        bsdf.inputs["Emission Color"].default_value = col
        bsdf.inputs["Emission Strength"].default_value = 1.0
    m.diffuse_color = col
    m.use_backface_culling = True       # every solid is closed: export single-sided, like the characters
    return m


class CampMesh(kl.Mesh):
    """The kit's mesh accumulator with the station's palette instead of the kit's."""

    def __init__(self, name, pal, origin=(0, 0, 0)):
        super().__init__(name, origin)
        self.palette = pal

    def mi(self, role):
        if role not in self.palette:
            raise ValueError("%s: unknown palette role %s" % (self.name, role))
        if role not in self.roles:
            self.roles.append(role)
        return self.roles.index(role)

    def finish(self):
        bmesh.ops.translate(self.bm, vec=-self.origin, verts=self.bm.verts)
        self.bm.normal_update()
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for role in self.roles:
            me.materials.append(material(role, self.palette[role]))
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = self.origin
        return ob


# ---------------------------------------------------------------------------------------------- camp forms
def bar_poly(a, b, width):
    """A stroke from a to b (x, y) `width` wide, as a convex quad."""
    a, b = Vector(a), Vector(b)
    d = (b - a).normalized()
    n = Vector((-d.y, d.x)) * (width / 2)
    return [tuple(a + n), tuple(b + n), tuple(b - n), tuple(a - n)]


def ellipse_poly(cx, cz, rx, rz, sides):
    return [(cx + rx * math.cos(2 * math.pi * k / sides), cz + rz * math.sin(2 * math.pi * k / sides))
            for k in range(sides)]


def voussoir_polys(f):
    """The ring's stones as convex x-z polygons (cm): inner chord, outer arc in `arc_steps` pieces; the first
    stone is centred at the top and, with key_peak_z, rises to a point there."""
    cx, cz = f["center_xz"]
    (rxo, rzo), (rxi, rzi) = f["outer"], f["inner"]
    n, steps = f["count"], f.get("arc_steps", 2)
    mean_r = (rxo + rzo + rxi + rzi) / 4
    gap = math.degrees(f.get("gap", 1.0) / mean_r)
    out = []
    for k in range(n):
        ac = 90.0 + 360.0 * k / n
        half = 180.0 / n - gap / 2
        a0, a1 = math.radians(ac - half), math.radians(ac + half)

        def o(a):
            return (cx + rxo * math.cos(a), cz + rzo * math.sin(a))

        def i(a):
            return (cx + rxi * math.cos(a), cz + rzi * math.sin(a))

        if k == 0 and f.get("key_peak_z"):
            poly = [i(a0), o(a0), (cx, f["key_peak_z"]), o(a1), i(a1)]
        else:
            poly = [i(a0)] + [o(a0 + (a1 - a0) * j / steps) for j in range(steps + 1)] + [i(a1)]
        out.append((k, poly))
    return out


def strip(m, path_xz, half_widths, y0, y1, role):
    """A flat jagged band along a path in x-z (m), a half width per point, extruded over y [y0, y1]; capped."""
    P = [Vector((p[0], p[1])) for p in path_xz]
    rings = []
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        n = Vector((-t.y, t.x)) * half_widths[i]
        a, b = p - n, p + n
        rings.append([Vector((a.x, y0, a.y)), Vector((b.x, y0, b.y)), Vector((b.x, y1, b.y)), Vector((a.x, y1, a.y))])
    return m.loft(rings, role, cap_roles=(role, role))


def build_form(meshes, f, default_mesh):
    """Camp forms here; everything else goes to the kit's builder unchanged."""
    m = meshes[f.get("mesh", default_mesh)]
    t = f["type"]
    ch = {k: cm(v) for k, v in f.get("chamfer", {}).items()}
    role = f.get("role")
    if t == "plan" and "inset" in f:
        g = dict(f)
        g["poly_xy"] = kl.inset(f["poly_xy"], f["inset"])
        g.pop("inset")
        return kl.build_form(meshes, g, default_mesh)
    if t == "bar":
        z0, z1 = cm(f["z"])
        faces = kl.prism(m, cm(bar_poly(f["from"], f["to"], f["width"])), z0, z1, role, 0, 0, "plan")
    elif t == "front_ellipse":
        y_front, y_back = cm(f["y"])
        poly = cm(ellipse_poly(*f["center_xz"], *f["r_xz"], f["sides"]))
        faces = kl.prism(m, poly, -y_back, -y_front, role, ch.get("back", 0), ch.get("front", 0), "front")
    elif t == "voussoir_ring":
        y_front, y_back = cm(f["y"])
        faces = []
        for k, poly in voussoir_polys(f):
            r = f.get("key_role", role) if k == 0 else role
            faces += kl.prism(m, cm(poly), -y_back, -y_front, r, ch.get("back", 0), ch.get("front", 0), "front")
    elif t == "strip":
        y0, y1 = cm(f["y"])
        faces = strip(m, cm(f["path_xz"]), cm(f["half_width"]), y0, y1, role)
    else:
        return kl.build_form(meshes, f, default_mesh)
    kl._rotate(faces, f.get("tilt_deg"), cm(f.get("pivot", [0, 0, 0])))
    return faces


def build(name):
    """Build a station into the (empty) scene. Returns (root, mesh objects, socket empties)."""
    st = SPEC["stations"][name]
    pal = palette(name)
    meshes = {mn: CampMesh(mn, pal, cm(md.get("origin", [0, 0, 0]))) for mn, md in st["meshes"].items()}
    default = next(iter(meshes))
    for f in st["forms"]:
        build_form(meshes, f, default)
    root = bpy.data.objects.new("root", None)
    bpy.context.scene.collection.objects.link(root)
    objs = [m.finish() for m in meshes.values()]
    socks = []
    for sn, pos in st.get("sockets", {}).items():
        e = bpy.data.objects.new(sn, None)
        e.empty_display_size = 0.08
        bpy.context.scene.collection.objects.link(e)
        e.location = Vector(cm(pos))
        socks.append(e)
    for o in objs + socks:
        o.parent = root          # root sits at the origin with no transform, so nothing moves
    bpy.context.view_layer.update()
    return root, objs, socks


# ---------------------------------------------------------------------------------------------- export and checks
def export(name, root):
    path = os.path.join(MODELS, name + ".glb")
    os.makedirs(MODELS, exist_ok=True)
    bk.select([root] + list(root.children))
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
        export_texcoords=False, export_normals=True, export_tangents=False, export_materials="EXPORT",
        export_vertex_color="NONE", export_attributes=False, export_cameras=False, export_lights=False,
        export_extras=False, export_animations=False, export_skins=False, export_morph=False,
        export_draco_mesh_compression_enable=False)
    return path


def to_gltf(v):
    """Blender (x, y, z) -> glTF (x, z, -y): +y up, the station's front toward +z."""
    return [v[0], v[2], -v[1]]


def joint_entry(jd, pivot_gltf):
    """How code turns a moving part, in glTF axes. The parts.json axis and open sign are Blender's; a positive
    angle about axis_gltf (right hand) is the opening direction."""
    ax = to_gltf(jd["axis"])
    s = jd.get("open_sign", 1)
    return {"pivot_gltf": pivot_gltf, "axis_gltf": [x * s + 0.0 for x in ax],
            "range_deg": jd.get("range_deg", [0, 0]), "note": jd.get("note", "")}


def verify(name, path):
    """Check the written file against parts.json: names, hierarchy (every part and socket a child of `root`, no
    rotation or scale), joints at their pivots, materials and colours, no textures / UVs / cameras / lights /
    extensions, size, z range and centring after a re-import, no zero-area triangles, triangles within budget.
    Returns the manifest entry and a list of problems (empty when the file is good)."""
    st = SPEC["stations"][name]
    pal = palette(name)
    tol = SPEC.get("tolerance_cm", 1.0)
    budget = st["max_tris"]
    problems = []
    g = kl.read_glb(path)
    for key in ("cameras", "images", "textures", "animations", "skins"):
        if g.get(key):
            problems.append("file has %s" % key)
    if g.get("extensionsUsed"):
        problems.append("file uses extensions %s" % g["extensionsUsed"])
    nodes = g["nodes"]
    scene_roots = g["scenes"][g.get("scene", 0)]["nodes"]
    if len(scene_roots) != 1 or nodes[scene_roots[0]].get("name") != "root":
        problems.append("scene root is not a single node called root")
    root = nodes[scene_roots[0]]
    if any(k in root for k in ("translation", "rotation", "scale", "matrix", "mesh")):
        problems.append("root node carries a transform or a mesh")
    children = [nodes[i] for i in root.get("children", [])]
    child_names = [c.get("name") for c in children]
    want = list(st["meshes"]) + list(st.get("sockets", {}))
    if sorted(child_names) != sorted(want):
        problems.append("root children %s, expected %s" % (child_names, want))
    pivots = {}
    for c in children:
        if "rotation" in c or "scale" in c or "matrix" in c:
            problems.append("node %s is rotated or scaled" % c.get("name"))
        if c.get("children"):
            problems.append("node %s has children" % c.get("name"))
        pivots[c.get("name")] = [round(x, 4) for x in c.get("translation", [0, 0, 0])]
    for mn, md in st["meshes"].items():
        if not any(c.get("name") == mn and "mesh" in c for c in children):
            problems.append("part %s has no mesh" % mn)
        exp = to_gltf(cm(md.get("origin", [0, 0, 0])))
        got = pivots.get(mn, [0, 0, 0])
        if max(abs(a - b) for a, b in zip(exp, got)) > 0.0005:
            problems.append("part %s origin %s, expected %s" % (mn, got, [round(x, 4) for x in exp]))
    for sn, pos in st.get("sockets", {}).items():
        exp = to_gltf(cm(pos))
        got = pivots.get(sn, [0, 0, 0])
        if max(abs(a - b) for a, b in zip(exp, got)) > 0.0005:
            problems.append("socket %s at %s, expected %s" % (sn, got, [round(x, 4) for x in exp]))
    mats = g.get("materials", [])
    roles = {}
    for mt in mats:
        mn = mt.get("name")
        if mn not in pal:
            problems.append("material %s is not a palette role" % mn)
            continue
        pbr = mt.get("pbrMetallicRoughness", {})
        rgb = [kl.linear_to_srgb(x) for x in pbr.get("baseColorFactor", [1, 1, 1, 1])[:3]]
        want_rgb = kl.hex_to_rgb(pal[mn])
        if max(abs(a - b) for a, b in zip(rgb, want_rgb)) > 1.5 / 255:
            problems.append("material %s colour %s differs from palette %s" % (mn, rgb, pal[mn]))
        for label, col in (("base", rgb), ("emissive", [kl.linear_to_srgb(x) for x in mt.get("emissiveFactor", [0, 0, 0])])):
            if max(col) > 0 and reserved(col):
                problems.append("material %s %s colour is in the reserved red-orange range" % (mn, label))
        if mt.get("doubleSided"):
            problems.append("material %s is double-sided" % mn)
        roles[mn] = pal[mn]
    tris = 0
    acc = g["accessors"]
    for mesh in g.get("meshes", []):
        for p in mesh["primitives"]:
            if "TEXCOORD_0" in p["attributes"] or "COLOR_0" in p["attributes"]:
                problems.append("mesh %s carries UVs or vertex colours" % mesh.get("name"))
            if "NORMAL" not in p["attributes"]:
                problems.append("mesh %s has no normals" % mesh.get("name"))
            tris += acc[p["indices"]]["count"] // 3 if "indices" in p else acc[p["attributes"]["POSITION"]]["count"] // 3
    if tris > budget:
        problems.append("%d triangles, budget %d" % (tris, budget))
    # re-import the file and measure what is really in it
    bk.reset()
    bk.import_file(path)
    lo, hi = bk.bounds()
    size_cm = [(hi[i] - lo[i]) * 100 for i in range(3)]
    re_tris = bk.tri_count()
    if re_tris != tris:
        problems.append("re-import has %d triangles, file header %d" % (re_tris, tris))
    degenerate = 0
    for o in bk.geometry():
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        degenerate += sum(1 for f in bm.faces if f.calc_area() < 1e-8)
        bm.free()
    if degenerate:
        problems.append("%d zero-area triangles" % degenerate)
    for i, axis in enumerate("xyz"):
        if abs(size_cm[i] - st["size_cm"][i]) > tol:
            problems.append("size %s %.2f cm, expected %s" % (axis, size_cm[i], st["size_cm"][i]))
    for got, exp, label in ((lo.z * 100, st["z_cm"][0], "bottom"), (hi.z * 100, st["z_cm"][1], "top")):
        if abs(got - exp) > tol:
            problems.append("%s at z %.2f cm, expected %s" % (label, got, exp))
    for axis, a, b in (("x", lo.x, hi.x), ("y", lo.y, hi.y)):
        if abs(a + b) * 100 > tol:
            problems.append("not centred in %s: %.2f .. %.2f cm" % (axis, a * 100, b * 100))
    joints = {pn: joint_entry(jd, pivots.get(pn, [0, 0, 0])) for pn, jd in st.get("joints", {}).items()}
    entry = {
        "name": name,
        "file": name + ".glb",
        "size": [round(s / 100, 3) for s in size_cm],
        "tris": tris,
        "parts": list(st["meshes"]),
        "sockets": list(st.get("sockets", {})),
        "roles": roles,
        "kind": "camp",
        "collider": st.get("collider", "box"),
        "bounds_gltf": {"min": [round(lo.x, 3), round(lo.z, 3), round(-hi.y, 3)],
                        "max": [round(hi.x, 3), round(hi.z, 3), round(-lo.y, 3)]},
        "pivots_gltf": pivots,
        "bytes": os.path.getsize(path),
    }
    if joints:
        entry["joints"] = joints
    return entry, problems
