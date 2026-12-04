#!/bin/sh
# Put your photos on the Fire TV for Settings › Appearance: photos/in for the Photo reel,
# photos/wallpaper for Wallpaper (full screen).
#   sh scripts/photos.sh            (uses the photos in photos/in)
#
# A photo re-framed by Gemini (tools/photo_ai.py, or saved by hand from gemini.google.com) goes in
# photos/ai with the same name; it's used instead of the original in photos/in.
#
# Each photo is turned into two layers on this Mac (tools/photo_pop.swift: the people cut out,
# the rest blurred), then copied into TV Home's own folder on the stick. The TV keeps exactly
# what's in photos/in (up to 10, by name); photos/ is never committed.
set -e
cd "$(dirname "$0")/.."
ADB="${ANDROID_HOME:-$HOME/.local/android-sdk}/platform-tools/adb"
# the stick's address: FIRETV_IP=... in .env.local (never committed), or on the command line
[ -z "$FIRETV_IP" ] && [ -f .env.local ] && FIRETV_IP=$(sed -n 's/^FIRETV_IP=//p' .env.local | tr -d '"\r')
IP="${FIRETV_IP:?put FIRETV_IP=<the Fire TV address> in .env.local}"
DEST=/sdcard/Android/data/com.tvhome.app/files/photos
WALL=/sdcard/Android/data/com.tvhome.app/files/wallpaper

rm -rf photos/out photos/.pick && mkdir -p photos/out photos/.pick
for f in photos/in/*; do
  [ -f "$f" ] || continue
  base=$(basename "${f%.*}")
  ai=$(ls photos/ai/"$base".* 2>/dev/null | head -1)
  cp "${ai:-$f}" photos/.pick/
done
swift tools/photo_pop.swift photos/.pick photos/out "$@"
rm -rf photos/.pick
# full-screen wallpapers (Settings > Appearance > Wallpaper) from photos/wallpaper
mkdir -p photos/out/wallpaper
if ls photos/wallpaper/* >/dev/null 2>&1; then swift tools/photo_pop.swift photos/wallpaper photos/out/wallpaper --wallpaper; fi

"$ADB" connect "$IP:5555" >/dev/null
export ANDROID_SERIAL="$IP:5555"
"$ADB" shell "rm -rf $DEST $WALL && mkdir -p $DEST $WALL"
n=0
for bg in photos/out/*.bg.jpg; do
  [ -e "$bg" ] || continue
  [ $n -lt 10 ] || { echo "only the first 10 photos are used"; break; }
  name=${bg%.bg.jpg}
  "$ADB" push "$bg" $DEST/ >/dev/null
  [ -e "$name.subject.png" ] && "$ADB" push "$name.subject.png" $DEST/ >/dev/null
  n=$((n + 1))
done
w=0
for bg in photos/out/wallpaper/*.bg.jpg; do
  [ -e "$bg" ] || continue
  [ $w -lt 10 ] || break
  "$ADB" push "$bg" $WALL/ >/dev/null
  w=$((w + 1))
done
echo "$n photo(s) and $w wallpaper(s) on the TV. Open TV Home (or press Home) to see them."
