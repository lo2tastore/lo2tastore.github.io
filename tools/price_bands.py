#!/usr/bin/env python3
"""Turn the sheet's price log into the price band the site is allowed to show.

Rule: a band only exists where there is a real reading. No reading, no badge, and the
exact figure is never published, only the band and the date it was read.
Bands (agreed 18 Dec): under 700 / 700-1500 / 1500-3000 / over 3000 EGP.
Usage: python3 tools/price_bands.py
"""
import json, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
BANDS = [(700, 'أقل من ٧٠٠ جنيه'), (1500, '٧٠٠–١٥٠٠ جنيه'),
         (3000, '١٥٠٠–٣٠٠٠ جنيه'), (float('inf'), 'أكثر من ٣٠٠٠ جنيه')]

def band(price):
    for limit, label in BANDS:
        if price < limit:
            return label
    return BANDS[-1][1]

def main():
    rows = json.loads((ROOT / 'data/price-log.json').read_text(encoding='utf-8'))['values']
    blocked = set(json.loads((ROOT / 'site.config.json').read_text(encoding='utf-8')).get('blockedAsins') or [])
    out = {}
    for r in rows[1:]:
        if len(r) < 4:
            continue
        asin, price, when = str(r[0]).strip(), str(r[2]).strip(), str(r[3]).strip()
        if not asin or not price or asin in blocked:
            continue
        try:
            p = float(price.replace(',', ''))
        except ValueError:
            continue
        day = when[:10]
        if asin in out and out[asin]['checked'] >= day:
            continue
        out[asin] = {'band': band(p), 'checked': day}
    (ROOT / 'data/price-bands.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('bands written for %d products:' % len(out))
    for a, v in out.items():
        print('   %s  %s  (read %s)' % (a, v['band'], v['checked']))
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
