#!/usr/bin/env python3
"""Hourly health check: built-site internal links + a rotating sample of live pages.

Never requests an Amazon host. Exits 1 on any failure, so a caller can act on it.
Usage: python3 tools/sitecheck.py [--sample 20]
"""
import os, re, sys, urllib.request, datetime, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = 'https://lo2tastore.github.io'
SAMPLE = 20
if '--sample' in sys.argv:
    SAMPLE = int(sys.argv[sys.argv.index('--sample') + 1])

fail = []

# 1. internal links in the built site
pages = {}
for dp, _, fs in os.walk(ROOT / 'dist'):
    for f in fs:
        if f.endswith('.html'):
            p = os.path.join(dp, f)
            pages[p] = open(p, encoding='utf-8', errors='ignore').read()
internal = set()
for html in pages.values():
    for u in re.findall(r'(?:href|src)="([^"]+)"', html):
        if u.startswith(('http://', 'https://', '#', 'mailto:', 'tel:', '//')):
            continue
        internal.add(u.split('#')[0].split('?')[0])
for u in sorted(internal):
    p = os.path.normpath(os.path.join(ROOT / 'dist', u.lstrip('/')))
    if u.endswith('/') or os.path.isdir(p):
        p = os.path.join(p, 'index.html')
    if not os.path.exists(p):
        fail.append('broken internal link %s' % u)
print('built pages %d, internal links %d, broken %d' % (len(pages), len(internal), len(fail)))

# 2. a rotating sample of live pages
def get(url):
    try:
        r = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'lo2ta-sitecheck/1.0'}), timeout=25)
        return r.getcode(), r.read().decode('utf-8', 'replace')
    except Exception as e:
        return getattr(e, 'code', 0), ''

c, sm = get(BASE + '/sitemap.xml')
if c != 200:
    fail.append('sitemap HTTP %s' % c)
urls = [u.replace(BASE, '') or '/' for u in re.findall(r'<loc>([^<]+)</loc>', sm)]
fixed = ['/', '/products.html', '/picks.html', '/links/', '/departments.html']
hour = datetime.datetime.now().hour + datetime.datetime.now().timetuple().tm_yday * 24
rest = [u for u in urls if u not in fixed]
start = hour % max(1, len(rest))
sample = fixed + [rest[(start + i) % len(rest)] for i in range(SAMPLE)]
for u in dict.fromkeys(sample):
    code, html = get(BASE + u)
    if code != 200:
        fail.append('%s HTTP %s' % (u, code))
    elif u == '/' and ('catband' not in html or 'tgcard' not in html):
        fail.append('/ missing a home section (catband or telegram card)')
    elif u == '/products.html' and html.count('class="pc"') < 50:
        fail.append('/products.html lists fewer products than expected')
print('live sample %d pages checked' % len(set(sample)))

if fail:
    print('FAIL')
    for f in fail: print('  ' + f)
    sys.exit(1)
print('PASS')
