"""Convert a Tripo Studio GLB into a Hollowdelve character that obeys the model contract (docs/ART.md):
flat shading, pal_<role> materials without textures, one object per rigid part with its origin at its
joint under an empty `root`, socket_* empties, facing -Y, origin at the base centre, metres, within the
triangle budget. The result is a drop-in replacement for the scripted model of the same name.

    bash $SKILL/scripts/bl.sh tools/blender/tripo/convert.py -- <input.glb> <character> [options]

Options:
  --spec PATH      spec to use (default tools/blender/tripo/specs/<character>.json)
  --out DIR        build folder (default tools/blender/tripo/build/<character>)
  --yaw DEG|auto   override the spec's facing: degrees about +Z (counter-clockwise from above) that turn
                   the input to face -Y, or `auto` to guess it from the spec's regions and roles
  --decode MODE    auto (default): import directly, and decode with glTF Transform only when Blender
                   cannot read the file's compression; always: decode meshopt / Draco / quantized files
                   first; never: import as is
  --colour-from GLB  take colours from this file wherever the input has none: the textured twin of an
                   untextured part segmentation (Tripo only segments with texture off), same model, same
                   frame; each face takes the colour of the nearest face of the twin
  --install        also copy the result to assets/models/<character>.glb and rebuild
                   assets/models/manifest.characters.json with tools/blender/characters/manifest.py

Steps (each is a function below): decode, import and join (remembering which input mesh each face came
from), weld and triangulate, subdivide coarse inputs, sample the base colour per face and map it to the
nearest palette role in CIELAB, majority filter, face -Y, scale to parts.json and stand on the floor,
assign faces to parts (input mesh names, then the spec's regions in order, then the default part), tidy
stray pieces, split into one object per part and cap the holes the cut leaves, reduce each part to its
share of the budget, carry the roles over to the reduced faces, keep each part to its allowed roles,
make sure every role appears, refit the size, and finish with hd.finish (the same checks, joints,
hierarchy, sockets, check sheet, export and file verification as every scripted model).

Outputs in the build folder: <character>.glb, sheet.png and the single views, <character>.blend,
assembly.json, report.json, manifest_entry.json (all from hd.finish), convert_report.json (what this
script decided and measured) and input_normalised.glb (the textured input as placed, for review.py).
"""
import argparse
import contextlib
import json
import math
import os
import shutil
import subprocess
import sys
import time

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

import blkit as bk

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "common"))
import hd  # noqa: E402
import tripolib as tl  # noqa: E402

CM = 0.01
BARY = np.array([[1 / 3, 1 / 3, 1 / 3], [2 / 3, 1 / 6, 1 / 6], [1 / 6, 2 / 3, 1 / 6], [1 / 6, 1 / 6, 2 / 3]])
REPORT = {"warnings": [], "timings_s": {}}
_T0 = [time.time()]


def warn(msg):
    REPORT["warnings"].append(msg)
    tl.log("WARNING: " + msg)


def lap(step):
    now = time.time()
    REPORT["timings_s"][step] = round(now - _T0[0], 2)
    _T0[0] = now


def parse():
    ap = argparse.ArgumentParser(prog="convert.py")
    ap.add_argument("input")
    ap.add_argument("character")
    ap.add_argument("--spec")
    ap.add_argument("--out")
    ap.add_argument("--yaw")
    ap.add_argument("--decode", choices=("auto", "always", "never"), default="auto")
    ap.add_argument("--colour-from")
    ap.add_argument("--fuse", choices=("auto", "always", "never"), default="auto")
    ap.add_argument("--install", action="store_true")
    return ap.parse_args(bk.args())


# ---------------------------------------------------------------------------------------------- input
def load_input(path, mode, work):
    """Import the GLB. Compressed files are decoded with glTF Transform when asked (always) or when
    Blender's importer refuses them (auto)."""
    exts = tl.compression(path)
    info = {"file": os.path.abspath(path), "extensions": exts, "decoded": None}
    src = path
    if exts and mode == "always":
        src = info["decoded"] = tl.decode(path, os.path.join(work, "decoded.glb"))
    bk.reset()
    objs, err = [], None
    try:
        objs = bk.import_file(src)
    except RuntimeError as e:  # the importer reports unsupported required extensions as an operator error
        err = e
    meshes = [o for o in objs if o.type == "MESH"]
    if not meshes and exts and mode == "auto" and src == path:
        tl.log("Blender could not read %s (%s): decoding with glTF Transform" % (", ".join(exts), err))
        src = info["decoded"] = tl.decode(path, os.path.join(work, "decoded.glb"))
        bk.reset()
        objs = bk.import_file(src)
        meshes = [o for o in objs if o.type == "MESH"]
    elif err is not None:
        raise err
    if not meshes:
        raise SystemExit("no meshes in %s" % path)
    tl.log("imported %s: %d mesh object(s)%s" % (os.path.basename(path), len(meshes),
                                                 " (decoded copy)" if info["decoded"] else ""))
    return meshes, info


def join_input(meshes):
    """One object in world space; a face attribute remembers the input mesh each face came from."""
    bpy.context.view_layer.update()
    names = []
    for i, o in enumerate(meshes):
        if o.data.users > 1:
            o.data = o.data.copy()
        names.append([o.name, o.data.name])
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
        a = o.data.attributes.new("tripo_src", "INT", "FACE")
        a.data.foreach_set("value", [i] * len(o.data.polygons))
    for o in list(bpy.data.objects):
        if o not in meshes:
            bpy.data.objects.remove(o)
    for o in meshes:
        bk.apply_transforms(o, location=True)
    ob = bk.join(meshes, "tripo_input") if len(meshes) > 1 else meshes[0]
    ob.name = "tripo_input"
    return ob, names


def clean_input(ob, merge_rel, min_tris):
    """Weld (glTF splits vertices at UV seams; welding restores the surface's connectivity while the UVs
    stay per corner), drop degenerate faces and loose vertices, triangulate, and subdivide coarse inputs so
    the colour boundaries are sampled finely enough."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    size = float(max(co.max(0) - co.min(0)))
    bm = bmesh.new()
    bm.from_mesh(me)
    d = merge_rel * size
    before = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=d)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=d)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    rounds = 0
    while len(bm.faces) < min_tris and rounds < 4:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=1, use_grid_fill=True)
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
        rounds += 1
    holes = sum(1 for e in bm.edges if e.is_boundary)
    bm.to_mesh(me)
    bm.free()
    me.update()
    info = {"welded_vertices": before - len(me.vertices), "triangles": len(me.polygons),
            "subdivided": rounds, "open_edges": holes}
    tl.log("input: %d triangles after weld/triangulate%s, %d open edge(s)"
           % (len(me.polygons), (", subdivided %dx" % rounds) if rounds else "", holes))
    return info


def needs_fuse(ob):
    """How clean the input surface is: shells, non-manifold and open edges. Smart Mesh models are built
    from many separate, overlapping, open pieces (knuckles, belt, boots), which the part split and capping
    cannot handle; separate closed shells are fine."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    nonman = sum(1 for e in bm.edges if len(e.link_faces) > 2)
    holes = sum(1 for e in bm.edges if e.is_boundary)
    bm.faces.ensure_lookup_table()
    seen = np.zeros(len(bm.faces), bool)
    shells = 0
    for f in bm.faces:
        if seen[f.index]:
            continue
        shells += 1
        stack = [f]
        seen[f.index] = True
        while stack:
            g = stack.pop()
            for e in g.edges:
                for h in e.link_faces:
                    if not seen[h.index]:
                        seen[h.index] = True
                        stack.append(h)
    edges = len(bm.edges)
    bm.free()
    return {"shells": shells, "nonmanifold_edges": nonman, "open_edges": holes, "edges": edges}


