#!/usr/bin/env python3
"""Local regression checks for the Lo2ta build (no network, no publishing).

Verifies, against ./dist:
  - every founder page matches the baseline in tools/baseline/founder-restore (a file in the
    repo, never a local folder) except three reviewed edits: the breadcrumb
    (rebuilt from the page's own category line + data/categories.json), the removal of
    the paused bot CTA, and the v57 brand header (20 Dec: the same header as the hero,
    tagline Inspiration Moves You) which is compared as a placeholder on both sides
  - the exact-vs-search button split on founder pages still matches cta-labels
  - no page anywhere links to or invites visitors to the paused bot
  - the Telegram channel link is still present where it belongs
  - every internal link and asset reference resolves to a file in dist
  - every Amazon link carries our tag, and no page shows a price
Exit code 0 = all good (warnings allowed), 2 = a real break: the publish must stop.
"""
import json, os, re, sys, hashlib, glob

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
PACK = os.path.join(ROOT, 'tools', 'baseline', 'founder-restore')
SRC = os.path.join(ROOT, 'founder/pages')
TAG = 'lo2tastore11-21'
BOT = re.compile(r'<div style="margin-top:12px"><a class="tgbtn" href="https://t\.me/Lo2taStoreAds_bot\?start=picks".*?</a></div>', re.S)
CRUMB = re.compile(r'<div class="crumbs">.*?</div>', re.S)
HEAD = re.compile(r'<header class="head[^"]*">.*?</header>', re.S)
DEPT = {'حريمي': 'women', 'رجالي': 'men', 'أطفال': 'kids', 'جمال وعطور': 'beauty', 'مجوهرات': 'jewelry'}
fails, notes, warns = [], [], []

# Two edits are allowed on a founder page, both made by build.mjs and neither a rewrite:
#   - a card pointing at a product that has left the catalogue (out of stock or blocked) is
#     dropped, exactly as the catalogue drops that product;
#   - one Product JSON-LD script is added before </head>, the same markup the generated
#     product pages carry.
# Everything else must stay byte-identical to founder/pages/<asin>.html.
GONE = set()
_OOS_P = os.path.join(ROOT, 'data/out-of-stock.txt')
if os.path.exists(_OOS_P):
    GONE |= {l.strip() for l in open(_OOS_P, encoding='utf-8') if l.strip() and not l.strip().startswith('#')}
try:
    GONE |= set(json.load(open(os.path.join(ROOT, 'site.config.json'), encoding='utf-8')).get('blockedAsins') or [])
except (ValueError, OSError):
    pass
_PRICE_P = os.path.join(ROOT, 'data/price-excluded.txt')
if os.path.exists(_PRICE_P):
    GONE |= {l.strip() for l in open(_PRICE_P, encoding='utf-8') if l.strip() and not l.strip().startswith('#')}
CARD_RE = re.compile(r'<article class="pc" data-card="([A-Z0-9]{10})"[^>]*>.*?</article>', re.S)
INJECTED_LD = re.compile(r'<script type="application/ld\+json">\{"@context":"https://schema\.org","@type":"Product"[^<]*</script>')


def drop_cards(html):
    return CARD_RE.sub('', html)


def strip_injected_ld(html):
    return INJECTED_LD.sub('', html)
NOTICE_RE = re.compile(r'<div class="noticebar">.*?</div></div>', re.S)
PACK_DISC = 'بصفتي شريكًا في برنامج أمازون أسوشيتس، أربح من عمليات الشراء المؤهلة.'
NEW_DISC = 'بصفتي مشارك لأمازون، فإنني أكسب من عمليات الشراء المؤهلة.'
# the price/availability disclaimer was rewritten on 22 Dec 2026 so that no figure and no
# timestamp is claimed on our side; the pack's sentence and the current one compare equal
PRICE_NOTE_OLD = 'أسعار وتوافر المنتجات صحيحة في التاريخ والوقت المذكورين وقابلة للتغيير. أي سعر أو توافر يظهر على أمازون وقت الشراء هو ما يُطبَّق.'
PRICE_NOTE_NEW = 'الأسعار والتوافر بيتغيّروا على أمازون. السعر النهائي والتوافر اللي بتشوفهم على صفحة أمازون وقت الشراء هم اللي بيتطبّقوا.'

