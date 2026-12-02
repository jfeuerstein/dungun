"""Shared code for the Fungal Hollows room kit: geometry builders, palette materials, export and file checks.

Every number comes from parts.json (centimetres). build_piece.py turns one entry into assets/models/<name>.glb.
Runs inside Blender through the Blender skill's bl.sh, which puts blkit on the path.

Geometry is built straight into bmesh as closed, flat-shaded solids: chamfered prisms (blocks, slabs, trims),
lathes (mushroom caps, mounds), tapered sweeps (roots, stems, logs) and convex hulls (rubble). Each output mesh
is one object with one material slot per palette role, parented to an empty called `root` at the origin.
"""
import colorsys
import json
import math
import os
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

import blkit as bk

KIT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(KIT, "..", "..", ".."))
MODELS = os.path.join(REPO, "assets", "models")
BUILD = os.path.join(KIT, "build")
CM = 0.01

with open(os.path.join(KIT, "parts.json")) as _f:
    SPEC = json.load(_f)
PALETTE = SPEC["palette"]


def cm(v):
    """cm -> m for a number or a (nested) list."""
    if isinstance(v, (list, tuple)):
        return [cm(x) for x in v]
    return v * CM


# ---------------------------------------------------------------------------------------------- palette
def srgb_to_linear(x):
    return x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4


def linear_to_srgb(x):
    x = max(0.0, min(1.0, x))
    return x * 12.92 if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055


def hex_to_rgb(h):
    h = h.lstrip("#")
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]


def is_reserved(rgb_srgb):
    """The enemy-telegraph colour: hue 0-35 degrees at saturation above 0.5 (HSV)."""
    h, s, v = colorsys.rgb_to_hsv(*rgb_srgb)
    return h * 360 <= 35 and s > 0.5


def material(role):
    """One plain material per palette role, named exactly `pal_<role>`. Base colour is the palette hex; pal_glow
    also emits its colour (strength 1) so a viewer that ignores lights still shows it."""
    if role not in PALETTE:
        raise ValueError("unknown palette role %s" % role)
    m = bpy.data.materials.get(role)
    if m is not None:
        return m
    rgb = hex_to_rgb(PALETTE[role])
    if is_reserved(rgb):
        raise ValueError("%s %s is in the reserved red-orange range" % (role, PALETTE[role]))
    m = bpy.data.materials.new(role)
    if m.node_tree is None:
        m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs[0], out.inputs[0])
    col = (*[srgb_to_linear(c) for c in rgb], 1.0)
    bsdf.inputs["Base Color"].default_value = col
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 0.0
    if role == "pal_glow":
        bsdf.inputs["Emission Color"].default_value = col
        bsdf.inputs["Emission Strength"].default_value = 1.0
    m.diffuse_color = col
    return m


# ---------------------------------------------------------------------------------------------- 2D helpers
def rect(x0, x1, y0, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


def signed_area(poly):
    n = len(poly)
    return sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n)) / 2


def inset(poly, c):
    """Offset a convex polygon inward by c (vertex i of the result belongs to vertex i of the input)."""
    n = len(poly)
    s = 1.0 if signed_area(poly) > 0 else -1.0
    lines = []
    for i in range(n):
        p, q = Vector(poly[i]), Vector(poly[(i + 1) % n])
        d = (q - p).normalized()
        lines.append((p + Vector((-d.y, d.x)) * s * c, d))
    out = []
    for i in range(n):
        (p1, d1), (p2, d2) = lines[i - 1], lines[i]
        den = d1.x * d2.y - d1.y * d2.x
        if abs(den) < 1e-9:
            out.append((p2.x, p2.y))
            continue
        t = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den
        v = p1 + d1 * t
        out.append((v.x, v.y))
    return out


def cut_corners(poly, k):
    """Replace every corner of a convex polygon by a 45-degree-ish cut k long along each edge."""
    n = len(poly)
    out = []
    for i in range(n):
        p = Vector(poly[i])
        a, b = Vector(poly[i - 1]), Vector(poly[(i + 1) % n])
        out.append(tuple(p + (a - p).normalized() * k))
        out.append(tuple(p + (b - p).normalized() * k))
    return out


