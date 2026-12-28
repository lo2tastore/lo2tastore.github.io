# Lo2ta Store — SEO audit (free, no keys, no server)

Two files to drop into the site repo:

- `audit.py` — crawls every URL in `sitemap.xml` and checks it against the rule
  thresholds OpenSEO uses (MIT, github.com/every-app/open-seo): title 10–60
  chars, meta description 70–160, thin content < 150 words, slow response
  > 1500 ms, duplicate title/description, canonical conflicts, missing/multiple
  h1, images without alt, noindex, and Product structured data (absolute `url`,
  first-party `aggregateRating` only).
- `.github/workflows/seo-audit.yml` — runs it on every push to `main`, daily at
  05:15 UTC, and on demand. Warnings only: the job never fails the build.

Standard library only (Python 3 on the runner), no API key, no DataForSEO, no
Cloudflare, nothing to pay for.

## Run it locally

```sh
python3 audit.py            # prints the summary, writes seo-report.json
SITE=https://example.com python3 audit.py
python3 audit.py --fail-on-critical   # later: fail on broken pages / missing titles / aggregateRating
```

## Baseline, 2026-12-28 (before any fix)

511 URLs, all HTTP 200, median 169 ms.

| issue | pages |
|---|---|
| Product `url` is relative (`/p/…`) | 428 |
| `aggregateRating` in Product schema (Amazon's numbers, not shown on the page) | 228 |
| meta description shorter than 70 chars | 203 |
| title longer than 60 chars | 176 |
| duplicate meta description (the placeholder sentence, ×32 ar / ×26 en) | 148 |
| duplicate title (department pages, 7 pairs) | 14 |
| meta description longer than 160 chars | 6 |
| thin content (< 150 words) | 2 |
| canonical conflict (`/index.html` → `/`, `/links/index.html` → `/links/`) | 2 |

No broken pages, no missing h1, no images without alt, no noindex. The site is
technically healthy; the problems are markup and copy.

## IndexNow

Google ignores IndexNow; it uses the sitemap plus Search Console. Bing, Yandex
and Seznam accept IndexNow and index in seconds instead of weeks.

1. Generate a key: 8–128 hex characters.
2. Commit it as `<key>.txt` in the repo root, so it is served at
   `https://lo2tastore.github.io/<key>.txt`.
3. Set the repository variable `INDEXNOW_KEY` to the same string.
   The workflow's last step then pings IndexNow on every push.

## After the fixes land

Flip the workflow's `python3 audit.py` to
`python3 audit.py --fail-on-critical` so broken pages, missing titles and
first-party-rating violations stop the build. Do that only once the 228
`aggregateRating` pages are clean, otherwise every deploy goes red.
