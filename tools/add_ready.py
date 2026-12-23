#!/usr/bin/env python3
import csv, json, os, sys
LIMIT = int(sys.argv[1]) if len(sys.argv) > 1 else 30
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
DEVALIAS = {'حريمي': 'women', 'نساء': 'women', 'رجالي': 'men', 'رجال': 'men', 'أطفال': 'kids', 'اطفال': 'kids',
            'جمال وعناية': 'beauty', 'جمال وعطور': 'beauty'}
TYPEALIAS = {'فساتين': 'dresses', 'أحذية': 'shoes', 'احذية': 'shoes', 'حقائب': 'bags', 'شنط': 'bags', 'ساعات': 'watches',
             'بلوزات': 'blouses', 'بناطيل': 'trousers', 'بنطلونات': 'trousers', 'بيجاما': 'pyjamas', 'بيجامات': 'pyjamas',
             'شرابات': 'socks', 'جوارب': 'socks', 'تيشيرتات': 'tees', 'قمصان': 'shirts', 'جاكيتات': 'jackets',
             'هودي': 'hoodies', 'هوديز': 'hoodies', 'تريكو': 'knitwear', 'عبايات': 'abayas', 'كارديجان': 'cardigans',
             'أوشحة': 'scarves', 'اوشحة': 'scarves', 'محافظ': 'wallets', 'أحزمة': 'belts', 'احزمة': 'belts',
             'شنط ظهر': 'backpacks', 'قفطان': 'caftan', 'نظارات شمسية': 'sunglasses', 'حجاب': 'hijab',
             'عطور': 'fragrance', 'عناية بالبشرة': 'skincare', 'مكياج': 'makeup', 'ولادي': 'boys', 'بناتي': 'girls', 'بيبي': 'baby'}
DEPT_OVERRIDE = {'مجوهرات': ('jewelry', 'jewelry')}
OVERRIDES = {'B0FKNNY9S9': {'title_ar': 'تيشيرت رجالي نبيتي بأكمام قصيرة — رقبة دائرية',
                            'copy_ar': 'تيشيرت نبيتي بقصة عادية ورقبة دائرية. الاسم في الشيت كان بيقول قميص أبيض والصور بتوضح إنه تيشيرت نبيتي.',
                            'dept': 'men', 'type': 'tees'}}
TAG = 'lo2tastore11-21'
DEFAULT_COPY = 'التفاصيل الكاملة للمقاس والخامة على صفحة أمازون.'
rows = list(csv.DictReader(open('data/products.csv', encoding='utf-8')))
fields = list(rows[0].keys())
have = {r['asin'] for r in rows}
BLOCKED = set(json.load(open('site.config.json', encoding='utf-8')).get('blockedAsins') or [])
ready = [r for r in csv.DictReader(open('/tmp/b7/ALL_ready_asins.csv', encoding='utf-8'))
         if r.get('asin') and r['asin'] != 'ASIN' and r['asin'] not in have]
ready.sort(key=lambda r: int(r['sheet_row']))
added, skipped = [], []
for r in ready[:LIMIT]:
    a = r['asin']
    if a in BLOCKED: skipped.append((a, 'blocked')); continue
    if not (os.path.exists('assets/scenes/%s_11.jpg' % a) and os.path.exists('assets/scenes/%s_45.jpg' % a)):
        skipped.append((a, 'image missing')); continue
    ov = OVERRIDES.get(a, {})
    parts = [x.strip() for x in str(r['section']).split('/')]
    if ov.get('dept'):
        dept, typ = ov['dept'], ov['type']
    elif parts and parts[-1] in DEPT_OVERRIDE:
        dept, typ = DEPT_OVERRIDE[parts[-1]]
    else:
        dept = DEVALIAS.get(parts[0]) if parts else None
        typ = TYPEALIAS.get(parts[1]) if len(parts) > 1 else None
    if not dept or not typ: skipped.append((a, 'category: ' + str(r['section']))); continue
    url = r.get('amazon_url') or ''
    if 'tag=' + TAG not in url: url = 'https://www.amazon.eg/dp/%s?tag=%s' % (a, TAG)
    rows.append({'asin': a, 'category': dept, 'type': typ,
                 'title_ar': ov.get('title_ar') or r['name_ar'].strip(), 'title_en': '',
                 'copy_ar': ov.get('copy_ar') or DEFAULT_COPY,
                 'image': 'assets/scenes/%s_11.jpg' % a, 'link': url,
                 'featured': '', 'offer': '', 'amazon_title': r['name_ar'].strip(), 'hold': ''})
    added.append((a, dept, typ))
with open('data/products.csv', 'w', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=fields); w.writeheader(); w.writerows(rows)
print('added %d (catalogue %d), skipped %d' % (len(added), len(rows), len(skipped)))
for s in skipped: print('  !', s)
