#!/usr/bin/env python3
"""Caption / first-comment gate for Lo2ta Store social posts.

Usage:
  python3 check_caption.py --channel youtube --role caption --file F --asin ASIN [--price P]
  python3 check_caption.py --channel youtube --role comment --file F --asin ASIN [--price P]

Exit code 0 = PASS, 1 = FAIL. Prints JSON.

Rules enforced (from Momo, 26 Dec 05:58 and later):
  * never the ASIN as text anywhere
  * never the lo2tastore.github.io link, ever, in any surface
  * the only allowed link is https://www.amazon.eg/dp/<ASIN>?tag=lo2tastore11-21
  * that link must be clickable: alone on its own line, blank line before and
    after, no Arabic and no emoji glued to it, no trailing punctuation
  * caption and first comment both carry the link
  * no exact price anywhere; only the bands تحت 300 / 500 / 1000 / 1500 (Latin
    digits), and the band must be the smallest one with price <= 0.85 * band
  * «تحت 700» and any other band value is invalid
  * banned phrases: «اكتب الكود على موقع لقطة», «اللينك في البايو»,
    «اللينك مستني في أول تعليق» (except Facebook)
  * no Telegram / tiktok / facebook / youtube links, no other links at all
"""
import argparse
import json
import re
import sys

SAFETY = 1.15  # a band is safe only when band >= price * 1.15 (15% headroom)
BANDS = [300, 500, 1000, 1500]
TAG = "lo2tastore11-21"
ARABIC = re.compile(r"[\u0600-\u06FF]")
EMOJI = re.compile(
    "[\U0001F000-\U0001FAFF\u2600-\u27BF\uFE0F\u2B00-\u2BFF\u2190-\u21FF]"
)
URL = re.compile(r"https?://[^\s]+")
BAND_RE = re.compile(r"تحت\s*([0-9]+)\s*جنيه")
BANNED_PHRASES = [
    "اكتب الكود على موقع لقطة",
    "اللينك في البايو",
]
LINK_IN_COMMENT_ONLY = "اللينك مستني في أول تعليق"


def band_for(price):
    need = price * SAFETY
    for b in BANDS:
        if b >= need:
            return b
    return None


def check(text, channel, role, asin, price):
    problems = []
    notes = []
    link = "https://www.amazon.eg/dp/%s?tag=%s" % (asin, TAG)

    # 1. ASIN as bare text (outside the affiliate link)
    stripped = text.replace(link, "")
    if asin in stripped:
        problems.append("ASIN appears as text: %s" % asin)

    # 2. site link never
    if "lo2tastore.github.io" in text.lower():
        problems.append("forbidden site link lo2tastore.github.io present")

    # 3. only allowed link
    links = URL.findall(text)
    for u in links:
        if not u.startswith(link):
            problems.append("link not allowed: %s" % u)
    if link not in text:
        problems.append("missing exact affiliate link: %s" % link)
    if len([u for u in links if u.startswith(link)]) > 1:
        problems.append("affiliate link appears more than once")

    # 4. clickable formatting
    if link in text:
        for line in text.splitlines():
            if link in line:
                if line.strip() != link:
                    problems.append(
                        "affiliate link not alone on its line: %r" % line.strip()
                    )
                break
        idx = text.find(link)
        before = text[:idx]
        after = text[idx + len(link):]
        if not before.endswith("\n\n"):
            problems.append("no blank line before the affiliate link")
        if not after.startswith("\n\n") and after.strip() != "":
            problems.append("no blank line after the affiliate link")
        if after and after[0] not in "\n":
            problems.append("text glued after the affiliate link")

    # 5. price
    bands = BAND_RE.findall(text)
    if bands:
        want = band_for(price) if price is not None else None
        for b in bands:
            b = int(b)
            if b not in BANDS:
                problems.append("invalid price band: تحت %d جنيه" % b)
            elif want is not None and b != want:
                problems.append(
                    "wrong price band: تحت %d جنيه (price %s needs تحت %s)"
                    % (b, price, want if want else "none")
                )
        if price is None:
            notes.append("band present but no --price given; band value not verified")
    elif price is not None and role == "caption":
        want = band_for(price)
        if want is not None:
            notes.append("no band in caption (optional); safe band would be تحت %d" % want)
        else:
            notes.append("price %s has no safe band; omitting it is correct" % price)

    if price is not None:
        p = str(price)
        p2 = p.rstrip("0").rstrip(".") if "." in p else p
        for variant in {p, p2}:
            if re.search(r"(?<![0-9])%s(?![0-9])" % re.escape(variant), text):
                problems.append("exact price appears in text: %s" % variant)

    # 6. banned phrases
    for ph in BANNED_PHRASES:
        if ph in text:
            problems.append("banned phrase: %s" % ph)
    if LINK_IN_COMMENT_ONLY in text and channel != "facebook":
        problems.append("banned phrase on %s: %s" % (channel, LINK_IN_COMMENT_ONLY))

    # 7. nothing Arabic or emoji glued to any link
    for u in links:
        i = text.find(u)
        if i > 0 and (ARABIC.match(text[i - 1]) or EMOJI.match(text[i - 1])):
            problems.append("Arabic/emoji glued before link")
        j = i + len(u)
        if j < len(text) and (ARABIC.match(text[j]) or EMOJI.match(text[j])):
            problems.append("Arabic/emoji glued after link")
        if j < len(text) and text[j] in ".,،؛:!؟":
            problems.append("punctuation glued after link")

    return problems, notes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--channel", required=True)
    ap.add_argument("--role", required=True, choices=["caption", "comment"])
    ap.add_argument("--file", required=True)
    ap.add_argument("--asin", required=True)
    ap.add_argument("--price", type=float, default=None)
    a = ap.parse_args()

    with open(a.file, encoding="utf-8") as f:
        text = f.read()

    problems, notes = check(text, a.channel, a.role, a.asin, a.price)
    out = {
        "channel": a.channel,
        "role": a.role,
        "asin": a.asin,
        "chars": len(text),
        "verdict": "FAIL" if problems else "PASS",
        "problems": problems,
        "notes": notes,
    }
    print(json.dumps(out, ensure_ascii=False, indent=1))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
