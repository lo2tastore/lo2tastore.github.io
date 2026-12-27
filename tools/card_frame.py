#!/usr/bin/env python3
"""Frame a product photo as a card image: the whole item, never cropped.

Owner rule (27 Dec 2026, after five cards shipped cut): the item sits complete inside the
card, at least 8% margin on every side, on white, at the card aspect (4:5, 960x1200) so a
cover fit cannot trim it. No insets, no thumbnails: if the source carries extra panels, crop
them out before framing (pass a crop box).

Usage: python3 tools/card_frame.py SOURCE OUT.jpg [--keep-left 0.70] [--margin 0.08]
"""
import sys
from PIL import Image
import numpy as np

W, H = 960, 1200


def frame(src, out, keep_left=None, margin=0.08):
    im = Image.open(src).convert('RGB')
    if keep_left:
        im = im.crop((0, 0, int(im.width * keep_left), im.height))
    arr = np.asarray(im)
    mask = arr.min(axis=2) < 246
    ys, xs = np.where(mask)
    if len(xs) == 0:
        raise SystemExit('card_frame: nothing but white in %s' % src)
    item = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    box = (int(W * (1 - 2 * margin)), int(H * (1 - 2 * margin)))
    scale = min(box[0] / item.width, box[1] / item.height)
    item = item.resize((max(1, int(item.width * scale)), max(1, int(item.height * scale))), Image.LANCZOS)
    canvas = Image.new('RGB', (W, H), 'white')
    canvas.paste(item, ((W - item.width) // 2, (H - item.height) // 2))
    canvas.save(out, quality=92)
    return item.size


if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    kl = float(sys.argv[sys.argv.index('--keep-left') + 1]) if '--keep-left' in sys.argv else None
    mg = float(sys.argv[sys.argv.index('--margin') + 1]) if '--margin' in sys.argv else 0.08
    print(out, frame(src, out, kl, mg))