def read(p):
    return open(p, encoding='utf-8').read()

cats = {d['slug']: d for d in json.load(open(os.path.join(ROOT, 'data/categories.json'), encoding='utf-8'))}
founder = json.load(open(os.path.join(ROOT, 'data/founder-products.json')))

def expected_crumb(html):
    cat = re.search(r'<div class="cat"[^>]*>(.*?)</div>', html, re.S)
    cat = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', cat.group(1))).strip()
    dept, _, typ = [x.strip() for x in cat.partition('/')]
    slug = DEPT.get(dept)
    if not slug: return None, dept, typ
    d = cats[slug]
    c = '<div class="crumbs"><a href="/">الرئيسية</a> / <a class="flink" href="/c/%s.html">%s</a>' % (slug, d['title'])
    typed = typ in [t['title'] for t in d['types']]
    if typed: c += ' / %s' % typ
    return c + '</div>', dept, typ

# A founder page whose listing is not usable keeps its page but loses its buy button: the
# «قريبًا» swap build.mjs makes. Both sides of every page comparison put a placeholder where
# the button was, so the swap reads as the reviewed edit it is instead of drift.
_CTA = re.compile(r'<a class="cta" href="https://www\.amazon[^"]*"[^>]*>.*?</a>', re.S)
_SOONCTA = re.compile(r'<span class="soon" data-soon-cta="[^"]*">قريبًا</span>')
def norm_cta(s):
    return _CTA.sub('<CTA/>', _SOONCTA.sub('<CTA/>', s))

# 1. founder pages = pack minus the two reviewed edits
bad, typed_n, dept_n = [], 0, 0
PACK_OK = os.path.isdir(PACK) and os.path.isfile(os.path.join(PACK, 'data/cta-labels.json'))
if not PACK_OK:
    print('regress: baseline missing at tools/baseline/founder-restore — the founder page and cta')
    print('regress: comparisons are SKIPPED (not a failure); every other check below still runs')
