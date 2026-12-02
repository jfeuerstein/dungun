"""Hollowdelve model helpers shared by the Blender build scripts (run through the Blender skill's bl.sh).

The contract lives in docs/ART.md. In short: metres, Blender Z up, models face -Y, origin at the base
centre on the floor (weapons: at the grip), flat shading, one object per rigid part with its origin at
its joint, parts parented to an empty `root`, `socket_*` empties, materials named `pal_<role>`.

A build script makes each part as world-space geometry (origin at the world origin), then calls
`finish(spec, parts)`, which checks the parts against parts.json, moves every origin to its joint,
builds the hierarchy and sockets, renders the check sheet, exports the .glb and verifies the file.
"""
import colorsys
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import blkit as bk

CM = 0.01
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
MODELS = os.path.join(REPO, "assets", "models")


def V(*a):
    """Vector from centimetres: V(10, -3, 40) -> metres."""
    if len(a) == 1:
        a = a[0]
    return Vector(a) * CM


def load_spec(path):
    with open(path) as f:
        return json.load(f)


# ---------------------------------------------------------------------------------------------- palette
def hex_rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def reserved(hexstr):
    """True when the colour falls in the enemy-telegraph range: hue 0-35 degrees with saturation above
    0.5. Saturation is tested both as HSV and as HSL, so neither reading of the rule can fail it."""
    r, g, b = hex_rgb(hexstr)
    h, s_v, _ = colorsys.rgb_to_hsv(r, g, b)
    _, _, s_l = colorsys.rgb_to_hls(r, g, b)
    hue = h * 360
    return (hue <= 35.0 and max(s_v, s_l) > 0.5), round(hue, 1), round(s_v, 3), round(s_l, 3)


def check_palette(roles):
    bad = []
    for role, hx in roles.items():
        hit, hue, sv, sl = reserved(hx)
        if hit:
            bad.append("%s %s (hue %.1f, sat hsv %.2f / hsl %.2f)" % (role, hx, hue, sv, sl))
        if not role.startswith("pal_"):
            bad.append("%s: material names must be pal_<role>" % role)
    if bad:
        raise SystemExit("palette: reserved red-orange or bad role name: " + "; ".join(bad))


def materials(roles):
    """One material per palette role. pal_glow is unlit (exports as KHR_materials_unlit); the rest are
    plain matte Principled colours. Back faces are culled (every mesh is closed)."""
    check_palette(roles)
    out = {}
    for role, hx in roles.items():
        m = bpy.data.materials.get(role) or bpy.data.materials.new(role)
        nt = m.node_tree
        nt.nodes.clear()
        o = nt.nodes.new("ShaderNodeOutputMaterial")
        col = bk.rgba(hx)
        if role == "pal_glow":
            bg = nt.nodes.new("ShaderNodeBackground")
            bg.inputs["Color"].default_value = col
            em = nt.nodes.new("ShaderNodeEmission")   # used only for check renders (see glow_for_render)
            em.inputs["Color"].default_value = col
            em.inputs["Strength"].default_value = 1.0
            nt.links.new(bg.outputs[0], o.inputs["Surface"])
        else:
            p = nt.nodes.new("ShaderNodeBsdfPrincipled")
            p.inputs["Base Color"].default_value = col
            p.inputs["Roughness"].default_value = 0.9
            p.inputs["Metallic"].default_value = 0.0
            nt.links.new(p.outputs[0], o.inputs["Surface"])
        m.diffuse_color = col
        m.use_backface_culling = True
        out[role] = m
    return out


def glow_for_render(on=True):
    """Cycles has no unlit surface: link pal_glow's Emission node for renders, Background for export."""
    m = bpy.data.materials.get("pal_glow")
    if not m:
        return
    nt = m.node_tree
    o = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    src = next(n for n in nt.nodes if n.type == ("EMISSION" if on else "BACKGROUND"))
    nt.links.new(src.outputs[0], o.inputs["Surface"])


