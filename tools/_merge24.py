import json, csv, shutil, os

ROOT = '/downloads/lo2ta-v2'
os.chdir(ROOT)

add = json.load(open('/downloads/catalog-additions2-9d76383d.json'))

src_urls = {}
for line in open('/tmp/urls.tsv', encoding='utf-8'):
    line = line.strip()
    if not line:
        continue
    a, u = line.split(maxsplit=1)
    src_urls[a] = u

EXCLUDE = {'B0FSDY2Y6P'}   # listing photo is a size-chart graphic, not a product photo

COPY = {
 'B0G2H8DLF2': 'طقم حراري شتوي للنساء بقصة ضيقة، بيتلبس تحت الهدوم كطبقة أولى في البرد. الخامة والمقاسات معروضة على أمازون.',
 'B0HVC9K92Z': 'طقم حراري خفيف للنساء، بيتلبس تحت الهدوم اليومية. المقاسات والخامة معروضة على أمازون.',
 'B0HQ6G2GD5': 'طقم حراري من قطعتين للبنات، بيغطي الجسم في الشتا. المقاسات والخامة معروضة على أمازون.',
 'B0HTFVR3PH': 'طقم حراري رجالي من صوف القطن، طبقة تحت الهدوم بتحافظ على الدفا. المقاسات معروضة على أمازون.',
 'B0HW23G1D6': 'ثلاث أزواج جوارب شتوية سميكة بنقشة الغزلان، بتدفّي القدم في الجو البارد. المقاسات والخامة معروضة على أمازون.',
 'B0DJTHGS45': 'جوارب حرارية طويلة تنفع للكبار والصغار، وبتغطي الساق في الشتا. المقاسات والخامة معروضة على أمازون.',
 'B0HVZLNDTG': 'جوارب كاحل حرارية ببطانة تيري، تنفع للنساء والرجال. المقاسات والخامة معروضة على أمازون.',
 'B0HPYL388N': 'جوارب شتوية قصيرة للنساء ببطانة تيري دافية. المقاسات والألوان معروضة على أمازون.',
 'B0CPKGNB57': 'زوجان من الجوارب الشتوية الطويلة الدافية. المقاسات والخامة معروضة على أمازون.',
 'B0DDKY9H8M': 'طقم شتوي فيه قبعة ووشاح رقبة وقفازات، ببطانة دافية. المقاسات والألوان معروضة على أمازون.',
 'B07KSBH3VB': 'طقم شتوي من قبعة ووشاح وقفازات ببطانة صوف. المقاسات والألوان معروضة على أمازون.',
 'B07KS8ZQX4': 'طقم شتوي تاني بنفس التقسيمة: قبعة ووشاح وقفازات ببطانة صوف. المقاسات والألوان معروضة على أمازون.',
 'B09MV1FL9C': 'طقم من قبعة صوف ووشاح وقفازات، ينفع للرجال والنساء. المقاسات والألوان معروضة على أمازون.',
 'B0CFTYHT2S': 'طقم شتوي للأطفال فيه جوانتي وطاقية منسوجة. المقاسات والألوان معروضة على أمازون.',
 'B0HN567TY3': 'بلوفر تريكو قطني بقصة واسعة، مناسب للبرد الخفيف وفوق القميص. المقاسات والألوان معروضة على أمازون.',
 'B0HNPWQL6W': 'بلوفر تريكو مضلع بأكمام طويلة وفتحة إبهام. المقاسات والألوان معروضة على أمازون.',
 'B0HNPN68DB': 'بلوفر تريكو طويل برقبة عالية، دافي وبيتلبس لوحده. المقاسات والألوان معروضة على أمازون.',
 'B0HNGCPQG5': 'بلوفر تريكو طويل مضلع بأكمام دانتيل. المقاسات والألوان معروضة على أمازون.',
 'B0HNR3HXDH': 'بلوفر منسوج بلون أزرق ميتاليك وأكمام طويلة. المقاسات معروضة على أمازون.',
 'B0H67183B9': 'سويت شيرت شيربا رجالي بسحاب كامل وغطاء رأس، دافي للشتا. المقاسات والألوان معروضة على أمازون.',
 'B0H66P7NNR': 'هودي رجالي بسحاب كامل وجيوب قدام. المقاسات والألوان معروضة على أمازون.',
 'B0CZ7MRX53': 'هودي رجالي من الفرو بسوستة، دافي للبرد. المقاسات والألوان معروضة على أمازون.',
 'B0H66W8VS1': 'سويت شيرت رجالي بسحاب كامل بلون مارون. المقاسات والألوان معروضة على أمازون.',
}

