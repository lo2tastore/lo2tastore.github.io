#!/usr/bin/env python3
"""Frame a product photo as a card and replace its studio ground with the card colour.

Owner rule (28 Dec 2026): a card whose ground is the card colour must show no halo around the
item. Filling only the pure-white pixels leaves the soft shadow the listing photo carries, and on
a dark item that grey ring reads cheap. So the ground is grown from the border through every light
pixel it can reach (the shadow included), then feathered a couple of pixels into the edge, and only
then painted.

The garment itself is never touched: the growth stops at anything darker than --light, and the
print inside the garment is not reachable from the border at all.

Usage: python3 tools/matte_card.py SOURCE OUT.jpg [--bg '#F4F1EA'] [--light 150] [--sat 14] [--feather 2]
"""
import sys
import numpy as np
from PIL import Image

sys.path.insert(0, __file__.rsplit('/', 1)[0])
from card_frame import frame  # noqa: E402


def hex_rgb(s):
    s = s.lstrip('#')
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def dilate(mask):
    out = mask.copy()
    out[1:, :] |= mask[:-1, :]
    out[:-1, :] |= mask[1:, :]
    out[:, 1:] |= mask[:, :-1]
    out[:, :-1] |= mask[:, 1:]
    return out


def matte(path, bg, light=150, sat=14, feather=2):
    im = Image.open(path).convert('RGB')
    a = np.asarray(im).astype(np.int16)
    lum = a.min(axis=2)
    # ground is light AND near-neutral. A pale product (a beige dress) is light too, so lightness
    # alone would eat it; its colour carries a few dozen points of spread the white ground does not.
    neutral = (a.max(axis=2) - a.min(axis=2)) <= sat

    # seed: everything on the border that is light enough to be ground
    seed = np.zeros(lum.shape, bool)
    edge = np.concatenate([lum[0, :], lum[-1, :], lum[:, 0], lum[:, -1]])
    if not (edge >= light).any():
        raise SystemExit('matte_card: no light ground on the border of %s' % path)
    seed[0, :] = lum[0, :] >= light
    seed[-1, :] = lum[-1, :] >= light
    seed[:, 0] = lum[:, 0] >= light
    seed[:, -1] = lum[:, -1] >= light

    # grow through the light region until it stops changing: this swallows the soft shadow
    grow = (lum >= light) & neutral
    mask = seed
    for _ in range(400):
        nxt = dilate(mask) & grow
        if np.array_equal(nxt, mask):
            break
        mask = nxt

    # feather into the edge, but never into anything properly dark
    for _ in range(max(0, feather)):
        mask = dilate(mask) & (lum >= max(90, light - 70)) & neutral

    a[mask] = bg
    Image.fromarray(a.astype('uint8')).save(path, quality=92)
    return int(mask.sum()), mask.size


if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    bg = hex_rgb(sys.argv[sys.argv.index('--bg') + 1]) if '--bg' in sys.argv else (244, 241, 234)
    light = int(sys.argv[sys.argv.index('--light') + 1]) if '--light' in sys.argv else 150
    sat = int(sys.argv[sys.argv.index('--sat') + 1]) if '--sat' in sys.argv else 14
    feather = int(sys.argv[sys.argv.index('--feather') + 1]) if '--feather' in sys.argv else 2
    frame(src, out)
    n, total = matte(out, bg, light, sat, feather)
    print('%s ground %.1f%% of the card, light>=%d sat<=%d, feather %d' % (out, 100.0 * n / total, light, sat, feather))