FRAMES = {
    "plan": lambda u, v, w: (u, v, w),     # polygon in (x, y), extruded up z
    "front": lambda u, v, w: (u, -w, v),   # polygon in (x, z), extruded toward the room: w = -y
    "side": lambda u, v, w: (w, u, v),     # polygon in (y, z), extruded along x
}


# ---------------------------------------------------------------------------------------------- mesh builder
class Mesh:
    """Accumulates closed solids into one bmesh; one material slot per palette role, in first-use order."""

    def __init__(self, name, origin=(0, 0, 0)):
        self.name = name
        self.origin = Vector(origin)
        self.bm = bmesh.new()
        self.roles = []

    def mi(self, role):
        if role not in PALETTE:
            raise ValueError("unknown palette role %s" % role)
        if role not in self.roles:
            self.roles.append(role)
        return self.roles.index(role)

    def _face(self, verts, mi):
        f = self.bm.faces.new(verts)
        f.material_index = mi
        f.smooth = False
        return f

    def loft(self, rings, roles, cap_roles=(None, None), closed=False):
        """Skin consecutive rings (lists of Vectors, same length; a 1-point ring is an apex) with quads.
        roles: one per segment (or one string). cap_roles: role for the first / last ring's end face, None
        leaves it open (hidden ends, e.g. a stem inside its cap). closed: also join the last ring to the first."""
        nseg = len(rings) - 1 + (1 if closed else 0)
        if isinstance(roles, str):
            roles = [roles] * nseg
        vs = [[self.bm.verts.new(p) for p in r] for r in rings]
        segs = [(i, i + 1) for i in range(len(vs) - 1)] + ([(len(vs) - 1, 0)] if closed else [])
        faces = []
        for k, (i, j) in enumerate(segs):
            a, b, mi = vs[i], vs[j], self.mi(roles[k])
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1 or len(b) == 1:
                ring, apex, flip = (b, a[0], True) if len(a) == 1 else (a, b[0], False)
                n = len(ring)
                for q in range(n):
                    tri = (ring[q], ring[(q + 1) % n], apex)
                    faces.append(self._face(tri[::-1] if flip else tri, mi))
            else:
                n = len(a)
                for q in range(n):
                    faces.append(self._face((a[q], a[(q + 1) % n], b[(q + 1) % n], b[q]), mi))
        if not closed:
            for end, role in ((0, cap_roles[0]), (-1, cap_roles[1])):
                if role and len(vs[end]) > 2:
                    faces.append(self._face(vs[end][::-1] if end == 0 else vs[end], self.mi(role)))
        self.orient(faces)
        return faces

    def orient(self, faces):
        """Point a solid's faces outward: flip them all when the area-weighted normals face the centroid."""
        if not faces:
            return
        verts = {v for f in faces for v in f.verts}
        c = sum((v.co for v in verts), Vector()) / len(verts)
        s = 0.0
        for f in faces:
            f.normal_update()
            s += f.normal.dot(f.calc_center_median() - c) * f.calc_area()
        if s < 0:
            bmesh.ops.reverse_faces(self.bm, faces=faces)
            for f in faces:
                f.normal_update()

    def hull(self, pts, role):
        vs = [self.bm.verts.new(p) for p in pts]
        res = bmesh.ops.convex_hull(self.bm, input=vs, use_existing_faces=False)
        junk = [g for g in res["geom_interior"] + res["geom_unused"] if isinstance(g, bmesh.types.BMVert)]
        if junk:
            bmesh.ops.delete(self.bm, geom=junk, context="VERTS")
        keep = [v for v in vs if v.is_valid]
        edges = list({e for v in keep for e in v.link_edges})
        bmesh.ops.dissolve_limit(self.bm, angle_limit=math.radians(1.0), verts=keep, edges=edges)
        faces = list({f for v in keep if v.is_valid for f in v.link_faces})
        mi = self.mi(role)
        for f in faces:
            f.material_index = mi
            f.smooth = False
        self.orient(faces)
        return faces

    def finish(self):
        """Write the bmesh to an object whose origin is self.origin (the geometry stays where it was built)."""
        bmesh.ops.translate(self.bm, vec=-self.origin, verts=self.bm.verts)
        self.bm.normal_update()
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        for role in self.roles:
            me.materials.append(material(role))
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        ob.location = self.origin
        return ob


