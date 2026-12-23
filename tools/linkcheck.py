# Internal + external link checker for dist/.
#
# HARD RULE (owner instruction, 11 Dec 2026, extended 12 Dec 2026): Amazon links are
# not this script's business at all. They are dropped from the check list while the
# built HTML is being read, before anything is counted, printed or requested, so the
# run neither requests, tests nor reports a single Amazon URL. A product link is
# verified by a person or not at all.
import os, re, sys, json, subprocess, concurrent.futures as cf

ROOT = 'dist'
BLOCKED = re.compile(r'(^|\.)(amazon\.[a-z.]+|media-amazon\.com|images-amazon\.com|ssl-images-amazon\.com|amazonaws\.com)$', re.I)

# Amazon also reaches us in two shapes that carry no "amazon" host: the amzn.to short
# form, and the storefront path /shop/<handle> that the links page and the footer use.
# Both are Amazon, so both are dropped here and never fetched.
SHORT = re.compile(r'(^|\.)(amzn\.to|amzn\.eu|a\.co)$', re.I)
STOREFRONT = re.compile(r'^https?://(?:www\.)?amazon\.[a-z.]+/shop/', re.I)

def is_amazon(url):
    host = re.sub(r'^https?://', '', url).split('/')[0].split(':')[0].lower()
    return bool(BLOCKED.search(host)) or 'amazon' in host or bool(SHORT.search(host)) or bool(STOREFRONT.match(url))

pages = {}
for dp, _, fs in os.walk(ROOT):
    for f in fs:
        if f.endswith('.html'):
            p = os.path.join(dp, f)
            pages[p] = open(p, encoding='utf-8', errors='ignore').read()

href = re.compile(r'(?:href|src)="([^"]+)"')
internal, external = set(), set()
for p, html in pages.items():
    for u in href.findall(html):
        if u.startswith(('http://', 'https://')):
            external.add(u)
        elif u.startswith('#') or u.startswith('tel:'):
            pass
        elif u.startswith('mailto:'):
            external.add(u)
        elif u.startswith('//'):
            external.add('https:' + u)
        else:
            internal.add(u.split('#')[0])

# drop Amazon rows here, silently: nothing below can see, count or fetch them
external = {u for u in external if not is_amazon(u)}

def resolve(u):
    path = u.split('?')[0]
    p = os.path.normpath(os.path.join(ROOT, path.lstrip('/')))
    if p.endswith('/') or os.path.isdir(p):
        p = os.path.join(p, 'index.html')
    return p

bad_int = [(u, resolve(u)) for u in sorted(internal) if not os.path.exists(resolve(u))]
ext = sorted(external)
print('pages', len(pages), 'internal links', len(internal), 'external links', len(external))
print('BROKEN INTERNAL:', len(bad_int))
for u, p in bad_int[:20]:
    print('  ', u, '->', p)

if os.environ.get('SKIP_FETCH') == '1':
    print('DRY RUN: not fetching', len(ext), 'external links')
    sys.exit(0)

def check(u):
    if u.startswith('mailto:'):
        return (u, 'mailto', '', '')
    cmd = ['curl', '-sSL', '--max-time', '25', '-o', '/dev/null', '-w', '%{http_code} %{url_effective}',
           '-A', 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36',
           '--compressed', u]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=40).stdout.strip()
        code, _, eff = out.partition(' ')
        return (u, code, eff, '')
    except Exception as e:
        return (u, 'ERR', '', str(e)[:80])

res = []
with cf.ThreadPoolExecutor(max_workers=8) as ex:
    for r in ex.map(check, ext):
        res.append(r)
bad = [r for r in res if r[1] not in ('200', 'mailto')]
print('EXTERNAL checked', len(res), 'non-200:', len(bad))
for u, c, eff, err in bad:
    print('  ', c, u, '->', eff[:90], err)
json.dump({'bad_internal': bad_int, 'bad_external': bad},
          open('/tmp/linkcheck.json', 'w'), indent=1)
