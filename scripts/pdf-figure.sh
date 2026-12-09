#!/usr/bin/env bash
# Convert a one-page PDF figure into a web-ready WebP.
#
# A PDF cannot go straight into an <img>: browsers will not render one there,
# so a figure exported from Keynote or Illustrator has to be rasterised first.
# This prints the aspect ratio at the end, which is the number the frame's
# ratio-* class in site.css has to match or the figure will letterbox.
#
#   scripts/pdf-figure.sh "static/pdf/Environment figure.pdf" static/images/environments.webp
#   WIDTH=2400 QUALITY=90 scripts/pdf-figure.sh in.pdf out.webp
set -euo pipefail

src=${1:?usage: pdf-figure.sh <in.pdf> <out.webp>}
dst=${2:?usage: pdf-figure.sh <in.pdf> <out.webp>}
width=${WIDTH:-1800}
quality=${QUALITY:-88}

command -v pdftoppm >/dev/null || { echo "pdftoppm not found. brew install poppler" >&2; exit 1; }
command -v magick   >/dev/null || { echo "magick not found. brew install imagemagick" >&2; exit 1; }
[ -f "$src" ] || { echo "no such file: $src" >&2; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

pdftoppm -r 300 -png -singlefile -scale-to-x "$width" -scale-to-y -1 "$src" "$tmp/page"
mkdir -p "$(dirname "$dst")"
magick "$tmp/page.png" -quality "$quality" -define webp:method=6 "$dst"

w=$(magick identify -format "%w" "$dst")
h=$(magick identify -format "%h" "$dst")
printf '\n%s\n' "$dst"
printf '  %s x %s px, %s\n' "$w" "$h" "$(du -h "$dst" | cut -f1 | tr -d ' ')"
printf '  aspect %s — frame needs aspect-ratio: %s / %s\n' \
  "$(awk -v a="$w" -v b="$h" 'BEGIN{printf "%.3f", a/b}')" "$w" "$h"
