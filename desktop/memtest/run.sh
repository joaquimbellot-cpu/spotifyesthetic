#!/bin/bash
# Memory test for the desktop app (developers only; needs ffmpeg and, without a
# screen, xvfb-run). Builds nothing: run `npm run web` in desktop/ first.
#   ./memtest/run.sh <tag> [MT_SONGS=30] [MT_SHOTS=1 for screenshots] [MT_DUMP=1 for a memory-infra trace]
# Results: memtest/out/memory-<tag>.json, and a line per sample on the console.
set -e -o pipefail # so a failed run does not end with the success of grep
HERE=$(cd "$(dirname "$0")" && pwd)
MEDIA=$HERE/media
if [ ! -f "$MEDIA/v1080.webm" ]; then
  mkdir -p "$MEDIA"
  for r in 1920x1080:2500k 1280x720:1500k 854x480:750k 640x360:400k; do
    s=${r%%:*}; b=${r##*:}; h=${s##*x}
    ffmpeg -loglevel error -y -f lavfi -i testsrc2=size=$s:rate=30 -t 20 -c:v libvpx-vp9 -b:v $b -deadline realtime -cpu-used 8 "$MEDIA/v$h.webm"
  done
  ffmpeg -loglevel error -y -f lavfi -i "sine=frequency=440:duration=30" -c:a libopus "$MEDIA/a.webm"
  for i in 0 1 2 3 4 5; do
    ffmpeg -loglevel error -y -f lavfi -i "mandelbrot=size=640x640:start_scale=$((i+1)):rate=1" -frames:v 1 "$MEDIA/art$i-640.jpg"
    for s in 300 64; do ffmpeg -loglevel error -y -i "$MEDIA/art$i-640.jpg" -vf scale=$s:$s "$MEDIA/art$i-$s.jpg"; done
  done
fi
# A fresh profile each run, so nothing is cached from the last one. It is removed
# at the end by its own name, never as $HOME, which could be the real one.
PROFILE=$(mktemp -d)
trap 'rm -rf "$PROFILE"' EXIT
export HOME=$PROFILE
export MT_TAG=${1:-run}
ELECTRON=$HERE/../node_modules/electron/dist/electron
RUN=( "$ELECTRON" "$HERE/run.cjs" )
[ "$(id -u)" = 0 ] && RUN+=( --no-sandbox )
if [ -z "$DISPLAY" ]; then RUN=( xvfb-run -a -s "-screen 0 1920x1080x24" "${RUN[@]}" ); fi
"${RUN[@]}" 2>&1 | grep --line-buffered "\[mt\]"