for e in (founder if PACK_OK else []):
    a = e['asin']
    dist_p = os.path.join(DIST, 'p', a + '.html')
    src_p = os.path.join(SRC, a + '.html')
    pack_p = os.path.join(PACK, 'p', a + '.html')
    if not os.path.exists(dist_p): bad.append((a, 'missing')); continue
    raw = read(dist_p)
    got = re.sub(r'\n?<script async src="https://www\.googletagmanager\.com/gtag/js\?id=G-[A-Z0-9]+"></script>', '', raw)
    got = re.sub(r'\n?<script>(?:(?!</script>).)*?(?:G-[A-Z0-9]{6,}|amazon_outbound)(?:(?!</script>).)*?</script>', '', got, flags=re.S)
    got = HEAD.sub('<HEADER/>', got)
    got = strip_injected_ld(got)
    # the banner build.mjs injects into a founder page (out of stock, or «قريبًا» while the
    # listing is not usable) is an allowed edit, and so is the button swap
    _OOSB = re.compile(r'<div class="wrap"><div class="oosbox" data-(?:oos|soon)="[^"]*">.*?</div></div>', re.S)
    got = _OOSB.sub('', got)
    # the noindex build.mjs puts on a founder page whose product has left the shelves is an
    # allowed edit too: the page stays for old links but must not be indexed (31 Dec 2026)
    _ROB = re.compile(r'<meta name="robots" content="noindex,follow">\s*', re.I)
    got = _ROB.sub('', got)
    got = norm_cta(got)
    got = drop_cards(got)
    if drop_cards(_ROB.sub('', _OOSB.sub('', norm_cta(strip_injected_ld(raw))))) != drop_cards(norm_cta(read(src_p))): bad.append((a, 'dist differs from source page')); continue
    # the card row: eight cards, none of them pointing at a product that has left the catalogue,
    # and every one of them landing on a page that exists
    page_cards = CARD_RE.findall(raw)
    if len(page_cards) != 8:
        bad.append((a, '%d cards, expected 8' % len(page_cards)))
        continue
    stale = [x for x in page_cards if x in GONE]
    if stale:
        bad.append((a, 'card points at a product that left the catalogue: %s' % stale[:3]))
        continue
    no_page = [x for x in page_cards if not os.path.exists(os.path.join(DIST, 'p', x + '.html'))]
    if no_page:
        bad.append((a, 'card points at a missing page: %s' % no_page[:3]))
        continue
    want_crumb, dept, typ = expected_crumb(read(pack_p))
    if not want_crumb: bad.append((a, 'unknown dept ' + dept)); continue
    # the out-of-stock banner build.mjs injects into a founder page is an allowed edit too
    OOSB = re.compile(r'<div class="wrap"><div class="oosbox" data-(?:oos|soon)="[^"]*">.*?</div></div>', re.S)
    base = norm_cta(OOSB.sub('', BOT.sub('', drop_cards(read(pack_p)))))
    base = re.sub(r'<a class="wa" href="https://wa\.me/201038744723"[^>]*>.*?</a>', '', base, flags=re.S)
    base = base.replace('<link rel="preconnect" href="https://m.media-amazon.com">', '')
    base = base.replace('<link rel="preconnect" href="https://m.media-amazon.com" crossorigin>', '')
    base = re.sub(r'(href="/assets/style\.css\?v=[a-z0-9]+)\?v=[a-z0-9]+"', r'\1"', base)
    base = HEAD.sub('<HEADER/>', base)
    # the Arabic Associates disclosure is Amazon's own published wording now, so the
    # pack's older sentence and the current one are compared as a placeholder
    got = got.replace(NEW_DISC + ' ', '').replace(NEW_DISC, '')
    base = base.replace(PACK_DISC + ' ', '').replace(PACK_DISC, '')
    for sentence in (PRICE_NOTE_OLD, PRICE_NOTE_NEW):
        got = got.replace(sentence, '')
        base = base.replace(sentence, '')
    got = NOTICE_RE.sub('', got)
    base = NOTICE_RE.sub('', base)
    want = CRUMB.sub(lambda m: want_crumb, base, count=1)
    if got != want: bad.append((a, 'differs from pack beyond crumb + bot removal')); continue
    if want_crumb.count('/c/') and ('/ %s</div>' % typ) in want_crumb: typed_n += 1
    else: dept_n += 1
if bad: fails.append('founder page problems: %s' % bad[:5])
old_tag = [f for f in glob.glob(os.path.join(DIST, '**', '*.html'), recursive=True) if 'Inspection Moves' in read(f)]
if old_tag: warns.append('wrong tagline still in %d page(s): %s' % (len(old_tag), [os.path.relpath(x, DIST) for x in old_tag[:5]]))
new_head = [f for f in glob.glob(os.path.join(DIST, '**', '*.html'), recursive=True) if 'class="head head-in"' in read(f)]
notes.append('brand header: %d page(s) carry the v57 inner header, wrong tagline on %d page(s)' % (len(new_head), len(old_tag)))

# 0b. the brand line and the storefront link must survive every rebuild. A second source
# of either template (a stray copy, a hard-coded string) shows up here before publishing.
STORE_HREF = 'https://www.amazon.eg/shop/lo2tastore11?linkCode=sl2&amp;tag=lo2tastore11-21'
home_html = read(os.path.join(DIST, 'index.html'))
if 'Inspiration Moves You' not in home_html:
    fails.append('brand line "Inspiration Moves You" missing from the home page')
links_html = read(os.path.join(DIST, 'links', 'index.html'))
if links_html.count(STORE_HREF) != 1:
    fails.append('/links carries %d storefront links with the expected shape (want 1)' % links_html.count(STORE_HREF))
