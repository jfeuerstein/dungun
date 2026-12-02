"""Join the per-station entries that build_station.py wrote to build/manifest/ into assets/models/manifest.camp.json,
in parts.json order, after checking every station is present, its .glb exists, it is within its triangle budget and
no role colour is in the reserved telegraph range. Plain Python 3, no Blender needed.

Each entry has the kit manifest's fields: name, file (relative to assets/models/), size [w, d, h] m (bounding box:
x, depth, height), tris, parts (mesh nodes under `root`), sockets, roles {pal_x: "#hex"}, kind ("camp"), collider
(a hint: box), bounds_gltf {min, max} in glTF axes (+y up, the station's front toward +z), pivots_gltf (each part's
and socket's position under root) and bytes; plus joints for the moving parts: {part: {pivot_gltf, axis_gltf,
range_deg, note}}, where a positive angle about axis_gltf (right hand) is the opening direction.
"""
import colorsys
import json
import os
import sys

CAMP = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(CAMP, "..", "..", ".."))
MODELS = os.path.join(REPO, "assets", "models")
FRAGMENTS = os.path.join(CAMP, "build", "manifest")


def reserved(hexcol):
    r, g, b = (int(hexcol.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, s_v, _ = colorsys.rgb_to_hsv(r, g, b)
    _, _, s_l = colorsys.rgb_to_hls(r, g, b)
    return h * 360 <= 35 and max(s_v, s_l) > 0.5


def main():
    with open(os.path.join(CAMP, "parts.json")) as f:
        spec = json.load(f)
    entries, problems = [], []
    for name, st in spec["stations"].items():
        frag = os.path.join(FRAGMENTS, name + ".json")
        if not os.path.exists(frag):
            problems.append("%s: no build/manifest entry (build_station.py did not finish)" % name)
            continue
        with open(frag) as f:
            e = json.load(f)
        if not os.path.exists(os.path.join(MODELS, e["file"])):
            problems.append("%s: %s missing" % (name, e["file"]))
        for role, col in e["roles"].items():
            if reserved(col):
                problems.append("%s: %s %s is in the reserved red-orange range" % (name, role, col))
        if e["tris"] > st["max_tris"]:
            problems.append("%s: %d tris over the %d budget" % (name, e["tris"], st["max_tris"]))
        entries.append(e)
    if problems:
        print("\n".join("[camp] ! " + p for p in problems))
        sys.exit(1)
    out = os.path.join(MODELS, "manifest.camp.json")
    with open(out, "w") as f:
        f.write("[\n" + ",\n".join("  " + json.dumps(e, separators=(", ", ": ")) for e in entries) + "\n]\n")
    total = sum(e["tris"] for e in entries)
    print("[camp] wrote %s: %d stations, %d tris in all, %.0f kB of .glb" % (
        os.path.relpath(out, REPO), len(entries), total, sum(e["bytes"] for e in entries) / 1024))


main()
