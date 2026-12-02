"""Write assets/models/manifest.characters.json from the exported .glb files and their parts.json.

Each entry is read back from the .glb itself (hd.verify), so the manifest describes what the game loads:
  name, file (relative to assets/models/), size [w, d, h] in metres (Blender axes: x width, y depth,
  z height; the box of the geometry and the origin), tris, parts, sockets, roles {pal_x: "#hex"},
  plus origin (where the origin sits), bbox_gltf (min/max in glTF / three.js axes, +Y up, front +Z) and
  nodes {name: {parent, pivot}} with each pivot in glTF axes, so stand-ins can match the joints.
Run through the Blender skill: bash $SKILL/scripts/bl.sh tools/blender/characters/manifest.py
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "common"))
import hd  # noqa: E402

ORDER = ["player", "longbow", "dagger", "warhammer", "gloop", "shellback", "wisp", "boomtoad", "stringer",
         "sparkeel", "sporequeen"]


def dump(o, ind=0):
    """JSON with short lists and small dicts kept on one line."""
    pad = "  " * ind
    flat = json.dumps(o)
    if len(flat) + len(pad) <= 110 or not isinstance(o, (dict, list)):
        return flat
    if isinstance(o, list):
        return "[\n" + ",\n".join(pad + "  " + dump(v, ind + 1) for v in o) + "\n" + pad + "]"
    return "{\n" + ",\n".join(pad + "  " + json.dumps(k) + ": " + dump(v, ind + 1) for k, v in o.items()) + "\n" + pad + "}"


entries = []
for name in ORDER:
    spec = hd.load_spec(os.path.join(HERE, name, "parts.json"))
    entries.append(hd.verify(os.path.join(hd.MODELS, name + ".glb"), spec))
out = os.path.join(hd.MODELS, "manifest.characters.json")
with open(out, "w") as f:
    f.write(dump(entries) + "\n")
print("wrote %s (%d models, %d tris in all)" % (out, len(entries), sum(e["tris"] for e in entries)))
