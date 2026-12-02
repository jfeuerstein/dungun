"""sparkeel: a floating eel of six chained segments with conductor fins. Numbers: parts.json
(segments_cm holds each segment's rings as [y, half width, half height])."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "common"))
import blkit as bk  # noqa: E402
import hd  # noqa: E402
from hd import CM, V  # noqa: E402
from mathutils import Matrix  # noqa: E402

bk.reset()
S = hd.load_spec(os.path.join(HERE, "parts.json"))
M = hd.materials(S["roles"])
ZC = S["z_axis_cm"]
K = 1 / math.cos(math.pi / 8)       # 8-sided rings with flat top, bottom and sides at the given radii


def plate(name, outline_yz, x0, thick, mat):
    """Flat plate in the YZ plane (outline in cm), thickness along x."""
    a = [V(x0 - thick / 2, y, z) for y, z in outline_yz]
    b = [V(x0 + thick / 2, y, z) for y, z in outline_yz]
    return hd.loft(name, [a, b], mat)


def segment(name):
    spec = S["segments_cm"][name]
    if len(spec) == 3 and name != "seg0":     # barrel: front, middle (held over the middle 30 %), back
        (y0, rx0, rz0), (ym, rxm, rzm), (y1, rx1, rz1) = spec
        spec = [spec[0], (y0 + 0.35 * (y1 - y0), rxm, rzm), (y0 + 0.65 * (y1 - y0), rxm, rzm), spec[2]]
    rings = []
    for y, rx, rz in spec:
        if rx == 0:
            rings.append([V(0, y, ZC)])
        else:
            rings.append(hd.ring(V(0, y, ZC), (1, 0, 0), (0, 0, 1), rx * K * CM, rz * K * CM, 8, math.pi / 8))
    seg = hd.loft(name, rings, M["pal_body"])
    hd.paint(seg, M["pal_belly"], lambda p, n: n.z < -0.35)
    pieces = [seg]
    top = S["dorsal_top_cm"].get(name)
    if top:
        ys = [r[0] for r in S["segments_cm"][name]]
        rz = max(r[2] for r in S["segments_cm"][name])
        ym, zb = (ys[0] + ys[-1]) / 2, ZC + rz - 3
        y0 = ym - 6.5
        for tilt in (25, -25):          # a V pair, so the conductors read from the front and from above
            h = (top - zb) / math.cos(math.radians(tilt))
            bolt = [(y0, zb), (y0 + 2, zb + h), (y0 + 6, zb + h - 6), (y0 + 9.5, zb + h - 1.5), (y0 + 13, zb)]
            b = plate("bolt", bolt, 0, 3.0, M["pal_fin"])
            hd.transform(b, hd.rot("Y", tilt, V(0, ym, zb)))
            pieces.append(b)
    if name == "seg0":
        for sx in (1, -1):
            hit, n = hd.surface(seg, V(sx * 40, -69, ZC + 4), (-sx, 0, 0))
            pieces.append(hd.ellipsoid("eye", hit - n * 1.0 * CM, 3.5 * CM, 3.5 * CM, 3.5 * CM, M["pal_fin"], seg=6, rings=4))
    if name == "seg5":
        pieces.append(plate("paddle", [(62, ZC), (72, ZC + 11), (80, ZC), (72, ZC - 11)], 0, 2.6, M["pal_fin"]))
        fluke = plate("fluke", [(62, 0), (72, 12), (80, 0), (72, -12)], 0, 2.6, M["pal_fin"])
        hd.transform(fluke, hd.rot("Y", 90, V(0, 0, 0)))          # lay it flat: the outline's z becomes x
        hd.transform(fluke, Matrix.Translation(V(0, 0, ZC)))
        pieces.append(fluke)
    return hd.join(pieces, name)


def fin(side):
    sx = 1 if side == "L" else -1
    root = V(11 * sx, -46, 30)
    outline = [(10, -52), (25, -36), (18, -40), (10, -40)]          # (x out, y): swept blade with a notch
    a = [V(x * sx, y, 30 - 1.2) for x, y in outline]
    b = [V(x * sx, y, 30 + 1.2) for x, y in outline]
    f = hd.loft("fin_" + side, [a, b], M["pal_fin"])
    hd.transform(f, hd.rot("Y", 20 * sx, root))
    return f


parts = {n: segment(n) for n in ("seg0", "seg1", "seg2", "seg3", "seg4", "seg5")}
parts["fin_L"] = fin("L")
parts["fin_R"] = fin("R")
hd.finish(S, parts, HERE)