def fuse(ob, voxel_rel):
    """A copy of the input as one closed surface: a voxel remesh (voxel_rel x the model size) merges the
    overlapping shells and closes the gaps. It has no UVs; colours are read back from the original
    (colours_by_projection)."""
    fob = ob.copy()
    fob.data = ob.data.copy()
    fob.name = "tripo_fused"
    bpy.context.scene.collection.objects.link(fob)
    size = max(fob.dimensions)
    m = fob.modifiers.new("fuse", "REMESH")
    m.mode = "VOXEL"
    m.voxel_size = voxel_rel * size
    m.use_smooth_shade = False
    deps = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(fob.evaluated_get(deps), depsgraph=deps)
    fob.modifiers.clear()
    old = fob.data
    fob.data = me
    bpy.data.meshes.remove(old)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    bm.to_mesh(me)
    bm.free()
    me.update()
    return fob


def colours_by_projection(src_ob, sd, d, nsamples):
    """sRGB colour of each face of d at nsamples barycentric points, read from the original mesh at the
    nearest point on its surface: the UVs are interpolated inside the original triangle that point lies
    on, so colour borders stay where the texture draws them (no averaging across a big low-poly face)."""
    W = BARY[:1] if nsamples <= 1 else BARY
    srcs = colour_sources(src_ob)
    bvh = BVHTree.FromPolygons([Vector(v) for v in sd["co"]], sd["tri"].tolist())
    pts = np.einsum("sk,fkc->fsc", W, d["co"][d["tri"]]).reshape(-1, 3)
    hit_f = np.full(len(pts), -1, np.int64)
    hit_p = np.zeros((len(pts), 3))
    for i, p in enumerate(pts):
        loc, _, j, _ = bvh.find_nearest(Vector(p))
        if j is not None:
            hit_f[i] = j
            hit_p[i] = loc
    rgb = np.full((len(pts), 3), np.nan)
    kinds = {}
    ok = hit_f >= 0
    if sd["uv"] is not None:
        a, b, c = (sd["co"][sd["tri"][hit_f[ok], k]] for k in range(3))
        v0, v1, v2 = b - a, c - a, hit_p[ok] - a
        d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
        d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
        den = np.where(np.abs(d00 * d11 - d01 * d01) > 1e-20, d00 * d11 - d01 * d01, 1.0)
        wb = (d11 * d20 - d01 * d21) / den
        wc = (d00 * d21 - d01 * d20) / den
        bary = np.clip(np.stack([1 - wb - wc, wb, wc], 1), 0, 1)
        bary /= np.maximum(bary.sum(1, keepdims=True), 1e-12)
        uv = np.einsum("nk,nkc->nc", bary, sd["uv"][hit_f[ok]])
    idx = np.where(ok)[0]
    for k, s in enumerate(srcs):
        if s is None:
            continue
        sel = sd["mat"][hit_f[idx]] == k
        if not sel.any():
            continue
        if s[0] == "image" and sd["uv"] is not None:
            px = s[1]
            h, w = px.shape[:2]
            x = np.minimum((np.mod(uv[sel, 0], 1.0) * w).astype(np.int64), w - 1)
            y = np.minimum((np.mod(uv[sel, 1], 1.0) * h).astype(np.int64), h - 1)
            rgb[idx[sel]] = px[y, x]
            kinds["texture " + s[2] + " (projected)"] = int(sel.sum() // len(W))
        elif s[0] == "flat":
            rgb[idx[sel]] = s[1]
            kinds["flat colour " + s[2] + " (projected)"] = int(sel.sum() // len(W))
    rgb = rgb.reshape(len(d["tri"]), len(W), 3)
    left = int(np.isnan(rgb[:, 0, 0]).sum())
    if left:
        kinds["none (default role)"] = left
    return rgb, kinds


def arrays(me):
    """Vertices, triangles, per-corner UVs, material and source index per face (all faces are triangles)."""
    nv, nf = len(me.vertices), len(me.polygons)
    co = np.empty(nv * 3)
    me.vertices.foreach_get("co", co)
    tri = np.empty(nf * 3, np.int64)
    me.polygons.foreach_get("vertices", tri)
    ls = np.empty(nf, np.int64)
    me.polygons.foreach_get("loop_start", ls)
    mat = np.empty(nf, np.int64)
    me.polygons.foreach_get("material_index", mat)
    src = np.zeros(nf, np.int64)
    if "tripo_src" in me.attributes:
        me.attributes["tripo_src"].data.foreach_get("value", src)
    uv = None
    if me.uv_layers.active is not None:
        a = np.empty(len(me.loops) * 2)
        me.uv_layers.active.data.foreach_get("uv", a)
        a = a.reshape(-1, 2)
        uv = a[ls[:, None] + np.arange(3)[None, :]]
    return {"co": co.reshape(-1, 3), "tri": tri.reshape(-1, 3), "loop_start": ls, "mat": mat, "src": src,
            "uv": uv}


def tri_geometry(co, tri):
    a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
    cr = np.cross(b - a, c - a)
    area = 0.5 * np.linalg.norm(cr, axis=1)
    return (a + b + c) / 3, area


# ---------------------------------------------------------------------------------------------- colour
def upstream_image(socket):
    """The image texture feeding a shader input, through any chain of nodes (glTF factors, mix nodes)."""
    seen = set()
    stack = [lk.from_node for lk in socket.links]
    while stack:
        n = stack.pop()
        if n.name in seen:
            continue
        seen.add(n.name)
        if n.type == "TEX_IMAGE" and n.image is not None:
            return n
        stack += [lk.from_node for i in n.inputs for lk in i.links]
    return None


def colour_sources(ob):
    """Per material slot: ('image', pixels, name) for a base-colour texture, ('flat', srgb, name) for a plain
    base colour, or None."""
    out = []
    for slot in ob.material_slots:
        m = slot.material
        if m is None or m.node_tree is None:
            out.append(None)
            continue
        p = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        node = upstream_image(p.inputs["Base Color"]) if p else None
        if node is None:
            node = next((n for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and n.image is not None), None)
        if node is not None and node.image.size[0] > 0:
            img = node.image
            w, h = img.size
            px = np.empty(w * h * img.channels, np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(h, w, img.channels)[..., :3]
            if img.is_float or img.colorspace_settings.name not in ("sRGB",):
                px = tl.linear_to_srgb(px)
            out.append(("image", px, img.name))
        elif p is not None:
            out.append(("flat", tl.linear_to_srgb(np.array(p.inputs["Base Color"].default_value[:3])), m.name))
        else:
            out.append(("flat", tl.linear_to_srgb(np.array(m.diffuse_color[:3])), m.name))
    return out


def vertex_colours(me, d, W):
    ca = me.color_attributes.active_color if hasattr(me, "color_attributes") else None
    if ca is None:
        return None
    n = len(ca.data)
    a = np.empty(n * 4)
    prop = "color_srgb" if hasattr(ca.data[0], "color_srgb") else "color"
    ca.data.foreach_get(prop, a)
    a = a.reshape(-1, 4)[:, :3]
    if prop == "color":
        a = tl.linear_to_srgb(a)
    if ca.domain == "CORNER":
        corner = a[d["loop_start"][:, None] + np.arange(3)[None, :]]
    else:
        corner = a[d["tri"]]
    return np.einsum("sk,fkc->fsc", W, corner)


def sample_colours(ob, d, nsamples):
    """sRGB colour of each face at nsamples barycentric points: texture where there is one (nearest texel),
    else vertex colours, else the material's flat colour. NaN where nothing is known."""
    W = BARY[:1] if nsamples <= 1 else BARY
    F = len(d["tri"])
    rgb = np.full((F, len(W), 3), np.nan)
    kinds = {}
    srcs = colour_sources(ob)
    for k, s in enumerate(srcs):
        sel = d["mat"] == k
        if s is None or not sel.any():
            continue
        if s[0] == "image" and d["uv"] is not None:
            px = s[1]
            h, w = px.shape[:2]
            uv = np.einsum("sk,fkc->fsc", W, d["uv"][sel])
            x = np.minimum((np.mod(uv[..., 0], 1.0) * w).astype(np.int64), w - 1)
            y = np.minimum((np.mod(uv[..., 1], 1.0) * h).astype(np.int64), h - 1)
            rgb[sel] = px[y, x]
            kinds["texture " + s[2]] = int(sel.sum())
        elif s[0] == "flat":
            rgb[sel] = s[1]
            kinds["flat colour " + s[2]] = int(sel.sum())
    missing = np.isnan(rgb[:, 0, 0])
    if missing.any():
        vc = vertex_colours(ob.data, d, W)
        if vc is not None:
            rgb[missing] = vc[missing]
            kinds["vertex colours"] = int(missing.sum())
    left = int(np.isnan(rgb[:, 0, 0]).sum())
    if left:
        kinds["none (default role)"] = left
    return rgb, kinds


def colour_from(path, d, rgb, kinds, spec, nsamples):
    """Fill the faces that have no colour from a second file of the same model in the same frame (Tripo's
    part segmentation comes back untextured; its textured twin has the colours): each such face takes the
    mean colour of the twin's nearest face. Warns when the two do not line up."""
    missing = np.isnan(rgb[:, 0, 0])
    if not missing.any():
        tl.log("--colour-from: every face already has a colour; %s not used" % os.path.basename(path))
        return rgb, kinds
    objs = bk.import_file(path)
    bpy.context.view_layer.update()
    meshes = [o for o in objs if o.type == "MESH"]
    if not meshes:
        raise SystemExit("--colour-from: no meshes in %s" % path)
    for o in meshes:
        if o.data.users > 1:
            o.data = o.data.copy()
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in objs:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    for o in meshes:
        bk.apply_transforms(o, location=True)
    src = bk.join(meshes, "colour_source") if len(meshes) > 1 else meshes[0]
    clean_input(src, spec["mesh"]["merge_dist_rel"], 0)
    sd = arrays(src.data)
    srgb, _ = sample_colours(src, sd, nsamples)
    have = ~np.isnan(srgb[:, :, 0])
    if not have.any():
        raise SystemExit("--colour-from: %s has no colours either" % path)
    face_rgb = np.where(have[..., None], srgb, 0.0).sum(1) / np.maximum(have.sum(1), 1)[:, None]
    face_rgb[~have.any(1)] = np.nan
    bvh = BVHTree.FromPolygons([Vector(v) for v in sd["co"]], sd["tri"].tolist())
    W = BARY[:1] if nsamples <= 1 else BARY
    idx = np.where(missing)[0]
    pts = np.einsum("sk,fkc->fsc", W, d["co"][d["tri"][idx]])
    gaps = []
    for i, f in enumerate(idx):
        for s in range(len(W)):
            loc, _, j, dist = bvh.find_nearest(Vector(pts[i, s]))
            if j is not None:
                rgb[f, s] = face_rgb[j]
                gaps.append(dist)
    size = float(np.ptp(d["co"], axis=0).max())
    med = float(np.median(gaps)) if gaps else float("inf")
    if med > 0.01 * size:
        warn("--colour-from: %s does not line up with the input (median gap %.1f%% of the model size): "
             "is it the same model, exported the same way?" % (os.path.basename(path), 100 * med / size))
    bpy.data.objects.remove(src)
    kinds = dict(kinds)
    kinds.pop("none (default role)", None)
    kinds["colour from " + os.path.basename(path)] = int(len(idx))
    left = int(np.isnan(rgb[:, 0, 0]).sum())
    if left:
        kinds["none (default role)"] = left
    tl.log("colour from %s: %d faces, median gap %.2f mm" % (os.path.basename(path), len(idx), med * 1000))
    return rgb, kinds


def classify(rgb, pal, default_role):
    """Role per face by a vote of its samples (the centre breaks ties), and the face's mean Lab colour."""
    F, S = rgb.shape[:2]
    valid = ~np.isnan(rgb[..., 0])
    lab = np.zeros((F, S, 3))
    lab[valid] = tl.srgb_to_lab(rgb[valid])
    near = np.zeros((F, S), np.int64)
    near[valid] = pal.nearest(lab[valid])
    votes = np.zeros((F, len(pal.roles)))
    rows = np.arange(F)
    for s in range(S):
        v = valid[:, s]
        np.add.at(votes, (rows[v], near[v, s]), 1.0 + (0.01 if s == 0 else 0.0))
    role = votes.argmax(1)
    none = votes.sum(1) == 0
    role[none] = default_role
    cnt = np.maximum(valid.sum(1), 1)[:, None]
    face_lab = np.where(none[:, None], pal.role_lab[role], (lab * valid[..., None]).sum(1) / cnt)
    return role, face_lab


# ---------------------------------------------------------------------------------------------- topology
def face_pairs(tri, nv):
    """Directed pairs (a, b) of faces sharing an edge, and the number of open edges."""
    e = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    e.sort(1)
    f = np.tile(np.arange(len(tri)), 3)
    key = e[:, 0].astype(np.int64) * int(nv) + e[:, 1]
    o = np.argsort(key, kind="stable")
    k, ff = key[o], f[o]
    same = k[1:] == k[:-1]
    a, b = ff[:-1][same], ff[1:][same]
    return np.concatenate([a, b]), np.concatenate([b, a])


def majority(labels, pa, pb, n, passes, mode, protect=None):
    """mode 'majority': a face takes the label most of its neighbours share when that beats its own count;
    mode 'speckle': only faces that no neighbour agrees with change (keeps thin features such as eye slits).
    protect[label] = True leaves faces of that label alone."""
    F = len(labels)
    rows = np.arange(F)
    for _ in range(passes):
        cnt = np.zeros((F, n), np.int32)
        np.add.at(cnt, (pa, labels[pb]), 1)
        own = cnt[rows, labels]
        best = cnt.argmax(1)
        bn = cnt[rows, best]
        ch = ((bn > own) if mode == "majority" else (own == 0)) & (bn >= 2) & (best != labels)
        if protect is not None:
            ch &= ~protect[labels]
        if not ch.any():
            break
        labels = np.where(ch, best, labels)
    return labels


def components(F, pa, pb, mask):
    """Connected components of the faces in mask (edge-adjacent): an id per face (its root face)."""
    parent = np.arange(F)
    sel = mask[pa] & mask[pb]
    a, b = pa[sel], pb[sel]
    while True:
        ra, rb = parent[a], parent[b]
        diff = ra != rb
        if not diff.any():
            return parent
        np.minimum.at(parent, np.maximum(ra[diff], rb[diff]), np.minimum(ra[diff], rb[diff]))
        while True:
            nxt = parent[parent]
            if np.array_equal(nxt, parent):
                break
            parent = nxt


# ---------------------------------------------------------------------------------------------- placement
def placement(co, yaw_deg, spec):
    """Turn by yaw about +Z, scale to the reference box (fit the height, or every axis in 'box' mode) and
    put the bounding box where the scripted model's is: centred like it in x and y, on its floor in z."""
    t = math.radians(yaw_deg)
    c, s = math.cos(t), math.sin(t)
    r = co @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])
    lo, hi = r.min(0), r.max(0)
    ext = np.maximum(hi - lo, 1e-9)
    rlo = np.array(spec["ref_box_cm"]["lo"]) * CM
    rhi = np.array(spec["ref_box_cm"]["hi"]) * CM
    rext = rhi - rlo
    k = rext / ext if spec["scale"]["mode"] == "box" else np.full(3, rext[2] / ext[2])
    src = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
    dst = np.array([(rlo[0] + rhi[0]) / 2, (rlo[1] + rhi[1]) / 2, rlo[2]])
    out = (r - src) * k + dst
    return out, {"scale": [round(float(x), 5) for x in k], "size_cm": [round(float(x) * 100, 1) for x in ext * k],
                 "ref_cm": [round(float(x) * 100, 1) for x in rext], "frame": (dst, ext * k)}


def normalized(p, frame):
    origin, ext = frame
    return (p - origin) / ext


class Region:
    def __init__(self, r, spec, parts, roles):
        self.part = parts.index(r["part"])
        pj_part = spec["_parts"]["parts"][self.part]
        self.name = r["part"]
        self.match = r.get("match", "box")
        self.shape = r.get("shape", "box")
        self.boxes = tl.region_boxes(r, spec["ref_box_cm"])
        self.roles = None if r.get("roles") is None else np.array([roles.index(x) for x in r["roles"]])
        self.min_overlap = float(r.get("min_overlap", 0.3))
        self.split_overlap = float(r.get("split_overlap", 0.2))
        # the limb's axis in normalized coordinates: from its joint to the corner of its (first) box
        # farthest from the joint, used to split merged limbs
        rb = spec["ref_box_cm"]
        lo, hi = np.array(rb["lo"], float), np.array(rb["hi"], float)
        piv = (np.array(pj_part["pivot_cm"], float) - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]) / (hi - lo)
        blo, bhi = self.boxes[0]
        corners = np.array([[x, y, z] for x in (blo[0], bhi[0]) for y in (blo[1], bhi[1]) for z in (blo[2], bhi[2])])
        self.axis = (piv, corners[np.linalg.norm((corners - piv) * (hi - lo), axis=1).argmax()])

    def inside(self, n):
        m = np.zeros(len(n), bool)
        for lo, hi in self.boxes:
            if self.shape == "ellipsoid":
                c, rad = (lo + hi) / 2, np.maximum((hi - lo) / 2, 1e-9)
                m |= (((n - c) / rad) ** 2).sum(1) <= 1.0
            else:
                m |= np.all((n >= lo) & (n <= hi), axis=1)
        return m

    def dist(self, n):
        d = np.full(len(n), np.inf)
        for lo, hi in self.boxes:
            if self.shape == "ellipsoid":
                c, rad = (lo + hi) / 2, np.maximum((hi - lo) / 2, 1e-9)
                q = np.linalg.norm((n - c) / rad, axis=1)
                dd = np.linalg.norm(n - c, axis=1) * np.maximum(0.0, 1.0 - 1.0 / np.maximum(q, 1e-9))
            else:
                dd = np.linalg.norm(np.maximum(np.maximum(lo - n, n - hi), 0.0), axis=1)
            d = np.minimum(d, dd)
        return d

    def role_ok(self, role):
        return np.ones(len(role), bool) if self.roles is None else np.isin(role, self.roles)


