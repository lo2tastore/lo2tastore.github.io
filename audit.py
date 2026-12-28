#!/usr/bin/env python3
"""Lo2ta Store — technical SEO audit (stdlib only, no keys, no server).

Checks every URL in the site's sitemap against the rule thresholds used by
OpenSEO (MIT, github.com/every-app/open-seo):
  title 10-60 chars, meta description 70-160 chars, thin content < 150 words,
  slow response > 1500 ms, duplicate title/description, canonical conflicts,
  missing/duplicate h1, images without alt, noindex, Product structured data
  (absolute url, first-party aggregateRating only).

Usage:
  python3 audit.py                       # audits https://lo2tastore.github.io
  SITE=https://example.com python3 audit.py
  python3 audit.py --fail-on-critical    # exit 1 if critical findings (for CI)

Output: report written to seo-report.json and printed as a summary.
"""
import json, os, re, sys, time, collections
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse
import urllib.request, urllib.error

SITE = os.environ.get("SITE", "https://lo2tastore.github.io").rstrip("/")
UA = "Mozilla/5.0 (compatible; Lo2taSEOAudit/1.0; +%s)" % SITE
TITLE_MIN, TITLE_MAX = 10, 60
DESC_MIN, DESC_MAX = 70, 160
THIN_WORDS = 150
SLOW_MS = 1500


def fetch(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "text/html,*/*"})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read(), int((time.time() - t0) * 1000)
    except urllib.error.HTTPError as e:
        return e.code, b"", int((time.time() - t0) * 1000)
    except Exception:
        return 0, b"", int((time.time() - t0) * 1000)


def parse(html):
    s = html.decode("utf-8", "ignore")
    m = re.search(r"<title[^>]*>(.*?)</title>", s, re.S)
    title = re.sub(r"\s+", " ", m.group(1)).strip() if m else None
    d = re.search(r'<meta[^>]+name=["\']description["\'][^>]*content=["\']([^"\']*)', s, re.I) \
        or re.search(r'<meta[^>]+content=["\']([^"\']*)["\'][^>]*name=["\']description["\']', s, re.I)
    desc = d.group(1).strip() if d else None
    rob = re.search(r'<meta[^>]+name=["\']robots["\'][^>]*content=["\']([^"\']*)', s, re.I)
    rob = rob.group(1).lower() if rob else ""
    can = re.search(r'<link[^>]+rel=["\']canonical["\'][^>]*href=["\']([^"\']*)', s, re.I)
    canon = can.group(1).strip() if can else None
    h1 = [re.sub(r"<[^>]+>", "", h).strip() for h in re.findall(r"<h1[^>]*>(.*?)</h1>", s, re.S)]
    imgs = re.findall(r"<img\b[^>]*>", s, re.I)
    noalt = sum(1 for i in imgs if not re.search(r"\balt\s*=", i, re.I))
    ld = re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', s, re.S)
    types, agg, relurl, badbrand = [], 0, False, False
    for b in ld:
        try:
            data = json.loads(b)
        except Exception:
            continue
        stack = [data]
        while stack:
            n = stack.pop()
            if isinstance(n, dict):
                t = n.get("@type")
                if isinstance(t, str):
                    types.append(t)
                if t == "Product":
                    if isinstance(n.get("url"), str) and n["url"].startswith("/"):
                        relurl = True
                    if "aggregateRating" in n:
                        agg += 1
                stack.extend(n.values())
            elif isinstance(n, list):
                stack.extend(n)
    body = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s, flags=re.S | re.I)
    body = re.sub(r"<[^>]+>", " ", body)
    words = len(re.findall(r"[\w\u0600-\u06FF]+", body))
    return dict(title=title, desc=desc, robots=rob, canon=canon, h1=h1, noalt=noalt,
                types=sorted(set(types)), agg=agg, relurl=relurl, words=words)


def main():
    fail_ci = "--fail-on-critical" in sys.argv
    st, body, _ = fetch(SITE + "/sitemap.xml")
    if st != 200:
        print("cannot read sitemap: HTTP %s" % st)
        return 2
    urls = re.findall(r"<loc>([^<]+)</loc>", body.decode("utf-8", "ignore"))
    print("sitemap: %d urls" % len(urls))

    rows = []
    def work(u):
        code, html, ms = fetch(u)
        r = dict(url=u, status=code, ms=ms)
        if code == 200 and html:
            r.update(parse(html))
        return r
    with ThreadPoolExecutor(max_workers=8) as ex:
        rows = list(ex.map(work, urls))

    issues = collections.defaultdict(list)
    for r in rows:
        u = r["url"]
        if r["status"] != 200:
            issues["broken-page"].append((u, r["status"]))
            continue
        t = r.get("title")
        if not t:
            issues["missing-title"].append((u, None))
        elif len(t) > TITLE_MAX:
            issues["title-too-long"].append((u, len(t)))
        elif len(t) < TITLE_MIN:
            issues["title-too-short"].append((u, len(t)))
        d = r.get("desc")
        if not d:
            issues["missing-meta-description"].append((u, None))
        else:
            if len(d) > DESC_MAX:
                issues["meta-description-too-long"].append((u, len(d)))
            if len(d) < DESC_MIN:
                issues["meta-description-too-short"].append((u, len(d)))
        if not r.get("h1"):
            issues["missing-h1"].append((u, None))
        elif len(r["h1"]) > 1:
            issues["multiple-h1"].append((u, len(r["h1"])))
        if r.get("words", 0) < THIN_WORDS:
            issues["thin-content"].append((u, r.get("words")))
        if r.get("noalt"):
            issues["images-missing-alt"].append((u, r["noalt"]))
        if "noindex" in (r.get("robots") or ""):
            issues["noindex-page"].append((u, None))
        if r.get("canon") and r["canon"].rstrip("/") != u.rstrip("/"):
            issues["canonical-conflict"].append((u, r["canon"]))
        if r["ms"] > SLOW_MS:
            issues["slow-response"].append((u, r["ms"]))
        if r.get("agg"):
            issues["structured-data-aggregateRating"].append((u, r["agg"]))
        if r.get("relurl"):
            issues["structured-data-relative-url"].append((u, None))

    for field, key in (("title", "duplicate-title"), ("desc", "duplicate-meta-description")):
        groups = collections.defaultdict(list)
        for r in rows:
            if r.get(field):
                groups[r[field]].append(r["url"])
        for value, us in groups.items():
            if len(us) > 1:
                issues[key].append((value, us))

    CRITICAL = {"broken-page", "missing-title", "structured-data-aggregateRating"}
    report = dict(site=SITE, checked_at=time.strftime("%Y-%m-%dT%H:%M:%S%z"),
                  urls=len(urls), statuses=dict(collections.Counter(r["status"] for r in rows)),
                  summary={k: len(v) for k, v in sorted(issues.items(), key=lambda kv: -len(kv[1]))},
                  details={k: v[:50] for k, v in issues.items()})
    json.dump(report, open("seo-report.json", "w"), ensure_ascii=False, indent=1)

    print("\n%-40s %s" % ("issue", "pages"))
    for k, v in sorted(issues.items(), key=lambda kv: -len(kv[1])):
        print("%-40s %d" % (k, len(v)))
    ms = sorted(r["ms"] for r in rows)
    print("\nmedian %d ms · p95 %d ms" % (ms[len(ms) // 2], ms[int(len(ms) * 0.95)]))
    print("report: seo-report.json")
    if fail_ci and any(issues.get(k) for k in CRITICAL):
        print("\nCRITICAL findings present -> failing build")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
