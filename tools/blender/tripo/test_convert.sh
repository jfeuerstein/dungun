#!/usr/bin/env bash
# End-to-end test of the Tripo converter on synthetic Tripo-like inputs (the Tripo connector is not
# available to CI). For each character it builds a fixture from the scripted model (make_fixture.py:
# fused, 40k smooth triangles, noisy baked texture, turned by a known yaw, scaled to a 1 m cube), converts
# it with the facing guessed (--yaw auto) and checks (compare.py):
#   - the result passes hd.verify, the verification every scripted model gets: part and socket names,
#     hierarchy, pivots, pal_ materials with the parts.json colours, every role used, no textures or UVs,
#     triangle budget, no reserved red-orange; plus hd.check_palette on the roles
#   - its size matches the scripted model's within 4 %
#   - at least 90 % of its faces have the role of the scripted model's nearest face
#   - the guessed yaw is the one that undoes the fixture's turn
# and two input variants: the gloop fixture compressed with meshopt, converted with --decode always (the
# glTF Transform decode path), and a segmented player (one untextured mesh per part, generic names, as
# Tripo's part generation returns it) converted through the spec's mesh-name mapping with its colours
# taken from the textured fixture (--colour-from), which must put at least 90 % of faces on the
# scripted model's part and pass the same role check.
#
#   bash tools/blender/tripo/test_convert.sh              # gloop, player, stringer and the two variants
#   bash tools/blender/tripo/test_convert.sh --all        # all eight characters
#   bash tools/blender/tripo/test_convert.sh --review     # also refresh tools/blender/tripo/review/*.png
#   bash tools/blender/tripo/test_convert.sh gloop wisp   # just these (variants only with their character)
#
# Needs the Blender skill (BLENDER_SKILL, or found under ~/.claude/skills as build_all.sh does) and, for
# the meshopt variant, Node (npx fetches @gltf-transform/cli once). Logs and results: build/test/.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"

if [ -z "${BLENDER_SKILL:-}" ]; then
  found="$(find "$HOME/.claude/skills" -path '*/blender/scripts/bl.sh' 2>/dev/null | head -n 1 || true)"
  [ -n "$found" ] && BLENDER_SKILL="$(dirname "$(dirname "$found")")"
fi
BL="${BLENDER_SKILL:-}/scripts/bl.sh"
if [ ! -f "$BL" ]; then
  echo "Blender skill not found: set BLENDER_SKILL to the folder that holds scripts/bl.sh" >&2
  exit 1
fi

REVIEW=0
CHARS=""
for a in "$@"; do
  case "$a" in
    --review) REVIEW=1 ;;
    --all) CHARS="gloop player stringer shellback wisp boomtoad sparkeel sporequeen" ;;
    *) CHARS="$CHARS $a" ;;
  esac
done
CHARS="${CHARS:-gloop player stringer}"

declare -A YAW=([gloop]=90 [player]=180 [stringer]=270 [shellback]=90 [wisp]=270 [boomtoad]=180
                [sparkeel]=90 [sporequeen]=270)
FIX="$HERE/build/fixtures"
OUT="$HERE/build/test"
mkdir -p "$FIX" "$OUT"
FAILS=0
RESULTS=()

step() {   # step <log> <script> [args...]: run a Blender script, show the log tail on failure
  local log="$1"; shift
  if ! bash "$BL" "$@" > "$log" 2>&1; then
    tail -n 25 "$log"
    echo "FAILED: $(basename "$log" .log) (log: $log)" >&2
    return 1
  fi
}

check_yaw() {   # check_yaw <report> <fixture.json>
  python3 - "$1" "$2" <<'EOF'
import json, sys
got = json.load(open(sys.argv[1]))["orient"]["yaw_deg"]
want = json.load(open(sys.argv[2]))["correct_yaw_deg"]
if abs((got - want + 180) % 360 - 180) > 0.5:
    sys.exit("auto yaw %s, the fixture needs %s" % (got, want))
print("yaw OK: guessed %s" % got)
EOF
}

convert_and_check() {   # <tag> <character> <input> <fixture.json> [convert args...]
  local tag="$1" c="$2" input="$3" fj="$4"; shift 4
  local out="$OUT/$tag"
  mkdir -p "$out"
  echo "== $tag"
  step "$out/convert.log" "$HERE/convert.py" -- "$input" "$c" --yaw auto --out "$out" --spec "$HERE/specs/fixtures/$c.json" "$@" || return 1
  check_yaw "$out/convert_report.json" "$fj" || return 1
  step "$out/compare.log" "$HERE/compare.py" -- "$c" "$out/$c.glb" --json "$out/compare.json" || {
    grep -E "^\[compare\]" "$out/compare.log" || true; return 1; }
  grep -E "^\[compare\]" "$out/compare.log"
  RESULTS+=("$tag")
}

