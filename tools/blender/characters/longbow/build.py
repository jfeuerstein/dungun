"""longbow: flat-limbed bow, origin at the grip, limbs bowing toward -Y, string toward +Y. Numbers: parts.json."""
import math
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

TIP_Y, TIP_Z = 18.6, 62.0


def yc(z):
    """Limb centre line (cm): the grip is the front-most point, the tips curve back toward +Y."""
    return TIP_Y * (abs(z) / TIP_Z) ** 1.8


def section(z):
    """(half width x, half thickness y) of the limb at height z, cm."""
    a = abs(z)
    if a <= 9:
        return 3.4, 3.0
    t = (a - 10) / (58 - 10)
    t = min(max(t, 0), 1)
    return 4.5 + (2.0 - 4.5) * t, 2.5 + (1.2 - 2.5) * t


def bow():
    zs = [-58, -54, -44, -32, -20, -10, -6, 0, 6, 10, 20, 32, 44, 54, 58]
    rings = []
    for z in zs:
        w, t = section(z)
        rings.append(hd.ring(V(0, yc(z), z), (1, 0, 0), (0, 1, 0), w * CM, t * CM, 6, 0.0))
    limbs = hd.loft("limbs", rings, M["pal_wood"])
    wrap = hd.tube("wrap", [V(0, 0.2, -9), V(0, 0.2, 9)], [(3.9 * CM, 3.6 * CM)] * 2, M["pal_grip"], sides=8,
                   up=(1, 0, 0), phase=0.0)
    caps = []
    for s in (1, -1):
        zz = [57, 61, 64, 65.2]
        pts = [V(0, yc(z), s * z) for z in zz]
        caps.append(hd.tube("cap", pts, [2.6 * CM, 2.4 * CM, 1.5 * CM, 0], M["pal_trim"], sides=6))
    outline = [(-8.0, 10.6), (-5, 9), (5, 9), (8.0, 10.6), (5, 12.5), (-5, 12.5)]
    guard = hd.loft("guard", [[V(x, -2.2, z) for x, z in outline], [V(x, 2.6, z) for x, z in outline]],
                    M["pal_trim"])
    hd.bevel1(guard, 0.6 * CM)
    return hd.join([limbs, wrap, guard] + caps, "bow")


def string():
    r = 0.8 / math.cos(math.pi / 4)
    return hd.tube("string", [V(0, 20.1, -61), V(0, 20.1, 61)], [r * CM, r * CM], M["pal_string"], sides=4,
                   up=(1, 0, 0), phase=math.pi / 4)


hd.finish(S, {"bow": bow(), "string": string()}, HERE)