# ---------------------------------------------------------------------------------------------- geometry
def flat(obj):
    me = obj.data
    me.polygons.foreach_set("use_smooth", [False] * len(me.polygons))
    if me.has_custom_normals:
        me.normals_split_custom_set([])  # drop any custom normals
    for m in [m for m in obj.modifiers if m.type == "WEIGHTED_NORMAL"]:
        obj.modifiers.remove(m)
    me.update()
    return obj


def _obj(name, bm, mat):
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # unlike bk.new_object, never delete an existing object of the same name: temporary pieces share
    # names ("eye", "glove") and Blender suffixes them; scripts always start from bk.reset()
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mat is not None:
        ob.data.materials.append(mat)
    return flat(ob)


def mesh(name, verts, faces, mat=None):
    """Object from vertex positions (metres) and faces (index tuples)."""
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in verts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    return _obj(name, bm, mat)


def loft(name, rings, mat=None, cap0=True, cap1=True, closed=False):
    """Skin a list of rings (each a list of points in metres, same count, same winding; a one-point ring
    closes to a tip) into a closed mesh. The workhorse for domes, limbs, tails and segments.
    closed=True joins the last ring back to the first (a torus-like loop, no caps)."""
    bm = bmesh.new()
    vr = [[bm.verts.new(Vector(p)) for p in r] for r in rings]
    pairs = list(zip(vr, vr[1:])) + ([(vr[-1], vr[0])] if closed else [])
    if closed:
        cap0 = cap1 = False
    for a, b in pairs:
        if len(a) == 1 and len(b) == 1:
            continue
        if len(a) == 1:
            for j in range(len(b)):
                bm.faces.new((a[0], b[j], b[(j + 1) % len(b)]))
        elif len(b) == 1:
            for j in range(len(a)):
                bm.faces.new((a[j], a[(j + 1) % len(a)], b[0]))
        else:
            n = len(a)
            assert n == len(b), "rings must have the same point count"
            for j in range(n):
                bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    if cap0 and len(vr[0]) > 2:
        bm.faces.new(vr[0])
    if cap1 and len(vr[-1]) > 2:
        bm.faces.new(vr[-1])
    return _obj(name, bm, mat)


def ring(center, u, v, ru, rv, n, phase=0.0, shape=None):
    """n points around center in the plane of unit vectors u, v. shape(a) -> radius factor (scallops)."""
    c, u, v = Vector(center), Vector(u), Vector(v)
    pts = []
    for j in range(n):
        a = phase + 2 * math.pi * j / n
        k = shape(a) if shape else 1.0
        pts.append(c + u * (ru * k * math.cos(a)) + v * (rv * k * math.sin(a)))
    return pts


def hring(cx, cy, z, rx, ry, n, phase=0.0, shape=None, flat=False):
    """Horizontal ring (around +Z), counter-clockwise from +X seen from above. flat=True turns it so a
    flat side (not a corner) faces each axis, with those sides at rx, ry: predictable extents and a flat
    front face for the ink renderer."""
    if flat:
        k = 1 / math.cos(math.pi / n)
        return ring((cx, cy, z), (1, 0, 0), (0, 1, 0), rx * k, ry * k, n, phase + math.pi / n, shape)
    return ring((cx, cy, z), (1, 0, 0), (0, 1, 0), rx, ry, n, phase, shape)


def superring(cx, cy, z, rx, ry, n, p=2.5, phase=0.0):
    """Horizontal superellipse ring (metres): p = 2 is an ellipse, larger p is boxier."""
    pts = []
    for j in range(n):
        a = phase + 2 * math.pi * j / n
        c, s = math.cos(a), math.sin(a)
        pts.append(Vector((cx + rx * math.copysign(abs(c) ** (2 / p), c),
                           cy + ry * math.copysign(abs(s) ** (2 / p), s), z)))
    return pts


def cm_ring(cx, cy, z, rx, ry, n, flat=True, **kw):
    """hring with every number in centimetres."""
    return hring(cx * CM, cy * CM, z * CM, rx * CM, ry * CM, n, flat=flat, **kw)