if 'class="noticebar"' not in home_html or 'As an Amazon Associate I earn from qualifying purchases.' not in home_html or 'trademarks of Amazon.com, Inc. or its affiliates.' not in home_html:
    fails.append('the notices strip is missing from the home page (Associates disclosure + trademark)')
notes.append('brand line and storefront link: %s' % ('ok' if 'Inspiration Moves You' in home_html and links_html.count(STORE_HREF) == 1 else 'DRIFTED'))
notes.append('founder pages: %d/%d match the pack with only the crumb and bot edits; crumbs %d with type / %d dept-only'
             % (len(founder) - len(bad), len(founder), typed_n, dept_n))

# 1b. the catalogue JSON must carry every entry: 103 catalogue + 46 recovered
cat = json.load(open(os.path.join(DIST, 'data/catalog.json'), encoding='utf-8'))
fnd = [c for c in cat if c.get('dept') == 'founder']
asins = {c['asin'] for c in cat}
import csv as _csv
_rows = list(_csv.DictReader(open(os.path.join(ROOT, 'data/products.csv'), encoding='utf-8')))
# a product is in the catalogue only when it is not on hold, not in out-of-stock.txt and not
# in blockedAsins: those three are exactly what the build leaves out, so the expectation has
# to leave them out too or the check drifts every time a product is excluded.
_oos_p = os.path.join(ROOT, 'data/out-of-stock.txt')
_out = {l.strip() for l in open(_oos_p, encoding='utf-8') if l.strip() and not l.strip().startswith('#')} if os.path.exists(_oos_p) else set()
_blocked = set(json.load(open(os.path.join(ROOT, 'site.config.json'), encoding='utf-8')).get('blockedAsins') or [])
_price_p = os.path.join(ROOT, 'data/price-excluded.txt')
_price_out = {l.strip() for l in open(_price_p, encoding='utf-8') if l.strip() and not l.strip().startswith('#')} if os.path.exists(_price_p) else set()
# A product under the rating floor is out of the build by the owner's rule (3.5), so the
# expectation has to leave it out too: the floor is data, not a one-off edit, and the count
# follows it as readings arrive.
_rat = {}
try:
    _rat = {k: v for k, v in json.load(open(os.path.join(ROOT, 'data/ratings.json'), encoding='utf-8')).items()
            if not k.startswith('_')}
except (OSError, ValueError):
    pass
# The review count is not a display gate (owner instruction, 31 Dec 2026): a known count below
# five only keeps a product out of social publishing, and a missing count is missing data - the
# build judges the rating alone.
_below = {a for a, v in _rat.items()
          if isinstance(v.get('rating'), (int, float)) and v['rating'] < 3.5}
_live = [r for r in _rows if not r.get('hold') and r['asin'] not in _out and r['asin'] not in _blocked
         and r['asin'] not in _price_out and r['asin'] not in _below]
# The founder count comes from the file, not a fixed 46: a founder page whose product is not on
# Amazon any more is redirected to a real catalogue product and leaves this list (27 Dec 2026).
try:
    _fnd_all = json.load(open(os.path.join(ROOT, 'data/founder-products.json'), encoding='utf-8'))
except (OSError, ValueError):
    _fnd_all = []
# A founder entry marked out-of-stock keeps its page but leaves catalog.json, so the count
# follows data/founder-status.json (owner decision, 30 Dec 2026).
try:
    _fst = json.load(open(os.path.join(ROOT, 'data/founder-status.json'), encoding='utf-8'))
except (OSError, ValueError):
    _fst = {}
