#!/usr/bin/env python3
"""Import catalogue rows from the sheet export into data/products.csv.

Rules it must never break:
  - never touches an existing row: new products are appended at the end, in sheet order
  - never creates a row without a local image on disk, and never fetches anything
  - never invents copy: the Arabic and English names, the category and the link come
    straight from the sheet; the one line of body copy is the site's existing template
  - a category the site's tree does not have is reported, never guessed

Usage:  python3 tools/import_sheet.py [--apply] [--limit N]
Dry run by default: prints what would be added and why rows were skipped.
"""
import csv, json, os, sys, pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from sheet_dedupe import dedupe

ROOT = pathlib.Path(__file__).resolve().parent.parent
APPLY = '--apply' in sys.argv
LIMIT = None
if '--limit' in sys.argv:
    LIMIT = int(sys.argv[sys.argv.index('--limit') + 1])

DEPT = {'حريمي': 'women', 'رجالي': 'men', 'أطفال': 'kids', 'جمال وعناية': 'beauty',
        'جمال وعطور': 'beauty', 'مجوهرات': 'jewelry'}
TYPE_ALIAS = {'بناطيل': 'بنطلونات', 'هودي': 'هوديز', 'بيجاما': 'بيجامات', 'ولادي': 'ولادي'}
SKIP = {'بناتي'}
BODY_AR = 'الاسم والقسم من الكتالوج، والتفاصيل والسعر على صفحة أمازون.'

def load_tree():
    cats = json.loads((ROOT / 'data/categories.json').read_text(encoding='utf-8'))
    return {d['slug']: {t['title']: t['slug'] for t in d['types']} for d in cats}

def map_cat(s, tree):
    parts = [p.strip() for p in s.split('/') if p.strip()]
    if len(parts) < 2:
        return None
    slug = DEPT.get(parts[0])
    if not slug:
        return None
    types = tree[slug]
    for p in parts[1:]:
        if p in SKIP:
            continue
        p2 = TYPE_ALIAS.get(p, p)
        if p2 in types:
            return (slug, types[p2])
    if 'مجوهرات' in parts and 'مجوهرات' in tree['jewelry']:
        return ('jewelry', tree['jewelry']['مجوهرات'])
    return None

def local_image(asin):
    for rel in ('assets/scenes/%s_11.jpg' % asin, 'assets/products/%s.jpg' % asin,
                'assets/scenes/%s_45.jpg' % asin):
        if (ROOT / rel).exists():
            return rel
    return None

def main():
    rows = json.loads((ROOT / 'data/sheet-export.json').read_text(encoding='utf-8'))['values']
    hdr = [str(h).strip() for h in rows[0]]
    def col(name):
        for i, h in enumerate(hdr):
            if h.startswith(name):
                return i
        raise SystemExit('missing column: ' + name)
    def soft_col(name):
        # an older export stops before the code column; that is not an error, it just means
        # no row can be resolved by its code (sheet_dedupe then keeps the last row)
        for i, h in enumerate(hdr):
            if h.startswith(name):
                return i
        return None
    C = {k: col(v) for k, v in {'asin': 'ASIN', 'ar': 'الاسم العربي', 'en': 'الاسم الإنجليزي',
                                'cat': 'القسم', 'link': 'لينك', 'status': 'الحالة'}.items()}
    C['code'] = soft_col('كود الموقع')
    # the sheet is the owner's file and is never edited here; two rows for one ASIN are
    # resolved by the coded row winning, and every ignored row is printed (sheet_dedupe).
    deduped, dup_warnings = dedupe(rows[1:], C['asin'], C['code'], first_row=2)
    rows = [hdr] + deduped
    for w in dup_warnings:
        print('duplicate sheet row: ' + w)
    path = ROOT / 'data/products.csv'
    with open(path, encoding='utf-8') as f:
        reader = csv.DictReader(f)
        fields = reader.fieldnames
        existing = list(reader)
    have = {r['asin'] for r in existing}
    BLOCKED = set(json.loads((ROOT / 'site.config.json').read_text(encoding='utf-8')).get('blockedAsins') or [])
    tree = load_tree()
    add, need_image, bad_cat, dup, blocked = [], [], [], 0, 0
    for r in rows[1:]:
        g = lambda k: (str(r[C[k]]).strip() if C[k] < len(r) and r[C[k]] is not None else '')
        asin = g('asin')
        if not asin:
            continue
        if asin in have:
            dup += 1
            continue
        if asin in BLOCKED:
            blocked += 1
            continue
        img = local_image(asin)
        if not img:
            need_image.append(asin)
            continue
        cm = map_cat(g('cat'), tree)
        if not cm:
            bad_cat.append((asin, g('cat')))
            continue
        add.append({'asin': asin, 'category': cm[0], 'type': cm[1], 'title_ar': g('ar'),
                    'title_en': g('en'), 'copy_ar': BODY_AR, 'image': img, 'link': g('link'),
                    'featured': '', 'offer': '', 'amazon_title': g('en'), 'hold': '',
                    'status': g('status')})
    if LIMIT is not None:
        add = add[:LIMIT]
    print('rows in sheet: %d | already in the catalogue: %d' % (len(rows) - 1, dup))
    print('ready to add (local image + category in our tree): %d' % len(add))
    print('skipped, no local image: %d' % len(need_image))
    print('skipped, blocked ASIN: %d' % blocked)
    print('skipped, category not in the tree: %d %s' % (len(bad_cat), bad_cat[:4]))
    for a in add[:10]:
        print('   + %s  %s / %s  %s' % (a['asin'], a['category'], a['type'], a['title_ar'][:40]))
    if not APPLY:
        print('dry run: data/products.csv untouched (pass --apply to append)')
        return 0
    if not add:
        print('nothing to apply')
        return 0
    with open(path, 'w', encoding='utf-8', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(existing)
        for a in add:
            w.writerow({k: a.get(k, '') for k in fields})
    print('appended %d rows to data/products.csv (existing rows untouched)' % len(add))
    return 0

if __name__ == '__main__':
    sys.exit(main())
