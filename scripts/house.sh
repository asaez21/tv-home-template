#!/bin/sh
# Put your own "My house" pictures on the Fire TV: personal/house/home-{sunny,rain,snow}.webp
# (see prompts/README.md). They're kept next to the app, not inside it, so updates from GitHub
# (which only carry the sample house) keep showing your house. scripts/firetv.sh runs this too.
#   sh scripts/house.sh
set -e
cd "$(dirname "$0")/.."
ADB="${ANDROID_HOME:-$HOME/.local/android-sdk}/platform-tools/adb"
[ -z "$FIRETV_IP" ] && [ -f .env.local ] && FIRETV_IP=$(sed -n 's/^FIRETV_IP=//p' .env.local | tr -d '"\r')
IP="${FIRETV_IP:?put FIRETV_IP=<the Fire TV address> in .env.local}"
DEST=/sdcard/Android/data/com.tvhome.app/files/house
for m in sunny rain snow; do
  [ -f "personal/house/home-$m.webp" ] || { echo "personal/house/home-$m.webp is missing: the TV keeps the sample house"; exit 1; }
done
"$ADB" connect "$IP:5555" >/dev/null
export ANDROID_SERIAL="$IP:5555"
"$ADB" shell "mkdir -p $DEST"
for m in sunny rain snow; do "$ADB" push "personal/house/home-$m.webp" "$DEST/" >/dev/null; done
echo "Your house is on the TV."