SET_ASINS = {'B0DDKY9H8M', 'B07KSBH3VB', 'B07KS8ZQX4', 'B09MV1FL9C', 'B0CFTYHT2S'}

items = [x for x in add if x['asin'] not in EXCLUDE]

# 1. images: the 1:1 render belongs at the scenes root, which is the path products.csv uses
for x in items:
    a = x['asin']
    s = 'assets/scenes/thumb/%s_11.jpg' % a
    d = 'assets/scenes/%s_11.jpg' % a
    if not os.path.exists(s):
        raise SystemExit('missing thumb ' + s)
    shutil.copyfile(s, d)

# 2. scenes.json
sc = json.load(open('data/scenes.json', encoding='utf-8'))
for x in items:
    a = x['asin']
    sc[a] = {
        "card": "assets/scenes/card/%s_45.jpg" % a,
        "fp": "assets/scenes/%s_45.jpg" % a,
        "sq": "assets/scenes/thumb/%s_11.jpg" % a,
        "kind": "render",
        "source": "amazon-cdn:" + src_urls[a],
        "review": "render made from the listing photo; product shape and printed wording match the source",
        "checked": "compared side by side 2026-12-23",
        "status": "ready",
    }
json.dump(sc, open('data/scenes.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

# 3. products.csv
rows = list(csv.DictReader(open('data/products.csv', encoding='utf-8')))
fields = list(rows[0].keys())
have = {r['asin'] for r in rows}
new = []
for x in items:
    a = x['asin']
    if a in have:
        raise SystemExit('dup ' + a)
    typ = 'sets' if a in SET_ASINS else x['type']
    new.append({
        'asin': a,
        'category': x['dept'],
        'type': typ,
        'title_ar': x['t'],
        'title_en': x['te'],
        'copy_ar': COPY[a],
        'image': 'assets/scenes/%s_11.jpg' % a,
        'link': 'https://www.amazon.eg/dp/%s?tag=lo2tastore11-21' % a,
        'featured': '',
        'offer': '',
        'amazon_title': '',
        'hold': '',
    })
with open('data/products.csv', 'a', encoding='utf-8', newline='') as f:
    w = csv.DictWriter(f, fieldnames=fields)
    for r in new:
        w.writerow(r)
print('added rows:', len(new), 'total now:', len(rows) + len(new))

# 4. categories.json — the thermal type
cats = json.load(open('data/categories.json', encoding='utf-8'))
added = []
for c in cats:
    if c['slug'] in ('women', 'men', 'kids'):
        if not any(t['slug'] == 'thermal' for t in c['types']):
            idx = next((i for i, t in enumerate(c['types']) if t['slug'] == 'sets'), len(c['types']) - 1)
            c['types'].insert(idx + 1, {"slug": "thermal", "title": "ملابس حرارية", "titleEn": "Thermal"})
            added.append(c['slug'])
json.dump(cats, open('data/categories.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('thermal added to:', added)

# 5. drop the excluded product's renders
a = 'B0FSDY2Y6P'
for p in ['assets/scenes/%s_45.jpg' % a, 'assets/scenes/%s_11.jpg' % a,
          'assets/scenes/card/%s_45.jpg' % a, 'assets/scenes/thumb/%s_11.jpg' % a,
          'assets/products/%s.jpg' % a]:
    if os.path.exists(p):
        os.remove(p)
print('excluded', a)