def make_regions(spec, parts, roles):
    return [Region(r, spec, parts, roles) for r in spec["parts"]["regions"]]


def yaw_score(co, yaw, spec, regions, role, area, allowed, default):
    """How well the input fits the spec when turned by yaw: the share of surface (by area) that lands in a
    region whose part may carry the face's role, with faces given to parts by plain first-match over the
    regions (no role filters, so a misplaced eye or cape shows up as a disallowed role, and a body turned
    sideways leaves faces outside every region)."""
    p, info = placement(co, yaw, spec)
    cen, _ = tri_geometry(p, spec["_tri"])
    n = normalized(cen, info["frame"])
    part = np.full(len(n), -1)
    for r in regions:
        m = (part < 0) & r.inside(n)
        part[m] = r.part
    if default is not None and not any(r.part == default for r in regions):
        part[part < 0] = default        # the default part is "everything else"; with a region of its own,
    ok = part >= 0                      # a face outside every region is a miss (the shape does not fit)
    ok[ok] = allowed[part[ok], role[ok]]
    return float((area * ok).sum() / area.sum())


# ---------------------------------------------------------------------------------------------- parts
def assign_parts(d, n, ext, role, area, pa, pb, src_names, spec, parts, regions, allowed, max_tris):
    F = len(n)
    P = len(parts)
    ps = spec["parts"]
    part = np.full(F, -1)
    for i, (oname, mname) in enumerate(src_names):
        tgt = tl.mesh_part(oname, ps["mesh_names"]) or tl.mesh_part(mname, ps["mesh_names"])
        if tgt:
            part[d["src"] == i] = parts.index(tgt)
    by_names = int((part >= 0).sum())
    stats = {"by_mesh_name": by_names, "by_region": 0, "by_reach": 0, "by_default": 0, "merged_islands": []}
    i = 0
    while i < len(regions):
        if regions[i].match == "island":
            j = i
            while j < len(regions) and regions[j].match == "island":
                j += 1
            stats["merged_islands"] += islands(regions[i:j], part, n, role, area, pa, pb, ext)
            i = j
        else:
            r = regions[i]
            part[(part < 0) & r.inside(n) & r.role_ok(role)] = r.part
            i += 1
    stats["by_region"] = int((part >= 0).sum()) - by_names
    free = np.where(part < 0)[0]
    if len(free) and regions:
        D = np.stack([np.where(r.role_ok(role[free]), r.dist(n[free]), np.inf) for r in regions], 1)
        best = D.argmin(1)
        bd = D[np.arange(len(free)), best]
        take = np.isfinite(bd) if ps["default"] == "nearest" else bd <= ps["reach"]
        part[free[take]] = np.array([regions[b].part for b in best[take]], np.int64)
        stats["by_reach"] = int(take.sum()) if ps["default"] != "nearest" else 0
    free = part < 0
    if free.any():
        if ps["default"] == "nearest":
            D = np.stack([r.dist(n[free]) for r in regions], 1)
            part[free] = np.array([regions[b].part for b in D.argmin(1)], np.int64)
        else:
            part[free] = parts.index(ps["default"])
        stats["by_default"] = int(free.sum())
    # A piece under a few output triangles would vanish in the reduction anyway: colour does not protect it.
    tiny = 4.0 * float(area.sum()) / max_tris
    part, moved = tidy(part, pa, pb, area, ps["island_keep"], P, role, allowed, tiny)
    stats["tidied_faces"] = moved
    for k in range(P):
        if (part == k).any():
            continue
        steal = np.zeros(F, bool)
        for r in regions:
            if r.part == k:
                steal |= r.inside(n)
        if not steal.any():
            raise SystemExit("part %s got no faces and has no region to take them from: add a region for it"
                             % parts[k])
        part[steal] = k
        warn("part %s got no faces from the rules; took the %d faces inside its region(s) regardless of roles "
             "and earlier claims: check the spec" % (parts[k], int(steal.sum())))
    counts = np.bincount(part, minlength=P)
    stats["faces_per_part"] = {parts[k]: int(counts[k]) for k in range(P)}
    return part, stats


