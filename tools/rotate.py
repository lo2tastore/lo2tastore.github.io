#!/usr/bin/env python3
"""Rotate the home featured row and the three picks lists.

Rules it must never break:
  - only products already in the catalogue with a real image, never a blocked ASIN
  - only ASINs change; the list headings, their description lines and the picks intro stay untouched
  - no price, no rating, no new claim is ever written
  - Amazon links are never fetched; this script only reads data/products.csv

Usage:  python3 tools/rotate.py [--dry] [--force]
"""
import csv, json, sys, hashlib, datetime, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
DRY = '--dry' in sys.argv
FORCE = '--force' in sys.argv

BRANDS = ('levi', "levi's", 'adidas', 'casio', 'puma', 'skechers', 'nike', 'reebok', 'lc waikiki',
          'de facto', 'defacto', 'jack & jones', 'under armour', 'michael kors', 'citizen', 'fossil',
          "l'oréal", "l'oreal", 'maybelline', 'cerave', 'eucerin', 'some by mi', 'calvin klein',
          'lancome', 'lancôme', 'diesel', 'huawei', 'palladium', 'mauboussin', 'medicube', 'kinetics',
          'max factor', 'isntree', 'only', 'tendances', 'sotex', 'astik', 'raven', 'ravin', 'jacquar')
WINTER_TYPES = {'jackets', 'hoodies', 'trousers', 'pyjamas', 'hats', 'gloves', 'blouses', 'shirts'}
SUMMER_TYPES = {'dresses', 'tees', 'shirts', 'blouses', 'bags', 'shoes'}
MID_TYPES = WINTER_TYPES | SUMMER_TYPES
GIFT_TYPES = {'fragrance', 'watches', 'jewelry', 'bracelets', 'necklaces'}
# lists
VALUE_TYPES = {'shirts', 'tees', 'watches', 'fragrance', 'bags', 'shoes', 'hoodies', 'trousers', 'dresses'}
DAILY_TYPES = {'tees', 'trousers', 'pyjamas', 'skincare', 'hoodies', 'shirts'}
BUDGET_TYPES = {'makeup', 'jewelry', 'bracelets', 'necklaces', 'hats', 'gloves', 'skincare'}
# kids products stay out of promo surfaces; they live on /products.html in their own section
EXCLUDE_CATS = {'kids'}
ACCESSORY_TYPES = {'scarves', 'socks', 'hats', 'gloves', 'wallets', 'belts', 'sunglasses', 'hijab',
                   'jewelry', 'bracelets', 'necklaces', 'rings', 'earrings'}

def season(d):
    m = d.month
    if m in (12, 1, 2): return 'winter'
    if m in (6, 7, 8): return 'summer'
    return 'mid'

def load_products():
    cfg = json.loads((ROOT / 'site.config.json').read_text(encoding='utf-8'))
    blocked = set(cfg.get('blockedAsins') or [])
    excluded = set(cfg.get('picksExcluded') or [])   # kept in the catalogue, never a pick
    # what the build leaves out must never be a pick: out of stock, and the price rule
    gone = set(blocked) | set(excluded)
    for name in ('out-of-stock.txt', 'price-excluded.txt'):
        p = ROOT / 'data' / name
        if p.exists():
            gone |= {l.strip() for l in p.read_text(encoding='utf-8').splitlines()
                     if l.strip() and not l.strip().startswith('#')}
    rows = []
    for r in csv.DictReader(open(ROOT / 'data/products.csv', encoding='utf-8')):
        if not r.get('image') or not r['asin'] or r['asin'] in gone:
            continue
        if r['category'].strip() in EXCLUDE_CATS:
            continue
        rows.append(r)
    # Owner rule (28 Dec 2026): a pick must carry a rating of 4.0 or more, and a product
    # with no rating is never a pick. This is the same test the build applies to the home
    # rail, the hero ring and the carousel, so the picks can never disagree with them.
    RAIL_FLOOR = 4.0
    try:
        ratings = json.loads((ROOT / 'data/ratings.json').read_text(encoding='utf-8'))
    except Exception:
        ratings = {}
    kept = []
    for r in rows:
        v = (ratings.get(r['asin']) or {}).get('rating')
        if isinstance(v, (int, float)) and v >= RAIL_FLOOR:
            kept.append(r)
    print('rotate: pool %d, dropped %d with a rating under %s or none'
          % (len(kept), len(rows) - len(kept), RAIL_FLOOR))
    return kept