# ---------------------------------------------------------------------------------------------- solids
def prism(m, poly, w0, w1, role, c0=0.0, c1=0.0, frame="plan", cut=0.0):
    """Convex polygon (u, v) extruded along w from w0 to w1; c0 / c1 chamfer the rim at each end (45 degrees);
    cut chamfers the edges that run along w (the polygon's corners). All in metres."""
    f = FRAMES[frame]
    if cut > 0:
        poly = cut_corners(poly, cut)
    rings = [(inset(poly, c0), w0), (poly, w0 + c0)] if c0 > 0 else [(poly, w0)]
    for ring in ([(poly, w1 - c1), (inset(poly, c1), w1)] if c1 > 0 else [(poly, w1)]):
        if ring[0] is poly and rings[-1][0] is poly and abs(ring[1] - rings[-1][1]) < 1e-6:
            continue            # both chamfers meet (a slab as thin as its two chamfers): one ring, no zero-height band
        rings.append(ring)
    pts = [[Vector(f(u, v, w)) for u, v in p] for p, w in rings]
    return m.loft(pts, role, cap_roles=(role, role))


def ngon(n, phase=0.0):
    return [(math.cos(phase + 2 * math.pi * k / n), math.sin(phase + 2 * math.pi * k / n)) for k in range(n)]


SECTIONS = {"tri": [(-0.5, 0.0), (0.5, 0.0), (0.0, 1.0)]}


def sweep(m, path, sizes, section, roles, cap_roles=(None, None), closed=False):
    """Tapered prism along a path (Vectors, m). sizes: per point, a radius or (width, height); 0 ends in a point.
    section: 'tri' (flat base on the path, ridge on top: roots) or an int n (regular n-gon of that radius)."""
    sec = SECTIONS["tri"] if section == "tri" else ngon(int(section), math.pi / int(section))
    tri = section == "tri"
    rings = []
    n = len(path)
    for i, p in enumerate(path):
        t = (path[(i + 1) % n] - path[i - 1]) if closed else (path[min(i + 1, n - 1)] - path[max(i - 1, 0)])
        t.normalize()
        up = Vector((0, 0, 1))
        if abs(t.dot(up)) > 0.95:
            up = Vector((0, 1, 0))
        side = t.cross(up).normalized()
        nup = side.cross(t).normalized()
        s = sizes[i]
        sx, sy = (s, s) if not isinstance(s, (list, tuple)) else s
        if sx <= 1e-6 and sy <= 1e-6:
            rings.append([p.copy()])
            continue
        if not tri:
            sy = sx
        rings.append([p + side * a * sx + nup * b * sy for a, b in sec])
    return m.loft(rings, roles, cap_roles, closed)


def lathe(m, at, profile, sides, roles, rot=0.0, cap_roles=(None, None)):
    """Profile [(r, z), ...] (m, relative to `at`) turned about the vertical through `at` with `sides` facets."""
    at = Vector(at)
    ring = ngon(sides, rot)
    rings = []
    for r, z in profile:
        if r <= 1e-6:
            rings.append([at + Vector((0, 0, z))])
        else:
            rings.append([at + Vector((r * c, r * s, z)) for c, s in ring])
    return m.loft(rings, roles, cap_roles)


