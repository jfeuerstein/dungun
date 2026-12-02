"""dagger: broad leaf blade, gold guard and pommel, origin at the grip, blade toward +Z. Numbers: parts.json."""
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


def dagger():
    pommel = hd.ellipsoid("pommel", V(0, 0, -8), 2.0 * CM, 2.0 * CM, 2.0 * CM, M["pal_trim"], seg=8, rings=4)
    grip = hd.tube("grip", [V(0, 0, -7), V(0, 0, 4.2)], [(1.6 * CM, 1.35 * CM)] * 2, M["pal_grip"], sides=8,
                   up=(1, 0, 0), phase=0.0)
    guard = hd.loft("guard", [
        [V(x, y, z) for x, y, z in ((-4, -2, 4.6), (-4, 2, 4.6), (-4, 2, 6.6), (-4, -2, 6.6))],
        [V(x, y, z) for x, y, z in ((-2.6, -2, 3.6), (-2.6, 2, 3.6), (-2.6, 2, 5.6), (-2.6, -2, 5.6))],
        [V(x, y, z) for x, y, z in ((2.6, -2, 3.6), (2.6, 2, 3.6), (2.6, 2, 5.6), (2.6, -2, 5.6))],
        [V(x, y, z) for x, y, z in ((4, -2, 4.6), (4, 2, 4.6), (4, 2, 6.6), (4, -2, 6.6))],
    ], M["pal_trim"])
    hd.bevel1(guard, 0.4 * CM)
    # diamond section: (z, half width, half thickness)
    secs = [(5.4, 2.8, 0.8), (13, 3.0, 0.8), (24, 2.4, 0.7), (31, 1.3, 0.45)]
    rings = [hd.ring(V(0, 0, z), (1, 0, 0), (0, 1, 0), w * CM, t * CM, 4, 0.0) for z, w, t in secs]
    blade = hd.loft("blade", rings + [[V(0, 0, 35)]], M["pal_blade"])
    return hd.join([blade, guard, grip, pommel], "dagger")


hd.finish(S, {"dagger": dagger()}, HERE)
