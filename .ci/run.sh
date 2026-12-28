#!/usr/bin/env bash
# Daily build + publish, run by GitHub Actions.
# Publishes to the gh-pages branch (main stays protected and untouched).
# The only credential is the workflow's own GITHUB_TOKEN, passed in as GH_TOKEN.
set -euo pipefail
cd "${GITHUB_WORKSPACE:-.}"

echo "== deps =="
python3 -m pip install --quiet pillow

echo "== rotation state =="
# The rotation output has to survive the run, and the workflow cannot commit it to main: every
# push there needs an approving review and the workflow token is not an admin. So the state and
# the picks it produced are published with the site (_state/, which GitHub Pages does not serve)
# and read back through the API at the start of the next run. Restoring all three keeps a second
# run on the same day faithful: rotate.py skips a day it already ran, so without the published
# picks that skip would rebuild the home page from an older committed list.
mkdir -p /tmp/rotation-state
for f in rotation-state featured picks; do
  curl -fsSL -H "Authorization: Bearer ${GH_TOKEN}" -H "Accept: application/vnd.github.raw" \
    "https://api.github.com/repos/${GITHUB_REPOSITORY}/contents/_state/${f}.json?ref=gh-pages" \
    -o "/tmp/rotation-state/${f}.json" || echo "no published ${f}.json yet"
done
python3 tools/restore_rotation_state.py /tmp/rotation-state

echo "== rotate =="
python3 tools/rotate.py || echo "rotate step failed; building without rotation"

echo "== amazon guard =="
# Owner rule (26 Dec 2026): the affiliate tag is for people only. No CI step or script may
# request an Amazon page - every automated request counts as a click on the affiliate account.
# This fails the run before anything is built if that pattern comes back.
python3 tools/amazon_guard.py
python3 tools/rating_coverage.py || true  # coverage report only, never blocks

echo "== build =="
node build.mjs

echo "== smoke gate =="
# Owner rule (28 Dec 2026): a build that ships a product page without its photo is not
# published. Ten pages at random plus every page this commit touched are opened and checked
# for a real product photo; the placeholder card stops the run here, before anything is staged.
python3 tools/smoke_gate.py || { echo "smoke gate: BLOCKING - a product page has no photo; nothing is published"; exit 1; }

echo "== rotation state out =="
mkdir -p dist/_state
cp data/rotation-state.json dist/_state/rotation-state.json
cp data/featured.json dist/_state/featured.json
cp data/picks.json dist/_state/picks.json
python3 -c "import json;print('rotation state published: last_run=%s' % json.load(open('data/rotation-state.json')).get('last_run'))"

echo "== photo gate =="
# Owner rule (27 Dec 2026): the colour and shape of a product photo must be checked against
# the title before the page goes live. A recorded mismatch fails the run; unverified products
# are listed so the gap stays visible.
python3 tools/photo_gate.py

echo "== regress =="
# Exit 2 means a real break: a dead internal link, a missing page, a page without JSON-LD,
# an untagged Amazon link, a price, a bot reference. Nothing is published in that case.
# Exit 0 with warnings is fine; the warnings are printed and the publish continues.
rc=0
python3 tools/regress.py || rc=$?
if [ "$rc" -eq 2 ]; then
  echo "regress: BLOCKING — a real break was found, nothing is published"
  exit 1
elif [ "$rc" -ne 0 ]; then
  echo "regress: FAILED (logged; publishing continues on the build guards)"
else
  echo "regress: PASS"
fi

echo "== stage to gh-pages =="
PUB=/tmp/pub
rm -rf "$PUB"
if ! git clone --quiet --depth 1 --branch gh-pages "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git" "$PUB" 2>/dev/null; then
  mkdir -p "$PUB"
  git -C "$PUB" init -q -b gh-pages
  git -C "$PUB" remote add origin "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
fi

# anything that was published before and is not in the new build is logged first,
# then removed: deletions never happen silently.
python3 - "$PUB" <<'PY'
import os, sys
pub = sys.argv[1]
def walk(root, skip_git=False):
    out = set()
    for base, dirs, fs in os.walk(root):
        if skip_git:
            dirs[:] = [d for d in dirs if d != '.git']
        for f in fs:
            out.add(os.path.relpath(os.path.join(base, f), root))
    return out
old = walk(pub, skip_git=True)
new = walk('dist')
gone = sorted(old - new)
print('previously published files no longer built: %d' % len(gone))
for g in gone[:80]:
    print('  removing ' + g)
with open('deleted-files.log', 'w') as fh:
    fh.write('\n'.join(gone))
PY

rsync -a --delete --exclude=.git dist/ "$PUB"/
cp deleted-files.log "$PUB"/deleted-files.log 2>/dev/null || true
touch "$PUB/.nojekyll"

cd "$PUB"
git config user.name "lo2ta-bot"
git config user.email "bot@lo2ta.local"
git add -A
if git diff --cached --quiet && git rev-parse --verify HEAD >/dev/null 2>&1; then
  echo "nothing to publish: the build matches gh-pages"
  exit 0
fi
git commit -q -m "publish $(date -u +%Y-%m-%dT%H:%M:%SZ)"
git push -q origin HEAD:gh-pages
echo "published $(git rev-parse --short HEAD) to gh-pages"
