"""Join the per-piece entries that build_piece.py wrote to build/manifest/ into assets/models/manifest.kit.json,
in parts.json order, after checking every piece is present, its .glb exists and no role colour is in the reserved
telegraph range. Plain Python 3, no Blender needed.

Each entry: name, file (relative to assets/models/), size [w, d, h] m (bounding box: x, depth, height), tris,
parts (mesh nodes under `root`), sockets, roles {pal_x: "#hex"}, plus kind (kit | prop), collider (a hint:
none | box | circle | door), bounds_gltf {min, max} in glTF axes (+y up, the piece's front toward +z),
pivots_gltf (each part's origin; the chest lid's is its hinge), opening_gltf for door_2m, and bytes.
"""
import colorsys
import json
import os
import sys

KIT = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(KIT, "..", "..", ".."))
MODELS = os.path.join(REPO, "assets", "models")
FRAGMENTS = os.path.join(KIT, "build", "manifest")


def reserved(hexcol):
    r, g, b = (int(hexcol.lstrip("#")[i:i + 2], 16) / 255 for i in (0, 2, 4))
    h, s, _ = colorsys.rgb_to_hsv(r, g, b)
    return h * 360 <= 35 and s > 0.5


def main():
    with open(os.path.join(KIT, "parts.json")) as f:
        spec = json.load(f)
    entries, problems = [], []
    for name in spec["pieces"]:
        frag = os.path.join(FRAGMENTS, name + ".json")
        if not os.path.exists(frag):
            problems.append("%s: no build/manifest entry (build_piece.py did not finish)" % name)
            continue
        with open(frag) as f:
            e = json.load(f)
        if not os.path.exists(os.path.join(MODELS, e["file"])):
            problems.append("%s: %s missing" % (name, e["file"]))
        for role, col in e["roles"].items():
            if reserved(col):
                problems.append("%s: %s %s is in the reserved red-orange range" % (name, role, col))
        budget = spec["budgets"][e["kind"]]
        if e["tris"] > budget:
            problems.append("%s: %d tris over the %d budget" % (name, e["tris"], budget))
        entries.append(e)
    if problems:
        print("\n".join("[kit] ! " + p for p in problems))
        sys.exit(1)
    out = os.path.join(MODELS, "manifest.kit.json")
    with open(out, "w") as f:
        f.write("[\n" + ",\n".join("  " + json.dumps(e, separators=(", ", ": ")) for e in entries) + "\n]\n")
    total = sum(e["tris"] for e in entries)
    print("[kit] wrote %s: %d pieces, %d tris in all, %.0f kB of .glb" % (
        os.path.relpath(out, REPO), len(entries), total, sum(e["bytes"] for e in entries) / 1024))


main()