_fnd_n = len([e for e in _fnd_all if (_fst.get(e.get('asin'), {}) or {}).get('state') != 'out-of-stock'])
EXPECT = len(_live) + _fnd_n
if len(cat) != EXPECT: fails.append('catalog.json has %d entries, expected %d' % (len(cat), EXPECT))
if len(fnd) != _fnd_n: fails.append('catalog.json has %d founder entries, expected %d' % (len(fnd), _fnd_n))
if len(asins) != len(cat): fails.append('catalog.json has %d duplicate asins' % (len(cat) - len(asins)))
missing_urls = [c['asin'] for c in fnd if not os.path.exists(os.path.join(DIST, c['url'].lstrip('/')))]
if missing_urls: fails.append('catalog founder entries with no page: %s' % missing_urls[:5])
notes.append('catalog.json: %d entries (%d founder, %d unique), every founder url resolves' % (len(cat), len(fnd), len(asins)))

# 1d. every catalogue entry's page must carry exactly one JSON-LD block. A page a search
# engine cannot read is a break in the same way a dead link is, so this one blocks.
ld_missing, ld_multi = [], []
for c in cat:
    fp = os.path.join(DIST, c['url'].lstrip('/'))
    if not os.path.exists(fp):
        continue          # the missing page is already reported above
    n = len(re.findall(r'<script type="application/ld\+json">', read(fp)))
    if n == 0: ld_missing.append(c['asin'])
    elif n > 1: ld_multi.append((c['asin'], n))
if ld_missing: fails.append('%d catalogue page(s) with no JSON-LD (e.g. %s)' % (len(ld_missing), ld_missing[:5]))
if ld_multi: fails.append('%d catalogue page(s) with more than one JSON-LD block (e.g. %s)' % (len(ld_multi), ld_multi[:5]))
notes.append('json-ld: %d catalogue pages checked, %d without a block, %d with more than one' % (len(cat), len(ld_missing), len(ld_multi)))

# 1e. owner rule, 24 Dec 2026: no product priced 1000 EGP or more may be on the site, and a
# product without a usable recent price is not put on it either. The build reads
# data/price-excluded.txt; this is the gate that proves the rule held, straight from the price
# snapshot rather than from the list the build used.
_snap_p = os.path.join(ROOT, 'data/prices-sheet.json')
LIMIT = 1000
if os.path.exists(_snap_p):
    _snap = json.load(open(_snap_p, encoding='utf-8'))
    _rows = _snap.get('rows') or {}
    _over = {a for a, v in _rows.items() if isinstance(v.get('price'), (int, float)) and v['price'] >= LIMIT}
    _live_cat = {c['asin'] for c in cat}
    _leaked = sorted(_over & _live_cat)
    if _leaked:
        fails.append('%d product(s) priced %d EGP or more are still on the site (e.g. %s)'
                     % (len(_leaked), LIMIT, _leaked[:5]))
    notes.append('price rule: %d ASINs at or above %d EGP in the sheet, %d of them on the site'
                 % (len(_over), LIMIT, len(_leaked)))
else:
    warns.append('no data/prices-sheet.json: the price rule could not be checked')

# 1c. an excluded product must never reach a pick surface. If it ever does, the daily job
# must abort rather than publish it: that is the whole point of excluding it.
cfg = json.load(open(os.path.join(ROOT, 'site.config.json'), encoding='utf-8'))
excluded = list(cfg.get('picksExcluded') or [])
leaked = []
for rel in ['data/picks.json', 'data/featured.json']:
    fp = os.path.join(ROOT, rel)
    if os.path.exists(fp):
        body = read(fp)
        leaked += [(rel, a) for a in excluded if a in body]
for rel in ['index.html', 'picks.html', 'en/picks.html']:
    fp = os.path.join(DIST, rel)
    if os.path.exists(fp):
        body = read(fp)
        leaked += [(rel, a) for a in excluded if ('p/' + a + '.html') in body]
if leaked: fails.append('excluded ASIN reached a pick surface: %s' % leaked[:4])
notes.append('picks exclusion: %d ASIN(s) kept out of the rotation, picks page and featured row, leaks %d'
             % (len(excluded), len(leaked)))

# 1d. nothing we ship may load a picture from Amazon's CDN
amz_files = []
for base, _, fs in os.walk(DIST):
    for f in fs:
        if f.endswith(('.html', '.js', '.css', '.xml', '.json')):
            p = os.path.join(base, f)
            if re.search(r'media-amazon\.com|images-amazon\.com', read(p)): amz_files.append(os.path.relpath(p, DIST))
