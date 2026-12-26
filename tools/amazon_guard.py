#!/usr/bin/env python3
"""Fail the build if any automated code opens an Amazon page.

Owner rule (26 Dec 2026): the tag `lo2tastore11-21` is for people only. No workflow, cron,
CI step or script may request an Amazon URL, because every automated request is counted as a
click on the affiliate account: it pollutes the click data and can be read by Amazon as
artificial traffic.

This is not hypothetical. On 15 Dec 2026 the link-check workflow ran a version of the checker
that warmed an Amazon session and requested every amazon.eg link with the tag; the run log
shows 27 links answered 503 and 7 answered Amazon's generic error page, and the affiliate
dashboard counted 841 clicks that day from GitHub Actions. The checker was rewritten the same
morning to read the repo only, and the workflow is now disabled. This guard keeps it that way.

What it flags: a line that names an Amazon host and also contains a network verb
(requests.get/post, urllib, http.client, httpx, aiohttp, fetch(, curl, wget, urlopen).
Exit 1 with file:line for every hit, so a PR that reintroduces the pattern cannot merge green.

Usage: python3 tools/amazon_guard.py
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCAN = [
    '.github/workflows/*.yml',
    '.ci/*.sh',
    'tools/*.py',
    'tools/*.mjs',
    'build.mjs',
    'seo_build.py',
]
AMAZON = re.compile(r'amazon\.(?:eg|com|co\.uk|de|ae)|amzn\.(?:to|eu)|media-amazon\.com|images-amazon\.com', re.I)
NET = re.compile(r'requests\.(?:get|post|head|Session)|urlopen|http\.client|httpx|aiohttp|fetch\s*\(|curl\s|wget\s|op\.open\s*\(', re.I)
# The affiliate tag belongs to the links the visitor clicks, which the site itself builds.
# No automated tool may carry it: a file that holds the tag and can also make a request is a
# request waiting to be built with the tag on it, whether or not it does so today.
TAG = re.compile(r'lo2tastore11-21')


AUTOMATED = [
    'build.mjs',
    '.ci/*.sh',
    '.github/workflows/*.yml',
    'seo_build.py',
    'tools/rotate.py',
    'tools/regress.py',
    'tools/price_filter.py',
    'tools/prices_sync.py',
    'tools/sheet_sync.py',
    'tools/availability_sync.py',
    'tools/restore_candidates.py',
    'tools/restore_rotation_state.py',
]


def main():
    hits = []
    scanned = 0
    for pattern in SCAN:
        for path in sorted(ROOT.glob(pattern)):
            if path.name == 'amazon_guard.py':
                continue
            try:
                text = path.read_text(encoding='utf-8', errors='replace')
            except OSError:
                continue
            scanned += 1
            for n, line in enumerate(text.splitlines(), 1):
                if AMAZON.search(line) and NET.search(line):
                    hits.append((path.relative_to(ROOT).as_posix(), n, line.strip()[:160]))
    for pattern in AUTOMATED:
        for path in sorted(ROOT.glob(pattern)):
            if path.name == 'amazon_guard.py':
                continue
            try:
                text = path.read_text(encoding='utf-8', errors='replace')
            except OSError:
                continue
            if TAG.search(text) and NET.search(text):
                where = [n for n, l in enumerate(text.splitlines(), 1) if TAG.search(l)]
                hits.append((path.relative_to(ROOT).as_posix(), where[0] if where else 1,
                             'carries the affiliate tag and can make a request'))
    if hits:
        print('amazon_guard: FAILED — automated code that opens Amazon:')
        for f, n, line in hits:
            print('  %s:%d  %s' % (f, n, line))
        print('The tag is for people only. Read the repo, never request an Amazon page.')
        return 1
    print('amazon_guard: PASS — %d files scanned, no automated Amazon request' % scanned)
    return 0


if __name__ == '__main__':
    sys.exit(main())