def frames(pts, up=(0, 0, 1)):
    """Tangent, normal, binormal along a polyline (parallel transport, starting from `up`)."""
    P = [Vector(p) for p in pts]
    T = []
    for i in range(len(P)):
        if i == 0:
            t = P[1] - P[0]
        elif i == len(P) - 1:
            t = P[-1] - P[-2]
        else:
            t = (P[i + 1] - P[i]).normalized() + (P[i] - P[i - 1]).normalized()
        T.append(t.normalized())
    up = Vector(up)
    n = up - T[0] * up.dot(T[0])
    if n.length < 1e-6:
        n = Vector((1, 0, 0)) - T[0] * T[0].x
    N = [n.normalized()]
    for i in range(1, len(P)):
        q = T[i - 1].rotation_difference(T[i])
        N.append((q @ N[-1]).normalized())
    B = [t.cross(n) for t, n in zip(T, N)]
    return P, T, N, B


def tube(name, pts, radii, mat=None, sides=6, up=(0, 0, 1), phase=None, twist=0.0):
    """Sweep along a polyline (metres). radii: r or (r_normal, r_binormal) per point; 0 closes to a tip.
    The normal starts as `up` projected off the first tangent."""
    P, T, N, B = frames(pts, up)
    ph = math.pi / sides if phase is None else phase
    rings = []
    for i, (p, n, b) in enumerate(zip(P, N, B)):
        r = radii[i]
        ru, rv = (r, r) if isinstance(r, (int, float)) else r
        if max(ru, rv) < 1e-6:
            rings.append([p])
        else:
            rings.append(ring(p, n, b, ru, rv, sides, ph + twist * i / max(1, len(P) - 1)))
    return loft(name, rings, mat)


def dome(name, base, rx, ry, h, mat=None, seg=14, rings=4, power=1.0, z_floor=None):
    """Half-ellipsoid standing on `base` (metres): radii rx, ry at the floor, height h, closing to a tip.
    power < 1 makes it boxier (superellipse in the vertical profile)."""
    bx, by, bz = base
    rr = []
    for k in range(rings + 1):
        t = (math.pi / 2) * k / rings
        c, s = math.cos(t), math.sin(t)
        if power != 1.0:
            c, s = c ** power, s ** power
        if k == rings:
            rr.append([(bx, by, bz + h)])
        else:
            rr.append(hring(bx, by, bz + h * s, rx * c, ry * c, seg))
    return loft(name, rr, mat)


def ellipsoid(name, center, rx, ry, rz, mat=None, seg=12, rings=6, phase=0.0):
    """Closed ellipsoid around `center` (metres), poles on Z."""
    cx, cy, cz = center
    rr = [[(cx, cy, cz - rz)]]
    for k in range(1, rings):
        t = -math.pi / 2 + math.pi * k / rings
        rr.append(hring(cx, cy, cz + rz * math.sin(t), rx * math.cos(t), ry * math.cos(t), seg, phase))
    rr.append([(cx, cy, cz + rz)])
    return loft(name, rr, mat)


def lathe(name, profile, mat=None, seg=12, center=(0, 0), phase=0.0, shape=None):
    """Spin a (radius, z) profile in metres, bottom to top, about a vertical axis. A radius of 0 at an end
    closes it to a point; otherwise the ends get flat caps."""
    cx, cy = center
    rr = []
    for r, z in profile:
        rr.append([(cx, cy, z)] if r < 1e-6 else hring(cx, cy, z, r, r, seg, phase, shape))
    return loft(name, rr, mat)


def box(name, size, base=(0, 0, 0), mat=None, chamfer=0.0):
    """Box (metres) with its base centre at `base`; chamfer > 0 cuts every edge with one flat segment."""
    sx, sy, sz = size
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    bmesh.ops.translate(bm, vec=(base[0], base[1], base[2] + sz / 2), verts=bm.verts)
    ob = _obj(name, bm, mat)
    if chamfer > 0:
        bevel1(ob, chamfer)
    return ob


