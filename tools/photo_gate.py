#!/usr/bin/env python3
"""Photo gate: a product may not be published while its photo contradicts its title.

Owner rule (27 Dec 2026), after eight live pages were found showing a different colour or a
different item than the title: the colour and shape of the photo must be checked against the
title before a page goes live. This gate makes that check a written step of the build.

Where a check comes from:
  * data/photo-check.json - one entry per ASIN: verdict ok|mismatch, the date, and the note
    that says what was compared.
  * data/scenes.json - a scene row whose `review` and `checked` fields are filled is the older
    form of the same record, made when the render was wired.

Blocking: a product that is still in the catalogue (no hold, not in blockedAsins) with a
recorded verdict of `mismatch` fails the build. Unverified products are listed as a warning so
the gap is visible and shrinks as checks are recorded; they do not stop a publish.

Usage: python3 tools/photo_gate.py [--max-list N]
"""
import csv
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)


def load(path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def main():
    max_list = 12
    if '--max-list' in sys.argv:
        max_list = int(sys.argv[sys.argv.index('--max-list') + 1])

    checks = load('data/photo-check.json', {})
    scenes = load('data/scenes.json', {})
    cfg = load('site.config.json', {})
    blocked = set(cfg.get('blockedAsins') or [])

    with open('data/products.csv', encoding='utf-8') as f:
        rows = list(csv.DictReader(f))
    by_asin = {r['asin']: r for r in rows}

    # The products that actually publish. After a build, dist/data/catalog.json is exact;
    # before one, fall back to the same exclusions build.mjs applies.
    published = None
    if os.path.exists('dist/data/catalog.json'):
        with open('dist/data/catalog.json', encoding='utf-8') as f:
            published = [e['asin'] for e in json.load(f)
                         if len(e.get('asin', '')) == 10 and e['asin'].startswith('B0')]
    if published is None:
        oos = {x.strip() for x in open('data/out-of-stock.txt', encoding='utf-8') if x.strip()}
        price = {x.strip() for x in open('data/price-excluded.txt', encoding='utf-8') if x.strip()}
        ratings = load('data/ratings.json', {})
        published = []
        for a, r in by_asin.items():
            if (r.get('hold') or '').strip() or a in blocked or a in oos or a in price:
                continue
            e = ratings.get(a) or {}
            rating = e.get('rating')
            # The review count is not a display gate (owner instruction, 31 Dec 2026): a known
            # count below five only keeps a product out of social publishing, and a missing
            # count is missing data. Only the rating floor takes a product off the site.
            if isinstance(rating, (int, float)) and rating < 3.5:
                continue
            published.append(a)

    live = [by_asin[a] for a in published if a in by_asin]

    def verdict(asin):
        e = checks.get(asin)
        if e and e.get('verdict'):
            return e['verdict'], e.get('note', '')
        s = scenes.get(asin)
        if s and s.get('review') and s.get('checked'):
            return 'ok', s['review']
        return None, ''

    mismatch, unverified = [], []
    for r in live:
        v, note = verdict(r['asin'])
        if v == 'mismatch':
            mismatch.append((r['asin'], note))
        elif v is None:
            unverified.append(r['asin'])

    total = len(live)
    checked = total - len(unverified)
    print('photo gate: %d of %d catalogue products have a recorded title/photo check' % (checked, total))
    if unverified:
        print('  unverified (%d): %s%s' % (
            len(unverified), ', '.join(unverified[:max_list]),
            ' ...' if len(unverified) > max_list else ''))

    if mismatch:
        print('FAIL: %d product(s) are live with a photo that contradicts the title:' % len(mismatch))
        for asin, note in mismatch:
            print('  %s  %s' % (asin, note))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
