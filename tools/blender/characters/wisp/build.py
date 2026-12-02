"""wisp: a hovering wraith. Pointed hood, bone mask with glowing eyes, trailing sleeves, a tail that tapers
to nothing. Numbers: parts.json."""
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
P = {p["name"]: p for p in S["parts"]}

HOOD = [(70, 20, 17, 1), (80, 22.5, 18, 0), (92, 21, 19, 0.5), (106, 20, 19.5, 1), (118, 15, 16, 5),
        (125, 8.5, 9.5, 11)]     # (z, rx, ry, centre y)
TIP = (0, 25, 130)


def hood_front(x, z):
    for (z0, rx0, ry0, c0), (z1, rx1, ry1, c1) in zip(HOOD, HOOD[1:]):
        if z0 <= z <= z1:
            t = (z - z0) / (z1 - z0)
            rx, ry, cy = rx0 + (rx1 - rx0) * t, ry0 + (ry1 - ry0) * t, c0 + (c1 - c0) * t
            return cy - ry * math.sqrt(max(0.0, 1 - (x / rx) ** 2))
    raise ValueError(z)


def body():
    rings = [[V(0, 1, 66)]]
    for i, (z, rx, ry, cy) in enumerate(HOOD):
        r = cm_ring(0, cy, z, rx, ry, 12)
        if i == 0:   # ragged hem: every other point hangs 10 cm lower
            for j in range(1, 12, 2):
                r[j] = r[j] - Vector((0, 0, 10 * CM))
        rings.append(r)
    rings.append([V(*TIP)])
    hood = hd.loft("hood", rings, M["pal_body"])
    cz, ax, az, r = 100, 12, 17, 3.4
    loop = []
    for k in range(14):
        a = 2 * math.pi * k / 14
        x, z = ax * math.cos(a), cz + az * math.sin(a)
        out = Vector((math.cos(a) / ax, 0, math.sin(a) / az)).normalized()
        loop.append(hd.ring(V(x, hood_front(x, z) - 0.8, z), out, (0, 1, 0), r * CM, r * CM, 6, math.pi / 6))
    brim = hd.loft("brim", loop, M["pal_body"], closed=True)
    return hd.join([hood, brim], "body")


def mask():
    outline = []
    for k in range(12):
        a = 2 * math.pi * k / 12
        x, z = 10 * math.cos(a), 15 * math.sin(a)
        if z < 0:
            z *= 1.12 - 0.2 * abs(math.cos(a))
        outline.append((x, 100 + z))
    back = [V(x, hood_front(x, z) + 2.5, z) for x, z in outline]
    edge = [V(x, hood_front(x, z) - 1.6, z) for x, z in outline]
    mid = [V(0.55 * x, hood_front(0.55 * x, z) - 3.2, 0.55 * (z - 100) + 99) for x, z in outline]
    m = hd.loft("mask_shell", [back, edge, mid, [V(0, hood_front(0, 98) - 3.9, 98)]], M["pal_mask"])
    eyes = []
    for sx in (1, -1):
        y = hood_front(4.8, 104) - 2.9
        e = hd.ellipsoid("eye", (0, 0, 0), 2.6 * CM, 1.4 * CM, 5.2 * CM, M["pal_glow"], seg=8, rings=4)
        hd.transform(e, Matrix.Translation(V(4.8 * sx, y, 104)) @ hd.rot("Y", 16 * sx) @ hd.rot("Z", 14 * sx))
        eyes.append(e)
    return hd.join([m] + eyes, "mask")


def tail():
    pts = [V(0, 0, 74), V(0, 3, 58), V(0, 8, 42), V(0, 12, 28), V(0, 13, 16), V(0, 10, 6)]
    radii = [16 * CM, 13.5 * CM, 10 * CM, 6.5 * CM, 3.2 * CM, 0]
    return hd.tube("tail", pts, radii, M["pal_body"], sides=8, up=(0, -1, 0), twist=math.pi / 2)


def arm(side):
    sx = 1 if side == "L" else -1
    # reaching forward and out, trailing to a point
    pts = [V(17.5 * sx, 0, 97), V(25.5 * sx, -7, 89), V(29.6 * sx, -14, 81), V(31.6 * sx, -19.5, 76), V(32.6 * sx, -25, 72)]
    radii = [6.5 * CM, 7 * CM, 6 * CM, 4 * CM, 0]
    return hd.tube("arm_" + side, pts, radii, M["pal_body"], sides=6, up=(0, -1, 0))


hd.finish(S, {"body": body(), "mask": mask(), "tail": tail(), "arm_L": arm("L"), "arm_R": arm("R")}, HERE)