def score(p, day, seas, recent):
    h = int(hashlib.sha1((p['asin'] + day).encode()).hexdigest()[:8], 16) / 0xFFFFFFFF
    s = h
    t = p['type'].strip()
    if seas == 'winter' and t in WINTER_TYPES: s += 0.6
    if seas == 'summer' and t in {'dresses', 'tees', 'shoes', 'bags'}: s += 0.4
    title = (p['title_en'] + ' ' + p['title_ar']).lower()
    if any(b in title for b in BRANDS): s += 0.35
    if p['asin'] in recent: s -= 0.8          # do not repeat yesterday's picks
    return s

def pick(pool, types, n, used):
    out = []
    for p in sorted(pool, key=lambda x: -x['_s']):
        if p['asin'] in used: continue
        if types and p['type'].strip() not in types: continue
        out.append(p); used.add(p['asin'])
        if len(out) == n: break
    return out

def fill(pool, n, used):
    out = []
    for p in sorted(pool, key=lambda x: -x['_s']):
        if p['asin'] in used: continue
        out.append(p); used.add(p['asin'])
        if len(out) == n: break
    return out

def main():
    now = datetime.datetime.now()
    today = now.date().isoformat()
    state_p = ROOT / 'data/rotation-state.json'
    state = json.loads(state_p.read_text(encoding='utf-8')) if state_p.exists() else {}
    if state.get('last_run') == today and not FORCE:
        print('rotation already ran today (%s); nothing to do' % today)
        return 0
    recent = set(state.get('recent') or [])

    prods = load_products()
    seas = season(now.date())
    for p in prods:
        p['_s'] = score(p, today, seas, recent)

    used = set()
    apparel_types = WINTER_TYPES if seas == 'winter' else (SUMMER_TYPES if seas == 'summer' else MID_TYPES)
    featured = pick(prods, apparel_types, 15, used)
    featured += pick(prods, GIFT_TYPES, 5, used)
    if len(featured) < 24: featured += fill(prods, 24 - len(featured), used)

    def brand_match(p):
        t = (p['title_en'] + ' ' + p['title_ar']).lower()
        return any(b in t for b in BRANDS)

    lists = {}
    pools = {
        'best-value': [p for p in prods if p['type'].strip() in VALUE_TYPES and brand_match(p)],
        'daily-use': [p for p in prods if p['type'].strip() in DAILY_TYPES],
        'budget': [p for p in prods if p['type'].strip() in BUDGET_TYPES],
    }
    for slug in ('best-value', 'daily-use', 'budget'):
        pool = pools[slug]
        got = [p for p in sorted(pool, key=lambda x: -x['_s']) if p['asin'] not in used][:8]
        for p in got: used.add(p['asin'])
        if len(got) < 8: got += fill(prods, 8 - len(got), used)
        lists[slug] = [p['asin'] for p in got]

    rows = []
    for slug, dept, title, n in (('row-women', 'women', 'مختارات من النساء', 15),
                                 ('row-men', 'men', 'مختارات من الرجال', 15)):
        pool = [p for p in prods if p['category'].strip() == dept and p['asin'] not in used
                and p['type'].strip() not in ACCESSORY_TYPES]
        got = [p for p in sorted(pool, key=lambda x: -x['_s'])][:n]
        for p in got: used.add(p['asin'])
        if len(got) < n: got += fill(prods, n - len(got), used)
        rows.append({'slug': slug, 'title': title, 'asins': [p['asin'] for p in got]})

    feat_asins = [p['asin'] for p in featured]
    picks_p = ROOT / 'data/picks.json'
    picks = json.loads(picks_p.read_text(encoding='utf-8'))
    for l in picks['lists']:
        if l['slug'] in lists: l['asins'] = lists[l['slug']]
    picks['rows'] = rows

    by = {p['asin']: p for p in prods}
    print('season=%s  featured=%d  picks=%s' % (seas, len(feat_asins), {k: len(v) for k, v in lists.items()}))
    for a in feat_asins: print('  featured', a, by[a]['title_ar'][:44])
    for slug, asins in lists.items():
        print('  ' + slug)
        for a in asins: print('     ', a, by[a]['title_ar'][:44])
    if DRY:
        print('DRY: nothing written')
        return 0

    (ROOT / 'data/featured.json').write_text(json.dumps(
        {'_note': 'Home page featured row, in display order. Rotated daily by tools/rotate.py.', 'asins': feat_asins},
        ensure_ascii=False, indent=1), encoding='utf-8')
    picks_p.write_text(json.dumps(picks, ensure_ascii=False, indent=2), encoding='utf-8')
    state = {'last_run': today, 'recent': sorted(set(feat_asins) | {a for v in lists.values() for a in v})}
    state_p.write_text(json.dumps(state, ensure_ascii=False, indent=1), encoding='utf-8')
    print('written: data/featured.json, data/picks.json, data/rotation-state.json')
    return 0

if __name__ == '__main__':
    sys.exit(main())