def bevel1(obj, width, pick=None):
    """One-segment chamfer on edges (all, or those where pick(midpoint) is true), in the mesh itself."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    edges = [e for e in bm.edges if pick is None or pick((e.verts[0].co + e.verts[1].co) / 2)]
    bmesh.ops.bevel(bm, geom=edges, offset=width, offset_type="OFFSET", segments=1, profile=0.5,
                    affect="EDGES", clamp_overlap=True)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return flat(obj)


def transform(obj, m):
    """Apply a 4x4 matrix to the mesh (world space; objects here sit at identity)."""
    obj.data.transform(m)
    if m.to_3x3().determinant() < 0:
        obj.data.flip_normals()
    obj.data.update()
    return obj


def rot(axis, deg, about=(0, 0, 0)):
    a = Vector(about)
    return Matrix.Translation(a) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-a)


def scale_about(s, about=(0, 0, 0)):
    a = Vector(about)
    sx, sy, sz = (s, s, s) if isinstance(s, (int, float)) else s
    return Matrix.Translation(a) @ Matrix.Diagonal((sx, sy, sz, 1)) @ Matrix.Translation(-a)


def place(obj, direction, at):
    """Rotate a mesh built along +Z about the world origin so +Z points along `direction`, then move it
    to `at` (metres)."""
    q = Vector((0, 0, 1)).rotation_difference(Vector(direction).normalized())
    return transform(obj, Matrix.Translation(Vector(at)) @ q.to_matrix().to_4x4())


def mirror_x(obj, name):
    """A copy mirrored across x = 0 (left/right twins)."""
    me = obj.data.copy()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    transform(ob, Matrix.Diagonal((-1, 1, 1, 1)))
    return flat(ob)


def join(objs, name):
    objs = [o for o in objs if o is not None]
    ob = bk.join(objs, name)
    ob.data.name = name
    return flat(ob)


def union(a, b):
    """Exact boolean union (b is consumed). Keeps flat shading."""
    bk.boolean(a, b, "UNION")
    return flat(a)


def paint(obj, mat, pred):
    """Give the faces whose (centre, normal) satisfy pred the material `mat` (added to the slots)."""
    me = obj.data
    if mat.name not in [m.name for m in me.materials if m]:
        me.materials.append(mat)
    idx = [m.name if m else None for m in me.materials].index(mat.name)
    mw = obj.matrix_world
    for p in me.polygons:
        if pred(mw @ p.center, (mw.to_3x3() @ p.normal).normalized()):
            p.material_index = idx
    me.update()
    return obj


def fit(obj, size_cm, pos_cm):
    """Scale and move the mesh so its bounding box is exactly size_cm with its base centre at pos_cm."""
    bpy.context.view_layer.update()
    co = np.array([v.co[:] for v in obj.data.vertices])
    lo, hi = co.min(0), co.max(0)
    cur = hi - lo
    want = np.array(size_cm) * CM
    s = np.where(cur > 1e-9, want / np.maximum(cur, 1e-9), 1.0)
    base = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    target = np.array(pos_cm) * CM
    m = Matrix.Translation(Vector(target)) @ Matrix.Diagonal((*s, 1)) @ Matrix.Translation(Vector(-base))
    return transform(obj, m)


def split_nonplanar(obj, max_deg=12.0):
    """Triangulate polygons that bend more than max_deg (a notched hem cap, a twisted quad). The exporter
    gives every triangle of a polygon the polygon's one flat normal, which on a strongly bent polygon
    shades (and inks) its triangles wrongly. Gently bent quads are kept: one calm flat facet each."""
    me = obj.data
    me.calc_loop_triangles()          # the same triangles the glTF exporter writes
    bent_idx = set()
    for t in me.loop_triangles:
        p = me.polygons[t.polygon_index]
        if p.loop_total > 3 and t.area > 1e-10 and math.degrees(t.normal.angle(p.normal, 0.0)) > max_deg:
            bent_idx.add(t.polygon_index)
    if not bent_idx:
        return 0
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.triangulate(bm, faces=[bm.faces[i] for i in sorted(bent_idx)], quad_method="BEAUTY",
                          ngon_method="BEAUTY")
    bm.to_mesh(me)
    bm.free()
    me.update()
    return len(bent_idx)


def surface(obj, origin, direction):
    """First hit of a ray on the mesh (world space, metres): (point, normal) or (None, None). Used to
    seat eyes, spots and sacs on curved bodies instead of guessing where the surface is."""
    from mathutils.bvhtree import BVHTree
    bpy.context.view_layer.update()
    mw = obj.matrix_world
    verts = [mw @ v.co for v in obj.data.vertices]
    tree = BVHTree.FromPolygons(verts, [tuple(p.vertices) for p in obj.data.polygons])
    loc, nrm, _, _ = tree.ray_cast(Vector(origin), Vector(direction).normalized())
    return loc, nrm


def set_pivot(obj, p):
    """Move the object's origin to p (metres) without moving its geometry."""
    bpy.context.view_layer.update()
    p = Vector(p)
    cur = obj.matrix_world.translation.copy()
    obj.data.transform(Matrix.Translation(cur - p))
    obj.matrix_world = Matrix.Translation(p) @ obj.matrix_world.to_3x3().to_4x4()
    obj.data.update()


