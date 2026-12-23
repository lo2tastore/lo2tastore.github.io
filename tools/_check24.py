import json, re, os

os.chdir('/downloads/lo2ta-v2')
add = [x for x in json.load(open('/downloads/catalog-additions2-9d76383d.json')) if x['asin'] != 'B0FSDY2Y6P']
bad = []
for x in add:
    a = x['asin']
    p = 'dist/p/%s.html' % a
    if not os.path.exists(p):
        bad.append((a, 'no page'))
        continue
    h = open(p, encoding='utf-8').read()
    tag = ('amazon.eg/dp/%s?tag=lo2tastore11-21' % a) in h
    price = bool(re.search(r'ج\.م|"offers"|priceValidUntil|InStock', h))
    rating = bool(re.search(r'نجوم|التقييمات|★★★★', h))
    h1 = re.search(r'<h1[^>]*>(.*?)</h1>', h, re.S)
    h1txt = re.sub('<[^>]+>', '', h1.group(1)).strip() if h1 else ''
    imgs = re.findall(r'src="(/assets/scenes/[^"?]+)', h)
    ok_img = bool(imgs) and all(os.path.exists('dist' + s) for s in imgs)
    title_ok = h1txt.replace('&amp;', '&').strip() == x['t'].strip()
    flag = 'OK' if (tag and not price and not rating and ok_img and title_ok) else 'FLAG'
    print('%s %s tag=%s price=%s rating=%s img=%s title=%s h1len=%d imgs=%d' % (a, flag, tag, price, rating, ok_img, title_ok, len(h1txt), len(imgs)))
    if flag != 'OK':
        bad.append(a)
print('BAD:', bad)
