#!/bin/sh
# Copy a version of this project into the shareable template repo, with none of this repo's history
# (old commits here once held personal pictures). Each run adds one commit there; a release is also
# tagged v<version>.
#   sh scripts/publish-template.sh            (main)
#   sh scripts/publish-template.sh dev        (any branch, tag or commit)
# The template repo: TEMPLATE_REPO=owner/name in .env.local (default: <your GitHub user>/tv-home-template).
set -e
cd "$(dirname "$0")/.."
REF="${1:-main}"
[ -z "$TEMPLATE_REPO" ] && [ -f .env.local ] && TEMPLATE_REPO=$(sed -n 's/^TEMPLATE_REPO=//p' .env.local | tr -d '"\r')
TEMPLATE_REPO="${TEMPLATE_REPO:-$(gh api user -q .login)/tv-home-template}"

VERSION=$(git show "$REF:package.json" | sed -n 's/.*"version": "\(.*\)".*/\1/p' | head -1)
SHA=$(git rev-parse --short "$REF")
RELEASE=$(git tag --points-at "$REF" | grep -x "v$VERSION" || true)

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
if gh repo view "$TEMPLATE_REPO" >/dev/null 2>&1; then
  gh repo clone "$TEMPLATE_REPO" "$WORK/repo" -- -q
else
  gh repo create "$TEMPLATE_REPO" --private --description "TV Home: a home screen for smart TVs (template)" >/dev/null
  mkdir "$WORK/repo" && git -C "$WORK/repo" init -q -b main
  git -C "$WORK/repo" remote add origin "https://github.com/$TEMPLATE_REPO.git"
fi

# replace everything with the files at REF, minus this machine's own settings
find "$WORK/repo" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
git archive "$REF" | tar -x -C "$WORK/repo"
rm -rf "$WORK/repo/.claude"

cd "$WORK/repo"
# commits there show only your GitHub name and its private noreply address, not this computer's
LOGIN=$(gh api user -q .login)
git config user.name "$LOGIN"
git config user.email "$(gh api user -q .id)+$LOGIN@users.noreply.github.com"
git add -A
if [ -n "$RELEASE" ] && git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then
  echo "v$VERSION is already in the template."
  exit 0
fi
if git diff --cached --quiet && [ -z "$RELEASE" ]; then
  echo "Template already matches $REF."
  exit 0
fi
if [ -n "$RELEASE" ]; then MSG="TV Home $VERSION"; else MSG="TV Home $VERSION (work in progress, $SHA)"; fi
# a release always gets its own commit and tag, even when the files were already published
git commit -q --allow-empty -m "$MSG"
[ -n "$RELEASE" ] && git tag "v$VERSION"
git push -q origin HEAD:main --tags
echo "Published $MSG to https://github.com/$TEMPLATE_REPO"
# a release: GitHub builds the TV app for it (.github/workflows/release.yml). The tag push should
# start that, but doesn't always, so start it by hand if nothing has started after half a minute.
if [ -n "$RELEASE" ] && [ -f .github/workflows/release.yml ]; then
  sleep 30
  if [ "$(gh run list --repo "$TEMPLATE_REPO" --workflow release.yml --limit 5 --json headBranch -q "[.[] | select(.headBranch == \"v$VERSION\")] | length")" = 0 ]; then
    gh workflow run release.yml --repo "$TEMPLATE_REPO" --ref main -f tag="v$VERSION"
  fi
  echo "GitHub is building the TV app: https://github.com/$TEMPLATE_REPO/actions"
fi
