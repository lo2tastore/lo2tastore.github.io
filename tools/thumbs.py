#!/usr/bin/env python3
"""Small display derivative for every product photo, so a home row no longer
downloads 150-230 KB originals. 480x600 (4:5), quality 78, no branding."""
import json, os
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'dist/assets/thumb')
W, H = 480, 600

def main():
    products = json.load(open(os.path.join(ROOT, 'data/products.json')))
    demo = json.load(open(os.path.join(ROOT, 'data/demo-images.json')))
    os.makedirs(OUT, exist_ok=True)
    made = total = 0
    keep = set()
    for p in products:
        rel = demo.get(p['asin']) or ''
        src = os.path.join(ROOT, rel) if rel else ''
        if not src or not os.path.exists(src):
            continue
        try:
            with Image.open(src) as im:
                im = im.convert('RGB')
                w, h = im.size
                target = W / H
                if w / h > target:
                    nw = int(h * target); im = im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h))
                else:
                    nh = int(w / target); im = im.crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh))
                im = im.resize((W, H), Image.LANCZOS)
                out = os.path.join(OUT, p['asin'] + '.jpg')
                im.save(out, 'JPEG', quality=78, optimize=True, progressive=True)
        except Exception:
            continue
        keep.add(p['asin'] + '.jpg'); made += 1; total += os.path.getsize(out)
    for f in os.listdir(OUT):
        if f.endswith('.jpg') and f not in keep:
            os.remove(os.path.join(OUT, f))
    print('thumbs: %d written, %.1f MB' % (made, total / 1048576.0))

if __name__ == '__main__':
    main()
