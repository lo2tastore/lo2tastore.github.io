#!/usr/bin/env python3
"""Sheet availability -> data/out-of-stock.txt, deterministically.

Input is a snapshot of the «التوافر» column exported as
{asin: {"state": "...", "readAt": "YYYY-MM-DD HH:MM"}}. The sheet itself is read by the
agent (it holds the Google connection); this script only applies the rules, so the same
snapshot always produces the same file.

Rules (main, 23 Dec):
  * the LAST reading wins - a reading is compared by its own readAt, never by row order;
  * a product is excluded only after two consecutive readings say it is out, or when it is
    already excluded (an existing exclusion is not re-litigated by one fresh read);
  * a product whose latest reading says it is available is put back - the build restores
    pages, it does not only remove them;
  * «مش مقروء» and «تحقق» are not evidence: they change nothing;
  * a manual observation (data/availability-overrides.json) outranks a scan, because the
    newer reading wins - the override carries its own timestamp;
  * every change is appended to data/out-of-stock-changes.log with date, ASIN, from -> to,
    action and source.

Usage: python3 tools/availability_sync.py --snapshot /tmp/avail_snapshot.json [--dry-run]
"""
import argparse
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OOS = ROOT / 'data' / 'out-of-stock.txt'
STATE = ROOT / 'data' / 'availability-state.json'
OVERRIDES = ROOT / 'data' / 'availability-overrides.json'
LOG = ROOT / 'data' / 'out-of-stock-changes.log'

OUT_WORDS = {'غير متاح', 'out', 'out_of_stock'}
IN_WORDS = {'متاح', 'available', 'in_stock'}
KEEP_LAST = 6
from datetime import datetime
TODAY = datetime.now().strftime('%Y-%m-%d')


def read_json(path, default):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return default


def parse_oos(text):
    """Return (header lines, asin list) keeping the file's own order."""
    header, asins = [], []
    for line in text.splitlines():
        s = line.strip()
        if not s:
            continue
        if s.startswith('#'):
            header.append(line)
        else:
            asins.append(s)
    return header, asins


def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument('--snapshot', required=True)
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args(argv[1:])

    snap = read_json(pathlib.Path(args.snapshot), {})
    state = read_json(STATE, {})
    overrides = read_json(OVERRIDES, {})
    header, current = parse_oos(OOS.read_text(encoding='utf-8'))
    current_set = set(current)

    # merge the snapshot into the state, one entry per readAt
    added_readings = 0
    for asin, rec in snap.items():
        st = str(rec.get('state') or '').strip()
        at = str(rec.get('readAt') or '').strip()
        if not st or not at:
            continue
        readings = state.setdefault(asin, [])
        if any(r.get('readAt') == at for r in readings):
            continue
        readings.append({'state': st, 'readAt': at, 'source': 'sheet W'})
        added_readings += 1
    for asin in state:
        state[asin] = sorted(state[asin], key=lambda r: r.get('readAt', ''))[-KEEP_LAST:]

    def latest(asin):
        cands = list(state.get(asin, []))
        ov = overrides.get(asin)
        if ov and ov.get('readAt'):
            cands.append({'state': ov['state'], 'readAt': ov['readAt'], 'source': ov.get('source', 'manual')})
        if not cands:
            return None
        return max(cands, key=lambda r: r.get('readAt', ''))

    def consecutive_out(asin):
        readings = sorted(state.get(asin, []), key=lambda r: r.get('readAt', ''), reverse=True)
        n = 0
        for r in readings:
            if str(r.get('state')).strip() in OUT_WORDS:
                n += 1
            else:
                break
        return n

    to_add, to_remove, pending, kept, changes = [], [], [], [], []
    for asin in sorted(set(state) | current_set):
        last = latest(asin)
        if not last:
            continue
        st = str(last.get('state')).strip()
        if st in IN_WORDS:
            if asin in current_set:
                to_remove.append(asin)
        elif st in OUT_WORDS:
            if asin in current_set:
                kept.append(asin)
            elif consecutive_out(asin) >= 2:
                to_add.append(asin)
            else:
                pending.append((asin, last.get('readAt')))
        else:
            if asin in current_set:
                kept.append(asin)

    new_asins = [a for a in current if a not in set(to_remove)] + to_add
    out_lines = list(header)
    if to_add:
        out_lines.append('# --- %s — added from sheet «التوافر» after two consecutive out readings. ---' % TODAY)
        out_lines.extend(sorted(to_add))
    # keep the existing body order, then the new block
    body = [a for a in current if a not in set(to_remove)]
    if to_add:
        body.extend(sorted(to_add))
    text = '\n'.join(header + body) + '\n'

    for asin in to_add:
        changes.append('%s | %s | absent -> excluded | added | sheet W «التوافر»: two consecutive out readings' % (TODAY, asin))
    for asin in to_remove:
        last = latest(asin)
        changes.append('%s | %s | excluded -> included | removed | sheet W «التوافر» = %s (read %s)' % (
            TODAY, asin, last.get('state'), last.get('readAt')))

    print('snapshot asins: %d, new readings: %d' % (len(snap), added_readings))
    print('to add: %d, to remove: %d, kept excluded: %d, pending (one read only): %d' % (
        len(to_add), len(to_remove), len(kept), len(pending)))
    if pending:
        print('pending: ' + ', '.join('%s@%s' % p for p in pending[:20]))

    if args.dry_run:
        return 0

    OOS.write_text(text, encoding='utf-8')
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1, sort_keys=True) + '\n', encoding='utf-8')
    if changes:
        with LOG.open('a', encoding='utf-8') as fh:
            for line in changes:
                fh.write(line + '\n')
    print('file now holds %d ASINs' % len(body))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