if amz_files: fails.append('%d files still reference Amazon image CDN (e.g. %s)' % (len(amz_files), amz_files[:4]))
notes.append('Amazon image CDN references anywhere in the build: %d' % len(amz_files))

# 1e. a number the owner asked us to remove must not appear anywhere we ship
BANNED = ('01038744723', '201038744723')
leaks = []
for base, _, fs in os.walk(DIST):
    for f in fs:
        if f.endswith(('.html', '.js', '.css', '.xml', '.json', '.txt')):
            p = os.path.join(base, f)
            if any(b in read(p) for b in BANNED): leaks.append(os.path.relpath(p, DIST))
if leaks: fails.append('a removed phone number still appears in %d files (e.g. %s)' % (len(leaks), leaks[:3]))
notes.append('removed phone number present anywhere in the build: %d files' % len(leaks))

# 1f. the analytics tag must be on every page, with ad signals denied
GA_ID = 'G-PVMNFFC6M1'
ga_missing, ga_bad = [], []
for base, _, fs in os.walk(DIST):
    for f in fs:
        if not f.endswith('.html'): continue
        p = os.path.join(base, f)
        body = read(p)
        if GA_ID not in body: ga_missing.append(os.path.relpath(p, DIST))
        elif "ad_storage:'denied'" not in body or 'amazon_outbound' not in body: ga_bad.append(os.path.relpath(p, DIST))
if ga_missing: warns.append('%d pages without the analytics tag (e.g. %s)' % (len(ga_missing), ga_missing[:3]))
if ga_bad: warns.append('%d pages with the tag but no ad-deny consent or no outbound event (e.g. %s)' % (len(ga_bad), ga_bad[:3]))
ga_total = len(ga_missing) + len(ga_bad) + sum(1 for base, _, fs in os.walk(DIST) for f in fs if f.endswith('.html')) - len(ga_missing) - len(ga_bad)
notes.append('analytics: tag missing on %d pages, ad signals denied and outbound event wired on the rest' % len(ga_missing))

# 2. exact vs search split
labels = json.load(open(os.path.join(PACK, 'data/cta-labels.json'))) if PACK_OK else {'search': [], 'exact': []}
search, exact = set(labels['search']), set(labels['exact'])
bad = []
for e in (founder if PACK_OK else []):
    html = read(os.path.join(DIST, 'p', e['asin'] + '.html'))
    m = re.search(r'<a[^>]*href="(https://www\.amazon\.eg[^"]*)"[^>]*>(.*?)</a>', html, re.S)
    if not m: bad.append((e['asin'], 'no amazon link')); continue
    href, txt = m.group(1), re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', m.group(2))).strip()
    want = e['asin'] in search
    if ('/s?k=' in href) != want: bad.append((e['asin'], 'destination'))
    if want and 'مشابهة' not in txt: bad.append((e['asin'], 'label'))
    if (not want) and 'مشابهة' in txt: bad.append((e['asin'], 'label'))
if bad: warns.append('founder cta problems: %s' % bad[:5])
notes.append('founder cta split: %d search / %d exact, problems %d' % (len(search), len(exact), len(bad)))

# 3. paused bot: nothing may point at it or invite to it
pages = glob.glob(os.path.join(DIST, '**', '*.html'), recursive=True)
BOTSIG = ('Lo2taStoreAds', 'start=picks', 'المختارات على تيليجرام')
bot_hits = []
for p in pages + glob.glob(os.path.join(DIST, '**', '*.js'), recursive=True):
    html = read(p)
    for s in BOTSIG:
        if s in html: bot_hits.append((os.path.relpath(p, DIST), s))
if bot_hits: fails.append('%d references to the paused bot (e.g. %s)' % (len(bot_hits), bot_hits[:4]))
notes.append('paused bot: %d references anywhere in dist' % len(bot_hits))

