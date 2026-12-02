"""Camp overview sheet: every station as exported (its .glb read back, not the build scene), seen from the game's
55-degree camera swung 25 degrees to the right, in the kit's review look (tools/blender/kit/look.py), each cell
framed on its station and labelled with name, size and triangles. Saves tools/blender/camp/overview.png.

    bash "$BL" tools/blender/camp/overview.py [-- station ...] [--fast] [--cell=700] [--azimuth=0]

With station names (or --fast) it writes build/overview/partial.png instead, for checking a few quickly.
"""
import json
import os

import blkit as bk
import camplib as cl
import look

CELL = 560


def main():
    args = bk.args()
    names = [a for a in args if not a.startswith("--")] or list(cl.SPEC["stations"])
    fast = "--fast" in args
    full = len(names) == len(cl.SPEC["stations"]) and not fast
    cell = CELL if full else 420
    for a in args:
        if a.startswith("--cell="):
            cell = int(a.split("=")[1])
    azimuth = next((float(a.split("=")[1]) for a in args if a.startswith("--azimuth=")), 25.0)
    paths = []
    for name in names:
        bk.reset()
        bk.import_file(os.path.join(cl.MODELS, name + ".glb"))
        with open(os.path.join(cl.BUILD, "manifest", name + ".json")) as f:
            entry = json.load(f)
        look.setup((cell, cell), line_px=1.5, quality="preview")
        bk.camera(look.view_direction(azimuth), lens=50, margin=1.08)
        label = "%s  %.2f x %.2f x %.2f m  %d tris" % (name, *entry["size"], entry["tris"])
        paths.append(bk.render(os.path.join(cl.BUILD, "overview", name + ".png"), label=label))
    out = os.path.join(cl.CAMP, "overview.png") if full else os.path.join(cl.BUILD, "overview", "partial.png")
    bk.sheet(paths, out, cols=len(paths))
    print("[camp] overview", out)


main()
