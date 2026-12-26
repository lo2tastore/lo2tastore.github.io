#!/usr/bin/env python3
"""Record rating readings into data/ratings.json.

Owner instruction, 26 Dec: the readings are done by the production agent on the live
page and reach us as JSON (asin / rating / reviews / readAt). This script merges one
batch into data/ratings.json with the source and the read date, then re-runs the
coverage count. It never invents a value: a row without a numeric rating is refused
and reported.

Input: a JSON file, either a list of rows or {"rows": [...]}, each row:
  {"asin": "B0...", "rating": 4.3, "reviews": 120, "readAt": "2026-12-26"}

Usage: python3 tools/record_ratings.py <file.json> [--source "..."] [--dry-run]
"""
import json, subprocess, sys, pathlib, datetime

ROOT = pathlib.Path(__file__).resolve().parent.parent
RATINGS = ROOT / 'data' / 'ratings.json'


def main():
    args = list(sys.argv[1:])
    dry = '--dry-run' in args
    args = [a for a in args if a != '--dry-run']
    source = 'production agent, live amazon.eg page'
    if '--source' in args:
        i = args.index('--source')
        source = args[i + 1]
        del args[i:i + 2]
    if not args:
        print('usage: record_ratings.py <file.json> [--source ...] [--dry-run]')
        return 2
    payload = json.loads(pathlib.Path(args[0]).read_text(encoding='utf-8'))
    rows = payload.get('rows') if isinstance(payload, dict) else payload
    ratings = json.loads(RATINGS.read_text(encoding='utf-8'))
    today = datetime.date.today().isoformat()

    accepted, refused = [], []
    for r in rows:
        asin = str(r.get('asin', '')).strip()
        rating = r.get('rating')
        reviews = r.get('reviews', r.get('reviewCount'))
        if not asin or not isinstance(rating, (int, float)) or not 0 < float(rating) <= 5:
            refused.append(r)
            continue
        if not isinstance(reviews, int) or reviews < 0:
            refused.append(r)
            continue
        ratings[asin] = {
            'rating': float(rating),
            'reviewCount': int(reviews),
            'readAt': str(r.get('readAt') or today),
            'source': source,
        }
        accepted.append((asin, float(rating), int(reviews)))

    if not dry:
        RATINGS.write_text(json.dumps(ratings, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('%s%d row(s) recorded, %d refused' % ('[dry-run] ' if dry else '', len(accepted), len(refused)))
    for a in accepted:
        print('  + %s %s (%d)' % a)
    for r in refused:
        print('  ! refused: %s' % json.dumps(r, ensure_ascii=False))
    if not dry:
        subprocess.run([sys.executable, str(ROOT / 'tools' / 'rating_coverage.py')])
    return 0


if __name__ == '__main__':
    sys.exit(main())
