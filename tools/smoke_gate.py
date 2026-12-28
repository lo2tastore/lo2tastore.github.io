#!/usr/bin/env python3
"""Publish gate: every product page in the build must carry a real product photo.

Owner rule (28 Dec 2026, after a regression shipped 126 placeholder pages): after any
build, open a sample of product pages plus every page the current commit touched, and
check that each one shows the product's own photo. If any of them fell back to the
placeholder card (the Lo2ta logo block), the build stops and nothing is published.

What counts as broken:
  * the page renders the placeholder gallery (`gal noimg-gal`) instead of a photo
  * the page has no gallery image at all (`class="gimg"` missing on a product page)
  * the gallery image it points at is not in the build, or is suspiciously small

Which pages are checked:
  * 10 pages picked at random from the build (seed printed, so a run can be repeated)
  * every product the commit touched: an ASIN whose scene file, gallery note, gallery
    second photo, products.csv row or scenes.json entry changed
  * when a template or build file changed (build.mjs, tools/, data/*.json that is not a
    per-ASIN file), the sample widens to 40 pages, because a template change reaches all
    of them

Usage: python3 tools/smoke_gate.py [--dist dist] [--sample 10] [--wide 40] [--seed N]
                                   [--base HEAD~1] [--dry-list]
Exit: 0 all checked pages carry a photo · 2 a page is broken (blocks the publish)
"""
import argparse
import glob
import json
import os
import random
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PLACEHOLDER = 'gal noimg-gal'
MIN_BYTES = 5000
TEMPLATE_FILES = ('build.mjs', 'tools/', '.ci/', 'data/scenes.json', 'data/demo-images.json',
                  'data/gal-second.json', 'data/gal-notes.json')


def git_changed(base):
    try:
        out = subprocess.run(['git', 'diff', '--name-only', base, 'HEAD'], cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout
        return [l.strip() for l in out.splitlines() if l.strip()]
    except Exception:
        return []


def touched_asins(paths):
    asins = set()
    for p in paths:
        m = re.match(r'assets/scenes/(?:card/)?([A-Z0-9]{10})[_.]', p)
        if m:
            asins.add(m.group(1))
    if 'data/products.csv' in paths:
        try:
            diff = subprocess.run(['git', 'diff', '--unified=0', 'HEAD~1', 'HEAD', '--', 'data/products.csv'],
                                  cwd=ROOT, capture_output=True, text=True).stdout
            for line in diff.splitlines():
                if line.startswith(('+++', '---')):
                    continue
                m = re.match(r'[+-]([A-Z0-9]{10}),', line)
                if m:
                    asins.add(m.group(1))
        except Exception:
            pass
    for f in ('data/gal-second.json', 'data/gal-notes.json'):
        if f in paths:
            try:
                diff = subprocess.run(['git', 'diff', '--unified=0', 'HEAD~1', 'HEAD', '--', f],
                                      cwd=ROOT, capture_output=True, text=True).stdout
                asins.update(re.findall(r'([A-Z0-9]{10})', diff))
            except Exception:
                pass
    return {a for a in asins if re.fullmatch(r'[A-Z0-9]{10}', a)}


def product_pages(dist):
    pages = []
    for p in sorted(glob.glob(os.path.join(dist, 'p', '*.html'))):
        try:
            head = open(p, encoding='utf-8', errors='replace').read(400000)
        except OSError:
            continue
        if re.match(r'f\d+\.html$', os.path.basename(p)):   # founder pages are a fixed pack, not products
            continue
        if 'class="pdp' in head or 'class="gal' in head:
            pages.append(p)
    return pages


def check_page(path, dist):
    """Return a list of problems for one page (empty means it carries a photo)."""
    html = open(path, encoding='utf-8', errors='replace').read()
    problems = []
    if PLACEHOLDER in html:
        problems.append('placeholder card instead of a photo')
    m = re.search(r'<img[^>]*class="gimg"[^>]*src="([^"]+)"', html)
    if not m:
        problems.append('no gallery image at all')
        return problems
    src = m.group(1).split('?')[0]
    if src.startswith('http'):
        problems.append('gallery image is remote (%s)' % src[:60])
        return problems
    local = os.path.join(dist, src.lstrip('/'))
    if not os.path.isfile(local):
        problems.append('gallery image missing from the build: %s' % src)
    elif os.path.getsize(local) < MIN_BYTES:
        problems.append('gallery image is only %d bytes: %s' % (os.path.getsize(local), src))
    return problems


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--dist', default=os.path.join(ROOT, 'dist'))
    ap.add_argument('--sample', type=int, default=10)
    ap.add_argument('--wide', type=int, default=40)
    ap.add_argument('--seed', type=int, default=None)
    ap.add_argument('--base', default='HEAD~1')
    ap.add_argument('--dry-list', action='store_true')
    args = ap.parse_args(argv[1:])

    dist = args.dist if os.path.isabs(args.dist) else os.path.join(ROOT, args.dist)
    pages = product_pages(dist)
    if not pages:
        print('smoke gate: BLOCKING — no product pages found in %s' % dist)
        return 2

    changed = git_changed(args.base)
    template_change = [p for p in changed if p.startswith(TEMPLATE_FILES)]
    touched = touched_asins(changed)
    sample_n = args.wide if template_change else args.sample

    seed = args.seed if args.seed is not None else random.randrange(1 << 30)
    rng = random.Random(seed)
    chosen = rng.sample(pages, min(sample_n, len(pages)))
    by_asin = {os.path.basename(p)[:-5]: p for p in pages}
    for a in sorted(touched):
        if a in by_asin and by_asin[a] not in chosen:
            chosen.append(by_asin[a])

    print('smoke gate: %d product pages in the build, checking %d (sample %d, seed %d%s)'
          % (len(pages), len(chosen), sample_n, seed,
             ', template change -> wide sample' if template_change else ''))
    if touched:
        print('  touched in this commit: %s' % ', '.join(sorted(touched)))
    if args.dry_list:
        for p in chosen:
            print('  ' + os.path.relpath(p, ROOT))
        return 0

    bad = []
    for p in chosen:
        problems = check_page(p, dist)
        asin = os.path.basename(p)[:-5]
        if problems:
            bad.append((asin, problems))
            print('  BROKEN %s: %s' % (asin, '; '.join(problems)))
    if bad:
        print('smoke gate: BLOCKING — %d of %d checked pages do not show a product photo: %s'
              % (len(bad), len(chosen), ', '.join(a for a, _ in bad)))
        return 2
    print('smoke gate: PASS — every checked page carries a product photo')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
