#!/bin/sh
# Build the web app, package it as an Android TV app and install it on the Fire TV.
#   sh scripts/firetv.sh
set -e
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/node/bin:$PATH"
export JAVA_HOME="${JAVA_HOME:-$HOME/.local/jdk-21/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/.local/android-sdk}"
ADB="$ANDROID_HOME/platform-tools/adb"
# the stick's address: FIRETV_IP=... in .env.local (never committed), or on the command line
[ -z "$FIRETV_IP" ] && [ -f .env.local ] && FIRETV_IP=$(sed -n 's/^FIRETV_IP=//p' .env.local | tr -d '"\r')
IP="${FIRETV_IP:?put FIRETV_IP=<the Fire TV address> in .env.local}"

npm run build
npx cap copy android
(cd android && ./gradlew assembleDebug --console=plain -q)
"$ADB" connect "$IP:5555"
ANDROID_SERIAL="$IP:5555" "$ADB" install -r android/app/build/outputs/apk/debug/app-debug.apk
# let the app read the streaming apps' recommendations (for "Recommended for you")
ANDROID_SERIAL="$IP:5555" "$ADB" shell cmd notification allow_listener com.tvhome.app/com.tvhome.app.RecsListener || true
# make the remote's Home button (and power-on) open TV Home: turn on the HomeWatcher helper,
# keeping any other accessibility services that are already on
HELPER=com.tvhome.app/com.tvhome.app.HomeWatcher
ON=$(ANDROID_SERIAL="$IP:5555" "$ADB" shell settings get secure enabled_accessibility_services | tr -d '\r')
case "$ON" in
  *"$HELPER"*) ;;
  ""|null) ANDROID_SERIAL="$IP:5555" "$ADB" shell settings put secure enabled_accessibility_services "$HELPER" ;;
  *) ANDROID_SERIAL="$IP:5555" "$ADB" shell settings put secure enabled_accessibility_services "$ON:$HELPER" ;;
esac
ANDROID_SERIAL="$IP:5555" "$ADB" shell settings put secure accessibility_enabled 1
# and let TV Home switch that helper back on by itself if Android ever turns it off (force-stop)
ANDROID_SERIAL="$IP:5555" "$ADB" shell pm grant com.tvhome.app android.permission.WRITE_SECURE_SETTINGS || true
ANDROID_SERIAL="$IP:5555" "$ADB" shell am start -n com.tvhome.app/.MainActivity
