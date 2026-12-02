"""stringer: long-legged spider with a clear spinneret. Numbers: parts.json (feet positions in feet_cm)."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "common"))
import blkit as bk  # noqa: E402
import hd  # noqa: E402
from hd import CM, V  # noqa: E402
from mathutils import Vector  # noqa: E402

bk.reset()
S = hd.load_spec(os.path.join(HERE, "parts.json"))
M = hd.materials(S["roles"])
P = {p["name"]: p for p in S["parts"]}
KNEE_Z, KNEE_AT = 55, 0.42


def body():
    b = hd.ellipsoid("body", V(0, -12, 40), 15 * CM, 17 * CM, 10 * CM, M["pal_body"], seg=10, rings=5)
    eyes = []
    for x, z, r in ((5.5, 45, 4.5), (-5.5, 45, 4.5), (11, 44, 3), (-11, 44, 3)):
        hit, n = hd.surface(b, V(x, -100, z), (0, 1, 0))
        eyes.append(hd.ellipsoid("eye", hit - n * 1.2 * CM, r * CM, r * CM, r * CM, M["pal_eye"], seg=6, rings=3))
    return hd.join([b] + eyes, "body")


def abdomen():
    piv = V(P["abdomen"]["pivot_cm"])
    c0 = V(0, 27, 38.2)
    a = hd.ellipsoid("abdomen", c0, 21 * CM, 27 * CM, 16 * CM, M["pal_body"], seg=12, rings=7)
    hd.transform(a, hd.rot("X", 12, piv))
    c = hd.rot("X", 12, piv) @ c0
    # chevrons: pale bands across the top in two places
    hd.paint(a, M["pal_mark"], lambda p, n: n.z > 0.5 and abs(p.x) < 13 * CM and
             any(lo * CM < p.y - abs(p.x) * 0.6 < hi * CM for lo, hi in ((14, 21), (30, 37))))
    # the spinneret: a stepped nozzle at the rear tip, pointing back and a little up, so it breaks the
    # abdomen's outline when seen from the game camera
    d = Vector((0, math.cos(math.radians(8)), math.sin(math.radians(8))))
    hit, n = hd.surface(a, c, d)
    nozzle = hd.tube("spinneret", [hit - d * 4 * CM, hit + d * 4 * CM, hit + d * 4.1 * CM, hit + d * 9 * CM],
                     [7 * CM, 7 * CM, 5.5 * CM, 5 * CM], M["pal_mark"], sides=6)
    return hd.join([a, nozzle], "abdomen")


def leg(name, foot_xy):
    hip = V(P[name]["pivot_cm"])
    sx = 1 if hip.x > 0 else -1
    foot = V(foot_xy[0] * sx, foot_xy[1], 0)
    knee = hip.lerp(foot, KNEE_AT)
    knee.z = KNEE_Z * CM
    shin = knee.lerp(foot, 0.6)
    out = Vector((foot.x - hip.x, foot.y - hip.y, 0)).normalized()
    shin += out * 2.5 * CM          # a slight outward bow in the tibia
    pts = [hip - (knee - hip).normalized() * 1.0 * CM, knee, shin, foot]
    t = hd.tube("leg", pts, [3.2 * CM, 2.9 * CM, 2.0 * CM, 0], M["pal_body"], sides=5, up=(0, 0, 1))
    ball = hd.ellipsoid("knee", knee, 4 * CM, 4 * CM, 4 * CM, M["pal_mark"], seg=6, rings=4)
    return hd.join([t, ball], name)


parts = {"body": body(), "abdomen": abdomen()}
for side in "LR":
    for i in range(4):
        n = "leg_%s%d" % (side, i)
        parts[n] = leg(n, S["feet_cm"][i])
hd.finish(S, parts, HERE)
