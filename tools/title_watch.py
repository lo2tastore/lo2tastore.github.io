#!/usr/bin/env python3
"""Watch the titles of live products against the last live read of their page.

Owner rule, 27 Dec 2026, after an ASIN changed under us: a seller can replace the product on
an ASIN after we record it, and then our title and our photo agree with each other and with
nothing real. No local check can see that. Only a fresh live read can.

The record is `titleChecked` (and `titleSource`) on each entry in data/photo-check.json: the
date a live read last confirmed the listing title. This tool does three things:

  --queue N   print the N live products whose confirmation is oldest (with our title and the
              last date), as the handoff for whoever reads the live page
  --stale     list live products whose confirmation is older than STALE_DAYS (30): they come
              off the home page, the picks rail and the carousel, and stay in the catalogue
  --record FILE   take a CSV of asin,verdict (ok|changed, and optionally the live title) and
              write it back: ok refreshes titleChecked to today, changed marks the product a
              mismatch so the build pulls it off the site

Nothing here opens Amazon. The readings arrive from a person or the production agent.
"""
import csv
import datetime
import io
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
STALE_DAYS = 30


def load(path, default):
    try:
        with io.open(path, encoding='utf-8') as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return default


def live_products():
    cat = load('dist/data/catalog.json', [])
    asins = [e['asin'] for e in cat if len(e.get('asin', '')) == 10 and e['asin'].startswith('B0')]
    if asins:
        return asins
    rows = list(csv.DictReader(io.open('data/products.csv', encoding='utf-8')))
    cfg = load('site.config.json', {})
    blocked = set(cfg.get('blockedAsins') or [])
    return [r['asin'] for r in rows if not r['hold'] and r['asin'] not in blocked]


def titles():
    rows = list(csv.DictReader(io.open('data/products.csv', encoding='utf-8')))
    return {r['asin']: r for r in rows}


def age_days(date_text, today):
    if not date_text:
        return 10 ** 6
    try:
        d = datetime.date.fromisoformat(str(date_text)[:10])
    except ValueError:
        return 10 ** 6
    return (today - d).days


def main():
    pc = load('data/photo-check.json', {})
    rows = titles()
    live = live_products()
    today = datetime.date.today()

    if '--record' in sys.argv:
        path = sys.argv[sys.argv.index('--record') + 1]
        changed = []
        for r in csv.DictReader(io.open(path, encoding='utf-8')):
            a = (r.get('asin') or '').strip()
            v = (r.get('verdict') or '').strip().lower()
            if not a:
                continue
            entry = pc.setdefault(a, {})
            if v == 'ok':
                entry['titleChecked'] = today.isoformat()
                entry['titleSource'] = r.get('source') or 'live read recorded ' + today.isoformat()
            else:
                entry['verdict'] = 'mismatch'
                entry['checked'] = today.isoformat()
                entry['note'] = 'live title differs from ours: %s' % (r.get('live_title') or 'no title given')
                changed.append(a)
        json.dump(pc, io.open('data/photo-check.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1, sort_keys=True)
        print('recorded; products pulled for a changed title: %d %s' % (len(changed), ' '.join(changed)))
        return

    scored = [(age_days(pc.get(a, {}).get('titleChecked'), today), a) for a in live]
    scored.sort(reverse=True)

    if '--stale' in sys.argv:
        stale = [(d, a) for d, a in scored if d > STALE_DAYS]
        print('stale titles: %d of %d live products have no live confirmation in %d days' % (len(stale), len(live), STALE_DAYS))
        for d, a in stale[:40]:
            print('  %s %s days' % (a, 'never' if d > 100000 else d))
        return

    n = 10
    if '--queue' in sys.argv:
        n = int(sys.argv[sys.argv.index('--queue') + 1])
    print('title queue: the %d live products with the oldest live confirmation' % n)
    print('asin, our title, last confirmed')
    for d, a in scored[:n]:
        t = rows.get(a, {}).get('title_ar', '')
        print('%s | %s | %s' % (a, t, 'never' if d > 100000 else '%d days ago' % d))


if __name__ == '__main__':
    main()
