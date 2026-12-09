#!/usr/bin/env bash
# Re-encode a source recording into a web-friendly H.264 MP4.
#
#   scripts/encode.sh raw.mov static/videos/vr_pov.mp4        # silent (default)
#   scripts/encode.sh raw.mov static/videos/overview.mp4 audio # keep the audio track
#   MAXW=1920 scripts/encode.sh in.mp4 out.mp4                # allow full width
#   CRF=22 scripts/encode.sh in.mp4 out.mp4                   # higher quality
#   CROP=1280:1080:278:0 scripts/encode.sh in.mp4 out.mp4     # w:h:x:y, before scaling
#
# yuv420p and +faststart are what make the file play in Safari and start before
# it has fully downloaded.
#
# Recordings come off the capture tool at 1080p and 20 Mbps, which is far more
# than any frame on this page renders at, so anything wider than MAXW is scaled
# down. Nothing here is displayed above about 960 px, and 1280 leaves headroom
# for retina. Audio is dropped unless asked for, because every player on the
# page except the overview video is muted.
set -euo pipefail

in=${1:?usage: encode.sh <input> <output.mp4> [audio]}
out=${2:?usage: encode.sh <input> <output.mp4> [audio]}
audio=${3:-silent}
crf=${CRF:-24}
maxw=${MAXW:-1280}
crop=${CROP:-}

# Crop first so MAXW applies to what is actually kept. Never upscale, keep the
# aspect, and land on even dimensions for yuv420p.
args=(-vcodec libx264 -profile:v high -crf "$crf" -preset slow -pix_fmt yuv420p
      -movflags +faststart
      -vf "${crop:+crop=$crop,}scale='min($maxw,iw)':-2:flags=lanczos")

if [ "$audio" = "audio" ]; then
  args+=(-acodec aac -b:a 128k)
else
  args+=(-an)
fi

mkdir -p "$(dirname "$out")"
ffmpeg -y -i "$in" "${args[@]}" "$out"

echo
ls -lh "$out"
