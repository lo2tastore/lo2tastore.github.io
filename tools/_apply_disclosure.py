import io, json, glob

OLD_D = 'بصفتي شريكًا في برنامج أمازون أسوشيتس، أربح من عمليات الشراء المؤهلة.'
NEW_D = 'بصفتي مشارك لأمازون، فإنني أكسب من عمليات الشراء المؤهلة.'
TRADEMARK_EN = 'Amazon and the Amazon logo are trademarks of Amazon.com, Inc. or its affiliates.'

# 1. config: disclosure + new trademark key
p = 'site.config.json'
s = io.open(p, encoding='utf-8').read()
assert s.count(OLD_D) == 1, s.count(OLD_D)
s = s.replace(OLD_D, NEW_D)
anchor = '"disclosureEn": "As an Amazon Associate I earn from qualifying purchases.",'
assert anchor in s
s = s.replace(anchor, anchor + '\n  "trademarkNoticeEn": "%s",' % TRADEMARK_EN)
io.open(p, 'w', encoding='utf-8').write(s)
d = json.load(open(p))
print('config disclosureAr:', d['disclosureAr'])
print('config trademarkNoticeEn:', d['trademarkNoticeEn'])

# 2. i18n: rewrite the two disclosure keys
p = 'data/i18n.json'
raw = io.open(p, encoding='utf-8').read()
d = json.loads(raw)
out = {}
n = 0
for k, v in d.items():
    if OLD_D in k:
        k = k.replace(OLD_D, NEW_D)
        n += 1
    out[k] = v
print('i18n keys rewritten', n)
io.open(p, 'w', encoding='utf-8').write(json.dumps(out, ensure_ascii=False, indent=1) + '\n')

# 3. founder pages
tot = 0
files = 0
for f in sorted(glob.glob('founder/pages/*.html')):
    t = io.open(f, encoding='utf-8').read()
    c = t.count(OLD_D)
    if c:
        io.open(f, 'w', encoding='utf-8').write(t.replace(OLD_D, NEW_D))
        tot += c
        files += 1
print('founder pages', files, 'occurrences', tot)
