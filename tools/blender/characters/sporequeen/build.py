"""sporequeen (boss): gilled, crowned mushroom matriarch with spore sacs, reaching arms and spreading roots.
Numbers: parts.json."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "common"))
import blkit as bk  # noqa: E402
import hd  # noqa: E402
from hd import CM, V  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

bk.reset()
S = hd.load_spec(os.path.join(HERE, "parts.json"))
M = hd.materials(S["roles"])
P = {p["name"]: p for p in S["parts"]}

STEM = [(0, 0), (58, 0), (60, 5), (52, 20), (42, 48), (37, 88), (41, 122), (44, 142), (39, 172), (33, 198),
        (29, 216), (0, 216)]                                   # (r, z) cm, bottom to top
SCALLOPS, CAP_SEG = 7, 28


def polar(r, a, z):
    return V(r * math.cos(a), r * math.sin(a), z)


def stem():
    body = hd.lathe("stalk", [(r * CM, z * CM) for r, z in STEM], M["pal_stem"], seg=14, phase=math.pi / 14 - math.pi / 2)
    hd.paint(body, M["pal_gill"], lambda p, n: 168 * CM < p.z < 204 * CM and n.y < -0.75)   # face plate
    pieces = [body]
    for k in range(8):
        a = k * math.pi / 4
        reach = 129.5 if k % 2 == 0 else 112
        pts = [polar(36, a, 24), polar(72, a + 0.06, 12), polar(reach - 14, a + 0.1, 5), polar(reach, a + 0.11, 2)]
        pieces.append(hd.tube("root", pts, [12 * CM, 8.5 * CM, 4 * CM, 0], M["pal_stem"], sides=6))
    n = 16
    top = [polar(34, 2 * math.pi * j / n, 160) for j in range(n)]
    out = [polar(70 if j % 2 == 0 else 58, 2 * math.pi * j / n, 153 if j % 2 == 0 else 150) for j in range(n)]
    bot = [polar(34, 2 * math.pi * j / n, 147) for j in range(n)]
    pieces.append(hd.loft("ruff", [top, out, bot], M["pal_gill"]))
    for sx in (1, -1):
        hit, nrm = hd.surface(body, V(sx * 12, -150, 186), (0, 1, 0))
        e = hd.ellipsoid("eye", (0, 0, 0), 7 * CM, 2.5 * CM, 4 * CM, M["pal_glow"], seg=8, rings=4)
        hd.transform(e, Matrix.Translation(hit - nrm * 0.6 * CM) @ hd.rot("Y", 18 * sx) @ hd.rot("Z", -12 * sx))
        pieces.append(e)
    return hd.join(pieces, "stem")


def scallop(a):
    return 1 + 0.05 * math.cos(SCALLOPS * (a + math.pi / 2))     # a lobe dead front: mirror-symmetric


def cap():
    rings = [[V(0, 0, 214)]]
    for r, z, gill in ((30, 213, 2.5), (60, 208, 4), (95, 203, 4)):
        ring = hd.hring(0, 0, z * CM, r * CM, r * CM, CAP_SEG, shape=scallop if r > 60 else None)
        for j in range(1, CAP_SEG, 2):                       # radial gill ridges
            ring[j] = ring[j] + Vector((0, 0, gill * CM))
        rings.append(ring)
    for r, z in ((112, 200), (114, 207), (106, 226), (88, 247), (60, 263), (28, 273)):
        rings.append(hd.hring(0, 0, z * CM, r * CM, r * CM, CAP_SEG, shape=scallop if r > 100 else None))
    rings.append([V(0, 0, 276)])
    c = hd.loft("cap", rings, M["pal_cap"])
    hd.paint(c, M["pal_gill"], lambda p, n: n.z < -0.2)
    return c


def crown():
    # an open ring, so from above it reads as a crown and not a gold disc
    band = hd.loft("band", [hd.hring(0, 0, z * CM, r * CM, r * CM, 14) for r, z in
                            ((32, 268), (32.5, 282), (27.5, 282), (27, 268))], M["pal_trim"], closed=True)
    pieces = [band]
    for k in range(7):
        a = 2 * math.pi * k / 7 - math.pi / 2                  # one spike straight to the front
        t = Vector((-math.sin(a), math.cos(a), 0))
        rad = Vector((math.cos(a), math.sin(a), 0))
        base_c = polar(30, a, 281)
        quad = [base_c + t * 7 * CM - rad * 2.8 * CM, base_c + t * 7 * CM + rad * 2.8 * CM,
                base_c - t * 7 * CM + rad * 2.8 * CM, base_c - t * 7 * CM - rad * 2.8 * CM]
        apex = polar(34, a, 300)
        pieces.append(hd.loft("spike", [quad, [apex]], M["pal_trim"]))
    return hd.join(pieces, "crown")


def arm(side):
    sx = 1 if side == "L" else -1
    sh = V(P["arm_" + side]["pivot_cm"])
    wrist = V(110 * sx, -50, 106)
    a = hd.tube("arm", [sh - V(10 * sx, -2, 0), V(78 * sx, -32, 142), wrist], [16 * CM, 13 * CM, 11 * CM],
                M["pal_stem"], sides=7)
    palm = hd.ellipsoid("palm", wrist + V(4 * sx, -3, -4), 13 * CM, 13 * CM, 11 * CM, M["pal_stem"], seg=8, rings=4)
    pieces = [a, palm]
    for tip in ((125, -62, 88), (117, -72, 94), (127, -46, 92)):
        base = wrist + V(4 * sx, -3, -4)
        end = V(tip[0] * sx, tip[1], tip[2])
        pieces.append(hd.tube("claw", [base, base.lerp(end, 0.55), end], [6 * CM, 4.5 * CM, 0], M["pal_cap"], sides=5))
    return hd.join(pieces, "arm_" + side)


def sac(name):
    base = V(P[name]["pivot_cm"])
    neck = hd.tube("neck", [base - V(0, 0, 4), base + V(0, 0, 8)], [10 * CM, 8 * CM], M["pal_spore"], sides=8)
    bulb = hd.ellipsoid("bulb", base + V(0, 0, 18), 19 * CM, 19 * CM, 17.5 * CM, M["pal_spore"], seg=10, rings=6)
    vent = hd.ellipsoid("vent", base + V(0, 0, 34), 8 * CM, 8 * CM, 4 * CM, M["pal_glow"], seg=8, rings=3)
    return hd.join([neck, bulb, vent], name)


parts = {"stem": stem(), "cap": cap(), "crown": crown(), "arm_L": arm("L"), "arm_R": arm("R")}
for i in range(4):
    parts["sac_%d" % i] = sac("sac_%d" % i)
hd.finish(S, parts, HERE)
