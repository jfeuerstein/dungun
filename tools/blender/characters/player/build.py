"""player: hooded delver with a bone-white mask, short cape, chunky boots. Numbers: parts.json."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "common"))
import blkit as bk  # noqa: E402
import hd  # noqa: E402
from hd import CM, V, cm_ring  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

bk.reset()
S = hd.load_spec(os.path.join(HERE, "parts.json"))
M = hd.materials(S["roles"])
SOCK = {s["name"]: s for s in S["sockets"]}
PIV = {p["name"]: V(p["pivot_cm"]) for p in S["parts"]}


def body():
    # (z, rx, ry): tunic hem flare, waist, chest, shoulders, neck
    rings = [(34, 22, 14), (44, 19, 12.5), (50, 18, 12), (62, 19, 12.5), (72, 18, 12), (78, 10, 8)]
    torso = hd.loft("torso", [cm_ring(0, 0, z, rx, ry, 12) for z, rx, ry in rings], M["pal_tunic"])
    belt = hd.loft("belt", [cm_ring(0, 0, 47, 19, 13, 12), cm_ring(0, 0, 53, 18.8, 12.8, 12)], M["pal_dark"])
    buckle = hd.box("buckle", (9 * CM, 3 * CM, 8 * CM), (0, -13.5 * CM, 46 * CM), M["pal_trim"], 0.8 * CM)
    return hd.join([torso, belt, buckle], "body")


HOOD = [(72, 20, 17, 1), (76, 21.5, 19, 0), (88, 22, 21, -1.5), (100, 21.5, 20.5, -1.5),
        (110, 17.5, 18, 0.5), (116, 11, 12, 4)]      # (z, rx, ry, centre y); the peak leans back


def hood_front(x, z):
    """y of the hood's front surface (cm) at x, z: the face brim and the mask sit on it."""
    for (z0, rx0, ry0, c0), (z1, rx1, ry1, c1) in zip(HOOD, HOOD[1:]):
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0)
            rx, ry, cy = rx0 + (rx1 - rx0) * t, ry0 + (ry1 - ry0) * t, c0 + (c1 - c0) * t
            return cy - ry * math.sqrt(max(0.0, 1 - (x / rx) ** 2))
    raise ValueError(z)


def head():
    rr = [cm_ring(0, cy, z, rx, ry, 12) for z, rx, ry, cy in HOOD] + [[V(0, 14, 120)]]
    hood = hd.loft("hood", rr, M["pal_cloth"])
    # brim: a tube around the face opening, following the hood's front surface
    cz, ax, az, r = 94, 12.5, 14.5, 3.3
    loop = []
    n = 14
    for k in range(n):
        a = 2 * math.pi * k / n
        x, z = ax * math.cos(a), cz + az * math.sin(a)
        p = V(x, hood_front(x, z) - 0.8, z)
        out = Vector((math.cos(a) / ax, 0, math.sin(a) / az)).normalized()
        loop.append(hd.ring(p, out, (0, 1, 0), r * CM, r * CM, 6, math.pi / 6))
    brim = hd.loft("brim", loop, M["pal_cloth"], closed=True)
    # mask: shield outline, faceted dome toward the front, back buried in the hood
    outline = []
    for k in range(12):
        a = 2 * math.pi * k / 12
        x, z = 11 * math.cos(a), 13 * math.sin(a)
        if z < 0:
            z *= 1.15 - 0.25 * abs(math.cos(a))   # a slightly pointed chin
        outline.append((x, 94 + z))
    back = [V(x, hood_front(x, z) + 2.5, z) for x, z in outline]
    edge = [V(x, hood_front(x, z) - 1.4, z) for x, z in outline]
    mid = [V(0.55 * x, hood_front(0.55 * x, z) - 2.9, 0.55 * (z - 94) + 95) for x, z in outline]
    mask = hd.loft("mask", [back, edge, mid, [V(0, -26.0, 96)]], M["pal_mask"])
    eyes = []
    for sx in (1, -1):
        e = hd.box("eye", (7.5 * CM, 2 * CM, 3.6 * CM), (0, 0, -1.8 * CM), M["pal_dark"], 0.6 * CM)
        y = hood_front(5.4, 98) - 2.0
        hd.transform(e, Matrix.Translation(V(5.4 * sx, y, 98)) @ hd.rot("Y", -14 * sx) @ hd.rot("Z", 12 * sx))
        eyes.append(e)
    return hd.join([hood, brim, mask] + eyes, "head")


def cape():
    # (z, half width, back-most y, wrap) -> crescent section 3 cm thick, 7 points across
    rows = [(78, 16, 12, 1), (62, 21, 19, 6), (48, 23, 27, 9), (42, 23, 30, 10)]
    rr = []
    for i, (z, w, yb, k) in enumerate(rows):
        outer, inner = [], []
        for j in range(7):
            t = -1 + 2 * j / 6
            zz = z + (3.5 if (i == len(rows) - 1 and j % 2) else 0)   # notched hem
            outer.append(V(w * t, yb - k * t * t, zz))
            inner.append(V((w - 1.5) * t, yb - 3 - k * t * t, zz))
        rr.append(outer + inner[::-1])
    c = hd.loft("cape", rr, M["pal_cloth"])
    hd.paint(c, M["pal_trim"], lambda p, n: p.z < 47.5 * CM)
    return c


def arm(side):
    name = "arm_" + side
    sx = 1 if side == "L" else -1
    piv = PIV[name]
    fist = V(SOCK["socket_hand_" + side]["position_cm"])
    d = (fist - piv).normalized()
    L = (fist - piv).length
    sleeve = hd.tube("sleeve", [piv - d * 4 * CM, piv + d * 10 * CM, piv + d * (L - 8 * CM)],
                     [7.5 * CM, 6.8 * CM, 7.2 * CM], M["pal_tunic"], sides=8)
    glove = hd.box("glove", (12 * CM, 12 * CM, 13 * CM), (0, 0, -6.5 * CM), M["pal_glove"], 2.2 * CM)
    hd.place(glove, d, fist)
    a = hd.join([sleeve, glove], name)
    return a


def leg(side):
    name = "leg_" + side
    sx = 1 if side == "L" else -1
    x = 10 * sx
    col = hd.tube("trouser", [V(x, 0, 42), V(x, -1, 12)], [7 * CM, 6 * CM], M["pal_dark"], sides=8)
    xl, xr = x - 8, x + 8
    verts = [V(xl, -16, 0), V(xr, -16, 0), V(xr, 10, 0), V(xl, 10, 0),        # sole
             V(xl, -16, 8), V(xr, -16, 8), V(xr, -6, 15), V(xl, -6, 15),       # toe slope
             V(xr, 10, 15), V(xl, 10, 15)]                                     # heel top
    faces = [(0, 3, 2, 1), (0, 1, 5, 4), (4, 5, 6, 7), (7, 6, 8, 9), (3, 9, 8, 2),
             (1, 2, 8, 6, 5), (0, 4, 7, 9, 3)]
    boot = hd.mesh("boot", verts, faces, M["pal_glove"])
    hd.bevel1(boot, 2.5 * CM)
    cuff = hd.tube("cuff", [V(x, -0.5, 12), V(x, -0.5, 18)], [8 * CM, 8 * CM], M["pal_glove"], sides=8)
    return hd.join([col, boot, cuff], name)


parts = {"body": body(), "head": head(), "cape": cape(),
         "arm_L": arm("L"), "arm_R": arm("R"), "leg_L": leg("L"), "leg_R": leg("R")}
hd.finish(S, parts, HERE)
