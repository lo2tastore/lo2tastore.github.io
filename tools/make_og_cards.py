#!/usr/bin/env python3
"""Render the tagline onto the two social share cards.

The cards (assets/brand/og-share.jpg 1200x630, og-share-square.jpg 1200x1200)
are artwork: emblem, gold wordmark and background are not reproduced here.
Only the tagline line is drawn, on top of a clean plate of the same card kept
in tools/og-plates/ with the old tagline removed. Re-running is idempotent.

Geometry was measured from the original cards:
  wide   : ink starts at x=583, cap top y=394, ink width 399, ink colour #D6DEE8
  square : centred on x=599.5, cap top y=1095
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FONT = os.path.join(ROOT, 'tools/fonts/PlusJakartaSans-Medium.ttf')
FALLBACK_FONT = '/tmp/fonts/Plus_Jakarta_Sans_1.ttf'
TAGLINE = 'Inspiration Moves You'
SIZE = 38
TRACK = 0.45          # px between glyphs, chosen so the line is ~400 px wide
SPACE_EXTRA = 4.0     # extra px on a word space, matching the original cards
INK = (214, 222, 232)
SS = 4                # supersample factor for smooth edges

CARDS = [
    # plate, out, align, x, cap_top
    ('tools/og-plates/wide.jpg', 'assets/brand/og-share.jpg', 'left', 583, 394),
    ('tools/og-plates/square.jpg', 'assets/brand/og-share-square.jpg', 'centre', 599.5, 1095),
]


def font_path():
    for p in (FONT, FALLBACK_FONT):
        if os.path.exists(p):
            return p
    raise SystemExit('tagline font not found: put PlusJakartaSans-Medium.ttf in assets/fonts/')


def render_line(font):
    """Draw the tagline at SSx, return a 1x alpha mask and its cap-top offset."""
    big = ImageFont.truetype(font_path(), SIZE * SS)
    advances = [big.getlength(c) for c in TAGLINE]
    width = int(sum(advances) + TRACK * SS * (len(TAGLINE) - 1)) + 20
    layer = Image.new('L', (width, SIZE * SS * 3), 0)
    d = ImageDraw.Draw(layer)
    x = 10.0
    for ch, adv in zip(TAGLINE, advances):
        d.text((x, SIZE * SS), ch, font=big, fill=255)
        x += adv + TRACK * SS + (SPACE_EXTRA * SS if ch == ' ' else 0)
    layer = layer.resize((layer.width // SS, layer.height // SS), Image.LANCZOS)
    m = np.asarray(layer)
    ys, xs = np.nonzero(m > 8)
    # cap top of the line: top of the tallest cap letter in the string
    return layer, ys.min(), xs.min(), xs.max()


def build(plate, out, align, x, cap_top):
    img = Image.open(os.path.join(ROOT, plate)).convert('RGB')
    layer, top, left, right = render_line(None)
    # place so the first ink column sits at x (left) or the ink centre at x (centre)
    if align == 'left':
        dx = int(round(x)) - left
    else:
        dx = int(round(x - (left + right) / 2.0))
    dy = cap_top - top
    canvas = Image.new('L', img.size, 0)
    canvas.paste(layer, (dx, dy))
    alpha = np.asarray(canvas).astype(np.float32) / 255.0
    rgb = np.asarray(img).astype(np.float32)
    for c in range(3):
        rgb[:, :, c] = rgb[:, :, c] * (1 - alpha) + INK[c] * alpha
    Image.fromarray(rgb.round().clip(0, 255).astype('uint8')).save(
        os.path.join(ROOT, out), 'JPEG', quality=92, optimize=True, progressive=True)
    ink = int((alpha > 0.5).sum())
    print('%s: ink %d px, line width %d px, top %d' % (out, ink, right - left + 1, cap_top))


if __name__ == '__main__':
    for plate, out, align, x, cap in CARDS:
        build(plate, out, align, x, cap)