def islands(group, part, n, role, area, pa, pb, ext):
    """Island matching for limbs: the faces still unclaimed (with a role some rule of the group accepts)
    fall apart into connected pieces once the core parts are claimed; each piece goes whole to the part
    whose box holds most of it. A piece that fills two boxes (merged limbs) is split by split_piece."""
    F = len(part)
    accept = np.zeros(F, bool)
    for r in group:
        accept |= r.role_ok(role)
    cand = (part < 0) & accept
    if not cand.any():
        return []
    comp = components(F, pa, pb, cand)
    idx = np.where(cand)[0]
    uniq, inv = np.unique(comp[idx], return_inverse=True)
    carea = np.bincount(inv, weights=area[idx])
    masks = [r.inside(n[idx]) & r.role_ok(role[idx]) for r in group]
    ov = np.stack([np.bincount(inv, weights=area[idx] * m, minlength=len(uniq)) for m in masks], 1)
    merged = []
    for c in range(len(uniq)):
        best = int(ov[c].argmax())
        if ov[c, best] < group[best].min_overlap * carea[c]:
            continue
        faces = idx[inv == c]
        strong = [g for g in range(len(group)) if ov[c, g] >= group[g].split_overlap * carea[c]]
        if len(strong) < 2:
            part[faces] = group[best].part
            continue
        part[faces] = split_piece(faces, [group[g] for g in strong], n, ext)
        names = [group[g].name for g in strong]
        if names not in merged:
            merged.append(names)
            warn("one connected piece covers %s (merged limbs?): split it where the limbs meet" % ", ".join(names))
    return merged