def empty(name, loc=(0, 0, 0), size=0.05, kind="PLAIN_AXES"):
    bk.remove_named(name)
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = kind
    e.empty_display_size = size
    e.location = Vector(loc)
    bpy.context.scene.collection.objects.link(e)
    return e


# ---------------------------------------------------------------------------------------------- build steps
def build_dir(name):
    return os.path.join(REPO, "tools", "blender", "characters", "build", name)


def finish(spec, parts, model_dir):
    """Check, pivot, parent, socket, sheet, export, verify. parts: {name: object} in world space."""
    name = spec["name"]
    out = build_dir(name)
    os.makedirs(out, exist_ok=True)
    order = [p["name"] for p in spec["parts"]]
    missing = [n for n in order if n not in parts]
    extra = [n for n in parts if n not in order]
    if missing or extra:
        raise SystemExit("parts do not match parts.json: missing %s, extra %s" % (missing, extra))
    for n, ob in parts.items():
        if ob.name != n:
            ob.name = n
        ob.data.name = n
        split = split_nonplanar(ob)
        if split:
            print("%s: triangulated %d bent polygon(s) so each triangle keeps its own flat normal" % (n, split))
        flat(ob)
        bad = [m.name for m in ob.data.materials if not m or not m.name.startswith("pal_")]
        if bad:
            raise SystemExit("%s has non-palette materials %s" % (n, bad))

    print("=== %s: assembly check against parts.json" % name)
    res = bk.check_assembly(spec, ground=spec.get("grounded", True),
                            path=os.path.join(out, "assembly.json"))

    # joints, hierarchy, sockets
    root = empty("root", (0, 0, 0), 0.1)
    for p in spec["parts"]:
        set_pivot(parts[p["name"]], V(p["pivot_cm"]))
    bpy.context.view_layer.update()
    for p in spec["parts"]:
        par = p.get("parent", "root")
        bk.parent(parts[p["name"]], root if par == "root" else parts[par])
    for s in spec.get("sockets", []):
        e = empty(s["name"], V(s["position_cm"]), 0.04, "ARROWS")
        par = s.get("parent", "root")
        bk.parent(e, root if par == "root" else parts[par])
    bpy.context.view_layer.update()

    bk.report(path=os.path.join(out, "report.json"))
    bk.save_blend(os.path.join(out, name + ".blend"))

    glow_for_render(True)
    bk.render_views(out, label=name, size=spec.get("sheet_px", 560), lighting="neutral")
    glow_for_render(False)

    path = os.path.join(MODELS, name + ".glb")
    export(path, root)
    entry = verify(path, spec)
    entry["assembly_issues"] = res["issues"]
    with open(os.path.join(out, "manifest_entry.json"), "w") as f:
        json.dump(entry, f, indent=1)
    if res["issues"]:
        print("=== %s: %d assembly issue(s) (see above)" % (name, len(res["issues"])))
    print("=== %s: done, %d tris, size %s m" % (name, entry["tris"], entry["size"]))
    return entry