def mushroom(m, at, height, cap_r, stem_r, sides, stem_sides, roles, lean=(0, 0), detail="full", rot=0.0):
    """Faceted mushroom standing at `at` (m): an open tapered stem and a cap. The gills are a vertical band under
    a shallow rim lip: a vertical face is seen at cos(55) = 0.57 of its height from the game camera, where a
    sloped underside would be nearly edge-on, so the band shows as a glowing crescent under the near rim."""
    at = Vector(at)
    H, R = height, cap_r
    z_under = H - 0.92 * R
    top = at + Vector((0, 0, z_under + 0.3 * R))
    if lean and (lean[0] or lean[1]):
        mid = at + Vector((lean[0], lean[1], (z_under + 0.3 * R) / 2))
        path, sizes = [at.copy(), mid, top], [stem_r[0], (stem_r[0] + stem_r[1]) / 2, stem_r[1]]
    else:
        path, sizes = [at.copy(), top], [stem_r[0], stem_r[1]]
    faces = sweep(m, path, sizes, stem_sides, roles["stem"])
    prof = [(0, z_under), (0.95 * R, z_under), (0.95 * R, H - 0.60 * R), (1.0 * R, H - 0.52 * R)]
    if detail == "full":
        prof += [(0.82 * R, H - 0.20 * R), (0.38 * R, H - 0.02 * R), (0, H)]
    else:
        prof += [(0.62 * R, H - 0.13 * R), (0, H)]
    band_roles = [roles["gill"], roles["gill"]] + [roles["cap"]] * (len(prof) - 3)
    faces += lathe(m, at, prof, sides, band_roles, rot=rot)
    return faces


def rock(m, at, size, rot_deg, seed, role, cuts=2):
    """A chunky broken block: the eight corners of a w x d x h box, jittered, with `cuts` corners sliced off,
    turned rot_deg about z, hulled. Bottom points stay on z = at[2], so it sits flat."""
    rng = random.Random(seed)
    w, d, h = size
    corners = [(sx, sy, sz) for sz in (1, 0) for sx in (-1, 1) for sy in (-1, 1)]
    cut_ids = set(rng.sample(range(4), min(cuts, 4)))        # slice top corners only: reads as broken
    pts = []
    for i, (sx, sy, sz) in enumerate(corners):
        p = Vector((sx * w / 2 * rng.uniform(0.88, 1.0), sy * d / 2 * rng.uniform(0.88, 1.0),
                    h * rng.uniform(0.78, 1.0) if sz else 0.0))
        if i in cut_ids:
            k = rng.uniform(0.28, 0.42)
            pts += [p - Vector((sx * w * k, 0, 0)), p - Vector((0, sy * d * k, 0)), p - Vector((0, 0, p.z * k * 1.4))]
        else:
            pts.append(p)
    rz = Matrix.Rotation(math.radians(rot_deg), 3, "Z")
    pts = [Vector(at) + rz @ p for p in pts]
    return m.hull(pts, role)


# ---------------------------------------------------------------------------------------------- forms from parts.json
def _rotate(faces, rot_deg, pivot):
    if not rot_deg:
        return
    mat = Euler([math.radians(a) for a in rot_deg], "XYZ").to_matrix()
    piv = Vector(pivot)
    for v in {v for f in faces for v in f.verts}:
        v.co = piv + mat @ (v.co - piv)


