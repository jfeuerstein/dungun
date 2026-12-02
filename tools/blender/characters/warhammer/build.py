"""warhammer: heavy stone maul head on a wrapped haft, origin at the grip, head toward +Z. Numbers: parts.json."""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "common"))
import blkit as bk  # noqa: E402
import hd  # noqa: E402
from hd import CM, V  # noqa: E402

bk.reset()
S = hd.load_spec(os.path.join(HERE, "parts.json"))
M = hd.materials(S["roles"])


def col(name, z0, z1, r, mat):
    return hd.tube(name, [V(0, 0, z0), V(0, 0, z1)], [r * CM, r * CM], mat, sides=8, up=(1, 0, 0))


def haft():
    pommel = hd.lathe("pommel", [(0, -18 * CM), (3.2 * CM, -18 * CM), (4.2 * CM, -16.5 * CM),
                                 (4.2 * CM, -14.5 * CM), (3.0 * CM, -13 * CM), (0, -13 * CM)],
                      M["pal_trim"], seg=8, phase=3.14159 / 8)
    wood = col("wood", -13.5, 98, 3.0, M["pal_wood"])
    wrap1 = col("wrap", -12, 20, 3.5, M["pal_grip"])
    wrap2 = col("wrap", 62, 72, 3.5, M["pal_grip"])
    collar = col("collar", 72, 75, 4.5, M["pal_trim"])
    return hd.join([wood, pommel, wrap1, wrap2, collar], "haft")


def head():
    core = hd.box("core", (26 * CM, 24 * CM, 26.5 * CM), (0, 0, 75 * CM), M["pal_stone"], 3 * CM)
    pieces = [core]
    zc = 88.25
    for s in (1, -1):
        inner = [V(s * 13, y, zc + z) for y, z in ((-13, -11), (13, -11), (13, 11), (-13, 11))]
        outer = [V(s * 25, y, zc + z) for y, z in ((-15.4, -12), (15.4, -12), (15.4, 12), (-15.4, 12))]
        face = hd.loft("face", [inner, outer], M["pal_stone"])
        hd.bevel1(face, 2.2 * CM)
        strap = hd.box("strap", (3 * CM, 26 * CM, 27.5 * CM), (s * 11.5 * CM, 0, 74.5 * CM), M["pal_trim"],
                       0.6 * CM)
        pieces += [face, strap]
    return hd.join(pieces, "head")


hd.finish(S, {"haft": haft(), "head": head()}, HERE)
