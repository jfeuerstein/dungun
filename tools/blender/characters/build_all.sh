#!/usr/bin/env bash
# Rebuild every character model headlessly: each <model>/build.py checks its parts against parts.json,
# exports assets/models/<model>.glb and verifies the written file; then the manifest and the overview.
#
#   bash tools/blender/characters/build_all.sh               # all models, manifest, overview
#   bash tools/blender/characters/build_all.sh gloop wisp    # just these, then the manifest and overview
#   SKIP_OVERVIEW=1 bash tools/blender/characters/build_all.sh
#
# Needs the Blender skill (its scripts/bl.sh finds or installs Blender and puts blkit on the path).
# Set BLENDER_SKILL to the skill folder, or it is searched for under ~/.claude/skills.
# Full logs: tools/blender/characters/build/<model>/build.log (with check sheets and .blend files).
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ -z "${BLENDER_SKILL:-}" ]; then
  found="$(find "$HOME/.claude/skills" -path '*/blender/scripts/bl.sh' 2>/dev/null | head -n 1 || true)"
  [ -n "$found" ] && BLENDER_SKILL="$(dirname "$(dirname "$found")")"
fi
BL="${BLENDER_SKILL:-}/scripts/bl.sh"
if [ ! -f "$BL" ]; then
  echo "Blender skill not found: set BLENDER_SKILL to the folder that holds scripts/bl.sh" >&2
  exit 1
fi

ALL="player longbow dagger warhammer gloop shellback wisp boomtoad stringer sparkeel sporequeen"
MODELS="${*:-$ALL}"

for m in $MODELS; do
  log="$HERE/build/$m/build.log"
  mkdir -p "$(dirname "$log")"
  if ! bash "$BL" "$HERE/$m/build.py" > "$log" 2>&1; then
    tail -n 30 "$log"
    echo "FAILED: $m (log: $log)" >&2
    exit 1
  fi
  grep -E "^--- verify|^=== $m: [0-9]+ assembly|\[bk\]   ! " "$log" | sed "s/^/[$m] /" || true
done

bash "$BL" "$HERE/manifest.py" | grep -E "^wrote|  ! " || true
if [ "${SKIP_OVERVIEW:-0}" != 1 ]; then
  bash "$BL" "$HERE/overview.py" | grep -E "^overview:" || true
fi
