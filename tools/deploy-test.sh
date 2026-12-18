#!/usr/bin/env bash
# Push the current working tree to Barknard/excavate-test (GitHub Pages) as a new playtest build.
# Usage: tools/deploy-test.sh "what changed"
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${TEST_REPO_DIR:-$HOME/Barknard/excavate-test}"
[ -d "$DEST/.git" ] || git clone https://github.com/Barknard/excavate-test.git "$DEST"
cd "$DEST" && git pull -q --ff-only origin main 2>/dev/null || true
rsync -a --delete --exclude .git --exclude .agents --exclude tools --exclude '*.md' "$SRC/" "$DEST/"
N=$(( $(git -C "$DEST" rev-list --count HEAD 2>/dev/null || echo 0) + 1 ))
MSG="${1:-update}"
SAFE_MSG="${MSG//\'/}"
printf "export const BUILD = 'b%s';\nexport const BUILD_LABEL = 'Test build %s: %s';\n" "$N" "$N" "$SAFE_MSG" > "$DEST/src/version.js"
sed -i "s/const CACHE = '[^']*'/const CACHE = 'excavate-test-$N'/" "$DEST/sw.js"   # new cache name so devices pick up the build
echo "test build $N: ${1:-update}" > "$DEST/BUILD.txt"
git add -A && git commit -qm "Test build $N: ${1:-update}" && git push -q origin HEAD:main
echo "Deployed test build $N -> https://barknard.github.io/excavate-test/"
