#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Lo2ta Store — بناء السيو التقني (idempotent).

بيضيف على صفحات الموقع: JSON-LD Product + BreadcrumbList، عناوين وأوصاف
بكلمات بحث مصرية، Open Graph/Twitter، hreflang، sitemap.xml بـlastmod حقيقي،
وبيضمن إن robots.txt بيشاور على الـsitemap.

قواعد ثابتة (من سبيكة السيو):
- offers تظهر فقط لو السعر رقم أكبر من صفر وقراءته أقل من ٢٤ ساعة.
- السعر رقم فقط، ممنوع ٠ أو تقديري، وممنوع سعر أقدم من ٢٤ ساعة.
- ممنوع نضرب أمازون آليًا: الأسعار بتتقرأ من data/prices.json اللي بيتحدث من الشيت.
- كل صفحة عنوان ووصف مختلفين.
"""
import collections
import datetime
import hashlib
import html
import json
import os
import re
import subprocess

SITE = "https://lo2tastore.github.io"
_HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = _HERE if os.path.exists(os.path.join(_HERE, "index.html")) else os.path.dirname(_HERE)
CAIRO = datetime.timezone(datetime.timedelta(hours=2))
NOW = datetime.datetime.now(CAIRO)

BRANDS = [
    ("adidas", "adidas"), ("nike", "Nike"), ("puma", "Puma"), ("reebok", "Reebok"),
    ("skechers", "Skechers"), ("converse", "Converse"), ("new balance", "New Balance"),
    ("under armour", "Under Armour"), ("levi's", "Levi's"), ("levis", "Levi's"),
    ("tommy hilfiger", "Tommy Hilfiger"), ("calvin klein", "Calvin Klein"),
    ("michael kors", "Michael Kors"), ("guess", "GUESS"), ("coach", "Coach"),
    ("fossil", "Fossil"), ("casio", "Casio"), ("citizen", "Citizen"), ("seiko", "Seiko"),
    ("swatch", "Swatch"), ("pandora", "Pandora"), ("swarovski", "Swarovski"),
    ("lancome", "Lancôme"), ("lancôme", "Lancôme"), ("l'oréal", "L'Oréal"), ("loreal", "L'Oréal"),
    ("maybelline", "Maybelline"), ("eucerin", "Eucerin"), ("nivea", "Nivea"),
    ("garnier", "Garnier"), ("cerave", "CeraVe"), ("la roche-posay", "La Roche-Posay"),
    ("neutrogena", "Neutrogena"), ("vaseline", "Vaseline"), ("dove", "Dove"),
    ("koton", "Koton"), ("defacto", "DeFacto"), ("trendyol", "Trendyol"),
    ("lc waikiki", "LC Waikiki"), ("andora", "Andora"), ("mintra", "Mintra"),
    ("oraimo", "Oraimo"), ("huawei", "Huawei"), ("xiaomi", "Xiaomi"), ("redmi", "Redmi"),
    ("samsung", "Samsung"), ("apple", "Apple"), ("realme", "Realme"), ("oppo", "OPPO"),
    ("anker", "Anker"), ("jbl", "JBL"), ("sony", "Sony"), ("crocs", "Crocs"),
    ("clarks", "Clarks"), ("loritta", "Loritta"), ("bebo", "BEBO"), ("maestro", "Maestro"),
    ("forteen", "Forteen"), ("caesar", "CAESAR"),
]
BRANDS_AR = [
    ("كاسيو", "Casio"), ("بوما", "Puma"), ("أديداس", "adidas"), ("اديداس", "adidas"),
    ("نايك", "Nike"), ("سيتيزن", "Citizen"), ("فوسيل", "Fossil"), ("هواوي", "Huawei"),
    ("لانكوم", "Lancôme"), ("لوريال", "L'Oréal"), ("مايبيلين", "Maybelline"),
    ("يوسيرين", "Eucerin"), ("سامسونج", "Samsung"), ("شاومي", "Xiaomi"), ("ريدمي", "Redmi"),
    ("مايكل كورس", "Michael Kors"), ("جيس", "GUESS"), ("سكيتشرز", "Skechers"),
    ("ليفايس", "Levi's"), ("كالفن كلاين", "Calvin Klein"), ("تومي هيلفيغر", "Tommy Hilfiger"),
    ("باندورا", "Pandora"), ("سواروفسكي", "Swarovski"), ("كوتون", "Koton"),
    ("ديفاكتو", "DeFacto"), ("أندورا", "Andora"), ("اندورا", "Andora"),
    ("مينترا", "Mintra"), ("أوريمو", "Oraimo"), ("سوني", "Sony"), ("أنكر", "Anker"),
]


def read(p):
    with open(p, encoding="utf-8") as f:
        return f.read()


def write(p, s):
    with open(p, "w", encoding="utf-8", newline="") as f:
        f.write(s)


def txt(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s or "")).strip()


def esc(s):
    return html.escape(s or "", quote=True)


def ldjson(obj):
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    return '<script type="application/ld+json">%s</script>' % s.replace("</", "<\\/")


def cut(s, n):
    s = re.sub(r"\s+", " ", s or "").strip()
    if len(s) <= n:
        return s
    return s[:n].rsplit(" ", 1)[0].rstrip("،,.:;—-")


def fit(prefix, tail, limit=160):
    room = limit - len(tail)
    if len(prefix) > room:
        prefix = cut(prefix, max(room - 1, 10)) + "…"
    return prefix + tail


def git_dates():
    out = {}
    try:
        log = subprocess.run(["git", "log", "--format=@%cI", "--name-only", "--diff-filter=AM"],
                             cwd=ROOT, capture_output=True, text=True, timeout=180).stdout
    except Exception:
        return out
    cur = None
    for line in log.splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith("@"):
            cur = line[1:]
        elif cur and line not in out:
            out[line] = cur
    return out


def jpeg_size(path):
    try:
        d = open(path, "rb").read()
        i = 2
        while i < len(d) - 9:
            if d[i] != 0xFF:
                i += 1
                continue
            m = d[i + 1]
            if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                return (d[i + 7] << 8) + d[i + 8], (d[i + 5] << 8) + d[i + 6]
            if m in (0xD8, 0xD9) or 0xD0 <= m <= 0xD7:
                i += 2
                continue
            i += 2 + ((d[i + 2] << 8) + d[i + 3])
    except Exception:
        pass
    return None


def brand_of(name, en):
    blob = " %s %s " % (name.lower(), en.lower())
    for key, disp in BRANDS:
        if key in blob:
            return disp
    for key, disp in BRANDS_AR:
        if key in name:
            return disp
    return None


def load_prices():
    p = os.path.join(ROOT, "data", "prices.json")
    if not os.path.exists(p):
        return {}
    try:
        data = json.load(open(p, encoding="utf-8"))
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


def fresh_offer(asin, prices):
    """(السعر, آخر يوم صلاحية) لو السعر رقم > ٠ وقراءته أقل من ٢٤ ساعة، وإلا None."""
    rec = prices.get(asin)
    if not isinstance(rec, dict):
        return None
    raw = str(rec.get("price", "")).replace(",", "").strip()
    try:
        price = float(raw)
    except Exception:
        return None
    if price <= 0:
        return None
    when = None
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%d"):
        try:
            when = datetime.datetime.strptime(str(rec.get("checked", "")).strip(), fmt).replace(tzinfo=CAIRO)
            break
        except Exception:
            continue
    if when is None or (NOW - when).total_seconds() >= 86400:
        return None
    return ("%.2f" % price).rstrip("0").rstrip("."), (when + datetime.timedelta(days=1)).strftime("%Y-%m-%d")


def upsert_meta(head, attr, key, value):
    pat = re.compile(r'<meta %s="%s"[^>]*>' % (attr, re.escape(key)))
    tag = '<meta %s="%s" content="%s">' % (attr, key, esc(value))
    if pat.search(head):
        return pat.sub(lambda m: tag, head, count=1)
    return head.replace("</head>", tag + "</head>", 1)


def set_title(head, value):
    tag = "<title>%s</title>" % esc(value)
    if re.search(r"<title>.*?</title>", head, re.S):
        return re.sub(r"<title>.*?</title>", lambda m: tag, head, count=1, flags=re.S)
    return head.replace("</head>", tag + "</head>", 1)


AR_PRICELINE = "السعر بيتحدّث كل يوم من أمازون. شوف السعر الحالي على أمازون."
EN_PRICELINE = "The price is updated daily on Amazon. View the current price on Amazon."


def strip_prices(h, lang):
    """قاعدة أمازون: ممنوع نعرض سعر أو توفر من عندنا. بنشيل بلوك السعر ونسيب زر أمازون."""
    h = re.sub(r'\s*<div class="pricebox"[^>]*>.*?</div>', "", h, flags=re.S)
    line = EN_PRICELINE if lang == "en" else AR_PRICELINE
    h = re.sub(r'<p class="priceline">.*?</p>', '<p class="priceline">%s</p>' % line, h, flags=re.S)
    return h


def strip_block(s, name):
    return re.sub(r"<!-- seo:%s:start -->.*?<!-- seo:%s:end -->" % (name, name), "", s, flags=re.S)


def wrap_block(name, body):
    return "<!-- seo:%s:start -->%s<!-- seo:%s:end -->" % (name, body, name)


def parse_product(path):
    h = read(path)
    d = {}
    m = re.search(r"<h1[^>]*>(.*?)</h1>", h, re.S)
    d["name"] = txt(m.group(1)) if m else ""
    m = re.search(r'<div class="cat"[^>]*>(.*?)</div>', h, re.S)
    d["cat"] = txt(m.group(1)) if m else ""
    m = re.search(r'<p class="en">(.*?)</p>', h, re.S)
    d["en"] = txt(m.group(1)) if m else ""
    m = re.search(r'<a class="cta" href="([^"]+)"', h)
    d["amz"] = html.unescape(m.group(1)) if m else ""
    m = re.search(r'<img[^>]*class="gimg"[^>]*src="([^"]+)"', h) or re.search(
        r'<img[^>]*src="([^"]+)"[^>]*class="gimg"', h)
    d["img"] = m.group(1).split("?")[0] if m else ""
    m = re.search(r'<link rel="canonical" href="([^"]+)"', h)
    d["url"] = m.group(1) if m else ""
    m = re.search(r'<div class="crumbs">(.*?)</div>', h, re.S)
    d["crumbs"] = m.group(1) if m else ""
    return h, d


def crumbs_ld(crumbs_html, base_url):
    items = [(href, txt(label)) for href, label in
             re.findall(r'<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>', crumbs_html or "", re.S)]
    rest = re.sub(r"<a[^>]*>.*?</a>", "|", crumbs_html or "", flags=re.S)
    tail = [t.strip(" /|") for t in rest.split("|") if t.strip(" /|")]
    if tail:
        items.append((None, tail[-1]))
    if not items:
        return None
    lst = []
    for i, (href, label) in enumerate(items, 1):
        el = {"@type": "ListItem", "position": i, "name": label}
        if href:
            el["item"] = href if href.startswith("http") else SITE + href
        lst.append(el)
    return {"@type": "BreadcrumbList", "itemListElement": lst}


def short_name(name):
    parts = re.split(r"\s+—\s+|\s+-\s+", name or "")
    if len(parts) > 1 and len(parts[0].strip()) >= 12:
        return parts[0].strip()
    return (name or "").strip()


def build_desc(name, cat, asin, offer, lang):
    """وصف ١٤٠–١٦٠ حرف بكلمات بحث مصرية، من غير اختراع سعر أو مواصفات."""
    if lang == "en":
        core = ("Price at %s EGP in Egypt. Check sizes and availability on Amazon Egypt before you buy. "
                "Product code %s." % (offer[0], asin)) if offer else (
                "See the current price in Egypt, sizes and availability on Amazon Egypt before you buy. "
                "Product code %s." % asin)
        heads = []
        if cat:
            heads.append("%s — %s from Lo2ta Store" % (name, cat.replace(" · ", " & ")))
        heads.append("%s — Lo2ta Store" % name)
        if short_name(name) != name:
            if cat:
                heads.append("%s — %s from Lo2ta Store" % (short_name(name), cat.replace(" · ", " & ")))
            heads.append("%s — Lo2ta Store" % short_name(name))
        sep = ". "
    else:
        core = ("بسعر %s ج.م في مصر — شوف المقاسات والتوافر على أمازون قبل ما تشتري، والشحن والدفع على أمازون. "
                "كود المنتج %s." % (offer[0], asin)) if offer else (
                "شوف السعر الحالي في مصر والمقاسات والتوافر على أمازون قبل ما تشتري، والشحن والدفع على أمازون. "
                "كود المنتج %s." % asin)
        heads = []
        if cat:
            heads.append("%s — %s من لقطة ستور" % (name, cat.replace(" · ", " و")))
        heads.append("%s — لقطة ستور" % name)
        if short_name(name) != name:
            if cat:
                heads.append("%s — %s من لقطة ستور" % (short_name(name), cat.replace(" · ", " و")))
            heads.append("%s — لقطة ستور" % short_name(name))
        sep = ". "
    for head in heads:
        if 140 <= len(head) + len(sep) + len(core) <= 160:
            return head + sep + core
    for head in heads:
        if len(head) + len(sep) + len(core) <= 160:
            return head + sep + core
    head = cut(heads[-1], max(20, 160 - len(sep) - len(core)))
    return head + sep + core


def build_title(name, asin, lang, force_code=False):
    suffix = " — Price in Egypt | Lo2ta Store" if lang == "en" else " — سعر في مصر | لقطة ستور"
    base = name
    for cand in (name, short_name(name)):
        if len(cand) + len(suffix) <= 72:
            base = cand
            break
    else:
        base = cut(short_name(name), max(12, 72 - len(suffix)))
    if force_code:
        code = (" — code " if lang == "en" else " — كود ") + asin
        base = cut(base, max(12, 72 - len(suffix) - len(code)))
        base = base + code
    return base + suffix


def process_product(path, asin, lang, prices, twin, stats, rel_path=""):
    h, d = parse_product(path)
    h = strip_prices(h, lang)
    rel = os.path.relpath(path, ROOT).replace(os.sep, "/")
    if not d["name"] or not d["img"] or not d["amz"]:
        stats["skipped"].append(rel)
        return None
    real_asin = bool(re.match(r"^[A-Z0-9]{10}$", asin))
    offer = None  # قاعدة أمازون: ممنوع نعرض سعر أو توفر من عندنا
    brand = brand_of(d["name"], d["en"])
    img_abs = SITE + d["img"]
    url = d["url"] or (SITE + "/" + path.replace(os.sep, "/"))
    nm = d["name"]
    if nm in stats["dup_names"]:
        nm = nm + (" — كود " + asin if lang == "ar" else " — code " + asin)
    title = build_title(nm, asin, lang, force_code=rel_path in stats["title_dups"])
    desc = build_desc(d["name"], d["cat"], asin, offer, lang)

    i = h.index("</head>")
    head, tail = h[:i], h[i:]
    head = strip_block(head, "jsonld")
    head = strip_block(head, "hreflang")
    head = set_title(head, title)
    head = upsert_meta(head, "name", "description", desc)
    head = upsert_meta(head, "property", "og:title", title)
    head = upsert_meta(head, "property", "og:description", desc)
    head = upsert_meta(head, "property", "og:url", url)
    head = upsert_meta(head, "property", "og:type", "product")
    head = upsert_meta(head, "property", "og:image", img_abs)
    head = upsert_meta(head, "property", "og:image:type", "image/jpeg")
    head = upsert_meta(head, "property", "og:image:alt", d["name"])
    size = jpeg_size(os.path.join(ROOT, d["img"].lstrip("/")))
    if size:
        head = upsert_meta(head, "property", "og:image:width", str(size[0]))
        head = upsert_meta(head, "property", "og:image:height", str(size[1]))
    head = upsert_meta(head, "name", "twitter:card", "summary_large_image")
    head = upsert_meta(head, "name", "twitter:title", title)
    head = upsert_meta(head, "name", "twitter:description", desc)
    head = upsert_meta(head, "name", "twitter:image", img_abs)
    head = upsert_meta(head, "name", "twitter:image:alt", d["name"])

    prod = {"@type": "Product", "name": d["name"],
            "image": [img_abs], "sku": asin, "description": desc, "url": url}
    if brand:
        prod["brand"] = {"@type": "Brand", "name": brand}
    if d["cat"]:
        prod["category"] = d["cat"]
    if offer:
        prod["offers"] = {"@type": "Offer", "url": d["amz"], "priceCurrency": "EGP",
                          "price": offer[0], "priceValidUntil": offer[1],
                          "availability": "https://schema.org/InStock",
                          "itemCondition": "https://schema.org/NewCondition",
                          "seller": {"@type": "Organization", "name": "Amazon.eg"}}
    graph = [prod]
    crumb = crumbs_ld(d["crumbs"], url)
    if crumb:
        graph.append(crumb)
    if real_asin:
        head = head + wrap_block("jsonld", ldjson({"@context": "https://schema.org", "@graph": graph}))
    else:
        stats["skipped"].append(rel)

    if twin and real_asin:
        links = ('<link rel="alternate" hreflang="ar-EG" href="%s"><link rel="alternate" hreflang="en" href="%s">'
                 '<link rel="alternate" hreflang="x-default" href="%s">') % (
            url if lang == "ar" else twin, twin if lang == "ar" else url, url if lang == "ar" else twin)
        head = head + wrap_block("hreflang", links)

    stats["products"] += 1
    stats["offers"] += 1 if offer else 0
    stats["brand"] += 1 if brand else 0
    return head + tail


def social_links():
    p = os.path.join(ROOT, "links", "index.html")
    if not os.path.exists(p):
        return []
    out = []
    for href in re.findall(r'href="(https?://[^"]+)"', read(p)):
        href = html.unescape(href)
        if any(k in href for k in ("facebook.com", "instagram.com", "t.me/", "tiktok.com",
                                   "youtube.com", "amazon.eg/shop")) and href not in out:
            out.append(href)
    return out


def home_ld(lang):
    org = {"@context": "https://schema.org", "@type": "Organization", "@id": SITE + "/#organization",
           "name": "لقطة ستور - Lo2ta Store", "alternateName": "Lo2ta Store",
           "url": SITE + "/",
           "logo": {"@type": "ImageObject", "url": SITE + "/assets/brand/emblem-360.webp",
                    "width": 360, "height": 360},
           "email": "lo2tastore.official@gmail.com"}
    same = social_links()
    if same:
        org["sameAs"] = same
    site = {"@type": "WebSite", "@id": SITE + "/#website", "name": "لقطة ستور - Lo2ta Store",
            "alternateName": "Lo2ta Store", "url": SITE + "/",
            "inLanguage": "ar-EG" if lang == "ar" else "en",
            "publisher": {"@id": SITE + "/#organization"},
            "potentialAction": {"@type": "SearchAction",
                                "target": {"@type": "EntryPoint",
                                           "urlTemplate": SITE + "/search.html?q={search_term_string}"},
                                "query-input": "required name=search_term_string"}}
    graph = [org, site]
    p = os.path.join(ROOT, "index.html" if lang == "ar" else os.path.join("en", "index.html"))
    if os.path.exists(p):
        h = read(p)
        names = {}
        for asin, nm2 in re.findall(r'data-card="([A-Z0-9]{10})"[^>]*?data-name="([^"]*)"', h):
            names.setdefault(asin, html.unescape(nm2))
        seen = []
        for asin in re.findall(r'data-card="([A-Z0-9]{10})"', h):
            if asin not in seen:
                seen.append(asin)
        for asin in re.findall(r'href="/p/([A-Z0-9]{10})\.html"', h):
            if asin not in seen:
                seen.append(asin)
        if seen:
            lst = []
            for n, asin in enumerate(seen[:12], 1):
                el = {"@type": "ListItem", "position": n, "url": SITE + "/p/%s.html" % asin}
                if names.get(asin):
                    el["name"] = names[asin]
                lst.append(el)
            graph.append({"@type": "ItemList", "name": "أحدث المنتجات", "itemListElement": lst})
    return {"@context": "https://schema.org", "@graph": graph}


def apply_home(path, lang):
    h = read(path)
    i = h.index("</head>")
    head, tail = h[:i], h[i:]
    head = strip_block(head, "jsonld") + wrap_block("jsonld", ldjson(home_ld(lang)))
    return head + tail


def apply_hreflang(path, twin):
    h = read(path)
    i = h.index("</head>")
    head, tail = h[:i], h[i:]
    head = strip_block(head, "hreflang")
    if twin:
        url = SITE + "/" + path.replace(os.sep, "/")
        head += wrap_block("hreflang",
                           '<link rel="alternate" hreflang="ar-EG" href="%s">'
                           '<link rel="alternate" hreflang="en" href="%s">'
                           '<link rel="alternate" hreflang="x-default" href="%s">' % (url, twin, url))
    return head + tail


def url_of(rel):
    if rel == "index.html":
        return "/"
    if rel == "en/index.html":
        return "/en/"
    if rel.endswith("/index.html"):
        return "/" + rel[: -len("index.html")]
    return "/" + rel


def build_sitemap(changed, skipped):
    state_p = os.path.join(ROOT, "data", "seo-state.json")
    try:
        state = json.load(open(state_p, encoding="utf-8"))
        if not isinstance(state, dict) or "files" not in state:
            state = {"files": {}}
    except Exception:
        state = {"files": {}}
    gd = git_dates()
    today = NOW.strftime("%Y-%m-%d")
    urls = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in (".git", "assets", "data", "tools", ".github")]
        for fn in filenames:
            if not fn.endswith(".html"):
                continue
            rel = os.path.relpath(os.path.join(dirpath, fn), ROOT).replace(os.sep, "/")
            if rel in skipped:
                continue
            hsh = hashlib.sha256(read(os.path.join(ROOT, rel)).encode("utf-8")).hexdigest()[:16]
            prev = state["files"].get(rel)
            if rel in changed:
                lm = today
            elif prev and prev.get("h") == hsh:
                lm = prev.get("lm") or gd.get(rel, "")[:10] or today
            else:
                lm = gd.get(rel, "")[:10] or today
            state["files"][rel] = {"h": hsh, "lm": lm}
            u = url_of(rel)
            pr = "1.0" if u == "/" else ("0.8" if "/p/" in u else "0.6")
            urls.append((u, lm, pr))
    order = {"/": 0, "/en/": 1}
    urls.sort(key=lambda x: (order.get(x[0], 5), x[0]))
    out = ['<?xml version="1.0" encoding="UTF-8"?>',
           '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u, lm, pr in urls:
        out.append("  <url><loc>%s%s</loc><lastmod>%s</lastmod><changefreq>weekly</changefreq>"
                   "<priority>%s</priority></url>" % (SITE, u, lm, pr))
    out.append("</urlset>")
    write(os.path.join(ROOT, "sitemap.xml"), "\n".join(out) + "\n")
    json.dump(state, open(state_p, "w", encoding="utf-8"), ensure_ascii=False, indent=0, sort_keys=True)
    return len(urls)


def ensure_robots():
    p = os.path.join(ROOT, "robots.txt")
    body = read(p) if os.path.exists(p) else "User-agent: *\nAllow: /\n"
    if "Sitemap:" not in body:
        write(p, body.rstrip() + "\nSitemap: %s/sitemap.xml\n" % SITE)
        return True
    return False


def duplicate_names():
    c = collections.Counter()
    for d in ("p", os.path.join("en", "p")):
        p = os.path.join(ROOT, d)
        if not os.path.isdir(p):
            continue
        for fn in os.listdir(p):
            if fn.endswith(".html"):
                m = re.search(r"<h1[^>]*>(.*?)</h1>", read(os.path.join(p, fn)), re.S)
                if m:
                    c[txt(m.group(1))] += 1
    return {n for n, k in c.items() if k > 1}


def duplicate_titles(dup_names):
    seen = {}
    for sub, lang in (("p", "ar"), (os.path.join("en", "p"), "en")):
        p = os.path.join(ROOT, sub)
        if not os.path.isdir(p):
            continue
        for fn in os.listdir(p):
            if not fn.endswith(".html"):
                continue
            m = re.search(r"<h1[^>]*>(.*?)</h1>", read(os.path.join(p, fn)), re.S)
            if not m:
                continue
            name = txt(m.group(1))
            if name in dup_names:
                name = name + (" — كود " + fn[:-5] if lang == "ar" else " — code " + fn[:-5])
            rel = ("en/p/" if lang == "en" else "p/") + fn
            seen.setdefault(build_title(name, fn[:-5], lang), []).append(rel)
    dups = set()
    for t, rels in seen.items():
        if len(rels) > 1:
            dups.update(rels[1:])
    return dups


def drop_public_prices():
    """قاعدة أمازون: سجلات الأسعار داخلية بس. أي ملف أسعار في الريبو العام بيتشال."""
    removed = []
    for name in ("sheet-prices.json", "prices.json"):
        p = os.path.join(ROOT, "data", name)
        if os.path.exists(p):
            os.remove(p)
            removed.append("data/" + name)
    return removed


def main():
    prices = load_prices()
    stats = {"products": 0, "offers": 0, "brand": 0, "skipped": [], "changed": set(),
             "pages": 0, "dup_names": duplicate_names()}
    stats["title_dups"] = duplicate_titles(stats["dup_names"])

    for fn in sorted(os.listdir(os.path.join(ROOT, "p"))):
        if not fn.endswith(".html"):
            continue
        rel = "p/" + fn
        twin = SITE + "/en/p/" + fn if os.path.exists(os.path.join(ROOT, "en", "p", fn)) else None
        new = process_product(os.path.join(ROOT, rel), fn[:-5], "ar", prices, twin, stats, rel)
        if new is not None and new != read(os.path.join(ROOT, rel)):
            write(os.path.join(ROOT, rel), new)
            stats["changed"].add(rel)

    edir = os.path.join(ROOT, "en", "p")
    if os.path.isdir(edir):
        for fn in sorted(os.listdir(edir)):
            if not fn.endswith(".html"):
                continue
            rel = "en/p/" + fn
            twin = SITE + "/p/" + fn if os.path.exists(os.path.join(ROOT, "p", fn)) else None
            new = process_product(os.path.join(ROOT, rel), fn[:-5], "en", prices, twin, stats, rel)
            if new is not None and new != read(os.path.join(ROOT, rel)):
                write(os.path.join(ROOT, rel), new)
                stats["changed"].add(rel)

    for rel, lang in (("index.html", "ar"), ("en/index.html", "en")):
        p = os.path.join(ROOT, rel)
        if not os.path.exists(p):
            continue
        new = apply_home(p, lang)
        if new != read(p):
            write(p, new)
            stats["changed"].add(rel)
        stats["pages"] += 1

    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in (".git", "assets", "data", "tools", ".github", "p")]
        for fn in filenames:
            if not fn.endswith(".html"):
                continue
            rel = os.path.relpath(os.path.join(dirpath, fn), ROOT).replace(os.sep, "/")
            if rel in ("index.html", "en/index.html", "404.html", "en/404.html"):
                continue
            if rel.startswith("en/"):
                twin = SITE + "/" + rel[3:] if os.path.exists(os.path.join(ROOT, rel[3:])) else None
            else:
                twin = SITE + "/en/" + rel if os.path.exists(os.path.join(ROOT, "en", rel)) else None
            p = os.path.join(ROOT, rel)
            new = apply_hreflang(p, twin)
            if new != read(p):
                write(p, new)
                stats["changed"].add(rel)

    skipped = set(stats["skipped"]) | {"404.html", "en/404.html"}
    removed = drop_public_prices()
    if removed:
        stats["changed"].add("data/sheet-prices.json")
    n = build_sitemap(stats["changed"], skipped)
    print(json.dumps({"product_pages": stats["products"], "with_offers": stats["offers"],
                      "with_brand": stats["brand"], "skipped_pages": len(stats["skipped"]),
                      "changed_files": len(stats["changed"]), "sitemap_urls": n,
                      "robots_updated": ensure_robots(), "price_rows": len(prices),
                      "dup_names": len(stats["dup_names"]), "removed_price_files": removed}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