def export(path, root):
    objs = bk.with_children(root)
    bk.select(objs, root)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_animations=False, export_texcoords=False,
                              export_normals=True, export_tangents=False, export_cameras=False,
                              export_lights=False, export_extras=False, export_materials="EXPORT",
                              export_draco_mesh_compression_enable=False)
    print("exported %s (%.1f kB)" % (path, os.path.getsize(path) / 1024))


# ---------------------------------------------------------------------------------------------- verify the file
def _trs(n):
    t = Vector(n.get("translation", (0, 0, 0)))
    r = n.get("rotation", (0, 0, 0, 1))
    from mathutils import Quaternion
    q = Quaternion((r[3], r[0], r[1], r[2]))
    s = n.get("scale", (1, 1, 1))
    if "matrix" in n:
        return Matrix([n["matrix"][i::4] for i in range(4)])
    return Matrix.Translation(t) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((*s, 1))


def gltf_to_blender(v):
    return Vector((v[0], -v[2], v[1]))


def verify(path, spec):
    """Read the written .glb (no import) and check names, hierarchy, pivots, materials, palette,
    triangles and size against parts.json. Returns the manifest entry; exits on a contract failure."""
    g, _ = bk._gltf_json(path)
    nodes = g["nodes"]
    acc = g["accessors"]
    mats = g.get("materials", [])
    parent_of = {}
    for i, n in enumerate(nodes):
        for c in n.get("children", []):
            parent_of[c] = i
    world = {}

    def wm(i):
        if i not in world:
            m = _trs(nodes[i])
            world[i] = (wm(parent_of[i]) @ m) if i in parent_of else m
        return world[i]

    by_name = {n.get("name"): i for i, n in enumerate(nodes)}
    errors = []
    want_parts = [p["name"] for p in spec["parts"]]
    want_sockets = [s["name"] for s in spec.get("sockets", [])]
    want = set(want_parts) | set(want_sockets) | {"root"}
    got = set(by_name)
    if got != want:
        errors.append("node names differ: missing %s, unexpected %s" % (sorted(want - got), sorted(got - want)))
    scene_roots = [nodes[i].get("name") for i in g["scenes"][g.get("scene", 0)]["nodes"]]
    if scene_roots != ["root"]:
        errors.append("scene roots are %s, expected ['root']" % scene_roots)
    for item in spec["parts"] + spec.get("sockets", []):
        n = item["name"]
        if n not in by_name:
            continue
        i = by_name[n]
        par = nodes[parent_of[i]].get("name") if i in parent_of else None
        if par != item.get("parent", "root"):
            errors.append("%s is parented to %s, expected %s" % (n, par, item.get("parent", "root")))
        piv = gltf_to_blender(wm(i).translation) / CM
        exp = Vector(item.get("pivot_cm", item.get("position_cm")))
        if (piv - exp).length > 0.05:
            errors.append("%s pivot at %s cm, expected %s" % (n, [round(x, 2) for x in piv], list(exp)))
        if n in want_parts and "mesh" not in nodes[i]:
            errors.append("%s has no mesh" % n)
    # materials and palette
    roles = spec["roles"]
    used = set()
    tris = 0
    lo = np.full(3, np.inf)
    hi = np.full(3, -np.inf)
    for i, n in enumerate(nodes):
        if "mesh" not in n:
            continue
        for prim in g["meshes"][n["mesh"]]["primitives"]:
            cnt = acc[prim["indices"]]["count"] if "indices" in prim else acc[prim["attributes"]["POSITION"]]["count"]
            tris += cnt // 3
            if "NORMAL" not in prim["attributes"]:
                errors.append("%s has no normals" % n.get("name"))
            if any(k.startswith("TEXCOORD") for k in prim["attributes"]):
                errors.append("%s carries UVs" % n.get("name"))
            m = mats[prim["material"]] if "material" in prim else None
            if m is None:
                errors.append("%s has a primitive without a material" % n.get("name"))
                continue
            used.add(m["name"])
            pa = acc[prim["attributes"]["POSITION"]]
            for cx in (pa["min"][0], pa["max"][0]):
                for cy in (pa["min"][1], pa["max"][1]):
                    for cz in (pa["min"][2], pa["max"][2]):
                        w = wm(i) @ Vector((cx, cy, cz))
                        lo, hi = np.minimum(lo, w[:]), np.maximum(hi, w[:])
    for m in mats:
        nm = m["name"]
        if nm not in roles:
            errors.append("material %s is not a role in parts.json" % nm)
            continue
        if nm == "pal_glow":
            c = m["pbrMetallicRoughness"]["baseColorFactor"]
            if "KHR_materials_unlit" not in m.get("extensions", {}):
                errors.append("pal_glow is not unlit")
        else:
            c = m["pbrMetallicRoughness"]["baseColorFactor"]
        srgb = [(12.92 * x if x <= 0.0031308 else 1.055 * x ** (1 / 2.4) - 0.055) for x in c[:3]]
        hx = "#%02x%02x%02x" % tuple(int(round(max(0, min(1, x)) * 255)) for x in srgb)
        if reserved(hx)[0]:
            errors.append("material %s %s is in the reserved red-orange range" % (nm, hx))
        if any(abs(int(hx[k:k + 2], 16) - int(roles[nm][k:k + 2], 16)) > 2 for k in (1, 3, 5)):
            errors.append("material %s is %s in the file, %s in parts.json" % (nm, hx, roles[nm]))
        if m.get("doubleSided"):
            errors.append("material %s is double-sided" % nm)
    unused = set(roles) - used
    if unused:
        errors.append("roles never used: %s" % sorted(unused))
    if g.get("textures") or g.get("images"):
        errors.append("file carries textures")
    if g.get("cameras") or "KHR_lights_punctual" in g.get("extensionsUsed", []):
        errors.append("file carries cameras or lights")
    if "KHR_draco_mesh_compression" in g.get("extensionsUsed", []):
        errors.append("file is Draco-compressed")
    if tris > spec["max_tris"]:
        errors.append("%d triangles, budget %d" % (tris, spec["max_tris"]))
    # bounding box of geometry and origin, Blender axes (x width, y depth, z height)
    blo = gltf_to_blender(lo)
    bhi = gltf_to_blender(hi)
    bmin = Vector((min(blo.x, bhi.x, 0), min(blo.y, bhi.y, 0), min(blo.z, bhi.z, 0)))
    bmax = Vector((max(blo.x, bhi.x, 0), max(blo.y, bhi.y, 0), max(blo.z, bhi.z, 0)))
    size = [round(bmax[k] - bmin[k], 3) for k in range(3)]
    print("--- verify %s: %d nodes, %d tris (budget %d), %d materials, size %s m (spec %s), %.1f kB"
          % (os.path.basename(path), len(nodes), tris, spec["max_tris"], len(mats), size,
             [x / 100 for x in spec["overall_cm"]], os.path.getsize(path) / 1024))
    for e in errors:
        print("  ! " + e)
    if errors:
        raise SystemExit("verify failed for %s" % path)
    print("--- verify OK: names, hierarchy, pivots, materials, palette, budget")
    hier = {}
    for item in spec["parts"] + spec.get("sockets", []):
        i = by_name[item["name"]]
        hier[item["name"]] = {"parent": item.get("parent", "root"),
                              "pivot": [round(x, 4) for x in wm(i).translation]}
    return {
        "name": spec["name"],
        "file": spec["name"] + ".glb",
        "size": size,
        "tris": tris,
        "parts": want_parts,
        "sockets": want_sockets,
        "roles": roles,
        "origin": spec.get("origin", "base centre on the floor"),
        "bbox_gltf": {"min": [round(x, 3) for x in lo], "max": [round(x, 3) for x in hi]},
        "nodes": hier,
    }
