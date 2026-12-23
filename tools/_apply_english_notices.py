import io, json, glob

NEW_D = 'بصفتي مشارك لأمازون، فإنني أكسب من عمليات الشراء المؤهلة.'
STRIP = ('<div class="noticebar"><div class="wrap nb-in">'
         '<span class="nb-line">As an Amazon Associate I earn from qualifying purchases.</span>'
         '<span class="nb-line">Amazon and the Amazon logo are trademarks of Amazon.com, Inc. or its affiliates.</span>'
         '</div></div>')

# 1. config: keep the Arabic string and its source, stop rendering it
p = 'site.config.json'
s = io.open(p, encoding='utf-8').read()
anchor = '  "disclosureArSource":'
i = s.index(anchor)
j = s.index('\n', s.index('",', i))
s = s[:j] + '\n  "disclosureArRendered": false,' + s[j:]
io.open(p, 'w', encoding='utf-8').write(s)
d = json.load(open(p))
print('disclosureAr kept:', d['disclosureAr'][:40], '| rendered:', d['disclosureArRendered'])

# 2. i18n: drop the Arabic disclosure keys, translate the price statement on its own
p = 'data/i18n.json'
d = json.load(open(p))
price_ar = json.load(open('site.config.json'))['priceStatementAr']
price_en = json.load(open('site.config.json'))['priceStatementEn']
out = {}
dropped = 0
for k, v in d.items():
    if k == NEW_D or k == NEW_D + ' ' + price_ar:
        dropped += 1
        continue
    out[k] = v
out[price_ar] = price_en
io.open(p, 'w', encoding='utf-8').write(json.dumps(out, ensure_ascii=False, indent=1) + '\n')
print('i18n keys dropped', dropped, '| price key added:', price_ar[:30])

# 3. founder pages: strip the Arabic disclosure, add the notice bar after <body>
files = 0
notes = 0
bars = 0
for f in sorted(glob.glob('founder/pages/*.html')):
    t = io.open(f, encoding='utf-8').read()
    orig = t
    t = t.replace(NEW_D + ' ', '')
    if NEW_D in t:
        t = t.replace(NEW_D, '')
        notes += 1
    if 'class="noticebar"' not in t:
        i = t.index('<body')
        j = t.index('>', i) + 1
        t = t[:j] + STRIP + t[j:]
        bars += 1
    if t != orig:
        io.open(f, 'w', encoding='utf-8').write(t)
        files += 1
print('founder pages changed', files, '| disclosure left in', notes, '| bars added', bars)