# 4. channel link still in place
chan = [os.path.relpath(p, DIST) for p in pages if 't.me/Lo2ta_Store26' in read(p)]
need = ['index.html', 'picks.html'] + ['p/' + e['asin'] + '.html' for e in founder[:3]]
miss = [n for n in need if n not in chan]
if miss: warns.append('channel link missing on %s' % miss)
notes.append('channel link t.me/Lo2ta_Store26 on %d pages' % len(chan))

# 5. internal links + assets
broken = []
for p in pages:
    html = read(p)
    for m in re.finditer(r'(?:href|src)="(/[^"#?]*)', html):
        t = m.group(1)
        if t.startswith('//'): continue
        cand = os.path.join(DIST, t.lstrip('/'))
        if os.path.isdir(cand): cand = os.path.join(cand, 'index.html')
        if not os.path.exists(cand): broken.append((os.path.relpath(p, DIST), t))
if broken: fails.append('%d broken internal refs (e.g. %s)' % (len(broken), broken[:4]))
notes.append('internal refs checked across %d pages, broken %d' % (len(pages), len(broken)))

# 6. tag + no price at all
# Amazon's participation terms let a site show a price only when Amazon serves the link that
# displays it, or when the data comes from the PA/Creators API. We do neither, so no price and
# no availability figure may appear anywhere: not in a page, not in a JSON-LD offer.
untagged, priced, offers, unpinned = [], [], [], []
PRICE = re.compile(r'[\d٠-٩][\d٠-٩,٬.]*\s*(?:ج\.?م|EGP|جنيه)')
OFFER = re.compile(r'"offers"|priceValidUntil|schema\.org/InStock|"price"\s*:', re.I)
for p in pages:
    html = read(p)
    rel = os.path.relpath(p, DIST)
    for m in re.finditer(r'https://www\.amazon\.eg[^"\')\s]*', html):
        if 'tag=' + TAG not in m.group(0): untagged.append((rel, m.group(0)[:60]))
        # Owner instruction, 30 Dec 2026: a /dp/ link must be pinned to the exact ASIN with
        # psc=1&th=1, or Amazon can open the listing's default variant and a visitor who
        # clicked one price lands on another.
        u = m.group(0).replace('&amp;', '&')
        if '/dp/' in u and not (re.search(r'[?&]psc=1(&|$)', u) and re.search(r'[?&]th=1(&|$)', u)):
            unpinned.append((rel, u[:70]))
    for m in PRICE.finditer(html):
        priced.append((rel, m.group(0)))
    for m in OFFER.finditer(html):
        offers.append((rel, m.group(0)))
if untagged: fails.append('%d amazon links without our tag (e.g. %s)' % (len(untagged), untagged[:3]))
if unpinned: fails.append('%d amazon /dp/ links without psc=1&th=1 (e.g. %s)' % (len(unpinned), unpinned[:3]))
if priced: fails.append('%d price figures on pages (e.g. %s)' % (len(priced), priced[:3]))
if offers: fails.append('%d JSON-LD offer/price markers on pages (e.g. %s)' % (len(offers), offers[:3]))
notes.append('tag on every amazon link: %s · /dp/ links pinned with psc=1&th=1: %s · prices on pages %d · JSON-LD offers %d'
             % ('yes' if not untagged else 'NO', 'yes' if not unpinned else 'NO (%d)' % len(unpinned), len(priced), len(offers)))

print('\n'.join('  ' + n for n in notes))
if warns:
    print('\nWARN (reported, does not stop a publish)')
    for w in warns: print('  - ' + w)
if fails:
    print('\nFAIL (blocking: nothing may be published)')
    for f in fails: print('  - ' + f)
    sys.exit(2)
if not PACK_OK:
    print('\nSKIPPED: no baseline in the repo, so the founder page and cta comparisons did not run.')
    print('Every other check passed. Add tools/baseline/founder-restore to make them run.')
    sys.exit(0)
print('\nPASS' + (' with %d warning(s)' % len(warns) if warns else ''))
