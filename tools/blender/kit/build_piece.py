"""Build kit pieces from parts.json, export each to assets/models/<name>.glb, check the written file, and write
its manifest entry to build/manifest/<name>.json (merge_manifest.py joins them).

    bash "$BL" tools/blender/kit/build_piece.py -- floor_2m wall_2m      # one or more pieces
    bash "$BL" tools/blender/kit/build_piece.py -- chest --views         # plus a check sheet in build/views/chest/

$BL is the Blender skill's scripts/bl.sh (build_all.sh finds it). Exits 1 if any file fails its checks.
"""
import json
import os
import sys

import blkit as bk
import kitlib as kl


def main():
    args = bk.args()
    names = [a for a in args if not a.startswith("--")] or list(kl.SPEC["pieces"])
    views = "--views" in args
    failed = []
    for name in names:
        bk.reset()
        root, objs, socks = kl.build(name)
        before = bk.tri_count()
        if views:
            bk.render_views(os.path.join(kl.BUILD, "views", name), label=name, size=480)
        path = kl.export(name, root)
        entry, problems = kl.verify(name, path)
        os.makedirs(os.path.join(kl.BUILD, "manifest"), exist_ok=True)
        with open(os.path.join(kl.BUILD, "manifest", name + ".json"), "w") as f:
            json.dump(entry, f, indent=1)
        print("[kit] %-17s %s m  %4d tris (scene %d)  %5.1f kB  parts %s%s  %s" % (
            name, entry["size"], entry["tris"], before, entry["bytes"] / 1024, entry["parts"],
            "  sockets %s" % entry["sockets"] if entry["sockets"] else "",
            "OK" if not problems else "PROBLEMS"), flush=True)
        for p in problems:
            print("[kit]     ! " + p, flush=True)
        if problems:
            failed.append(name)
    if failed:
        print("[kit] failed: " + ", ".join(failed))
        sys.exit(1)


main()