def split_piece(faces, members, n, ext):
    """Split one connected piece among several limbs (two legs that touch near the hip): each face joins
    the limb whose axis, from its joint (pivot_cm) to the far end of its box, passes closest. A mostly
    horizontal limb (a spider's leg) is measured in the top view, where its arch disappears; a hanging one
    (an arm) in 3D. Distances are in metres, so the model's proportions do not bend them."""
    p = n[faces] * ext
    D = []
    for m in members:
        a, b = m.axis[0] * ext, m.axis[1] * ext
        d = b - a
        flat_ = np.hypot(d[0], d[1]) > abs(d[2])
        keep = [0, 1] if flat_ else [0, 1, 2]
        pa_, da = p[:, keep] - a[keep], d[keep]
        t = np.clip(pa_ @ da / max(float(da @ da), 1e-12), 0.0, 1.0)
        D.append(np.linalg.norm(pa_ - t[:, None] * da[None, :], axis=1))
    return np.array([members[k].part for k in np.stack(D, 1).argmin(1)], np.int64)


def tidy(part, pa, pb, area, keep, P, role, allowed, tiny, rounds=3):
    """A part's stray pieces (smaller than keep x its main piece) join the neighbouring part they share
    most edges with, preferring the parts allowed the piece's main role (by area). A piece no neighbour
    may carry the colour of stays where it is unless it is smaller than `tiny` (texture speckle): the cap
    seen through the middle of a crown is surrounded by the crown but must not turn into crown. Pieces
    with no neighbour (separate shells) stay."""
    F = len(part)
    moved = 0
    for _ in range(rounds):
        same = part[pa] == part[pb]
        comp = components(F, pa[same], pb[same], np.ones(F, bool))
        uniq, inv = np.unique(comp, return_inverse=True)
        carea = np.bincount(inv, weights=area)
        cpart = part[uniq]
        R = allowed.shape[1]
        rarea = np.zeros((len(uniq), R))
        np.add.at(rarea, (inv, role), area)
        crole = rarea.argmax(1)
        main = np.zeros(P)
        np.maximum.at(main, cpart, carea)
        small = (carea < keep * main[cpart]) & (carea < main[cpart])
        if not small.any():
            break
        bp, bq = pa[~same], pb[~same]
        nb = np.zeros((len(uniq), P))
        np.add.at(nb, (inv[bp], part[bq]), 1)
        ok = nb * allowed[:, crole].T
        has_ok = ok.sum(1) > 0
        target = np.where(has_ok, ok.argmax(1), nb.argmax(1))
        go = small & (has_ok | ((nb.sum(1) > 0) & (carea < tiny)))
        if not go.any():
            break
        face_go = go[inv]
        part = np.where(face_go, target[inv], part)
        moved += int(face_go.sum())
    return part, moved


# ---------------------------------------------------------------------------------------------- split and reduce
def mesh_from_arrays(name, co, tri):
    """A mesh straight from vertex and triangle arrays (no validation pass: it may drop or reorder faces,
    and face order carries the roles; callers pass clean triangles)."""
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(co))
    me.vertices.foreach_set("co", np.ascontiguousarray(co, np.float32).ravel())
    me.loops.add(len(tri) * 3)
    me.loops.foreach_set("vertex_index", np.ascontiguousarray(tri, np.int32).ravel())
    me.polygons.add(len(tri))
    me.polygons.foreach_set("loop_start", np.arange(0, 3 * len(tri), 3, dtype=np.int32))
    me.update(calc_edges=True)
    return me


def straighten(co, ring, iters=4):
    """A cut follows the dense mesh's edges, so its rim zig-zags, and a decimator spends triangles keeping
    a zig-zag. When the rim is nearly flat (a cut along a region box), move its vertices onto their best
    plane and relax them along the ring: the rim becomes the clean section through the surface (moving
    vertices by less than a dense triangle) and reduces to a few long edges. Curved rims are left alone."""
    if len(ring) < 6:
        return
    p = co[ring]
    c = p.mean(0)
    _, sv, vt = np.linalg.svd(p - c, full_matrices=False)
    nrm = vt[2]
    size = float(np.ptp(p, axis=0).max())
    if size <= 0 or np.sqrt(np.mean(((p - c) @ nrm) ** 2)) > 0.08 * size:
        return
    for _ in range(iters):
        p = p - np.outer((p - c) @ nrm, nrm)
        p = 0.5 * p + 0.25 * (np.roll(p, 1, 0) + np.roll(p, -1, 0))
    co[ring] = p - np.outer((p - c) @ nrm, nrm)


def edge_keys(a, b, n):
    """One integer per undirected edge (a, b) of a mesh with n vertices."""
    lo, hi = np.minimum(a, b).astype(np.int64), np.maximum(a, b).astype(np.int64)
    return lo * n + hi


def open_edge_keys(tri, n):
    """Keys (edge_keys) of the edges only one face uses: the holes a mesh already has."""
    he = np.stack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]], 1).reshape(-1, 2)
    k, cnt = np.unique(edge_keys(he[:, 0], he[:, 1], n), return_counts=True)
    return k[cnt == 1]


def loop_frame(p):
    """Centroid, unit normal and size of a ring of points (its best plane)."""
    c = p.mean(0)
    _, _, vt = np.linalg.svd(p - c, full_matrices=False)
    return c, vt[2], float(np.ptp(p, axis=0).max())


def inside_polygon(pts, poly):
    """Which 2D points lie inside the 2D polygon (even-odd rule)."""
    x, y = pts[:, 0:1], pts[:, 1:2]
    x0, y0 = poly[:, 0], poly[:, 1]
    x1, y1 = np.roll(x0, -1), np.roll(y0, -1)
    cross = (y0 > y) != (y1 > y)
    with np.errstate(divide="ignore", invalid="ignore"):
        xi = x0 + (y - y0) * (x1 - x0) / (y1 - y0)
    return ((cross & (x < xi)).sum(1) % 2) == 1


def rms_off(p, c, n):
    """How far a ring of points strays from the plane through c with normal n (root mean square)."""
    return float(np.sqrt(np.mean(((p - c) @ n) ** 2)))


def nested_pairs(co, rings):
    """Pairs (outer, inner) of cut loops that bound one ring-shaped hole: nearly coplanar, the inner one
    inside the outer one and winding the other way round (a ring-shaped piece, such as a crown or a collar,
    cut off a surface leaves one). Only clean loops pair: flat, each vertex visited once, sharing no vertex
    with the other (a bridge between tangled loops gives Blender's decimator faces it never finishes
    collapsing). Each loop is in at most one pair."""
    frames = [loop_frame(co[r]) for r in rings]
    order = sorted(range(len(rings)), key=lambda i: -frames[i][2])
    taken, pairs = set(), []
    for i in order:
        if i in taken or len(rings[i]) < 3:
            continue
        c, n, size = frames[i]
        u = np.cross(n, [1.0, 0, 0] if abs(n[0]) < 0.9 else [0, 1.0, 0])
        u /= np.linalg.norm(u)
        v = np.cross(n, u)
        flat = lambda q: np.stack([(q - c) @ u, (q - c) @ v], 1)
        outer = flat(co[rings[i]])
        area = lambda q: 0.5 * float(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]))
        if len(set(rings[i].tolist())) < len(rings[i]) or rms_off(co[rings[i]], c, n) > 0.08 * size:
            continue
        for j in order:
            if j == i or j in taken or len(rings[j]) < 3 or frames[j][2] >= size:
                continue
            if len(set(rings[j].tolist())) < len(rings[j]) or set(rings[i].tolist()) & set(rings[j].tolist()):
                continue
            if rms_off(co[rings[j]], frames[j][0], frames[j][1]) > 0.08 * frames[j][2]:
                continue
            cj, nj, _ = frames[j]
            if abs(float(n @ nj)) < 0.8 or abs(float((cj - c) @ n)) > 0.1 * size:
                continue
            inner = flat(co[rings[j]])
            if not inside_polygon(inner, outer).all() or area(inner) * area(outer) >= 0:
                continue
            pairs.append((i, j))
            taken.update((i, j))
            break
    return pairs


