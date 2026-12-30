#!/usr/bin/env python3
"""Daily sheet -> site sync.

Reads a fresh catalogue export (values array from the Google Sheet) at /tmp/sheet.json,
appends any row whose two images already exist locally and whose ASIN is not on the
site yet, then prints what it did. Never touches existing rows, never writes a price.

The sheet stays private: this runs here, with the user's own connection, not in CI.
"""
import csv, hashlib, json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sheet_dedupe import dedupe

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
SRC = sys.argv[1] if len(sys.argv) > 1 else '/tmp/sheet.json'
DEVALIAS = {'حريمي': 'women', 'نساء': 'women', 'رجالي': 'men', 'رجال': 'men', 'أطفال': 'kids', 'اطفال': 'kids',
            'جمال وعناية': 'beauty', 'جمال وعطور': 'beauty'}
TYPEALIAS = {'فساتين': 'dresses', 'أحذية': 'shoes', 'احذية': 'shoes', 'حقائب': 'bags', 'شنط': 'bags', 'ساعات': 'watches',
             'بلوزات': 'blouses', 'بلوزات وقمصان': 'blouses', 'بناطيل': 'trousers', 'بنطلونات': 'trousers', 'بيجاما': 'pyjamas', 'بيجامات': 'pyjamas',
             'شرابات': 'socks', 'جوارب': 'socks', 'تيشيرتات': 'tees', 'قمصان': 'shirts', 'جاكيتات': 'jackets',
             'هودي': 'hoodies', 'هوديز': 'hoodies', 'تريكو': 'knitwear', 'عبايات': 'abayas', 'كارديجان': 'cardigans',
             'أوشحة': 'scarves', 'اوشحة': 'scarves', 'محافظ': 'wallets', 'أحزمة': 'belts', 'احزمة': 'belts',
             'شنط ظهر': 'backpacks', 'قفطان': 'caftan', 'نظارات شمسية': 'sunglasses', 'حجاب': 'hijab',
             'عطور': 'fragrance', 'عناية بالبشرة': 'skincare', 'مكياج': 'makeup', 'ولادي': 'boys', 'بناتي': 'girls', 'بيبي': 'baby'}
DEPT_OVERRIDE = {'مجوهرات': ('jewelry', 'jewelry')}
TAG = 'lo2tastore11-21'
# a new row arrives with a description built from its own title, never a fixed line.
# Same shape as the 222 written by hand on 20 Dec: the title's own facts as one sentence,
# then a pointer to Amazon for size and material. The pointer rotates so consecutive rows
# do not read identically.
DEFAULT_COPY = 'التفاصيل الكاملة للمقاس والخامة على صفحة أمازون.'
POINTERS = [
    'المقاس والخامة والتفاصيل الكاملة على صفحة أمازون.',
    'تلاقي المقاسات والخامة والتفاصيل الكاملة على صفحة أمازون.',
    'المقاس والخامة معروضين بالتفصيل على صفحة أمازون.',
    'كل تفاصيل المقاس والخامة موجودة على صفحة أمازون.',
]

def describe(asin, title):
    """One honest sentence from the row's own title, then the Amazon pointer."""
    t = re.sub(r'\s+', ' ', str(title or '')).strip().strip('.، ').strip()
    if not t:
        return DEFAULT_COPY
    t = re.sub(r'\s+([،,.])', r'\1', t)                      # no space before punctuation
    t = re.sub(r'\s+(من|و|في|على|مع|او|أو)$', '', t).strip()   # drop a dangling connector
    if t.count('(') > t.count(')'):                            # an unclosed bracket is a cut title
        t = t[:t.rfind('(')].strip().rstrip('، ').strip()
    if not t:
        return DEFAULT_COPY
    h = int(hashlib.sha1(str(asin).encode()).hexdigest()[:8], 16)
    return '%s. %s' % (t, POINTERS[h % len(POINTERS)])

def main():
    data = json.load(open(SRC, encoding='utf-8'))
    values = data['values'] if isinstance(data, dict) else data
    # two rows for one ASIN: the coded row wins and the ignored row is printed, never dropped
    # silently. The sheet itself is the owner's file and no script edits it (sheet_dedupe).
    values, dup_warnings = dedupe(values, 1, 23)
    for w in dup_warnings:
        print('  ! duplicate sheet row: ' + w)
    rows = list(csv.DictReader(open('data/products.csv', encoding='utf-8')))
    fields = list(rows[0].keys())
    have = {r['asin'] for r in rows}
    BLOCKED = set(json.load(open('site.config.json', encoding='utf-8')).get('blockedAsins') or [])
    added, waiting = [], 0
    for r in values:
        if len(r) < 9 or not r[1]:
            continue
        a = str(r[1]).strip()
        if not a or a == 'ASIN' or a in have or a in BLOCKED:
            continue
        if not (os.path.exists('assets/scenes/%s_11.jpg' % a) and os.path.exists('assets/scenes/%s_45.jpg' % a)):
            waiting += 1; continue
        parts = [x.strip() for x in str(r[5]).split('/')]
        if parts and parts[-1] in DEPT_OVERRIDE:
            dept, typ = DEPT_OVERRIDE[parts[-1]]
        else:
            dept = DEVALIAS.get(parts[0]) if parts else None
            typ = TYPEALIAS.get(parts[1]) if len(parts) > 1 else None
        if not dept or not typ:
            print('  ? no category for', a, r[5]); continue
        rows.append({'asin': a, 'category': dept, 'type': typ,
                     'title_ar': str(r[2]).strip(), 'title_en': str(r[3]).strip() if len(r) > 3 else '',
                     'copy_ar': describe(a, r[2]), 'image': 'assets/scenes/%s_11.jpg' % a,
                     'link': 'https://www.amazon.eg/dp/%s?tag=%s' % (a, TAG),
                     'featured': '', 'offer': '', 'amazon_title': str(r[3]).strip() if len(r) > 3 else '', 'hold': '',
                     'status': str(r[14]).strip() if len(r) > 14 and r[14] is not None else ''})
        added.append(a)
    if added:
        with open('data/products.csv', 'w', encoding='utf-8', newline='') as f:
            w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)
    print('sheet sync: %d new products added, %d rows still waiting for images' % (len(added), waiting))
    for a in added: print('  +', a)


if __name__ == '__main__':
    main()
