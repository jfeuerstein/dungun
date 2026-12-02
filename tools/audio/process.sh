#!/usr/bin/env bash
# Hollowdelve audio pipeline: rebuilds assets/audio/ from raw CC0 source files.
#
#   tools/audio/process.sh fetch RAW_DIR   download every source listed in PACKS into RAW_DIR/<key>/x/
#   tools/audio/process.sh build RAW_DIR   render assets/audio/{sfx,music}/*.mp3, manifest.json, LICENSES.md
#
# RAW_DIR must live outside the repo: the raw packs are not committed. Needs curl + unzip (fetch) and
# ffmpeg built with libmp3lame, librubberband and soxr, plus awk (build). Downloads are only ever decoded
# by ffmpeg, never executed. Works with macOS bash 3.2 (no associative arrays).
#
# Every source below is released under CC0 1.0 (public domain dedication), as stated on its source page.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${OUT:-$HERE/../../assets/audio}"
SR=44100
SFX_LUFS=-16     # one-shots: integrated loudness target, peak-safe (see finish_sfx)
BED_LUFS=-20     # campfire bed sits under the music
MUSIC_LUFS=-18
COMBAT_LUFS=-20  # combat layer plays on top of explore; together they measure about -16 LUFS
PRE=22050        # 0.5 s of pre-roll and post-roll around each music loop (see music_loop)

OGA=https://opengameart.org/sites/default/files
# key | download URL(s), space separated | source page | pack, as titled on the page | author
PACKS=(
"rd_metalwood|$OGA/100-CC0-wood-metal-SFX.zip|https://opengameart.org/content/100-cc0-metal-and-wood-sfx|100 CC0 metal and wood SFX|rubberduck"
"rd_100|$OGA/100-CC0-SFX_0.zip|https://opengameart.org/content/100-cc0-sfx|100 CC0 SFX|rubberduck"
"rd_100v2|$OGA/sfx_100_v2.zip|https://opengameart.org/content/100-cc0-sfx-2|100 CC0 SFX #2|rubberduck"
"rd_rpg80|$OGA/80-CC0-RPG-SFX_0.zip|https://opengameart.org/content/80-cc0-rpg-sfx|80 CC0 RPG SFX|rubberduck"
"rd_bfh|$OGA/sfx_breaking_and_falling.zip|https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx|75 CC0 breaking / falling / hit sfx|rubberduck"
"rd_mud|$OGA/25-CC0-mud-sfx.zip|https://opengameart.org/content/25-cc0-mud-sfx|25 CC0 mud sfx|rubberduck"
"ez_squish|$OGA/squish_02.mp3 $OGA/squish_03.mp3 $OGA/squish_04.mp3 $OGA/squishsplat_impact.mp3 $OGA/squishpop.mp3|https://opengameart.org/content/squish-sounds-effects|Squish Sounds Effects|EZduzziteh"
"bm_metal|$OGA/clink1_0.wav $OGA/clink2.wav $OGA/clink3.wav $OGA/bing1.wav|https://opengameart.org/content/metal-impact-sounds|Metal Impact Sounds|BMacZero"
"bm_spark|$OGA/spark.wav $OGA/continuousspark.wav|https://opengameart.org/content/electricity-sound-effects-0|Electricity Sound Effects|BMacZero"
"vh_tiny|$OGA/tinysized.zip|https://opengameart.org/content/fantasy-sound-effects-tinysized-sfx|Fantasy Sound Effects (Tinysized SFX)|Vehicle (Jan Schupke)"
"vh_access|$OGA/accessory.zip|https://opengameart.org/content/fantasy-accessory-sfx-library|Fantasy Accessory SFX Library|Vehicle (Jan Schupke)"
"pwl_bell|$OGA/bell_ding1.wav $OGA/bell_ding2.wav $OGA/bell_ding3.wav $OGA/bell_ding4.wav|https://opengameart.org/content/bell-dingschimes|Bell dings/chimes|PWL"
"og_battle|$OGA/battle_sound_effects_0.zip|https://opengameart.org/content/battle-sound-effects|Battle Sound Effects|artisticdude (uploaded by Ogrebane)"
"ad_swishes|$OGA/swishes.zip|https://opengameart.org/content/swishes-sound-pack|Swishes Sound Pack|artisticdude"
"ad_rpg|$OGA/rpg_sound_pack.zip|https://opengameart.org/content/rpg-sound-pack|RPG Sound Pack|artisticdude"
"kenney_rpg|$OGA/RPGsounds_Kenney.zip|https://opengameart.org/content/50-rpg-sound-effects|50 RPG sound effects|Kenney (kenney.nl)"
"up_150|$OGA/150gameeffectsounds.zip|https://opengameart.org/content/150-combat-sound-effects|150 Combat Sound Effects (files *_s02 are from Kenney's Impact Sounds)|Kenney (kenney.nl), compiled by untamedpixels"
"rk_kalimba|$OGA/kalimba.wav|https://opengameart.org/content/kalimba-two-notes|Kalimba Two-Notes|railkill"
"rk_mystery|$OGA/mystery_sting.ogg|https://opengameart.org/content/mystery-sting|Mystery Sting|railkill"
"cm_bellarp|$OGA/24.wav|https://opengameart.org/content/bell-arpeggio-24|Bell Arpeggio 24|cynicmusic"
"fp_bell|$OGA/bell.wav|https://opengameart.org/content/correct-bell|Correct Bell|Fupi"
"jj_demo|$OGA/Juhani%20Junkala%20-%20Adaptive%20Game%20Music%20Demo.zip|https://opengameart.org/content/interactive-jrpg-music-in-fmod-studio|Interactive JRPG music in FMOD Studio|Juhani Junkala (SubspaceAudio)"
"bb_stonedoor|$OGA/stone_door.ogg|https://opengameart.org/content/stone-door|Stone Door|bonebrah"
"pd_fire|$OGA/fire.wav|https://opengameart.org/content/fireplace-sound-loop|Fireplace Sound loop|PagDev"
"m_lonely|$OGA/lonely_echoes_loop_0.flac|https://opengameart.org/content/lonely-echoes|Lonely Echoes|Tsorthan Grove"
"m_prehist|$OGA/select.wav|https://opengameart.org/content/prehistoric-drum-loop|Prehistoric Drum Loop|hornpipe2"
"m_jjboss|$OGA/Juhani%20Junkala%20-%20Epic%20Boss%20Battle%20%5BSeamlessly%20Looping%5D.wav|https://opengameart.org/content/boss-battle-music|Boss Battle Music|Juhani Junkala (SubspaceAudio)"
"m_home|$OGA/a_place_i_call_home_loop.flac|https://opengameart.org/content/a-place-i-call-home|A Place I Call Home|Tsorthan Grove"
)

