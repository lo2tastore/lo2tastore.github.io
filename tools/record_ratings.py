#!/usr/bin/env python3
"""Record rating readings into data/ratings.json.

Owner instruction, 26 Dec: the readings are done by the production agent on the live
page and reach us as JSON (asin / rating / reviews / readAt). This script merges one
batch into data/ratings.json with the source and the read date, then re-runs the
coverage count. It never invents a value. A row with rating null is a real reading too - the
product page had no rating - so it is recorded as such (rating null, reviews 0) and
counted as read-but-unrated, not left looking unread. A row with no rating key at all,
or a rating outside 0-5, is refused and reported.

Input: a JSON file, either a list of rows or {"rows": [...]}, each row:
  {"asin": "B0...", "rating": 4.3, "reviews": 120, "readAt": "2026-12-26"}
  (read_at is accepted too; a row with a null rating is refused, not recorded)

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

    accepted, unrated, refused, needs_count = [], [], [], []
    for r in rows:
        asin = str(r.get('asin', '')).strip()
        if not asin or 'rating' not in r:
            refused.append(r)
            continue
        rating = r.get('rating')
        reviews = r.get('reviews', r.get('reviewCount'))
        read_at = str(r.get('readAt') or r.get('read_at') or today)
        if rating is None:
            # read, and the page had no rating: record the reading, never a number
            ratings[asin] = {'rating': None, 'reviewCount': 0, 'readAt': read_at,
                             'source': source, 'noRating': True}
            unrated.append(asin)
            continue
        if not isinstance(rating, (int, float)) or not 0 < float(rating) <= 5:
            refused.append(r)
            continue
        # A rating with no review count is still a real reading (owner instruction, 31 Dec 2026):
        # the count is recorded as unknown, never as zero, and the row goes on a re-read list.
        if isinstance(reviews, int) and reviews >= 0:
            ratings[asin] = {'rating': float(rating), 'reviewCount': int(reviews),
                             'readAt': read_at, 'source': source}
            accepted.append((asin, float(rating), int(reviews)))
        else:
            ratings[asin] = {'rating': float(rating), 'reviewCount': None,
                             'readAt': read_at, 'source': source}
            needs_count.append(asin)

    if not dry:
        RATINGS.write_text(json.dumps(ratings, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('%s%d rated row(s) recorded, %d read with no rating, %d rating with no review count, %d refused'
          % ('[dry-run] ' if dry else '', len(accepted), len(unrated), len(needs_count), len(refused)))
    for a in accepted:
        print('  + %s %s (%d)' % a)
    if needs_count:
        print('  ~ rating recorded, review count unknown - re-read the page: %s' % ', '.join(needs_count))
    for r in refused:
        print('  ! refused: %s' % json.dumps(r, ensure_ascii=False))
    if not dry:
        subprocess.run([sys.executable, str(ROOT / 'tools' / 'rating_coverage.py')])
    return 0


if __name__ == '__main__':
    sys.exit(main())
