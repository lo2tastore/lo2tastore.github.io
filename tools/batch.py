#!/usr/bin/env python3
"""Publish a photo batch: crop, append rows, build, publish, verify live.
Usage: python3 tools/batch.py /tmp/batch.json
Manifest: [{"asin","file","category","type","type_ar","title_ar","title_en","link"}]
A type that is missing from the category is created from type_ar, so a new
department never blocks a publish. Rows already in products.csv are skipped.
"""
import json, csv, sys, subprocess, hashlib, time, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
man = json.load(open(sys.argv[1]))
CATS = json.load(open('data/categories.json'))
BASE = 'https://lo2tastore.github.io'

def ensure_type(cat, slug, ar):
    c = next((x for x in CATS if x['slug'] == cat), None)
    if c is None:
        raise SystemExit('unknown category: ' + cat)
    if not any(t['slug'] == slug for t in c['types']):
        c['types'].append({'slug': slug, 'title': ar})
        json.dump(CATS, open('data/categories.json', 'w'), ensure_ascii=False, indent=1)
        print('type created: %s/%s %s' % (cat, slug, ar))

def crop(src, dst):
    im = Image.open(src).convert('RGB'); W, H = im.size
    g = np.asarray(im.convert('L'), float)
    bx0, bx1, by0, by1 = int(W * 0.01), W - int(W * 0.01), int(H * 0.10), int(H * 0.80)
    nw = g[by0:by1, bx0:bx1] < 238
    ys = np.where(nw.any(axis=1))[0]; xs = np.where(nw.any(axis=0))[0]
    if not len(ys) or not len(xs):
        raise SystemExit('no product found in ' + src)
    x0, x1 = bx0 + xs.min(), bx0 + xs.max(); y0, y1 = by0 + ys.min(), by0 + ys.max()
    c = im.crop((max(0, x0 - 16), max(0, y0 - 16), min(W, x1 + 16), min(H, y1 + 16)))
    w, h = c.size; s = int(max(w, h) * 1.05)
    sq = Image.new('RGB', (s, s), (255, 255, 255)); sq.paste(c, ((s - w) // 2, (s - h) // 2))
    sq.resize((900, 900), Image.LANCZOS).save(dst, quality=90, optimize=True)
    return (x0, y0, x1, y1)

rows = list(csv.DictReader(open('data/products.csv'))); fields = list(rows[0].keys())
have = {r['asin'] for r in rows}
BLOCKED = set(json.load(open('site.config.json', encoding='utf-8')).get('blockedAsins') or [])
new = []
for it in man:
    a = it['asin']
    if a in BLOCKED:
        print('  blocked ASIN, skipped entirely: %s' % a); continue
    ensure_type(it['category'], it['type'], it.get('type_ar') or it['type'])
    if it.get('cropped'):
        Image.open(it['file']).convert('RGB').save('assets/products/%s.jpg' % a, quality=90, optimize=True)
        print('photo %s (pre-cropped)' % a)
    else:
        box = crop(it['file'], 'assets/products/%s.jpg' % a)
        print('crop %s %s' % (a, box))
    if a in have:
        print('  row exists, photo only: %s' % a); continue
    new.append({'asin': a, 'category': it['category'], 'type': it['type'], 'title_ar': it['title_ar'],
                'title_en': it.get('title_en', ''), 'copy_ar': it.get('copy_ar') or 'الاسم والقسم من الكتالوج، والتفاصيل والسعر على صفحة أمازون.',
                'image': 'assets/products/%s.jpg' % a, 'link': it['link'], 'featured': '', 'offer': '',
                'amazon_title': it.get('title_en', ''), 'hold': ''})
if new:
    with open('data/products.csv', 'a', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        for r in new: w.writerow(r)
    print('rows added: %d' % len(new))

subprocess.run(['node', 'build.mjs'], check=True)
subprocess.run(['bash', 'tools/publish.sh'], check=True)

time.sleep(45)
ok = 0
for it in man:
    a = it['asin']
    code = subprocess.run(['curl', '-sS', '--max-time', '8', '-o', '/tmp/v_%s.html' % a, '-w', '%{http_code}', '%s/p/%s.html' % (BASE, a)], capture_output=True, text=True).stdout.strip()
    body = open('/tmp/v_%s.html' % a, encoding='utf-8', errors='ignore').read() if code == '200' else ''
    ic = subprocess.run(['curl', '-sS', '--max-time', '8', '-o', '/tmp/v_%s.jpg' % a, '-w', '%{http_code}', '%s/assets/products/%s.jpg?v=%d' % (BASE, a, int(time.time()))], capture_output=True, text=True).stdout.strip()
    loc = hashlib.md5(open('assets/products/%s.jpg' % a, 'rb').read()).hexdigest()
    rem = hashlib.md5(open('/tmp/v_%s.jpg' % a, 'rb').read()).hexdigest() if ic == '200' else ''
    good = code == '200' and 'lo2tastore11-21' in body and loc == rem
    ok += good
    print('%s page=%s tag=%s img=%s match=%s %s' % (a, code, 'lo2tastore11-21' in body, ic, loc == rem, 'OK' if good else 'CHECK'))
print('VERIFIED %d/%d' % (ok, len(man)))
