"""Build camp stations from parts.json, export each to assets/models/<name>.glb, check the written file, and write
its manifest entry to build/manifest/<name>.json (merge_manifest.py joins them).

    bash "$BL" tools/blender/camp/build_station.py -- forge rift_gate      # one or more stations
    bash "$BL" tools/blender/camp/build_station.py -- forge --views        # plus a check sheet in build/views/forge/

$BL is the Blender skill's scripts/bl.sh (build_all.sh finds it). Exits 1 if any file fails its checks.
"""
import json
import os
import sys

import blkit as bk
import camplib as cl


def main():
    args = bk.args()
    names = [a for a in args if not a.startswith("--")] or list(cl.SPEC["stations"])
    views = "--views" in args
    failed = []
    for name in names:
        bk.reset()
        root, objs, socks = cl.build(name)
        before = bk.tri_count()
        if views:
            bk.render_views(os.path.join(cl.BUILD, "views", name), label=name, size=480)
        path = cl.export(name, root)
        entry, problems = cl.verify(name, path)
        os.makedirs(os.path.join(cl.BUILD, "manifest"), exist_ok=True)
        with open(os.path.join(cl.BUILD, "manifest", name + ".json"), "w") as f:
            json.dump(entry, f, indent=1)
        print("[camp] %-14s %s m  %4d tris (scene %d, budget %d)  %5.1f kB  parts %s  %d sockets  %s" % (
            name, entry["size"], entry["tris"], before, cl.SPEC["stations"][name]["max_tris"], entry["bytes"] / 1024,
            entry["parts"], len(entry["sockets"]), "OK" if not problems else "PROBLEMS"), flush=True)
        for p in problems:
            print("[camp]     ! " + p, flush=True)
        if problems:
            failed.append(name)
    if failed:
        print("[camp] failed: " + ", ".join(failed))
        sys.exit(1)


main()