def build_form(meshes, f, default_mesh):
    m = meshes[f.get("mesh", default_mesh)]
    t = f["type"]
    ch = {k: cm(v) for k, v in f.get("chamfer", {}).items()}
    role = f.get("role")
    if t == "box":
        x0, x1, y0, y1, z0, z1 = cm(f["box"])
        faces = prism(m, rect(x0, x1, y0, y1), z0, z1, role, ch.get("bottom", 0), ch.get("top", 0), "plan",
                      ch.get("vert", 0))
    elif t == "plan":
        z0, z1 = cm(f["z"])
        faces = prism(m, cm(f["poly_xy"]), z0, z1, role, ch.get("bottom", 0), ch.get("top", 0), "plan")
    elif t == "front":
        poly = cm(f["poly_xz"]) if "poly_xz" in f else rect(*cm(f["rect_xz"]))
        y_front, y_back = cm(f["y"])
        faces = prism(m, poly, -y_back, -y_front, role, ch.get("back", 0), ch.get("front", 0), "front")
    elif t == "side":
        x0, x1 = cm(f["x"])
        e = ch.get("ends", 0)
        faces = prism(m, cm(f["poly_yz"]), x0, x1, role, e, e, "side")
    elif t == "sweep":
        path = [Vector(p) for p in cm(f["path"])]
        faces = sweep(m, path, cm(f["size"]), f["section"], f.get("roles", role),
                      (role if f.get("cap_start") else None, role if f.get("cap_end") else None))
    elif t == "lathe":
        faces = lathe(m, cm(f["at"]), cm(f["profile"]), f["sides"], f.get("roles", role),
                      math.radians(f.get("rot_deg_z", 0)))
    elif t == "mushroom":
        x, y, z = cm(f["at"])
        faces = mushroom(m, (x, y, z), cm(f["height"]), cm(f["cap_r"]), cm(f["stem_r"]), f["sides"], f["stem_sides"],
                         f["roles"], cm(f.get("lean", [0, 0])), f.get("detail", "full"), math.radians(f.get("rot_deg", 0)))
    elif t == "rock":
        faces = rock(m, cm(f["at"]), cm(f["size"]), f["rot_deg"], f["seed"], role, f.get("cuts", 2))
    elif t == "rock_ring":
        rng = random.Random(f["seed"])
        faces = []
        n, r = f["count"], cm(f["radius"])
        for k in range(n):
            a = 2 * math.pi * k / n + math.radians(rng.uniform(-1, 1) * f.get("angle_jitter_deg", 0))
            j = f.get("size_jitter", 0)
            size = [s * rng.uniform(1 - j, 1 + j) for s in cm(f["size"])]
            faces += rock(m, (r * math.cos(a), r * math.sin(a), 0), size, math.degrees(a) + rng.uniform(-15, 15),
                          f["seed"] * 100 + k, role, f.get("cuts", 2))
    elif t == "log_tepee":
        faces = []
        for k in range(f["count"]):
            a = math.radians(f["start_deg"] + 360 * k / f["count"])
            d = Vector((math.cos(a), math.sin(a), 0))
            foot = d * cm(f["foot_radius"]) + Vector((0, 0, cm(f["foot_z"])))
            top = -d * cm(f["top_offset"]) + Vector((0, 0, cm(f["top_z"])))
            mid = foot.lerp(top, f["char_from"])
            r = cm(f["radius"])
            faces += sweep(m, [foot, mid, top], [r, r, r], f["sides"], f["roles"], (f["roles"][0], f["roles"][1]))
    elif t == "hull":
        faces = m.hull([Vector(p) for p in cm(f["points"])], role)
    else:
        raise ValueError("unknown form type %s" % t)
    _rotate(faces, f.get("tilt_deg"), cm(f.get("pivot", [0, 0, 0])))
    return faces


def piece_forms(name):
    spec = SPEC["pieces"][name]
    forms = []
    if "forms_from" in spec:
        forms += SPEC["pieces"][spec["forms_from"]]["forms"]
    return forms + spec["forms"]


def build(name):
    """Build a piece into the (empty) scene. Returns (root, mesh objects, socket empties)."""
    spec = SPEC["pieces"][name]
    meshes = {mn: Mesh(mn, cm(md.get("origin", [0, 0, 0]))) for mn, md in spec["meshes"].items()}
    default = next(iter(meshes))
    for f in piece_forms(name):
        build_form(meshes, f, default)
    # Irregular props (random rocks, leaning stems, a tilted token) are shifted so their bounding box is centred
    # on the origin in x and y and rests on z = 0: the contract's "base centre" holds by construction.
    shift = Vector((0, 0, 0))
    allv = [v.co for m in meshes.values() for v in m.bm.verts]
    if spec.get("recentre"):
        xs, ys = [c.x for c in allv], [c.y for c in allv]
        shift.x, shift.y = -(min(xs) + max(xs)) / 2, -(min(ys) + max(ys)) / 2
    if spec.get("ground"):
        shift.z = -min(c.z for c in allv)
    if shift.length > 0:
        for m in meshes.values():
            bmesh.ops.translate(m.bm, vec=shift, verts=m.bm.verts)
    root = bpy.data.objects.new("root", None)
    bpy.context.scene.collection.objects.link(root)
    objs = [m.finish() for m in meshes.values()]
    socks = []
    for sn, pos in spec.get("sockets", {}).items():
        e = bpy.data.objects.new(sn, None)
        e.empty_display_size = 0.1
        bpy.context.scene.collection.objects.link(e)
        e.location = Vector(cm(pos)) + shift
        socks.append(e)
    for o in objs + socks:
        o.parent = root          # root sits at the origin with no transform, so nothing moves
    bpy.context.view_layer.update()
    return root, objs, socks


