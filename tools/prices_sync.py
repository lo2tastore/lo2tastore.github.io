#!/usr/bin/env python3
"""Sheet price readings -> data/prices.json + data/sheet-prices.json.

Two sheets carry readings, and both are read here:

  «الكتالوج»        one row per product: column B = ASIN, S = «السعر التقريبي (ج.م)»,
                    T = «تاريخ الفحص (توقيت القاهرة)». This is the row's current reading.
  «سجل الأسعار»     append-only log: ASIN, المنتج, السعر (EGP), وقت القراءة (القاهرة),
                    مين قرأه, المصدر, ملاحظات. This is the history.

The newest reading per ASIN wins. Two files are written:

  data/prices.json        the site's own shape  {asin: {amount, currency, readAt}}
  data/sheet-prices.json  the shape the SEO job reads
                          {asin: {price: "949", checked: "2026-12-22 15:44", band: ""}}

Rules this script keeps:
  - the source column is accepted in either shape the operator writes it ("amazon.eg" or the
    full product link) and is never a reason to drop a row.
  - a row with no readable time is dropped; a row whose price cell has no figure means the
    scan found nothing to read, so that ASIN keeps no figure at all — an older price can
    never outlive a newer "nothing there" reading.
  - prices written in Arabic-Indic digits, with thousands separators or with a currency
    suffix still parse.

Usage: python3 tools/prices_sync.py FILE [FILE ...]
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WHEN = re.compile(r'^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$')
AR_DIGITS = str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')
PRICE_COLS = ('السعر التقريبي (ج.م)', 'السعر (EGP)', 'السعر')
WHEN_COLS = ('تاريخ الفحص (توقيت القاهرة)', 'وقت القراءة (القاهرة)', 'وقت القراءة', 'تاريخ الفحص')

def amount_of(raw):
    s = str(raw or '').strip().translate(AR_DIGITS)
    s = s.replace(',', '').replace('٫', '.').replace('٬', '')
    m = re.search(r'\d+(?:\.\d+)?', s)
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None

def source_of(raw):
    s = str(raw or '').strip()
    if not s:
        return ''
    return 'amazon.eg' if ('amazon.eg' in s or s.lower() == 'amazon.eg') else s[:80]

def pick(header, names):
    for n in names:
        for i, h in enumerate(header):
            if h == n:
                return i
    return None

def main(argv):
    if not argv:
        raise SystemExit(__doc__.strip().splitlines()[-1])
    out, no_time, no_figure, older = {}, 0, 0, 0
    for path in argv:
        data = json.load(open(path, encoding='utf-8'))
        values = data['values'] if isinstance(data, dict) else data
        header = [str(h).strip() for h in values[0]]
        i_asin = pick(header, ('ASIN',))
        i_price = pick(header, PRICE_COLS)
        i_when = pick(header, WHEN_COLS)
        i_src = pick(header, ('المصدر', 'مصدر السعر'))
        if i_asin is None or i_price is None or i_when is None:
            print('prices: %s skipped (needs ASIN + a price column + a read-time column)' % os.path.basename(path))
            continue
        for r in values[1:]:
            if len(r) <= max(i_asin, i_when):
                no_time += 1; continue
            asin = str(r[i_asin] or '').strip().upper()
            when = str(r[i_when] or '').strip().replace('T', ' ')
            if not re.fullmatch(r'[A-Z0-9]{10}', asin) or not WHEN.match(when):
                no_time += 1; continue
            if i_src is not None and len(r) > i_src:
                source_of(r[i_src])  # either shape is fine; never gates a row
            amount = amount_of(r[i_price] if len(r) > i_price else '')
            prev = out.get(asin)
            if prev and prev['readAt'] > when:
                older += 1; continue
            if amount is None or amount <= 0:
                out.pop(asin, None)      # newest reading says: no figure for this ASIN
                no_figure += 1
                continue
            out[asin] = {'amount': round(amount, 2), 'currency': 'EGP', 'readAt': when}
    site = os.path.join(ROOT, 'data/prices.json')
    seo = os.path.join(ROOT, 'data/sheet-prices.json')
    with open(site, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1); f.write('\n')
    sheet = {a: {'price': ('%g' % v['amount']), 'checked': v['readAt'], 'band': ''} for a, v in out.items()}
    with open(seo, 'w', encoding='utf-8') as f:
        json.dump(sheet, f, ensure_ascii=False, indent=1); f.write('\n')
    newest = max((v['readAt'] for v in out.values()), default='-')
    print('prices: %d ASINs written, newest reading %s, %d rows with no usable time, %d newest-row no-figure, %d older-than-kept'
          % (len(out), newest, no_time, no_figure, older))
    return 0

if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