die() { echo "process.sh: $*" >&2; exit 1; }

pack_field() { # key field-number -> field of that PACKS entry (1 key, 2 urls, 3 page, 4 pack, 5 author)
  local e
  for e in "${PACKS[@]}"; do
    if [ "${e%%|*}" = "$1" ]; then echo "$e" | cut -d'|' -f"$2"; return; fi
  done
  die "unknown pack $1"
}

fetch() {
  local e key urls u f
  for e in "${PACKS[@]}"; do
    key=${e%%|*}; urls=$(echo "$e" | cut -d'|' -f2)
    mkdir -p "$RAW/$key/x"
    for u in $urls; do
      f="$RAW/$key/$(basename "$u" | sed 's/%20/ /g; s/%5B/[/g; s/%5D/]/g')"
      [ -s "$f" ] || curl -fsSL -A "Mozilla/5.0 (asset pipeline)" -o "$f" "$u"
      case "$f" in
        *.zip) unzip -o -q "$f" -d "$RAW/$key/x" ;;
        *) cp "$f" "$RAW/$key/x/" ;;
      esac
    done
    echo "fetched $key"
  done
}

# ---------------------------------------------------------------- measuring and shaping helpers

peak_db() { ffmpeg -nostats -hide_banner -i "$1" -af volumedetect -f null - 2>&1 | awk '/max_volume/ {print $5}'; }

measure() { # file -> "integrated_LUFS true_peak_dBFS"; padded to 1.5 s so short clips still get a reading
  ffmpeg -nostats -hide_banner -i "$1" -af "apad=whole_dur=1.5,ebur128=peak=true:framelog=quiet" -f null - 2>&1 |
    awk '/ I:/ {i=$2} /Peak:/ {p=$2} END {print i, p}'
}

samples() { ffprobe -v error -select_streams a:0 -show_entries stream=duration_ts -of csv=p=0 "$1"; }
sec() { awk -v n="$1" -v r=$SR 'BEGIN {printf "%.6f", n / r}'; }

prep() { # out in start dur filters: decode one source to mono 44.1 kHz, filter, peak to 0 dBFS, cut lead-in
  local out=$1 in=$2 ss=$3 dur=$4 af=${5:-anull} pk
  [ -f "$in" ] || die "missing raw file $in (run fetch first)"
  ffmpeg -v error -y -ss "$ss" -t "$dur" -i "$in" -ac 1 -ar $SR -af "$af" -c:a pcm_f32le "$TMP/prep.wav"
  pk=$(peak_db "$TMP/prep.wav")
  ffmpeg -v error -y -i "$TMP/prep.wav" \
    -af "volume=$(awk -v p="$pk" 'BEGIN {print -p}')dB,silenceremove=start_periods=1:start_threshold=-42dB:start_silence=0.004,afade=t=in:d=0.003" \
    -c:a pcm_f32le "$out"
}

