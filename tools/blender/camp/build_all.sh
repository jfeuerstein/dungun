#!/usr/bin/env bash
# Rebuild every camp station headlessly from parts.json:
#   assets/models/<station>.glb for each station (built, exported, then re-read and checked), and
#   assets/models/manifest.camp.json.
#
#   bash tools/blender/camp/build_all.sh            # models + manifest
#   bash tools/blender/camp/build_all.sh --images   # also overview.png and camp_scene.png (a few minutes on CPU)
#
# Needs Blender (any 4.2 LTS to 5.x) and the Blender skill, whose scripts/bl.sh runs a script headless with
# blkit importable and a real exit code. It is found under ~/.claude/skills, or set BLENDER_SKILL_BL to it.
# JOBS sets how many Blender processes run at once (default 3). The stations reuse the room kit's form library
# (tools/blender/kit/kitlib.py) and review look (look.py); camp_scene.png also needs the kit's campfire and
# floor_2m .glb files in assets/models/.
set -euo pipefail
CAMP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$(cd "$CAMP/../kit" && pwd)"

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

STATIONS="$(python3 -c 'import json, sys; print(" ".join(json.load(open(sys.argv[1]))["stations"]))' "$CAMP/parts.json")"
rm -rf "$CAMP/build/manifest"
# One Blender process per station, JOBS at a time; build_station.py exits non-zero when a file fails its checks.
printf '%s\n' $STATIONS | xargs -P "${JOBS:-3}" -I{} bash "$BL" "$CAMP/build_station.py" -- {}
python3 "$CAMP/merge_manifest.py"

if [ "${1:-}" = "--images" ]; then
  bash "$BL" "$CAMP/overview.py"
  bash "$BL" "$CAMP/camp_scene.py"
  python3 "$KIT/shrink_png.py" "$CAMP/overview.png" "$CAMP/camp_scene.png"
fi
