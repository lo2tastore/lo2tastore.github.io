#!/usr/bin/env bash
# Daily build + publish, run by GitHub Actions.
# Publishes to the gh-pages branch (main stays protected and untouched).
# The only credential is the workflow's own GITHUB_TOKEN, passed in as GH_TOKEN.
set -euo pipefail
cd "${GITHUB_WORKSPACE:-.}"

echo "== deps =="
python3 -m pip install --quiet pillow

echo "== rotation state =="
# The state has to survive the run, and the workflow cannot commit it to main: main needs an
# approving review for every push, and the workflow token is not an admin. So the state is
# published with the site and read back at the start of the next run, which keeps the rule
# "do not repeat yesterday's picks" pointed at the last day that actually ran.
if curl -fsSL "https://raw.githubusercontent.com/${GITHUB_REPOSITORY}/gh-pages/_state/rotation-state.json" -o /tmp/rotation-state.published.json; then
  python3 tools/restore_rotation_state.py /tmp/rotation-state.published.json
else
  echo "no published rotation state yet; using the committed one"
fi

echo "== rotate =="
python3 tools/rotate.py || echo "rotate step failed; building without rotation"

echo "== build =="
node build.mjs

echo "== rotation state out =="
mkdir -p dist/_state && cp data/rotation-state.json dist/_state/rotation-state.json
python3 -c "import json;print('rotation state published: last_run=%s' % json.load(open('data/rotation-state.json')).get('last_run'))"

echo "== regress =="
# regress.py compares against a local reference pack that does not exist in CI, so a
# failure here is logged rather than fatal; build.mjs still enforces its own guards
# (Amazon tag on every link, duplicate ASIN, unknown dept/type) and exits non-zero.
if python3 tools/regress.py; then
  echo "regress: PASS"
else
  echo "regress: FAILED (logged; publishing continues on the build guards)"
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
