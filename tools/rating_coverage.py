#!/usr/bin/env python3
"""Rating coverage for the live catalogue.

Owner instruction, 26 Dec 2026: every product on the site must have a rating reading
so the publishing floor is a real filter, not a filter that passes by absence. The
readings come from the owner (or the production agent) reading the live page - no
automated tool in this repo opens an Amazon page. This script only measures the gap
and splits it into batches of 20 so the readings can be done in order.

Owner instruction, 26 Dec: the batches are ordered by exposure, not by catalogue
order. A product already posted to a channel (Facebook, Instagram, Telegram) or in
the rotation comes first, because that is what people are already looking at; a bad
rating there costs trust immediately. Then the products featured on the home page,
then the rest.

Writes data/rating-unknown.json:
  total_products, with_rating, unknown, batch_size, batches[], unknown_asins[]

Usage: python3 tools/rating_coverage.py [--batch-size 20]
"""
import json, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
COLUMNS = ['asin', 'category', 'type', 'title_ar', 'title_en', 'copy_ar', 'image',
           'link', 'featured', 'offer', 'amazon_title', 'hold']


def parse_csv(text):
    rows, row, field, inq = [], [], '', False
    text = text.lstrip('\ufeff')
    i = 0
    while i < len(text):
        ch = text[i]
        if inq:
            if ch == '"':
                if i + 1 < len(text) and text[i + 1] == '"':
                    field += '"'; i += 1
                else:
                    inq = False
            else:
                field += ch
        elif ch == '"':
            inq = True
        elif ch == ',':
            row.append(field); field = ''
        elif ch == '\n':
            row.append(field); rows.append(row); row = []; field = ''
        elif ch != '\r':
            field += ch
        i += 1
    if field or row:
        row.append(field); rows.append(row)
    return [r for r in rows if any(c.strip() for c in r) and not r[0].strip().startswith('#')]


def lines(name):
    p = ROOT / 'data' / name
    try:
        return {x.strip() for x in p.read_text(encoding='utf-8').splitlines()
                if x.strip() and not x.strip().startswith('#')}
    except FileNotFoundError:
        return set()


def main():
    batch_size = 20
    if '--batch-size' in sys.argv:
        batch_size = int(sys.argv[sys.argv.index('--batch-size') + 1])

    rows = parse_csv((ROOT / 'data/products.csv').read_text(encoding='utf-8'))
    head = rows[0]
    if head[:1] == ['asin']:
        rows = rows[1:]
    products = []
    for r in rows:
        r = r + [''] * (len(COLUMNS) - len(r))
        rec = dict(zip(COLUMNS, r))
        rec['asin'] = rec['asin'].strip()
        if not rec['asin']:
            continue
        products.append(rec)

    ratings = json.loads((ROOT / 'data/ratings.json').read_text(encoding='utf-8'))
    entries = {k: v for k, v in ratings.items() if not k.startswith('_') and isinstance(v, dict)}
    rated = {k: v for k, v in entries.items() if isinstance(v.get('rating'), (int, float))}
    # A product read and found to have no rating is read, not unknown: it stays on the site
    # and is never labelled or given a number. Only a product nobody has read is unknown.
    no_rating = {k for k, v in entries.items() if v.get('rating') is None}
    oos, price_out = lines('out-of-stock.txt'), lines('price-excluded.txt')
    blocked = set(json.loads((ROOT / 'site.config.json').read_text(encoding='utf-8')).get('blockedAsins') or [])

    live = [p for p in products
            if not p['hold'].strip() and p['asin'] not in oos
            and p['asin'] not in price_out and p['asin'] not in blocked]

    with_rating = [p['asin'] for p in live if p['asin'] in rated]
    read_no_rating = [p['asin'] for p in live if p['asin'] in no_rating and p['asin'] not in rated]
    unknown = [p for p in live if p['asin'] not in rated and p['asin'] not in no_rating]

    # Exposure order. Tier 1 is a product already seen on a channel, tier 2 is one
    # featured on the home page, tier 3 is everything else, each in catalogue order.
    try:
        channel = json.loads((ROOT / 'data/channel-published.json').read_text(encoding='utf-8'))
    except FileNotFoundError:
        channel = {}
    on_channel = {k for k in channel if not k.startswith('_')}
    try:
        rotation = json.loads((ROOT / 'data/rotation-state.json').read_text(encoding='utf-8'))
        on_channel |= set(rotation.get('recent') or [])
    except FileNotFoundError:
        pass

    def tier(p):
        if p['asin'] in on_channel:
            return 1
        if p['featured'].strip() == '1':
            return 2
        return 3

    unknown.sort(key=lambda p: tier(p))
    tiers = {t: sum(1 for p in unknown if tier(p) == t) for t in (1, 2, 3)}
    batches = []
    for n, start in enumerate(range(0, len(unknown), batch_size), 1):
        chunk = unknown[start:start + batch_size]
        batches.append({'batch': n, 'count': len(chunk),
                        'tiers': sorted({tier(p) for p in chunk}),
                        'asins': [p['asin'] for p in chunk],
                        'names': [p['title_ar'] for p in chunk]})

    out = {
        '_note': ('Every product on the site needs a rating reading. Readings are done by a '
                  'person on the live page, never by an automated tool, and recorded in '
                  'data/ratings.json with rating, reviewCount, readAt and source. This file '
                  'is generated by tools/rating_coverage.py: it lists what is still unread '
                  'and splits it into batches.'),
        'generated_at': __import__('datetime').date.today().isoformat(),
        'batch_size': batch_size,
        'total_products': len(live),
        'with_rating': len(with_rating),
        'read_no_rating': len(read_no_rating),
        'unknown': len(unknown),
        'batches_remaining': len(batches),
        'priority': {'on_channel': tiers[1], 'featured': tiers[2], 'rest': tiers[3]},
        'with_rating_asins': with_rating,
        'read_no_rating_asins': read_no_rating,
        'unknown_asins': [p['asin'] for p in unknown],
        'batches': batches,
    }
    (ROOT / 'data/rating-unknown.json').write_text(
        json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('rating coverage: %d live products, %d with a rating, %d read with no rating, '
          '%d never read, %d batch(es) of %d'
          % (len(live), len(with_rating), len(read_no_rating), len(unknown), len(batches), batch_size))
    print('unknown by exposure: %d already on a channel, %d featured, %d rest'
          % (tiers[1], tiers[2], tiers[3]))
    if batches:
        print('next batch: %s' % ', '.join(batches[0]['asins']))
    live_set = {p['asin'] for p in live}
    # A missing review count is unknown, not zero (owner instruction, 31 Dec 2026): the empty
    # cell means the reading has to be done again, and the product keeps its place on the site
    # until that reading says otherwise.
    below = [a for a, v in rated.items()
             if a in live_set and isinstance(v.get('rating'), (int, float))
             and (v['rating'] < 3.5 or (isinstance(v.get('reviewCount'), int) and v['reviewCount'] < 3))]
    needs_count = [a for a, v in rated.items()
                   if a in live_set and isinstance(v.get('rating'), (int, float))
                   and not isinstance(v.get('reviewCount'), int)]
    print('below the floor right now: %d%s' % (len(below), (' (' + ', '.join(below) + ')') if below else ''))
    if needs_count:
        print('review count unknown, re-read the page: %d (%s)' % (len(needs_count), ', '.join(needs_count)))


if __name__ == '__main__':
    main()
