#!/usr/bin/env python3
"""Build the social share card for every product page.

The product photo stays the subject; the new emblem is composited into the
bottom-right corner at one fixed size and treatment so every card carries the
same signature. Output is square (the photo is centre-cropped only if it is not
already square) so nothing crops the garment on a platform thumbnail.
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'dist/assets/share')
SIZE = 600
FRAC = 0.17          # emblem width as a share of the card
MARGIN = 0.032
RING = (232, 197, 122, 235)
QUALITY = 80
FRAME_MARGIN = 0.05    # the item never touches the card edge

def emblem():
    return Image.open(os.path.join(ROOT, 'assets/brand/lo2ta-logo.webp')).convert('RGB')

def compose(src_img, badge_src, out_path):
    im = src_img.convert('RGB')
    # contain, never cover: a tall bottle or a wide cable keeps every millimetre of itself,
    # and the empty side is paper white. Owner rule 27 Dec 2026: a share card that trims the
    # product is the same failure as a product card that trims it.
    box = int(SIZE * (1 - 2 * FRAME_MARGIN))
    scale = min(box / im.width, box / im.height)
    im = im.resize((max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.LANCZOS)
    framed = Image.new('RGB', (SIZE, SIZE), (255, 255, 255))
    framed.paste(im, ((SIZE - im.width) // 2, (SIZE - im.height) // 2))
    im = framed
    bs = int(SIZE * FRAC); m = int(SIZE * MARGIN)
    cx, cy = SIZE - m - bs // 2, SIZE - m - bs // 2
    scrim = Image.new('L', (SIZE, SIZE), 0)
    r = int(bs * 1.45)
    ImageDraw.Draw(scrim).ellipse([cx - r, cy - r, cx + r, cy + r], fill=120)
    scrim = scrim.filter(ImageFilter.GaussianBlur(int(bs * 0.5)))
    im = Image.composite(Image.new('RGB', (SIZE, SIZE), (6, 10, 18)), im, scrim)
    badge = Image.new('RGBA', (bs, bs), (0, 0, 0, 0))
    disc = badge_src.resize((bs, bs), Image.LANCZOS).convert('RGBA')
    mask = Image.new('L', (bs, bs), 0)
    ImageDraw.Draw(mask).ellipse([1, 1, bs - 2, bs - 2], fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(0.6))
    badge.paste(disc, (0, 0), mask)
    ImageDraw.Draw(badge).ellipse([1, 1, bs - 2, bs - 2], outline=RING, width=max(2, bs // 40))
    shadow = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse([cx - bs // 2 + 1, cy - bs // 2 + 5, cx + bs // 2 + 1, cy + bs // 2 + 7], fill=(0, 0, 0, 120))
    im = Image.alpha_composite(im.convert('RGBA'), shadow.filter(ImageFilter.GaussianBlur(8)))
    im.alpha_composite(badge, (cx - bs // 2, cy - bs // 2))
    im.convert('RGB').save(out_path, 'JPEG', quality=QUALITY, optimize=True, progressive=True)

def main():
    products = json.load(open(os.path.join(ROOT, 'data/products.json')))
    demo = json.load(open(os.path.join(ROOT, 'data/demo-images.json')))
    os.makedirs(OUT, exist_ok=True)
    badge = emblem()
    made, skipped, total = 0, [], 0
    keep = set()
    for p in products:
        asin = p['asin']
        rel = demo.get(asin) or ''
        path = os.path.join(ROOT, rel) if rel else ''
        if not path or not os.path.exists(path):
            skipped.append((asin, 'no local photo'))
            continue
        try:
            with Image.open(path) as src:
                if min(src.size) < 240:
                    skipped.append((asin, 'tiny source %dx%d' % src.size))
                    continue
                out = os.path.join(OUT, asin + '.jpg')
                compose(src, badge, out)
        except Exception as e:
            skipped.append((asin, 'error %s' % e))
            continue
        keep.add(asin + '.jpg')
        made += 1
        total += os.path.getsize(out)
    # drop cards for products that no longer exist so the repo cannot keep orphans
    for f in os.listdir(OUT):
        if f.endswith('.jpg') and f not in keep:
            os.remove(os.path.join(OUT, f))
    print('sharecards: %d written, %.1f MB, %d skipped' % (made, total / 1048576.0, len(skipped)))
    for a, why in skipped[:20]:
        print('  skipped %s: %s' % (a, why))

if __name__ == '__main__':
    main()
