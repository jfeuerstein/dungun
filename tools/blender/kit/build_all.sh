#!/usr/bin/env bash
# Rebuild every Fungal Hollows kit piece headlessly from parts.json:
#   assets/models/<piece>.glb for each piece (built, exported, then re-read and checked), and
#   assets/models/manifest.kit.json.
#
#   bash tools/blender/kit/build_all.sh            # models + manifest
#   bash tools/blender/kit/build_all.sh --images   # also overview.png and sample_room.png (a few minutes on CPU)
#
# Needs Blender (any 4.2 LTS to 5.x) and the Blender skill, whose scripts/bl.sh runs a script headless with
# blkit importable and a real exit code. It is found under ~/.claude/skills, or set BLENDER_SKILL_BL to it.
# JOBS sets how many Blender processes run at once (default 3).
set -euo pipefail
KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

BL="${BLENDER_SKILL_BL:-}"
if [ -z "$BL" ]; then
  for c in "$HOME"/.claude/skills/blender/scripts/bl.sh \
           "$HOME"/.claude/skills/*/blender/scripts/bl.sh \
           "$HOME"/.claude/skills/*/*/blender/scripts/bl.sh; do
    if [ -f "$c" ]; then BL="$c"; break; fi
  done
fi
if [ -z "$BL" ] || [ ! -f "$BL" ]; then
  echo "build_all.sh: cannot find the Blender skill; set BLENDER_SKILL_BL to its scripts/bl.sh" >&2
  exit 2
fi

PIECES="$(python3 -c 'import json, sys; print(" ".join(json.load(open(sys.argv[1]))["pieces"]))' "$KIT/parts.json")"
rm -rf "$KIT/build/manifest"
# One Blender process per piece, JOBS at a time; build_piece.py exits non-zero when a file fails its checks.
printf '%s\n' $PIECES | xargs -P "${JOBS:-3}" -I{} bash "$BL" "$KIT/build_piece.py" -- {}
python3 "$KIT/merge_manifest.py"

if [ "${1:-}" = "--images" ]; then
  bash "$BL" "$KIT/overview.py"
  bash "$BL" "$KIT/sample_room.py"
  python3 "$KIT/shrink_png.py"
fi
