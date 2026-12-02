"""Shrink the committed review images: the renders are flat-coloured, so a 256-colour max-coverage palette keeps
every pixel within about 6/255 of the original (small areas such as the teal gill glow survive, which a
median-cut palette loses) at a fifth of the size. Needs Pillow; without it the images are left as rendered.

    python3 tools/blender/kit/shrink_png.py [image.png ...]
"""
import os
import sys

KIT = os.path.dirname(os.path.abspath(__file__))


def main():
    try:
        from PIL import Image
    except ImportError:
        print("[kit] Pillow not installed: review images left unshrunk")
        return
    paths = sys.argv[1:] or [os.path.join(KIT, n) for n in ("overview.png", "sample_room.png")]
    for p in paths:
        before = os.path.getsize(p)
        im = Image.open(p).convert("RGB")
        im.quantize(colors=256, method=Image.Quantize.MAXCOVERAGE, dither=Image.Dither.NONE).save(p, optimize=True)
        print("[kit] %s %d kB -> %d kB" % (os.path.basename(p), before // 1024, os.path.getsize(p) // 1024))


main()