def bridge(co, a, b):
    """Triangles joining loop a to loop b, which bound one ring-shaped hole and wind opposite ways. Each
    triangle uses one loop edge in the loop's own direction (as a fan does, so the strip winds like its
    neighbours); the strip advances along whichever loop gives the shorter diagonal."""
    b = b[::-1]
    j0 = int(np.argmin(np.linalg.norm(co[b] - co[a[0]], axis=1)))
    b = np.roll(b, -j0)
    n, m = len(a), len(b)
    out, i, j = [], 0, 0
    while i < n or j < m:
        ai, an = a[i % n], a[(i + 1) % n]
        bj, bn = b[j % m], b[(j + 1) % m]
        step_a = j >= m or (i < n and np.linalg.norm(co[an] - co[bj]) <= np.linalg.norm(co[ai] - co[bn]))
        if step_a:
            out.append([int(ai), int(an), int(bj)])
            i += 1
        else:
            out.append([int(bn), int(bj), int(ai)])
            j += 1
    return out


def cap_holes(co, tri, role, keep_open=None):
    """Close the holes the cut made. `keep_open(a, b)` marks open half-edges that were already open in the
    input (an open ring, a cape's hem); a loop made only of those is left open. Loops are traced along the
    open half-edges (each runs against its face's winding, so the caps wind like their neighbours and the
    part stays consistently oriented). Two loops that bound one ring-shaped hole are bridged with a strip;
    any other loop gets a fan of triangles to its centroid (a vertex where two loops touch is simply
    visited twice, which a fan handles and an n-gon fill would not). Each cap takes the most common role
    around its loop(s)."""
    F = len(tri)
    he = np.stack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]], 1).reshape(-1, 2)
    owner = np.repeat(np.arange(F), 3)
    und = np.sort(he, 1)
    key = und[:, 0].astype(np.int64) * (int(tri.max()) + 1) + und[:, 1]
    _, inv, cnt = np.unique(key, return_inverse=True, return_counts=True)
    open_ = cnt[inv] == 1
    starts, ends, own = he[open_, 1], he[open_, 0], owner[open_]
    was_open = keep_open(starts, ends) if keep_open is not None else np.zeros(len(starts), bool)
    out = {}
    for i, u in enumerate(starts.tolist()):
        out.setdefault(u, []).append(i)
    used = np.zeros(len(starts), bool)
    loops, unclosed = [], 0
    for i in range(len(starts)):
        if used[i]:
            continue
        loop, j = [], i
        while not used[j]:
            used[j] = True
            loop.append(j)
            nxt = [k for k in out.get(int(ends[j]), []) if not used[k]]
            if not nxt:
                break
            j = nxt[0]
        if int(ends[loop[-1]]) != int(starts[loop[0]]):
            unclosed += len(loop)
            continue
        if was_open[loop].all():
            continue
        straighten(co, starts[loop])
        loops.append(np.array(loop))
    rings = [starts[lp] for lp in loops]
    pairs = nested_pairs(co, rings)
    paired = {k for pr in pairs for k in pr}
    new_co, new_tri, new_role = [], [], []
    nv = len(co)
    for oi, ii in pairs:
        strip = bridge(co, rings[oi], rings[ii])
        new_tri += strip
        new_role += [np.bincount(role[own[np.concatenate([loops[oi], loops[ii]])]]).argmax()] * len(strip)
    for k, loop in enumerate(loops):
        if k in paired:
            continue
        c = nv + len(new_co)
        new_co.append(co[starts[loop]].mean(0))
        new_tri += [[int(starts[q]), int(ends[q]), c] for q in loop]
        new_role += [np.bincount(role[own[loop]]).argmax()] * len(loop)
    if not new_tri:
        return co, tri, role, 0, unclosed
    if new_co:
        co = np.vstack([co, np.array(new_co)])
    return (co, np.vstack([tri, np.array(new_tri, np.int64)]),
            np.concatenate([role, np.array(new_role, np.int64)]), len(loops) - len(pairs), unclosed)


def dense_part(name, co, tri, role, lab, pal, input_open):
    """The part's faces as a closed mesh (the holes the cut left are capped; holes the input already had,
    `input_open` from open_edge_keys over the whole mesh, stay open). Returns vertices, triangles, role and
    Lab per face (caps: their role's colour), the number of caps and of edges left open."""
    keep = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 2] != tri[:, 0])
    tri, role, lab = tri[keep], role[keep], lab[keep]
    used, inv = np.unique(tri, return_inverse=True)
    v, t = co[used].copy(), inv.reshape(-1, 3)
    n0 = len(t)
    n = len(co)
    v, t, r, caps, left = cap_holes(v, t, role, lambda a, b: np.isin(edge_keys(used[a], used[b], n), input_open))
    lb = np.concatenate([lab, pal.role_lab[r[n0:]]]) if len(r) > n0 else lab
    return {"co": v, "tri": t, "role": r, "lab": lb, "caps": caps, "open_edges": left, "n_surface": n0}


def reduce_part(name, dp, target, boundary_weight, rim_weight):
    """Collapse-decimate the closed part to at most `target` triangles (retrying with a smaller ratio until
    it fits), then weld and drop slivers. Vertices where two roles meet, and the rim where the part was cut
    from its neighbour, get a low decimation weight (weight 0 never collapses, 1 collapses freely), so
    small colour features (knees, eye slits) and the joints between parts survive the reduction."""
    me0 = mesh_from_arrays("low_" + name, dp["co"], dp["tri"])
    ob = bpy.data.objects.new("low_" + name, me0)
    bpy.context.scene.collection.objects.link(ob)
    n0 = len(dp["tri"])
    nv = len(dp["co"])
    rmin = np.full(nv, 1 << 30)
    rmax = np.full(nv, -1)
    for k in range(3):
        np.minimum.at(rmin, dp["tri"][:, k], dp["role"])
        np.maximum.at(rmax, dp["tri"][:, k], dp["role"])
    w = np.ones(nv)
    if dp["n_surface"] < len(dp["tri"]):
        cap = np.zeros(nv, bool)
        cap[dp["tri"][dp["n_surface"]:].ravel()] = True
        surf = np.zeros(nv, bool)
        surf[dp["tri"][:dp["n_surface"]].ravel()] = True
        w[cap & surf] = rim_weight
    w[rmin != rmax] = np.minimum(w[rmin != rmax], boundary_weight)
    vg = ob.vertex_groups.new(name="keep")
    for val in np.unique(w):
        vg.add(np.where(w == val)[0].tolist(), float(val), "REPLACE")
    ratio = min(1.0, target / max(n0, 1))
    deps = bpy.context.evaluated_depsgraph_get()
    best = None
    for _ in range(8):
        if ratio >= 1.0:
            break
        m = ob.modifiers.new("decimate", "DECIMATE")
        m.ratio = ratio
        m.use_collapse_triangulate = True
        m.vertex_group = "keep"
        deps.update()
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(deps), depsgraph=deps)
        ob.modifiers.clear()
        if best is None or len(me.polygons) < len(best.polygons):
            if best is not None:
                bpy.data.meshes.remove(best)
            best = me
        else:
            bpy.data.meshes.remove(me)
        if len(best.polygons) <= target:
            break
        ratio *= 0.97 * target / len(best.polygons)
    if best is not None:
        old = ob.data
        ob.data = best
        bpy.data.meshes.remove(old)
        if len(best.polygons) > target:
            warn("%s: the decimator stopped at %d triangles (target %d)" % (name, len(best.polygons), target))
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    size = max(ob.dimensions) if max(ob.dimensions) > 0 else 1.0
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-4 * size)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    ob.data.update()
    return ob


