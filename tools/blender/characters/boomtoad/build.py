"""boomtoad: fat toad with a throat sac and fuse-like spots. Numbers: parts.json."""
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

CENTRE, R, TILT, FLOOR = (0, 3, 31), (36, 40, 25), -8, 7      # cm, degrees
SPOTS = [(0, 12), (19, 0), (-19, 0), (13, 27), (-13, 27)]      # plan positions on the back (x, y)


def body():
    b = hd.ellipsoid("body", V(CENTRE), R[0] * CM, R[1] * CM, R[2] * CM, M["pal_body"], seg=14, rings=7)
    hd.transform(b, hd.rot("X", TILT, V(CENTRE)))
    for v in b.data.vertices:                     # flat belly resting on the legs
        v.co.z = max(v.co.z, FLOOR * CM)
    b.data.update()
    hd.paint(b, M["pal_belly"], lambda p, n: n.z < -0.5 or (n.y < -0.25 and p.z < 26 * CM))
    pieces = [b]
    for x, y in SPOTS:
        hit, n = hd.surface(b, V(x, y, 120), (0, 0, -1))
        disc = hd.tube("spot", [hit - n * 1.5 * CM, hit + n * 2.0 * CM], [7 * CM, 6.5 * CM], M["pal_spot"],
                       sides=8, up=(0, -1, 0))
        top = hit + n * 2.0 * CM
        back = Vector((0, 1, 0))
        wick = hd.tube("wick", [top - n * 1 * CM, top + n * 4 * CM + back * 1 * CM, top + n * 7.5 * CM + back * 3.5 * CM],
                       [1.8 * CM, 1.7 * CM, 1.5 * CM], M["pal_dark"], sides=5, up=(0, -1, 0))
        pieces += [disc, wick]
    return hd.join(pieces, "body")


def eye(name):
    p = P[name]
    c = V(p["pivot_cm"])
    r = p["size_cm"][0] / 2
    ball = hd.ellipsoid(name, c, r * CM, r * CM, r * CM, M["pal_belly"], seg=8, rings=5)
    pupil = hd.ellipsoid("pupil", c + V(0, -r + 1.2, 1.0), 5.5 * CM, 1.6 * CM, 2.2 * CM, M["pal_dark"], seg=6, rings=3)
    return hd.join([ball, pupil], name)


def sac():
    return hd.ellipsoid("sac", V(0, -34, 21), 21.5 * CM, 13.5 * CM, 13.5 * CM, M["pal_belly"], seg=10, rings=5)


def front_leg(name):
    sh = V(P[name]["pivot_cm"])
    sx = 1 if sh.x > 0 else -1
    col = hd.tube("col", [sh, V(29 * sx, -22, 4)], [7 * CM, 6 * CM], M["pal_body"], sides=6)
    pad = hd.ellipsoid("pad", V(29.5 * sx, -24, 2.5), 9 * CM, 10 * CM, 2.5 * CM, M["pal_body"], seg=8, rings=3)
    return hd.join([col, pad], name)


def hind_leg(name):
    hip = V(P[name]["pivot_cm"])
    sx = 1 if hip.x > 0 else -1
    haunch = hd.ellipsoid("haunch", V(33.5 * sx, 16, 19), 12 * CM, 19 * CM, 14 * CM, M["pal_body"], seg=8, rings=5)
    shin = hd.tube("shin", [V(35 * sx, 24, 10), V(37 * sx, 8, 4)], [5.5 * CM, 4.5 * CM], M["pal_body"], sides=6)
    foot = hd.ellipsoid("foot", V(37 * sx, 0, 2.5), 8.5 * CM, 15 * CM, 2.5 * CM, M["pal_body"], seg=8, rings=3)
    return hd.join([haunch, shin, foot], name)


parts = {"body": body(), "sac": sac(), "eye_L": eye("eye_L"), "eye_R": eye("eye_R"),
         "leg_FL": front_leg("leg_FL"), "leg_FR": front_leg("leg_FR"),
         "leg_BL": hind_leg("leg_BL"), "leg_BR": hind_leg("leg_BR")}
hd.finish(S, parts, HERE)
