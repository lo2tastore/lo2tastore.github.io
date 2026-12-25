#!/usr/bin/env python3
"""Which excluded products could actually come back if their availability read said متاح.

An ASIN sitting in data/out-of-stock.txt is not automatically a restore candidate: the build
also drops anything the price rule excludes (data/price-excluded.txt), anything marked hold in
data/products.csv, and anything whose photos are missing. Auditing only out-of-stock.txt
therefore lists products that could never render - which is exactly what happened on 25 Dec,
when B0CN2N33SX (last known 1199) and B0CJW8LQZC (1072.63) went out to the owner as restore
candidates while the price rule was keeping them off the site anyway.

This lists every excluded ASIN with the reason it cannot come back, so a restore list only ever
holds products that would render the moment availability says متاح.

Usage: python3 tools/restore_candidates.py [--json]
"""
import csv
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def read_list(path):
    """ASIN list file: one per line, # starts a comment."""
    try:
        text = path.read_text(encoding='utf-8')
    except OSError:
        return []
    out = []
    for line in text.splitlines():
        s = line.strip()
        if s and not s.startswith('#'):
            out.append(s)
    return out


def main(argv):
    oos = read_list(ROOT / 'data/out-of-stock.txt')
    price_out = set(read_list(ROOT / 'data/price-excluded.txt'))
    hold, in_catalogue = set(), set()
    with (ROOT / 'data/products.csv').open(encoding='utf-8', newline='') as fh:
        for row in csv.DictReader(fh):
            asin = (row.get('asin') or '').strip()
            if not asin:
                continue
            in_catalogue.add(asin)
            if str(row.get('hold') or '').strip().lower() in ('1', 'true', 'yes'):
                hold.add(asin)
    try:
        hist = json.loads((ROOT / 'data/price-history.json').read_text(encoding='utf-8')).get('rows', {})
    except (OSError, ValueError):
        hist = {}

    rows = []
    for asin in oos:
        reasons = []
        if asin in price_out:
            price = (hist.get(asin) or {}).get('price')
            reasons.append('price rule: last known %s EGP' % (price if price is not None else 'unreadable/unknown'))
        if asin in hold:
            reasons.append('hold in data/products.csv')
        if asin not in in_catalogue:
            reasons.append('not in data/products.csv')
        else:
            missing = [n for n in (asin + '_11.jpg', asin + '_45.jpg')
                       if not (ROOT / 'assets' / 'scenes' / n).exists()]
            if missing:
                reasons.append('missing image: ' + ', '.join(missing))
        rows.append({'asin': asin, 'restorable': not reasons, 'reasons': reasons})

    cands = [r['asin'] for r in rows if r['restorable']]
    blocked = [r for r in rows if not r['restorable']]

    if '--json' in argv[1:]:
        print(json.dumps({'out_of_stock': len(oos), 'candidates': cands, 'blocked': blocked},
                         ensure_ascii=False, indent=1))
        return 0

    print('excluded by availability: %d' % len(oos))
    print('would render if availability said متاح: %d' % len(cands))
    print('cannot come back: %d' % len(blocked))
    for r in blocked:
        print('  %s  %s' % (r['asin'], '; '.join(r['reasons'])))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
