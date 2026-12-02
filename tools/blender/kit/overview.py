"""Kit overview sheet: every piece as exported (its .glb read back, not the build scene), seen from the game's
55-degree camera swung 25 degrees to the right, each cell framed on its piece and labelled with name, size
and triangles. Saves tools/blender/kit/overview.png.

    bash "$BL" tools/blender/kit/overview.py [-- piece ...]
"""
import json
import os

import blkit as bk
import kitlib as kl
import look

CELL = 440


def main():
    names = [a for a in bk.args() if not a.startswith("--")] or list(kl.SPEC["pieces"])
    paths = []
    for name in names:
        bk.reset()
        bk.import_file(os.path.join(kl.MODELS, name + ".glb"))
        with open(os.path.join(kl.BUILD, "manifest", name + ".json")) as f:
            entry = json.load(f)
        look.setup((CELL, CELL), line_px=1.5, quality="preview")
        bk.camera(look.view_direction(25), lens=50, margin=1.1)
        label = "%s  %.2f x %.2f x %.2f m  %d tris" % (name, *entry["size"], entry["tris"])
        paths.append(bk.render(os.path.join(kl.BUILD, "overview", name + ".png"), label=label))
    out = os.path.join(kl.KIT, "overview.png") if len(names) == len(kl.SPEC["pieces"]) else \
        os.path.join(kl.BUILD, "overview", "partial.png")
    bk.sheet(paths, out, cols=6 if len(paths) > 6 else len(paths))
    print("[kit] overview", out)


main()
