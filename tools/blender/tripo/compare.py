"""Score a converted model against the scripted original it stands in for.

    bash $SKILL/scripts/bl.sh tools/blender/tripo/compare.py -- <character> <converted.glb> [options]

Checks, in this order, exiting 1 on the first failure:
  1. the converted file passes hd.verify against parts.json: the verification every scripted model gets
     (part and socket names, hierarchy, pivots, pal_ materials with the parts.json colours, every role
     used, no textures or UVs, flat normals present, triangle budget, no reserved red-orange material);
  2. hd.check_palette on the roles (the reserved telegraph colour, docs/ART.md "Reserved colour");
  3. its size matches the original's within --size-tol (relative, at least 1 cm) on every axis;
  4. role agreement: for each converted triangle, the original's nearest face (from the triangle's
     centre) has the same role in at least --min-role of the triangles.
Part agreement (same part as the nearest original face) is measured and reported, not asserted: a Tripo
model is a different sculpt, so its cut lines need not match the scripted model's.

Options: --original PATH (default assets/models/<character>.glb), --json PATH (write the scores),
--min-role 0.9, --size-tol 0.04.
"""
import argparse
import json
import os
import re
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import blkit as bk

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "..", "common"))
import hd  # noqa: E402
import tripolib as tl  # noqa: E402


def parse():
    ap = argparse.ArgumentParser(prog="compare.py")
    ap.add_argument("character")
    ap.add_argument("converted")
    ap.add_argument("--original")
    ap.add_argument("--json")
    ap.add_argument("--min-role", type=float, default=0.9)
    ap.add_argument("--size-tol", type=float, default=0.04)
    return ap.parse_args(bk.args())


def base(name):
    return re.sub(r"\.\d{3}$", "", name)


def triangles(objs):
    """World-space triangles of the imported meshes, with each one's role (material) and part (object)."""
    pts, roles, parts = [], [], []
    for o in objs:
        if o.type != "MESH":
            continue
        me = o.data
        me.calc_loop_triangles()
        mw = o.matrix_world
        co = [mw @ v.co for v in me.vertices]
        for lt in me.loop_triangles:
            pts.append([co[i] for i in lt.vertices])
            m = o.material_slots[lt.material_index].material if o.material_slots else None
            roles.append(base(m.name) if m else "")
            parts.append(base(o.name))
    return pts, np.array(roles), np.array(parts)


def main():
    a = parse()
    name = a.character
    pj = tl.load_json(tl.parts_json_path(name))
    original = a.original or os.path.join(tl.MODELS, name + ".glb")
    res = {"character": name, "converted": os.path.abspath(a.converted), "original": os.path.abspath(original)}

    entry = hd.verify(a.converted, pj)                 # 1: exits on any contract failure
    hd.check_palette(pj["roles"])                      # 2
    ref = hd.verify(original, pj)
    res.update(tris=entry["tris"], max_tris=pj["max_tris"], size=entry["size"], original_size=ref["size"])
    size_ok = all(abs(c - o) <= max(a.size_tol * o, 0.01) for c, o in zip(entry["size"], ref["size"]))
    res["size_ok"] = size_ok

    bk.reset()
    orig = bk.import_file(original)
    conv = bk.import_file(a.converted)
    bpy.context.view_layer.update()
    op, orole, opart = triangles(orig)
    cp, crole, cpart = triangles(conv)
    bvh = BVHTree.FromPolygons([v for t in op for v in t], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(op))])
    near = np.empty(len(cp), np.int64)
    area = np.empty(len(cp))
    for i, t in enumerate(cp):
        c = (t[0] + t[1] + t[2]) / 3
        near[i] = bvh.find_nearest(c)[2]
        area[i] = (t[1] - t[0]).cross(t[2] - t[0]).length / 2
    same_role = crole == orole[near]
    same_part = cpart == opart[near]
    res["role_match"] = round(float(same_role.mean()), 4)
    res["role_match_by_area"] = round(float((area * same_role).sum() / area.sum()), 4)
    res["part_match"] = round(float(same_part.mean()), 4)
    res["part_match_by_area"] = round(float((area * same_part).sum() / area.sum()), 4)
    res["per_role"] = {r: {"faces": int((crole == r).sum()), "match": round(float(same_role[crole == r].mean()), 3)}
                       for r in pj["roles"] if (crole == r).any()}
    res["per_part"] = {p["name"]: {"faces": int((cpart == p["name"]).sum()),
                                   "match": round(float(same_part[cpart == p["name"]].mean()), 3)}
                       for p in pj["parts"] if (cpart == p["name"]).any()}
    res["min_role"] = a.min_role
    res["ok"] = bool(size_ok and res["role_match"] >= a.min_role)
    if a.json:
        os.makedirs(os.path.dirname(os.path.abspath(a.json)), exist_ok=True)
        with open(a.json, "w") as f:
            json.dump(res, f, indent=1)
    print("[compare] %s: verify OK, %d tris (budget %d), size %s m (original %s, %s), role match %.1f%% "
          "(%.1f%% by area), part match %.1f%% (%.1f%% by area)"
          % (name, entry["tris"], pj["max_tris"], entry["size"], ref["size"], "ok" if size_ok else "OFF",
             100 * res["role_match"], 100 * res["role_match_by_area"], 100 * res["part_match"],
             100 * res["part_match_by_area"]))
    if not size_ok:
        raise SystemExit("[compare] %s: size %s m differs from the original's %s by more than %d%%"
                         % (name, entry["size"], ref["size"], a.size_tol * 100))
    if res["role_match"] < a.min_role:
        raise SystemExit("[compare] %s: role match %.1f%% is under %.0f%%" % (name, 100 * res["role_match"],
                                                                          100 * a.min_role))


main()
