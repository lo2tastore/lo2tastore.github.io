#!/usr/bin/env python3
"""Append ready products from a batch CSV to data/products.csv.

Batch CSVs come from the photo agent: asin, name_ar, name_en, amazon_url, ...
Category/type come from the catalogue sheet export (data/sheet-export.json),
never from the CSV. Rows are appended, never reordered. No price ever lands here.
"""
import csv, json, os, sys, collections

LIMIT = int(sys.argv[1]) if len(sys.argv) > 1 else 30
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

DEVALIAS = {'حريمي': 'women', 'نساء': 'women', 'رجالي': 'men', 'رجال': 'men',
            'أطفال': 'kids', 'اطفال': 'kids', 'جمال وعناية': 'beauty', 'جمال وعطور': 'beauty'}
TYPEALIAS = {'فساتين': 'dresses', 'أحذية': 'shoes', 'احذية': 'shoes', 'حقائب': 'bags', 'شنط': 'bags',
             'ساعات': 'watches', 'بلوزات': 'blouses', 'بناطيل': 'trousers', 'بنطلونات': 'trousers',
             'بيجاما': 'pyjamas', 'بيجامات': 'pyjamas', 'شرابات': 'socks', 'جوارب': 'socks',
             'تيشيرتات': 'tees', 'قمصان': 'shirts', 'جاكيتات': 'jackets', 'هودي': 'hoodies',
             'هوديز': 'hoodies', 'تريكو': 'knitwear', 'عبايات': 'abayas', 'كارديجان': 'cardigans',
             'أوشحة': 'scarves', 'اوشحة': 'scarves', 'محافظ': 'wallets', 'أحزمة': 'belts',
             'احزمة': 'belts', 'شنط ظهر': 'backpacks', 'قفطان': 'caftan', 'نظارات شمسية': 'sunglasses',
             'حجاب': 'hijab', 'عطور': 'fragrance', 'عناية بالبشرة': 'skincare', 'مكياج': 'makeup',
             'ولادي': 'boys', 'بناتي': 'girls', 'بيبي': 'baby'}
# a whole department on its own, as he asked: jewellery is not squeezed into women
DEPT_OVERRIDE = {'مجوهرات': ('jewelry', 'jewelry')}
TAG = 'lo2tastore11-21'
OVERRIDES = {
    'B0HKTPXT1V': ('بلوزة بيج كريمي بياقة مانداريـن وأزرار أمامية — LOW MODEST',
                   'اللون بيج كريمي فاتح مش رمادي زي ما مكتوب في عنوان أمازون. قصّة واسعة بأكمام طويلة وفتحة أزرار أمامية.'),
    'B0DY6TMLLB': ('فستان ماكسي بأكمام طويلة وطبع هندسي — تركواز وأسود',
                   'الطبع أزرق تركواز وأسود، مش وردي. فستان طويل بقصة قميص وأزرار أمامية ورقبة واقفة.'),
    'B0DWJ163H7': ('توب أسود مجعّد بدون أكمام — قصير',
                   'الصورة بتعرض طقم كامل (توب + جيبة)، والمنتج المعروض للبيع هو التوب بس.'),
}

sheet = {str(r[1]).strip(): r for r in json.load(open('data/sheet-export.json', encoding='utf-8'))['values'][1:] if len(r) > 5 and r[1]}
rows = list(csv.DictReader(open('data/products.csv', encoding='utf-8')))
fields = list(rows[0].keys())
have = {r['asin'] for r in rows}
BLOCKED = set(json.load(open('site.config.json', encoding='utf-8')).get('blockedAsins') or [])

ready = []
for p in ['/tmp/b1/batch1_ready.csv', '/tmp/b2/batch2_ready.csv', '/tmp/b3/batch3_ready.csv', '/tmp/b4/batch4_ready.csv', '/tmp/b5/batch5_ready.csv', '/tmp/b6/batch6_ready.csv']:
    if os.path.exists(p):
        ready += list(csv.DictReader(open(p, encoding='utf-8')))
ready = [r for r in ready if r['asin'] not in have]
ready.sort(key=lambda r: int(r['sheet_row']))

added, skipped = [], []
for r in ready[:LIMIT]:
    a = r['asin']
    if a in BLOCKED:
        skipped.append((a, 'blocked asin')); continue
    s = sheet.get(a)
    if not s:
        skipped.append((a, 'no sheet row')); continue
    if not (os.path.exists('assets/scenes/%s_11.jpg' % a) and os.path.exists('assets/scenes/%s_45.jpg' % a)):
        skipped.append((a, 'image missing')); continue
    parts = [x.strip() for x in str(s[5]).split('/')]
    if parts and parts[-1] in DEPT_OVERRIDE:
        dept, typ = DEPT_OVERRIDE[parts[-1]]
    else:
        dept = DEVALIAS.get(parts[0]) if parts else None
        typ = TYPEALIAS.get(parts[1]) if len(parts) > 1 else None
    if not dept or not typ:
        skipped.append((a, 'category: ' + str(s[5]))); continue
    url = r.get('amazon_url') or ''
    if 'tag=' + TAG not in url:
        url = 'https://www.amazon.eg/dp/%s?tag=%s' % (a, TAG)
    ta, ca = OVERRIDES.get(a, (r['name_ar'].strip(), 'التفاصيل الكاملة للمقاس والخامة على صفحة أمازون.'))
    rows.append({'asin': a, 'category': dept, 'type': typ,
                 'title_ar': ta, 'title_en': r['name_en'].strip(),
                 'copy_ar': ca, 'image': 'assets/scenes/%s_11.jpg' % a, 'link': url,
                 'featured': '', 'offer': '', 'amazon_title': r['name_en'].strip(), 'hold': ''})
    added.append((a, dept, typ, r['name_ar'][:40]))

with open('data/products.csv', 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)
print('added %d rows (catalogue now %d), skipped %d' % (len(added), len(rows), len(skipped)))
for a in added: print('  +', a)
for s in skipped: print('  ! skipped', s)
