#!/usr/bin/env bash
# Regenerates every raster brand asset from the SVG masters in public/brand/.
# Needs: rsvg-convert, ImageMagick (magick); iconutil on macOS for the .icns.
set -euo pipefail
cd "$(dirname "$0")/.."
R=rsvg-convert; I=public/icons; T=$(mktemp -d)
mkdir -p "$I" desktop/build
$R public/brand/logo-icon.svg -w 192 -h 192 -o $I/icon-192.png
$R public/brand/logo-icon.svg -w 512 -h 512 -o $I/icon-512.png
$R public/brand/logo-icon.svg -w 1024 -h 1024 -o desktop/build/icon.png
$R public/brand/logo-icon.svg -w 380 -h 380 -o $T/mask.png
magick -size 512x512 xc:'#0D1017' $T/mask.png -gravity center -composite $I/icon-maskable-512.png
$R public/brand/logo-icon.svg -w 150 -h 150 -o $T/apple.png
magick -size 180x180 xc:'#0D1017' $T/apple.png -gravity center -composite $I/apple-touch-icon.png
for s in 16 32 48; do $R public/brand/favicon.svg -w $s -h $s -o $T/fav$s.png; done
magick $T/fav16.png $T/fav32.png $T/fav48.png public/favicon.ico
for s in 16 24 32 48 64 128 256; do $R public/brand/logo-icon.svg -w $s -h $s -o $T/ico$s.png; done
magick $T/ico16.png $T/ico24.png $T/ico32.png $T/ico48.png $T/ico64.png $T/ico128.png $T/ico256.png desktop/build/icon.ico
if command -v iconutil >/dev/null; then
  S=$T/tcs.iconset; mkdir $S
  for s in 16 32 128 256 512; do
    $R public/brand/logo-icon.svg -w $s -h $s -o $S/icon_${s}x${s}.png
    $R public/brand/logo-icon.svg -w $((s*2)) -h $((s*2)) -o $S/icon_${s}x${s}@2x.png
  done
  iconutil -c icns $S -o desktop/build/icon.icns
fi
(cd public/brand && $R og-image.svg -o ../og-image.png)
cp public/brand/logo-icon.svg public/icons/icon.svg; cp public/brand/favicon.svg public/favicon.svg
echo "Brand assets regenerated."
