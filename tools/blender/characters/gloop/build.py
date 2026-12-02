"""gloop: a slime about to split. Two sagging gumdrop lobes fused by a crease, a nucleus and an eye in each.
Numbers: parts.json."""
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
P = {p["name"]: p for p in S["parts"]}

LX, RX, RY, H = 15, 25, 40, 58.6    # lobe centre x, lobe radii, lobe height (cm)
# sagging goo profile: (z, radius factor); widest a little above the floor, tucked in where it touches
PROFILE = [(0, 0.93), (7, 1.0), (20, 0.97), (34, 0.87), (45, 0.68), (53.5, 0.42)]


def lobe(name, cx):
    rings = [hd.superring(cx * CM, 0, z * CM, RX * k * CM, RY * k * CM, 16, p=2.5) for z, k in PROFILE]
    return hd.loft(name, rings + [[V(cx, 0, H)]], M["pal_body"])


def body():
    a = lobe("lobe_a", LX)
    hd.union(a, lobe("lobe_b", -LX))
    parts = [a]
    for sx in (1, -1):
        # the nucleus bulges from the top of each lobe, its crown at the 60 cm line
        hit, n = hd.surface(a, V(sx * LX, 4, 100), (0, 0, -1))
        c = hit - n * 2.0 * CM
        c.z = min(c.z, (60 - 4.5) * CM)
        parts.append(hd.ellipsoid("core", c, 11 * CM, 11 * CM, 4.5 * CM, M["pal_core"], seg=10, rings=4))
    for sx in (1, -1):   # where the eyes should sit: printed so parts.json can be reconciled
        hit, n = hd.surface(a, V(sx * LX, -100, 34), (0, 1, 0))
        print("lobe front surface at x %.1f, z 34: y %.2f cm" % (sx * LX, hit.y / CM))
    return hd.join(parts, "body")


def eye(name):
    p = P[name]
    sx, sy, sz = p["size_cm"]
    return hd.ellipsoid(name, V(p["pivot_cm"]), sx / 2 * CM, sy / 2 * CM, sz / 2 * CM, M["pal_eye"], seg=10, rings=6)


hd.finish(S, {"body": body(), "eye_L": eye("eye_L"), "eye_R": eye("eye_R")}, HERE)