# ---------------------------------------------------------------------------------------------- export and file checks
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


def read_glb(path):
    import struct
    with open(path, "rb") as f:
        magic, _, _ = struct.unpack("<4sII", f.read(12))
        assert magic == b"glTF", "not a GLB"
        n, kind = struct.unpack("<I4s", f.read(8))
        return json.loads(f.read(n))


def verify(name, path):
    """Check the written file against parts.json: names, hierarchy, materials and colours, no textures / UVs /
    cameras / lights / extensions, size and z range after a re-import, triangles within budget. Returns the
    manifest entry and a list of problems (empty when the file is good)."""
    spec = SPEC["pieces"][name]
    tol = SPEC.get("tolerance_cm", 1.0)
    budget = SPEC["budgets"][spec["kind"]]
    problems = []
    g = read_glb(path)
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
    want = list(spec["meshes"]) + list(spec.get("sockets", {}))
    if sorted(child_names) != sorted(want):
        problems.append("root children %s, expected %s" % (child_names, want))
    pivots = {}
    for c in children:
        if "rotation" in c or "scale" in c:
            problems.append("node %s is rotated or scaled" % c.get("name"))
        pivots[c.get("name")] = [round(x, 4) for x in c.get("translation", [0, 0, 0])]
    mats = g.get("materials", [])
    roles = {}
    for mt in mats:
        mn = mt.get("name")
        if mn not in PALETTE:
            problems.append("material %s is not a palette role" % mn)
            continue
        pbr = mt.get("pbrMetallicRoughness", {})
        lin = pbr.get("baseColorFactor", [1, 1, 1, 1])[:3]
        rgb = [linear_to_srgb(x) for x in lin]
        want_rgb = hex_to_rgb(PALETTE[mn])
        if max(abs(a - b) for a, b in zip(rgb, want_rgb)) > 1.5 / 255:
            problems.append("material %s colour %s differs from palette %s" % (mn, rgb, PALETTE[mn]))
        for label, col in (("base", rgb), ("emissive", [linear_to_srgb(x) for x in mt.get("emissiveFactor", [0, 0, 0])])):
            if max(col) > 0 and is_reserved(col):
                problems.append("material %s %s colour is in the reserved red-orange range" % (mn, label))
        roles[mn] = PALETTE[mn]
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
        if abs(size_cm[i] - spec["size_cm"][i]) > tol:
            problems.append("size %s %.2f cm, expected %s" % (axis, size_cm[i], spec["size_cm"][i]))
    zr = [lo.z * 100, hi.z * 100]
    for got, exp, label in ((zr[0], spec["z_cm"][0], "bottom"), (zr[1], spec["z_cm"][1], "top")):
        if abs(got - exp) > tol:
            problems.append("%s at z %.2f cm, expected %s" % (label, got, exp))
    for axis, a, b in (("x", lo.x, hi.x), ("y", lo.y, hi.y)):
        if abs(a + b) * 100 > tol:
            problems.append("not centred in %s: %.2f .. %.2f cm" % (axis, a * 100, b * 100))
    entry = {
        "name": name,
        "file": name + ".glb",
        "size": [round(s / 100, 3) for s in size_cm],
        "tris": tris,
        "parts": list(spec["meshes"]),
        "sockets": list(spec.get("sockets", {})),
        "roles": roles,
        "kind": spec["kind"],
        "collider": spec.get("collider", "box"),
        "bounds_gltf": {"min": [round(lo.x, 3), round(lo.z, 3), round(-hi.y, 3)],
                        "max": [round(hi.x, 3), round(hi.z, 3), round(-lo.y, 3)]},
        "pivots_gltf": {k: v for k, v in pivots.items()},
        "bytes": os.path.getsize(path),
    }
    if "opening_cm" in spec:
        o = spec["opening_cm"]
        entry["opening_gltf"] = {"x": [o["x"][0] / 100, o["x"][1] / 100], "y": [o["z"][0] / 100, o["z"][1] / 100]}
    return entry, problems