for c in $CHARS; do
  extra=()
  [ "$c" = gloop ] && extra=(--meshopt)
  echo "== fixture $c (yaw ${YAW[$c]})"
  step "$OUT/fixture_$c.log" "$HERE/make_fixture.py" -- "$c" --yaw "${YAW[$c]}" "${extra[@]}" || { FAILS=$((FAILS + 1)); continue; }
  convert_and_check "$c" "$c" "$FIX/$c.glb" "$FIX/$c.fixture.json" || FAILS=$((FAILS + 1))

  if [ "$c" = gloop ]; then
    # the decode path: a meshopt-compressed input, decoded with glTF Transform before import
    if convert_and_check gloop_meshopt gloop "$FIX/gloop_meshopt.glb" "$FIX/gloop.fixture.json" --decode always; then
      python3 - "$OUT/gloop_meshopt/convert_report.json" "$HERE" <<'EOF' || FAILS=$((FAILS + 1))
import json, sys
sys.path.insert(0, sys.argv[2])
import tripolib as tl
inp = json.load(open(sys.argv[1]))["input"]
if "EXT_meshopt_compression" not in inp["extensions"]:
    sys.exit("the meshopt fixture is not meshopt-compressed: %s" % inp["extensions"])
if not inp["decoded"] or tl.compression(inp["decoded"]):
    sys.exit("the input was not decoded to a plain glTF: %s" % inp["decoded"])
print("decode OK: %s -> %s (plain)" % (", ".join(inp["extensions"]), inp["decoded"]))
EOF
    else
      FAILS=$((FAILS + 1))
    fi
  fi

  if [ "$c" = player ]; then
    # a segmented input: one mesh per part under generic names, mapped to parts by the spec
    echo "== fixture player, segmented"
    if step "$OUT/fixture_player_segmented.log" "$HERE/make_fixture.py" -- player --yaw "${YAW[player]}" --segmented &&
       convert_and_check player_segmented player "$FIX/player_segmented.glb" "$FIX/player_segmented.fixture.json" \
         --spec "$FIX/player_segmented.spec.json" --colour-from "$FIX/player.glb"; then
      python3 - "$OUT/player_segmented/compare.json" "$OUT/player_segmented/convert_report.json" <<'EOF' || FAILS=$((FAILS + 1))
import json, sys
r = json.load(open(sys.argv[1]))
rep = json.load(open(sys.argv[2]))
if not any(k.startswith("colour from") for k in rep["colour"]["sources"]):
    sys.exit("segmented input: colours did not come from --colour-from: %s" % rep["colour"]["sources"])
by_name = rep["parts"]["by_mesh_name"]
total = sum(rep["parts"]["faces_per_part"].values())
if by_name < 0.99 * total:
    sys.exit("only %d of %d faces were placed by mesh name" % (by_name, total))
if r["part_match"] < 0.9:
    sys.exit("segmented input: part match %.1f%% is under 90%%" % (100 * r["part_match"]))
print("mesh names OK: %d of %d faces placed by name, part match %.1f%%" % (by_name, total, 100 * r["part_match"]))
EOF
    else
      FAILS=$((FAILS + 1))
    fi
  fi

  if [ "$REVIEW" = 1 ] && [ -f "$OUT/$c/$c.glb" ]; then
    step "$OUT/review_$c.log" "$HERE/review.py" -- "$c" --converted "$OUT/$c/$c.glb" --out "$HERE/review/$c.png" \
      --width 1600 && grep -E "^review:" "$OUT/review_$c.log" || FAILS=$((FAILS + 1))
  fi
done

if [ "$REVIEW" = 1 ]; then
  python3 "$REPO/tools/blender/kit/shrink_png.py" "$HERE"/review/*.png || true
fi

echo
echo "fixture            tris / budget   role match (by area)   part match (by area)   size m"
for t in "${RESULTS[@]}"; do
  python3 - "$OUT/$t/compare.json" "$t" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))
print("%-18s %5d / %-6d   %5.1f %%  (%5.1f %%)       %5.1f %%  (%5.1f %%)       %s" % (
    sys.argv[2], r["tris"], r["max_tris"], 100 * r["role_match"], 100 * r["role_match_by_area"],
    100 * r["part_match"], 100 * r["part_match_by_area"], r["size"]))
EOF
done
if [ "$FAILS" -gt 0 ]; then
  echo "test_convert: $FAILS check(s) FAILED" >&2
  exit 1
fi
echo "test_convert: all checks passed"
