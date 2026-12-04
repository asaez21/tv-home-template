#!/bin/sh
# One-time setup so your TVs can update themselves from GitHub (Settings › About).
#   sh scripts/setup-updates.sh [owner/repo]      (default: <your GitHub user>/tv-home-template)
#
# 1. Makes the key that signs every TV Home you build: personal/tvhome-release.jks (never committed),
#    its password in .env.local. Keep a copy of both somewhere safe: without them your TVs can't
#    take updates, and installing a build signed by a new key means removing TV Home first.
# 2. Puts that key in the repo's GitHub secrets, so GitHub can build signed releases
#    (.github/workflows/release.yml) whenever a v<version> tag is pushed.
# 3. Writes UPDATE_REPO to .env.local, so the TV app you build here looks there for updates.
# The repo must be public for TVs to download from it.
set -e
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-$HOME/.local/jdk-21/Contents/Home}"
KEY=personal/tvhome-release.jks
REPO="${1:-$(sed -n 's/^UPDATE_REPO=//p' .env.local 2>/dev/null | tr -d '"\r')}"
REPO="${REPO:-$(gh api user -q .login)/tv-home-template}"
touch .env.local

PASS=$(sed -n 's/^TVHOME_KEYSTORE_PASSWORD=//p' .env.local | tr -d '"\r')
if [ ! -f "$KEY" ]; then
  [ -n "$PASS" ] || PASS=$(openssl rand -hex 24)
  mkdir -p personal
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KEY" -alias tvhome -keyalg RSA -keysize 4096 -validity 36500 \
    -storepass "$PASS" -keypass "$PASS" -dname "CN=TV Home" >/dev/null 2>&1
  echo "Made the signing key: $KEY (back it up, with TVHOME_KEYSTORE_PASSWORD from .env.local)"
fi
[ -n "$PASS" ] || { echo "TVHOME_KEYSTORE_PASSWORD is missing from .env.local for $KEY"; exit 1; }

# .env.local: keep everything else, (re)write these two
grep -v '^TVHOME_KEYSTORE_PASSWORD=\|^UPDATE_REPO=' .env.local > .env.local.tmp || true
printf 'TVHOME_KEYSTORE_PASSWORD=%s\nUPDATE_REPO=%s\n' "$PASS" "$REPO" >> .env.local.tmp
mv .env.local.tmp .env.local

base64 < "$KEY" | tr -d '\n' | gh secret set TVHOME_KEYSTORE_BASE64 --repo "$REPO"
printf '%s' "$PASS" | gh secret set TVHOME_KEYSTORE_PASSWORD --repo "$REPO"
echo "GitHub ($REPO) can now build signed releases; TVs built here will update from it."
[ "$(gh repo view "$REPO" --json visibility -q .visibility)" = PUBLIC ] || echo "Note: $REPO is private, so TVs can't download from it until it's public."
