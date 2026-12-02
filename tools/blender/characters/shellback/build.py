"""shellback: all shell. A banded carapace hides a dark body; head and stubby feet barely peek out.
Numbers: parts.json."""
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
P = {p["name"]: p for p in S["parts"]}

Y0, Y1 = -43.0, 54.0          # shell front and back (cm)
YC, HALF = 5.0, 50.0          # dome centre and half length along y
A, B, Z_RIM, Z_ARCH = 37.85, 44.86, 8.0, 12.0
STEP = 1.07                   # each plate's front edge stands this much proud of its back edge
BANDS = 5


def dome(y):
    t = min(abs(y - YC) / HALF, 0.999)
    return (1 - t ** 2.2) ** (1 / 2.2)


def arch_ring(y, s):
    a, b = A * s, B * s
    lip = 2.5 * s / STEP
    pts = [(a - 2 * s, Z_RIM), (a + lip, Z_RIM + 0.6), (a + lip * 0.9, Z_RIM + 3.2)]
    n = 9
    for k in range(n):
        th = math.pi * k / (n - 1)
        c, sn = math.cos(th), math.sin(th)
        pts.append((a * math.copysign(abs(c) ** (2 / 2.4), c), Z_ARCH + b * abs(sn) ** (2 / 2.4)))
    pts += [(-(a + lip * 0.9), Z_RIM + 3.2), (-(a + lip), Z_RIM + 0.6), (-(a - 2 * s), Z_RIM)]
    return [V(x, y, z) for x, z in pts]


def shell():
    L = (Y1 - Y0) / BANDS
    rings = []
    for k in range(BANDS):
        f = Y0 + k * L
        for y, m in ((f, STEP), (f + L / 2, (1 + STEP) / 2), (f + L - 0.6, 1.0)):
            rings.append(arch_ring(y, dome(y) * m))
    sh = hd.loft("shell", rings, M["pal_shell"])
    risers = [Y0 + k * L for k in range(1, BANDS)]
    hd.paint(sh, M["pal_shine"], lambda p, n: any(f - 0.65 * CM <= p.y <= f + 0.05 * CM for f in [r * CM for r in risers])
             or (p.z < (Z_ARCH + 0.3) * CM and n.z > -0.9))
    hd.paint(sh, M["pal_dark"], lambda p, n: n.z < -0.9 or p.y < (Y0 + 0.1) * CM or p.y > (Y1 - 0.7) * CM)
    return sh


def body():
    return hd.ellipsoid("body", V(0, 4, 11), 32 * CM, 42 * CM, 7 * CM, M["pal_dark"], seg=10, rings=4)


def head():
    h = hd.ellipsoid("head", V(0, -44.5, 13), 11.6 * CM, 11.5 * CM, 8.4 * CM, M["pal_body"], seg=10, rings=5)
    eyes = []
    for sx in (1, -1):
        hit, n = hd.surface(h, V(sx * 6, -80, 16.5), (0, 1, 0))
        eyes.append(hd.ellipsoid("eye", hit - n * 0.8 * CM, 2.8 * CM, 2.8 * CM, 2.8 * CM, M["pal_dark"], seg=6, rings=3))
    return hd.join([h] + eyes, "head")


def leg(name):
    p = P[name]
    hip = V(p["pivot_cm"])
    sx = 1 if hip.x > 0 else -1
    foot = V(40 * sx, hip.y / CM, 5)
    t = hd.tube("leg", [hip - (foot - hip).normalized() * 3 * CM, foot], [6 * CM, 4 * CM], M["pal_body"], sides=5)
    pad = hd.ellipsoid("pad", V(40 * sx, hip.y / CM, 3), 5.6 * CM, 6.2 * CM, 3 * CM, M["pal_body"], seg=6, rings=3)
    return hd.join([t, pad], name)


parts = {"body": body(), "shell": shell(), "head": head()}
for side in "LR":
    for i in range(3):
        parts["leg_%s%d" % (side, i)] = leg("leg_%s%d" % (side, i))
hd.finish(S, parts, HERE)
