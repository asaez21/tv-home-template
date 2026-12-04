#!/bin/sh
# Moves a TV over to your TV Home key (scripts/setup-updates.sh), once. Android won't let an app
# signed with one key replace one signed with another, so TV Home has to come off the TV first:
# this saves its settings and photos, removes it, installs the newly signed one and puts them back.
# Only works when the TV has a test build from scripts/firetv.sh (the backup needs one).
#   sh scripts/switch-key.sh
set -e
cd "$(dirname "$0")/.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/.local/android-sdk}"
ADB="$ANDROID_HOME/platform-tools/adb"
[ -z "$FIRETV_IP" ] && [ -f .env.local ] && FIRETV_IP=$(sed -n 's/^FIRETV_IP=//p' .env.local | tr -d '"\r')
IP="${FIRETV_IP:?put FIRETV_IP=<the Fire TV address> in .env.local}"
[ -f personal/tvhome-release.jks ] || { echo "No key yet: run sh scripts/setup-updates.sh first"; exit 1; }
APP=com.tvhome.app
FILES=/sdcard/Android/data/$APP/files
BACKUP="personal/tv-backup-$(date +%Y%m%d-%H%M%S)"

"$ADB" connect "$IP:5555" >/dev/null
export ANDROID_SERIAL="$IP:5555"

echo "Saving TV Home's settings and photos to $BACKUP"
mkdir -p "$BACKUP"
# settings and layout live in the app's private folder (the web view's storage)
"$ADB" exec-out run-as $APP tar cf - app_webview shared_prefs > "$BACKUP/app.tar"
tar tf "$BACKUP/app.tar" | grep -q '^app_webview/' || { echo "Couldn't read TV Home's settings (is it a test build?). Nothing was changed."; exit 1; }
# photos, wallpapers and your house pictures
"$ADB" pull "$FILES" "$BACKUP/files" >/dev/null 2>&1 || mkdir -p "$BACKUP/files"
echo "Saved: $(tar tf "$BACKUP/app.tar" | wc -l | tr -d ' ') settings files, $(find "$BACKUP/files" -type f | wc -l | tr -d ' ') pictures"

echo "Removing the old TV Home and installing the new one"
"$ADB" uninstall $APP >/dev/null
NO_LAUNCH=1 sh scripts/firetv.sh

echo "Putting the settings and photos back"
"$ADB" shell am force-stop $APP
# unpacked on the TV itself (piping into run-as from this computer quietly does nothing);
# -o: the files take the new app's owner
"$ADB" push "$BACKUP/app.tar" /data/local/tmp/tvhome-app.tar >/dev/null
"$ADB" shell "cat /data/local/tmp/tvhome-app.tar | run-as $APP sh -c 'rm -rf app_webview shared_prefs && tar xof -'"
"$ADB" shell rm -f /data/local/tmp/tvhome-app.tar
"$ADB" shell run-as $APP ls app_webview >/dev/null 2>&1 || { echo "Couldn't put the settings back; they're saved in $BACKUP/app.tar"; exit 1; }
"$ADB" shell "mkdir -p $FILES"
for d in "$BACKUP"/files/*; do [ -e "$d" ] && "$ADB" push "$d" "$FILES/" >/dev/null; done
# firetv.sh set up the Home button helper; force-stop turned it off, so set it up again
NO_BUILD=1 sh scripts/firetv.sh
echo "Done. The backup stays in $BACKUP (delete it once the TV looks right)."