encode_mono() { # in out gain_dB [post-filters]: gain, band-limit to what a 48 kbps MP3 keeps, 4x-oversampled
  # lookahead limiter, then the post filters (the tail fade, so limiting never flattens a decay), then
  # mono 48 kbps MP3 with the true peak kept <= -1 dBTP
  local in=$1 out=$2 g=$3 post=${4:-anull} lim=-1.5 tp k
  for k in 1 2 3 4; do
    ffmpeg -v error -y -i "$in" -af "volume=${g}dB,lowpass=f=12500,lowpass=f=12500,aresample=$((SR * 4)),alimiter=limit=$(awk -v l=$lim 'BEGIN {printf "%.4f", 10 ^ (l / 20)}'):attack=1:release=30:level=0:latency=1,aresample=$SR,$post" \
      -ac 1 -ar $SR -c:a libmp3lame -b:a 48k "$out"
    tp=$(measure "$out"); tp=${tp#* }
    # MP3 coding can overshoot the limiter on bright transients: lower the ceiling by the excess and redo
    awk -v t="$tp" 'BEGIN {exit !(t > -1.0)}' || break
    lim=$(awk -v l=$lim -v t="$tp" 'BEGIN {printf "%.2f", l - (t + 1.0) - 0.3}')
  done
}

encode_stereo() { # in out gain_dB: music, gain only (no limiter), stereo 96 kbps MP3; backs the gain off if
  local in=$1 out=$2 g=$3 tp k  # MP3 coding pushed the true peak over -1 dBTP
  for k in 1 2 3; do
    ffmpeg -v error -y -i "$in" -af "volume=${g}dB" -ac 2 -ar $SR -c:a libmp3lame -b:a 96k "$out"
    tp=$(measure "$out"); tp=${tp#* }
    awk -v t="$tp" 'BEGIN {exit !(t > -1.0)}' || break
    g=$(awk -v g="$g" -v t="$tp" 'BEGIN {printf "%.2f", g - (t + 1.0) - 0.2}')
  done
}

finish_sfx() { # in id n maxlen fade [max_limiting_dB] [target]: cap length, fade tail, normalise, encode
  local in=$1 id=$2 n=$3 max=$4 fade=$5 maxlim=${6:-6} target=${7:-$SFX_LUFS} I TP g
  local tail="areverse,afade=t=in:d=$fade,areverse"
  ffmpeg -v error -y -i "$in" -af "atrim=end=$max" -c:a pcm_f32le "$TMP/trim.wav"
  ffmpeg -v error -y -i "$TMP/trim.wav" -af "$tail" -c:a pcm_f32le "$TMP/shaped.wav"
  read -r I TP <<<"$(measure "$TMP/shaped.wav")"
  # Gain to the loudness target, but never more than would push peaks maxlim dB past the -1 dBFS
  # ceiling: the limiter shaves at most that off the first transient (6 dB by default). Very spiky
  # sounds therefore land under the target rather than being squashed: peak-safe first.
  g=$(awk -v t="$target" -v i="$I" -v p="$TP" -v m="$maxlim" 'BEGIN {g = t - i; c = m - 1 - p; if (g > c) g = c; printf "%.2f", g}')
  encode_mono "$TMP/trim.wav" "$OUT/sfx/${id}_${n}.mp3" "$g" "$tail"
  SFX+=("$id|sfx/${id}_${n}.mp3")
}

one() { # id n key file start dur filters maxlen fade [max_limiting_dB]
  prep "$TMP/one.wav" "$RAW/$3/x/$4" "$5" "$6" "$7"
  finish_sfx "$TMP/one.wav" "$1" "$2" "$8" "$9" "${10:-6}"
  LIC+=("$1|sfx/${1}_${2}.mp3|$3|$4")
}

mix() { # id n maxlen fade post-filters layer...   layer = "key|file|start|dur|filters|gain_dB|delay_ms"
  local id=$1 n=$2 max=$3 fade=$4 post=$5 i=0 layer key file ss dur af gain delay fc="" ins="" keys="" files=""
  local args=()
  shift 5
  for layer in "$@"; do
    IFS='|' read -r key file ss dur af gain delay <<<"$layer"
    prep "$TMP/layer$i.wav" "$RAW/$key/x/$file" "$ss" "$dur" "$af"
    args+=(-i "$TMP/layer$i.wav")
    fc="$fc[$i]volume=${gain}dB,adelay=${delay}[a$i];"; ins="$ins[a$i]"
    keys="$keys${keys:+ + }$key"; files="$files${files:+ + }$file"
    i=$((i + 1))
  done
  ffmpeg -v error -y "${args[@]}" -filter_complex "${fc}${ins}amix=inputs=$i:normalize=0:duration=longest,$post" \
    -c:a pcm_f32le "$TMP/mix.wav"
  finish_sfx "$TMP/mix.wav" "$id" "$n" "$max" "$fade"
  LIC+=("$id|sfx/${id}_${n}.mp3|$keys|$files")
}

campfire() { # seamless bed: 14 s cut whose last second is equal-power crossfaded into its first second
  local in="$RAW/pd_fire/x/fire.wav" I TP g
  [ -f "$in" ] || die "missing raw file $in (run fetch first)"
  ffmpeg -v error -y -i "$in" -i "$in" -i "$in" -filter_complex \
    "[0]atrim=start=4:end=5,asetpts=PTS-STARTPTS[head];[1]atrim=start=5:end=18,asetpts=PTS-STARTPTS[body];\
[2]atrim=start=18:end=19,asetpts=PTS-STARTPTS[tail];[tail][head]acrossfade=d=1:c1=qsin:c2=qsin[xf];\
[xf][body]concat=n=2:v=0:a=1,highpass=f=50" -ac 1 -ar $SR -c:a pcm_f32le "$TMP/fire.wav"
  read -r I TP <<<"$(measure "$TMP/fire.wav")"
  # the log pops are far above the bed: allow up to 8 dB of limiting on them
  g=$(awk -v t=$BED_LUFS -v i="$I" -v p="$TP" 'BEGIN {g = t - i; m = 7 - p; if (g > m) g = m; printf "%.2f", g}')
  encode_mono "$TMP/fire.wav" "$OUT/sfx/campfire_loop_1.mp3" "$g"
  SFX+=("campfire_loop|sfx/campfire_loop_1.mp3")
  LIC+=("campfire_loop|sfx/campfire_loop_1.mp3|pd_fire|fire.wav (4 s to 19 s)")
}

music_loop() { # id in loop-length-in-source-samples target bpm
  # The source file holds one seamless loop. We build [last 1 s] + loop + [first 1 s] at the source rate,
  # resample that to 44.1 kHz in one go (so the filter never sees the seam), normalise on the loop body,
  # then ship 0.5 s of pre-roll and post-roll around the loop. loopStartSec/loopEndSec therefore sit
  # inside continuous audio: a decoder that does or does not trim the MP3 encoder delay shifts both
  # points equally and the loop stays seamless. Start playback at loopStartSec.
  local id=$1 in=$2 n0=$3 target=$4 bpm=$5 sr0 n I TP g
  [ -f "$in" ] || die "missing raw file $in (run fetch first)"
  sr0=$(ffprobe -v error -select_streams a:0 -show_entries stream=sample_rate -of csv=p=0 "$in")
  n=$(awk -v a="$n0" -v r="$sr0" -v s=$SR 'BEGIN {printf "%d", a * s / r + 0.5}')
  ffmpeg -v error -y -i "$in" -i "$in" -i "$in" -filter_complex \
    "[0]atrim=start_sample=$((n0 - sr0)):end_sample=$n0,asetpts=PTS-STARTPTS[pre];[1]atrim=end_sample=$n0[body];\
[2]atrim=end_sample=$sr0[post];[pre][body][post]concat=n=3:v=0:a=1,aresample=$SR:resampler=soxr:precision=28" \
    -ac 2 -c:a pcm_f32le "$TMP/ext.wav"
  ffmpeg -v error -y -i "$TMP/ext.wav" -af "atrim=start_sample=$SR:end_sample=$((SR + n))" -c:a pcm_f32le "$TMP/body.wav"
  read -r I TP <<<"$(measure "$TMP/body.wav")"
  g=$(awk -v t="$target" -v i="$I" -v p="$TP" 'BEGIN {g = t - i; m = -1 - p; if (g > m) g = m; printf "%.2f", g}')
  ffmpeg -v error -y -i "$TMP/ext.wav" -af "atrim=start_sample=$((SR - PRE)):end_sample=$((SR + n + PRE)),asetpts=PTS-STARTPTS" \
    -c:a pcm_f32le "$TMP/cut.wav"
  encode_stereo "$TMP/cut.wav" "$OUT/music/$id.mp3" "$g"
  MUSIC+=("$id|$bpm|true|$(sec $PRE)|$(sec $((PRE + n)))")
  echo "  $id: loop samples $PRE..$((PRE + n)) at 44.1 kHz (gain ${g} dB from ${I} LUFS)"
}

# ---------------------------------------------------------------- the sounds

build() {
  mkdir -p "$OUT/sfx" "$OUT/music"
  rm -f "$OUT"/sfx/*.mp3 "$OUT"/music/*.mp3
  SFX=(); LIC=(); MUSIC=()
  local id n f

  # Impact families: one per trophy, up to three layer per hit, so each owns its own band and envelope.
  # thunk: dry wooden knocks, low-mid, dulled above 5 kHz
  local dull="highpass=f=60,lowpass=f=5000"
  one impact_thunk 1 rd_bfh bfh1_wood_hit_03.ogg 0 1 "$dull" 0.30 0.10
  one impact_thunk 2 rd_metalwood wood_hit_08.ogg 0 1 "$dull" 0.30 0.10
  one impact_thunk 3 rd_metalwood wood_hit_09.ogg 0 1 "$dull" 0.30 0.10
  one impact_thunk 4 rd_100v2 sfx100v2_wood_hit_02.ogg 0 1 "$dull" 0.30 0.10
  # squish: wet bug squashes with a falling pitch sweep, broadband mid
  n=1; for f in squish_02 squish_03 squish_04 squishsplat_impact; do
    one impact_squish $n ez_squish $f.mp3 0 1 "highpass=f=90" 0.32 0.12; n=$((n + 1)); done
  # crackle: Tesla-coil and stun-gun snaps (noise bursts above 2 kHz), shaped into a fast decay. The raw
  # snaps are sparse needles; a few very short echo taps smear each one into a denser crackle so the
  # family is not buried when it layers with thunk or squish.
  local dense="highpass=f=400,aecho=0.9:0.8:5|9|14|23:0.55|0.45|0.35|0.25"
  one impact_crackle 1 bm_spark continuousspark.wav 0 1 "$dense" 0.22 0.12 12
  one impact_crackle 2 bm_spark spark.wav 0.10 0.30 "$dense" 0.22 0.15 12
  one impact_crackle 3 vh_tiny sfx-cc0/paralyzer-discharge-01.wav 0.200 0.40 "$dense" 0.30 0.22 12
  one impact_crackle 4 vh_tiny sfx-cc0/paralyzer-discharge-02.wav 0.635 0.40 "$dense" 0.30 0.22 12
  # ping: small metal clinks, bright and inharmonic, short ring
  n=1; for f in clink1_0 clink2 clink3; do
    one impact_ping $n bm_metal $f.wav 0 1 "highpass=f=300" 0.30 0.12; n=$((n + 1)); done
  one impact_ping 4 bm_metal bing1.wav 0 1 "highpass=f=300" 0.45 0.25
  # chime: struck bells, tonal and warmer than ping, a little longer (bell_ding1 is left out: its strike
  # click is ~8 dB hotter than its ring, so it could not sit level with the other three)
  n=1; for f in 2 3 4; do
    one impact_chime $n pwl_bell bell_ding$f.wav 0 1 "highpass=f=200" 0.55 0.35; n=$((n + 1)); done

  # Weapons and movement
  one bow_release 1 og_battle battle_sound_effects/Bow.wav 0 1 "highpass=f=120" 0.40 0.15
  one bow_release 2 og_battle battle_sound_effects/Bow.wav 0 1 "highpass=f=120,apad=pad_dur=0.2,rubberband=pitch=1.0905" 0.40 0.15
  one bow_release 3 og_battle battle_sound_effects/Bow.wav 0 1 "highpass=f=120,apad=pad_dur=0.2,rubberband=pitch=0.917" 0.40 0.15
  n=1; for f in swish-10 swish-11 swish-13; do
    one dagger_swish $n ad_swishes swishes/$f.wav 0 1 "highpass=f=200" 0.20 0.06; n=$((n + 1)); done
  # hammer charge: a reversed swing (rising air) over a creak of the haft
  mix hammer_charge 1 0.65 0.04 "highpass=f=80" \
    "og_battle|battle_sound_effects/swish_3.wav|0|1|areverse|0|0" \
    "kenney_rpg|OGG/creak3.ogg|0|1|anull|-8|250"
  mix hammer_charge 2 0.65 0.04 "highpass=f=80" \
    "og_battle|battle_sound_effects/swish_4.wav|0|1|areverse|0|0" \
    "kenney_rpg|OGG/creak1.ogg|0|0.4|anull|-9|100"
  # hammer slam: heavy slam + low body punch + a scatter of stones
  mix hammer_slam 1 0.85 0.30 "highpass=f=35" \
    "rd_100|slam_02.ogg|0|1|anull|0|0" \
    "up_150|01_combat_melee/impact_punch_heavy_000_48kHz_16bit_0.65s_8fb58ba7_s02.wav|0|1|anull|-3|0" \
    "rd_rpg80|stones_04.ogg|0|1|anull|-10|35"
  mix hammer_slam 2 0.85 0.30 "highpass=f=35" \
    "rd_100|slam_03.ogg|0|1|anull|0|0" \
    "up_150|01_combat_melee/impact_punch_heavy_003_48kHz_16bit_0.47s_2546df80_s02.wav|0|1|anull|-3|0" \
    "rd_bfh|bfh1_rock_breaking_03.ogg|0|1|anull|-11|35"
  # dodge: cloth-and-air whooshes with the low thump filtered out
  one dodge 1 og_battle battle_sound_effects/swish_4.wav 0 1 "highpass=f=250" 0.32 0.12
  one dodge 2 og_battle battle_sound_effects/swish_2.wav 0 1 "highpass=f=250" 0.32 0.12
  one dodge 3 rd_100v2 sfx100v2_air_03.ogg 0 1 "highpass=f=250" 0.28 0.12

  # Hurt and death (no voices): enemy hurt is a chitinous beetle click-bite, not a growl
  one player_hurt 1 up_150 01_combat_melee/impact_punch_medium_000_48kHz_16bit_0.36s_bd322da3_s02.wav 0 1 \
    "highpass=f=90,equalizer=f=450:t=q:w=1:g=5,lowpass=f=7000" 0.35 0.12
  one player_hurt 2 up_150 01_combat_melee/impact_punch_medium_002_48kHz_16bit_0.42s_212c5895_s02.wav 0 1 \
    "highpass=f=90,equalizer=f=450:t=q:w=1:g=5,lowpass=f=7000" 0.35 0.12
  one player_hurt 3 up_150 01_combat_melee/impact_punch_heavy_002_48kHz_16bit_0.46s_565485a1_s02.wav 0 1 \
    "highpass=f=90,equalizer=f=450:t=q:w=1:g=5,lowpass=f=7000" 0.35 0.12
  one enemy_hurt 1 ad_rpg "RPG Sound Pack/NPC/beetle/bite-small.wav" 0 1 "highpass=f=200" 0.30 0.10
  one enemy_hurt 2 ad_rpg "RPG Sound Pack/NPC/beetle/bite-small2.wav" 0 1 "highpass=f=200" 0.30 0.10
  one enemy_hurt 3 ad_rpg "RPG Sound Pack/NPC/beetle/bite-small3.wav" 0 1 "highpass=f=200" 0.30 0.10
  # enemy die: a wet pop with a puff of air (soft monsters), a dry crack over a squelch (shelled ones)
  mix enemy_die 1 0.45 0.15 "highpass=f=60" \
    "ez_squish|squishpop.mp3|0|1|anull|0|0" \
    "rd_100v2|sfx100v2_air_03.ogg|0|1|highpass=f=500|-7|20"
  mix enemy_die 2 0.45 0.15 "highpass=f=60" \
    "rd_bfh|bfh1_breaking_02.ogg|0|1|anull|0|0" \
    "rd_mud|mud_11.ogg|0|1|anull|-3|0"
  # telegraph: a dry seed-pod rattle, pushed into 2-6 kHz so it cuts through a busy fight
  n=1; for f in 02 01 03; do
    one telegraph $n vh_access sfx/bottle-pills-shake-$f.wav 0 1 "highpass=f=700,equalizer=f=3500:t=q:w=1:g=3" 0.35 0.08 10
    n=$((n + 1)); done

  # Drop stings, rising: plain kalimba < bright bell < warped vibraphone cascade < orchestral hit + low bell
  one drop_white 1 rk_kalimba kalimba.wav 0 2 "highpass=f=150" 0.95 0.30
  one drop_gold 1 rd_100 bell_01.ogg 0 2 "highpass=f=300" 1.30 0.60
  one drop_violet 1 cm_bellarp 24.wav 0 3 \
    "apad=pad_dur=0.3,rubberband=pitch=0.8909,chorus=0.7:0.9:55:0.4:0.25:2,highpass=f=150" 2.60 0.90
  mix drop_red 1 3.60 1.60 "highpass=f=40" \
    "jj_demo|Juhani Junkala - Adaptive Game Music Demo/Assets/Juhani Junkala - Adaptive Game Music Demo/Stinger.wav|0|4|anull|0|0" \
    "fp_bell|bell.wav|0|2|anull|-4|0"

  # Items, UI, world
  one pickup 1 ad_rpg "RPG Sound Pack/inventory/beads.wav" 0 1 "highpass=f=200" 0.35 0.12 8
  one pickup 2 rd_rpg80 item_stone_04.ogg 0 1 "highpass=f=200" 0.30 0.10
  one socket 1 kenney_rpg OGG/metalLatch.ogg 0 1 "highpass=f=150" 0.25 0.08 8
  one ui_tap 1 vh_access sfx/wood-bowl-hit-wood-spoon-01.wav 0 1 "highpass=f=300" 0.12 0.05
  one ui_back 1 kenney_rpg OGG/bookClose.ogg 0 1 "highpass=f=120" 0.20 0.06
  mix door_seal 1 0.80 0.30 "highpass=f=40" \
    "rd_100v2|sfx100v2_door_03.ogg|0|1|anull|0|0" \
    "rd_metalwood|metal_slam_01.ogg|0|1|anull|-6|15"
  one door_open 1 bb_stonedoor stone_door.ogg 0 2 "highpass=f=40" 1.30 0.45
  campfire
  # stairs: four footsteps going down, each further away, with a little cave echo
  mix stairs 1 1.60 0.30 "aecho=0.8:0.5:90:0.25,lowpass=f=6000" \
    "kenney_rpg|OGG/footstep00.ogg|0|0.3|anull|0|0" \
    "kenney_rpg|OGG/footstep06.ogg|0|0.3|anull|-2|300" \
    "kenney_rpg|OGG/footstep01.ogg|0|0.3|lowpass=f=4500|-4|610" \
    "kenney_rpg|OGG/footstep08.ogg|0|0.3|lowpass=f=3200|-6|930"

  # ---------------------------------------------------------------- music
  echo "music:"
  # explore: the composer's own 32-bar loop at 100 BPM (76.8 s = 3686400 samples at 48 kHz)
  music_loop hollows_explore "$RAW/m_lonely/x/lonely_echoes_loop_0.flac" 3686400 $MUSIC_LUFS 100
  # combat layer: a 2-bar tom loop at 100 BPM (4.8 s = 211680 samples), its decay folded back onto the
  # start, tiled 16x to the explore loop's exact length so the two stay locked bar for bar
  local drum="$RAW/m_prehist/x/select.wav"
  [ -f "$drum" ] || die "missing raw file $drum (run fetch first)"
  ffmpeg -v error -y -i "$drum" -i "$drum" -filter_complex \
    "[0]atrim=end_sample=211680[m];[1]atrim=start_sample=211680,asetpts=PTS-STARTPTS[t];[m][t]amix=inputs=2:normalize=0:duration=first" \
    -c:a pcm_f32le "$TMP/bar2.wav"
  ffmpeg -v error -y -stream_loop 15 -i "$TMP/bar2.wav" -c:a pcm_f32le "$TMP/drums.wav"
  music_loop hollows_combat "$TMP/drums.wav" 3386880 $COMBAT_LUFS 100
  # boss: seamless loop as published, 90 bars at 175 BPM = 5443200 samples (the file carries 1 extra sample)
  music_loop boss "$RAW/m_jjboss/x/Juhani Junkala - Epic Boss Battle [Seamlessly Looping].wav" 5443200 $MUSIC_LUFS 175
  # camp: the composer's loop file, used at its exact length (4895976 samples at 48 kHz, 34 bars at 80 BPM)
  music_loop camp "$RAW/m_home/x/a_place_i_call_home_loop.flac" 4895976 $MUSIC_LUFS 80
  # relic swell: a steel tongue drum ring that blooms in over a second; one-shot
  local I TP g swell="$RAW/rk_mystery/x/mystery_sting.ogg"
  [ -f "$swell" ] || die "missing raw file $swell (run fetch first)"
  ffmpeg -v error -y -i "$swell" -af "areverse,silenceremove=start_periods=1:start_threshold=-60dB,areverse,afade=t=in:d=0.005" \
    -ac 2 -ar $SR -c:a pcm_f32le "$TMP/swell.wav"
  read -r I TP <<<"$(measure "$TMP/swell.wav")"
  g=$(awk -v t=$MUSIC_LUFS -v i="$I" -v p="$TP" 'BEGIN {g = t - i; m = -1 - p; if (g > m) g = m; printf "%.2f", g}')
  encode_stereo "$TMP/swell.wav" "$OUT/music/relic_swell.mp3" "$g"
  MUSIC+=("relic_swell|null|false|0|$(sec "$(samples "$TMP/swell.wav")")")

  write_manifest
  write_licenses
  echo "sfx: $(cat "$OUT"/sfx/*.mp3 | wc -c | tr -d ' ') bytes in ${#SFX[@]} files (budget 2 MB)"
  echo "music: $(cat "$OUT"/music/*.mp3 | wc -c | tr -d ' ') bytes (budget 6 MB)"
}

write_manifest() {
  local m="$OUT/manifest.json" e id rel prev="" first=1 bpm loop a b
  {
    printf '{\n  "sfx": {'
    for e in "${SFX[@]}"; do
      id=${e%%|*}; rel=${e#*|}
      if [ "$id" != "$prev" ]; then
        [ -n "$prev" ] && printf '],'
        printf '\n    "%s": [' "$id"; first=1; prev=$id
      fi
      [ $first = 1 ] || printf ', '
      printf '"%s"' "$rel"; first=0
    done
    printf ']\n  },\n  "music": {'
    first=1
    for e in "${MUSIC[@]}"; do
      IFS='|' read -r id bpm loop a b <<<"$e"
      [ $first = 1 ] || printf ','
      printf '\n    "%s": { "file": "music/%s.mp3", "bpm": %s, "loop": %s, "loopStartSec": %s, "loopEndSec": %s }' \
        "$id" "$id" "$bpm" "$loop" "$a" "$b"
      first=0
    done
    printf '\n  }\n}\n'
  } > "$m"
}

add_once() { # list item -> list with item appended (<br>-separated) unless already present
  case "<br>$1<br>" in *"<br>$2<br>"*) echo "$1" ;; *) echo "$1${1:+<br>}$2" ;; esac
}

write_licenses() {
  local l="$OUT/LICENSES.md" e id rel keys files k pages packs authors
  {
    echo "# Audio licences"
    echo
    echo "Every shipped file is built only from sources released under **CC0 1.0** (Creative Commons Zero, public"
    echo "domain dedication), as stated on each source page below. Files are trimmed, filtered, layered and"
    echo "loudness-normalised by \`tools/audio/process.sh\`, which also regenerates this table. Credit is not"
    echo "required by CC0; it is given here so the sources can be found again."
    echo
    echo "| Sound id | File | Source page | Original file / pack | Author | Licence |"
    echo "| --- | --- | --- | --- | --- | --- |"
    for e in "${LIC[@]}"; do
      IFS='|' read -r id rel keys files <<<"$e"
      pages=""; packs=""; authors=""
      for k in $(echo "$keys" | tr -d '+'); do
        pages=$(add_once "$pages" "$(pack_field "$k" 3)")
        packs=$(add_once "$packs" "$(pack_field "$k" 4)")
        authors=$(add_once "$authors" "$(pack_field "$k" 5)")
      done
      echo "| \`$id\` | \`$rel\` | $pages | \`$(echo "$files" | sed 's/ + /`<br>`/g')\`<br>($packs) | $authors | CC0 1.0 |"
    done
    for e in "${MUSIC[@]}"; do
      id=${e%%|*}
      case $id in
        hollows_explore) keys=m_lonely; files="lonely_echoes_loop_0.flac" ;;
        hollows_combat) keys=m_prehist; files="select.wav" ;;
        boss) keys=m_jjboss; files="Juhani Junkala - Epic Boss Battle [Seamlessly Looping].wav" ;;
        camp) keys=m_home; files="a_place_i_call_home_loop.flac" ;;
        relic_swell) keys=rk_mystery; files="mystery_sting.ogg" ;;
      esac
      echo "| \`$id\` | \`music/$id.mp3\` | $(pack_field $keys 3) | \`$files\`<br>($(pack_field $keys 4)) | $(pack_field $keys 5) | CC0 1.0 |"
    done
    echo
    echo "## Notes"
    echo
    echo "- *Battle Sound Effects* (artisticdude, uploaded by Ogrebane) is offered under several licences on its page"
    echo "  (CC-BY 3.0, CC-BY-SA 3.0, GPL 2.0/3.0 and CC0); it is used here under the CC0 option."
    echo "- The \`impact_punch_*_s02.wav\` files come from Kenney's *Impact Sounds*, taken from the *150 Combat Sound"
    echo "  Effects* compilation: its page states CC0 and its bundled LICENSES.txt lists Kenney's Impact Sounds"
    echo "  (kenney.nl/assets/impact-sounds) as CC0 1.0."
    echo "- \`Stinger.wav\` is the stinger inside the *Adaptive Game Music Demo* archive on Juhani Junkala's"
    echo "  *Interactive JRPG music in FMOD Studio* page (CC0)."
    echo "- cynicmusic (Bell Arpeggio 24) asks for an optional courtesy credit; CC0 does not require it."
    echo "- No shipped file contains speech or a recognisable human voice: creature reactions use beetle bites,"
    echo "  wet pops and cracks rather than vocal growls."
  } > "$l"
}

# ---------------------------------------------------------------- entry point

[ $# -eq 2 ] || die "usage: process.sh fetch|build RAW_DIR"
RAW="$(cd "$2" 2>/dev/null && pwd)" || die "RAW_DIR $2 does not exist"
case "$RAW/" in "$(cd "$HERE/../.." && pwd)/"*) die "RAW_DIR must be outside the repo" ;; esac
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
case $1 in
  fetch) fetch ;;
  build) build ;;
  *) die "usage: process.sh fetch|build RAW_DIR" ;;
esac
