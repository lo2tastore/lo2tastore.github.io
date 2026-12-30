#!/usr/bin/env python3
"""One row per ASIN when the sheet carries two.

The catalogue sheet is the owner's file and no script edits it. It has carried two rows
for the same ASIN more than once: a staging row typed when the product was picked (no site
code yet) and the row that later got its code. Reading both would put the same product on
the site twice and let production cut the same reel twice, so every reader of the sheet
passes its rows through here first.

The rule (owner decision, 30 Dec 2026: never delete his rows, fix it in the code):
  - one row for an ASIN: kept as it is;
  - several rows: the last row that carries a site code wins, because the code is what the
    product page and the search box are keyed on;
  - when no row for that ASIN has a code, the last row wins (the sheet is append-only, so
    the last row is the newest word);
  - every dropped row is reported with its sheet row number, so the duplicate stays
    visible instead of being silently lost.

Usage:
    from sheet_dedupe import dedupe
    kept, warnings = dedupe(values, asin_col=1, code_col=23, first_row=2)
"""


def _cell(row, i):
    if i is None or i >= len(row) or row[i] is None:
        return ''
    return str(row[i]).strip()


def dedupe(rows, asin_col, code_col=None, first_row=1):
    """Return (kept_rows, warnings) for sheet rows, one row per ASIN.

    rows       the raw sheet values, header included (header is skipped)
    asin_col   0-based index of the ASIN column
    code_col   0-based index of the site-code column, or None when the sheet has none
    first_row  the sheet row number of rows[0], used only in the warnings
    """
    order, groups = [], {}
    for i, row in enumerate(rows):
        if i == 0:
            continue
        asin = _cell(row, asin_col)
        if not asin or asin.upper() == 'ASIN':
            continue
        if asin not in groups:
            order.append(asin)
            groups[asin] = []
        groups[asin].append((i, row))

    kept, warnings = [], []
    for asin in order:
        entries = groups[asin]
        if len(entries) == 1:
            kept.append(entries[0][1])
            continue
        coded = [(i, r) for i, r in entries if _cell(r, code_col)]
        winner = (coded or entries)[-1]
        code = _cell(winner[1], code_col)
        kept.append(winner[1])
        dropped = [i for i, _ in entries if i != winner[0]]
        warnings.append(
            '%s: %d rows in the sheet, kept row %d%s; ignored row(s) %s'
            % (asin, len(entries), winner[0] + first_row,
               (' (code %s)' % code) if code else ' (no row has a code)',
               ', '.join(str(i + first_row) for i in dropped))
        )
    return kept, warnings


if __name__ == '__main__':
    import json
    import sys

    src = sys.argv[1] if len(sys.argv) > 1 else 'data/sheet-export.json'
    data = json.load(open(src, encoding='utf-8'))
    values = data['values'] if isinstance(data, dict) else data
    header = [str(h).strip() for h in values[0]]

    def col(name):
        for i, h in enumerate(header):
            if h.startswith(name):
                return i
        return None

    kept, warnings = dedupe(values, col('ASIN'), col('كود الموقع'), first_row=2)
    print('%d sheet rows -> %d products' % (len(values) - 1, len(kept)))
    for w in warnings:
        print('  ! ' + w)