def budget(dense_parts, parts, spec, max_tris):
    """Triangles per part: a share of tri_target x max_tris growing with the part's area ** area_exponent
    (so small parts keep enough to read), times any part_tri_weights, at least min_part_tris."""
    ms = spec["mesh"]
    total = int(max_tris * ms["tri_target"])
    w = np.array([dp["area"] ** ms["area_exponent"] * float(ms["part_tri_weights"].get(p, 1.0))
                  for p, dp in zip(parts, dense_parts)])
    floor = ms["min_part_tris"]
    alloc = np.maximum(floor, total * w / w.sum())
    for _ in range(20):
        over = alloc.sum() - total
        if over <= 0.5:
            break
        free = alloc > floor
        alloc[free] = np.maximum(floor, alloc[free] - over * alloc[free] / alloc[free].sum())
    cap = np.array([len(dp["tri"]) for dp in dense_parts])
    return np.minimum(np.floor(alloc), cap).astype(int)


def transfer_roles(ob, dp, R):
    """Role and Lab colour of each reduced face from the dense part: the nearest dense face at the face's
    centre and three inner points vote (centre breaks ties). Faces on a cap (inside the model, seen only
    when a joint opens) carry the role of the faces around the cut, and are counted for the report."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    tri = np.empty(len(me.polygons) * 3, np.int64)
    me.polygons.foreach_get("vertices", tri)
    tri = tri.reshape(-1, 3)
    bvh = BVHTree.FromPolygons([Vector(v) for v in dp["co"]], dp["tri"].tolist())
    pts = np.einsum("sk,fkc->fsc", BARY, co[tri])
    F = len(tri)
    votes = np.zeros((F, R))
    labsum = np.zeros((F, 3))
    cap = np.zeros(F, bool)
    for f in range(F):
        for s in range(len(BARY)):
            hit = bvh.find_nearest(Vector(pts[f, s]))
            if hit[2] is None:
                continue
            votes[f, dp["role"][hit[2]]] += 1.0 + (0.01 if s == 0 else 0.0)
            labsum[f] += dp["lab"][hit[2]]
            if s == 0:
                cap[f] = hit[2] >= dp["n_surface"]
    n = np.maximum(votes.round().sum(1), 1)[:, None]
    return co, tri, votes.argmax(1), labsum / n, cap


def set_materials(ob, role, roles, mats):
    me = ob.data
    me.materials.clear()
    present = sorted(set(role.tolist()))
    for r in present:
        me.materials.append(mats[roles[r]])
    slot = {r: i for i, r in enumerate(present)}
    me.polygons.foreach_set("material_index", np.array([slot[r] for r in role], np.int32))
    me.update()


def ensure_roles(low, roles, pal, allowed, min_faces):
    """Every role in parts.json must appear (hd.verify fails otherwise). A role the texture never showed is
    put on the faces closest to its colour, in parts that may carry it, without emptying another role."""
    R = len(roles)
    counts = np.zeros(R, int)
    for item in low:
        counts += np.bincount(item["role"], minlength=R)
    for r in np.where(counts == 0)[0]:
        cands = []
        for pi, item in enumerate(low):
            if not allowed[item["part"], r]:
                continue
            d = pal.distances(item["lab"])
            gain = d[:, r] - d[np.arange(len(item["role"])), item["role"]]
            for f in np.argsort(gain)[:4 * min_faces]:
                cands.append((gain[f], pi, int(f)))
        cands.sort()
        picked = 0
        for _, pi, f in cands:
            cur = low[pi]["role"][f]
            if counts[cur] <= min_faces:
                continue
            low[pi]["role"][f] = r
            counts[cur] -= 1
            counts[r] += 1
            picked += 1
            if picked >= min_faces:
                break
        if picked:
            warn("role %s was not found in the texture: put on %d face(s) nearest its colour" % (roles[r], picked))
        else:
            raise SystemExit("role %s could not be placed: no part that allows it has faces to spare" % roles[r])


def refit(objs, spec):
    """After reduction the silhouette shrinks a little: scale and move the parts together so the model
    fills the reference height (or box) again and stands where the scripted one does."""
    co = np.concatenate([np.array([v.co[:] for v in o.data.vertices]) for o in objs])
    lo, hi = co.min(0), co.max(0)
    ext = np.maximum(hi - lo, 1e-9)
    rlo = np.array(spec["ref_box_cm"]["lo"]) * CM
    rhi = np.array(spec["ref_box_cm"]["hi"]) * CM
    rext = rhi - rlo
    k = rext / ext if spec["scale"]["mode"] == "box" else np.full(3, rext[2] / ext[2])
    src = Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]))
    dst = Vector(((rlo[0] + rhi[0]) / 2, (rlo[1] + rhi[1]) / 2, rlo[2]))
    m = Matrix.Translation(dst) @ Matrix.Diagonal((*k, 1.0)) @ Matrix.Translation(-src)
    for o in objs:
        o.data.transform(m)
        o.data.update()
    return [round(float(x), 4) for x in k]


@contextlib.contextmanager
def hd_output(out_dir):
    """hd.finish writes the .glb to hd.MODELS and its check files to hd.build_dir(name); point both at the
    build folder so the converted model gets exactly the scripted models' finish without touching
    assets/models (that is what --install is for)."""
    old = hd.MODELS, hd.build_dir
    hd.MODELS = out_dir
    hd.build_dir = lambda name: out_dir
    try:
        yield
    finally:
        hd.MODELS, hd.build_dir = old


def export_normalised(ob, path):
    bk.select([ob], ob)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_texcoords=True, export_normals=True,
                              export_materials="EXPORT", export_image_format="JPEG", export_animations=False,
                              export_cameras=False, export_lights=False, export_extras=False,
                              export_draco_mesh_compression_enable=False)


# ---------------------------------------------------------------------------------------------- main
def main():
    a = parse()
    name = a.character
    spec = tl.load_spec(name, a.spec)
    pj = spec["_parts"]
    parts = [p["name"] for p in pj["parts"]]
    roles = list(pj["roles"])
    R, P = len(roles), len(parts)
    allowed = np.zeros((P, R), bool)
    for k, p in enumerate(pj["parts"]):
        for r in p["roles"]:
            allowed[k, roles.index(r)] = True
    out = os.path.abspath(a.out or os.path.join(tl.BUILD, name))
    os.makedirs(out, exist_ok=True)
    REPORT.update(character=name, spec=os.path.relpath(spec["_path"], tl.REPO), out=out)

    meshes, REPORT["input"] = load_input(a.input, a.decode, out)
    ob, src_names = join_input(meshes)
    REPORT["input"]["meshes"] = [n[0] for n in src_names]
    REPORT["input"].update(clean_input(ob, spec["mesh"]["merge_dist_rel"], spec["mesh"]["min_dense_tris"]))
    lap("import")

    d = arrays(ob.data)
    pal = tl.Palette(pj["roles"], spec["colour"])
    default_role = roles.index(spec["colour"]["default_role"] or roles[0])
    topo = needs_fuse(ob)
    by_names = bool(spec["parts"]["mesh_names"]) and len(src_names) > 1
    do_fuse = a.fuse == "always" or (a.fuse == "auto" and not by_names and not a.colour_from
                                     and (topo["nonmanifold_edges"] > 0
                                          or topo["open_edges"] > spec["mesh"]["fuse_open_rel"] * topo["edges"]))
    REPORT["input"]["topology"] = dict(topo, fused=do_fuse)
    if do_fuse:
        fob = fuse(ob, spec["mesh"]["fuse_voxel_rel"])
        fd = arrays(fob.data)
        rgb, kinds = colours_by_projection(ob, d, fd, spec["colour"]["samples_per_face"])
        tl.log("fused %d shell(s), %d non-manifold and %d open edge(s) into one surface: %d triangles"
               % (topo["shells"], topo["nonmanifold_edges"], topo["open_edges"], len(fd["tri"])))
        bpy.data.objects.remove(ob)
        ob, d = fob, fd
        ob.name = "tripo_input"
    else:
        rgb, kinds = sample_colours(ob, d, spec["colour"]["samples_per_face"])
    if a.colour_from:
        rgb, kinds = colour_from(a.colour_from, d, rgb, kinds, spec, spec["colour"]["samples_per_face"])
    role, lab = classify(rgb, pal, default_role)
    pa, pb = face_pairs(d["tri"], len(d["co"]))
    role = majority(role, pa, pb, R, spec["colour"]["dense_majority_passes"], "majority")
    _, area = tri_geometry(d["co"], d["tri"])
    REPORT["colour"] = {"sources": kinds, "dense_roles": {roles[k]: round(float(area[role == k].sum() / area.sum()), 4)
                                                          for k in range(R)}}
    tl.log("colour: %s" % ", ".join("%s %.1f%%" % (k, v * 100) for k, v in REPORT["colour"]["dense_roles"].items()))
    lap("colour")

    # facing
    regions = make_regions(spec, parts, roles)
    default_part = parts.index(spec["parts"]["default"]) if spec["parts"]["default"] in parts else None
    yaw_arg = a.yaw if a.yaw is not None else ("auto" if spec["orient"]["auto_yaw"] else None)
    yaw = float(spec["orient"]["yaw_deg"])
    if yaw_arg is not None and yaw_arg != "auto":
        yaw = float(yaw_arg)
    orient = {"yaw_deg": yaw, "how": "spec" if yaw_arg is None else "command line"}
    if yaw_arg == "auto":
        if not regions:
            raise SystemExit("--yaw auto needs regions in the spec to compare against")
        spec["_tri"] = d["tri"]
        cands = sorted({0.0, 90.0, 180.0, 270.0, yaw % 360})
        scores = {c: yaw_score(d["co"], c, spec, regions, role, area, allowed, default_part) for c in cands}
        ranked = sorted(scores, key=lambda c: -scores[c])
        yaw = ranked[0]
        orient = {"yaw_deg": yaw, "how": "auto", "scores": {str(int(c)): round(s, 4) for c, s in scores.items()}}
        tl.log("auto yaw: %s -> %d" % (", ".join("%d: %.3f" % (c, scores[c]) for c in cands), yaw))
        if scores[ranked[0]] - scores[ranked[1]] < spec["orient"]["auto_yaw_margin"]:
            warn("auto yaw is a close call (%d scores %.3f, %d scores %.3f): set orient.yaw_deg in the spec and "
                 "check the sheet" % (ranked[0], scores[ranked[0]], ranked[1], scores[ranked[1]]))
    co, pinfo = placement(d["co"], yaw, spec)
    REPORT["orient"] = orient
    REPORT["scale"] = {k: v for k, v in pinfo.items() if k != "frame"}
    rel = [abs(s - r) / r for s, r in zip(pinfo["size_cm"][:2], pinfo["ref_cm"][:2])]
    if max(rel) > spec["scale"]["size_tol"]:
        warn("after fitting the height, width x depth is %.1f x %.1f cm against %.1f x %.1f in parts.json "
             "(more than %d%% off): the Tripo model's proportions differ; scale.mode 'box' would force them"
             % (pinfo["size_cm"][0], pinfo["size_cm"][1], pinfo["ref_cm"][0], pinfo["ref_cm"][1],
                spec["scale"]["size_tol"] * 100))
    tl.log("placed: yaw %d, scale %s, size %s cm (parts.json %s)" % (yaw, pinfo["scale"], pinfo["size_cm"],
                                                                    pinfo["ref_cm"]))
    ob.data.vertices.foreach_set("co", co.ravel())
    ob.data.update()
    export_normalised(ob, os.path.join(out, "input_normalised.glb"))
    lap("place")

    # parts
    cen, area = tri_geometry(co, d["tri"])
    n = normalized(cen, pinfo["frame"])
    part, pstats = assign_parts(d, n, pinfo["frame"][1], role, area, pa, pb, src_names, spec, parts, regions, allowed,
                                pj["max_tris"])
    REPORT["parts"] = pstats
    tl.log("parts: %s" % ", ".join("%s %d" % kv for kv in pstats["faces_per_part"].items()))
    lap("parts")

    dense = []
    input_open = open_edge_keys(d["tri"], len(co))
    for k, pname in enumerate(parts):
        sel = part == k
        dp = dense_part(pname, co, d["tri"][sel], role[sel], lab[sel], pal, input_open)
        dp["area"] = float(area[sel].sum())
        dense.append(dp)
        if dp["open_edges"]:
            warn("%s: %d edge(s) left open after capping (a cut loop the filler could not close)"
                 % (pname, dp["open_edges"]))
    lap("split")

    targets = budget(dense, parts, spec, pj["max_tris"])
    mats = hd.materials(pj["roles"])
    low = []
    for k, pname in enumerate(parts):
        lob = reduce_part(pname, dense[k], int(targets[k]), spec["mesh"]["boundary_weight"], spec["mesh"]["rim_weight"])
        lco, ltri, lrole, llab, lcap = transfer_roles(lob, dense[k], R)
        if spec["colour"]["enforce_part_roles"]:
            bad = ~allowed[k, lrole]
            if bad.any():
                lrole[bad] = pal.nearest(llab[bad], np.where(allowed[k])[0])
        lpa, lpb = face_pairs(ltri, len(lco))
        rare = np.bincount(lrole, minlength=R) < 4
        lrole = majority(lrole, lpa, lpb, R, spec["colour"]["majority_passes"], "speckle", protect=rare)
        low.append({"part": k, "ob": lob, "role": lrole, "lab": llab, "cap_tris": int(lcap.sum())})
    ensure_roles(low, roles, pal, allowed, spec["colour"]["min_role_faces"])
    for item in low:
        set_materials(item["ob"], item["role"], roles, mats)
        item["ob"].data.validate()   # a collapsed sliver can leave two faces on the same three vertices
    lap("reduce")

    keep = {item["ob"].name for item in low}
    for o in [o for o in bpy.data.objects if o.name not in keep]:
        bpy.data.objects.remove(o)
    objs = {}
    for item in low:
        o = item["ob"]
        o.name = parts[item["part"]]
        objs[o.name] = o
    REPORT["refit_scale"] = refit(list(objs.values()), spec)
    tris = {p: len(objs[p].data.polygons) for p in parts}
    REPORT["tris"] = {"total": sum(tris.values()), "max": pj["max_tris"], "per_part": tris,
                      "targets": {p: int(t) for p, t in zip(parts, targets)},
                      "caps": {p: dp["caps"] for p, dp in zip(parts, dense)},
                      "cap_tris": {parts[item["part"]]: item["cap_tris"] for item in low}}
    R_all = np.zeros(R)
    for item in low:
        R_all += np.bincount(item["role"], minlength=R)
    REPORT["roles"] = {roles[k]: int(R_all[k]) for k in range(R)}

    with hd_output(out):
        entry = hd.finish(pj, objs, None)
    REPORT["result"] = {"glb": os.path.join(out, name + ".glb"), "size_m": entry["size"], "tris": entry["tris"],
                        "assembly_issues": entry["assembly_issues"]}
    lap("finish")

    if a.install:
        dst = os.path.join(tl.MODELS, name + ".glb")
        shutil.copyfile(os.path.join(out, name + ".glb"), dst)
        hd.verify(dst, pj)
        subprocess.run(["bash", tl.find_bl_sh(), os.path.join(tl.CHARACTERS, "manifest.py")], check=True)
        REPORT["installed"] = os.path.relpath(dst, tl.REPO)
        tl.log("installed %s and rebuilt the manifest" % dst)
    with open(os.path.join(out, "convert_report.json"), "w") as f:
        json.dump(REPORT, f, indent=1)
    tl.log("done: %s, %d tris (budget %d), size %s m, %d warning(s); report %s"
           % (REPORT["result"]["glb"], entry["tris"], pj["max_tris"], entry["size"], len(REPORT["warnings"]),
              os.path.join(out, "convert_report.json")))


if __name__ == "__main__":
    main()
