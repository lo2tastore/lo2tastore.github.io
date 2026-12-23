#!/usr/bin/env python3
"""Composite a product photo onto a generated studio backdrop.

The product's own pixels are never repainted or reshaped: the photo is matted
against its plain background, then placed on a procedurally generated backdrop
with a contact shadow. The backdrop is the only generated part.

Usage:
  python3 tools/render_scene.py <ASIN> <source-image> --source-url URL [--review "text"]

Writes assets/products/<ASIN>.jpg and the three scene renders, then prints a
summary. It does not edit data/scenes.json; tools/photo_batch.py does that.
"""
import sys, os, json
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
sys.path.insert(0, os.path.join(ROOT, 'tools'))
from matte_tile import matte  # noqa: E402

KILL_SHADOW = True                                # set False to keep the source's own ground shadow
PAPER = np.array([244, 241, 234], np.float32)    # exactly the card paper (#F4F1EA)
TOP = PAPER
BOT = PAPER


def backdrop(w, h, seed=7):
    # The card that holds this image is flat #F4F1EA. A studio gradient with its own
    # floor and vignette leaves a visible square seam inside that card, so the
    # backdrop stays on the card's paper: a few units of falloff, nothing more.
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    wall = TOP[None, None, :] * (1 - y[..., None]) + BOT[None, None, :] * y[..., None]
    img = np.repeat(wall, w, axis=1).astype(np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    cx, cy = w / 2, h * 0.46
    r = np.sqrt(((xx - cx) / w) ** 2 + ((yy - cy) / h) ** 2)
    rng = np.random.default_rng(seed)
    img += rng.normal(0, 0.8, (h, w, 1)).astype(np.float32)
    return np.clip(img, 0, 255)


def render(asin, src, size=(1080, 1080), fill=0.72, baseline=0.80, seed=7):
    cut = '/tmp/%s-cut.png' % asin
    matte(src, cut)
    obj = Image.open(cut).convert('RGBA')
    # the matte keeps faint source shadows and background halo as low alpha; drop
    # anything under 0.55 so only the product's own pixels survive, then feather 1px
    a = np.array(obj, np.float32)
    alpha = a[:, :, 3] / 255.0
    alpha = (alpha > 0.85).astype(np.float32)
    # keep only the largest connected piece: stray background patches and the
    # source photo's own ground shadow are separate blobs and would read as smudges
    from scipy import ndimage
    lab, n = ndimage.label(alpha > 0)
    if n > 1:
        sizes = ndimage.sum(alpha, lab, range(1, n + 1))
        alpha = (lab == (int(np.argmax(sizes)) + 1)).astype(np.float32)
    alpha = np.array(Image.fromarray((alpha * 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(1.0)), np.float32) / 255.0
    a[:, :, 3] = alpha * 255.0
    obj = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')
    bb = obj.getbbox()
    obj = obj.crop(bb)
    # a plain studio photo often carries its own pale ground shadow that merges with
    # the product at the contact edge; drop near-white pixels in the bottom band so
    # the generated shadow is the only one on the card
    arr = np.array(obj, np.float32)
    hh = arr.shape[0]
    band = int(hh * 0.20)
    rgbmin = arr[:, :, :3].min(axis=2)
    kill = np.zeros(arr.shape[:2], bool)
    kill[hh - band:, :] = rgbmin[hh - band:, :] > 232
    arr[:, :, 3][kill] = 0
    obj = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGBA')
    # a dark garment on a studio white carries its own soft grey ground shadow, which
    # the matte keeps and which then reads as a grey band on the card. For dark products
    # walk up from the bottom and drop rows that are much lighter than the garment body.
    a2 = np.array(obj, np.float32)
    mask = a2[:, :, 3] > 0
    if mask.any():
        rgb = a2[:, :, :3]
        lum = rgb.mean(axis=2)
        sat = rgb.max(axis=2) - rgb.min(axis=2)
        body = float(np.median(lum[mask]))
        if body < 110 and KILL_SHADOW:
            # the source's soft ground shadow is achromatic and far lighter than a dark
            # garment; kill it in the lower part of the frame so the card stays clean
            band = np.zeros_like(mask)
            band[int(a2.shape[0] * 0.55):, :] = True
            kill = band & mask & (sat < 22) & (lum > body + 60)
            a2[:, :, 3][kill] = 0
            obj = Image.fromarray(np.clip(a2, 0, 255).astype(np.uint8), 'RGBA')
    bb = obj.getbbox()
    obj = obj.crop(bb)
    W, H = size
    scale = (W * fill) / obj.width
    if obj.height * scale > H * 0.72:
        scale = (H * 0.72) / obj.height
    nw, nh = max(1, int(obj.width * scale)), max(1, int(obj.height * scale))
    obj = obj.resize((nw, nh), Image.LANCZOS)

    base = backdrop(W, H, seed).astype(np.float32)
    # contact shadow under the product: a soft ellipse on a padded canvas, so the blur
    # fades out inside the canvas and never leaves a hard-edged rectangle on the card
    sw, sh = int(nw * 0.62), int(max(10, nh * 0.05))
    pad = max(8, int(sh * 1.6))
    sh_img = Image.new('L', (sw + 2 * pad, sh + 2 * pad), 0)
    from PIL import ImageDraw
    d = ImageDraw.Draw(sh_img)
    d.ellipse([pad, pad, pad + sw - 1, pad + sh - 1], fill=95)
    sh_img = sh_img.filter(ImageFilter.GaussianBlur(max(4, sh * 0.55)))
    px = (W - nw) // 2
    py = int(H * baseline) - nh
    sx = px - int(nw * 0.01) - pad
    sy = int(H * baseline) - int(sh * 0.35) - pad
    sh_arr = np.array(sh_img, np.float32)[..., None] / 255.0
    x0, y0 = max(0, sx), max(0, sy)
    x1, y1 = min(W, sx + sh_img.width), min(H, sy + sh_img.height)
    sub = sh_arr[y0 - sy:y1 - sy, x0 - sx:x1 - sx]
    region = base[y0:y1, x0:x1]
    base[y0:y1, x0:x1] = region * (1 - sub * 0.45) + np.array([120, 110, 96], np.float32) * (sub * 0.45)

    out = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).convert('RGBA')
    out.alpha_composite(obj, (px, py))
    return out.convert('RGB')


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    asin, src = sys.argv[1], sys.argv[2]
    url = ''
    if '--source-url' in sys.argv:
        url = sys.argv[sys.argv.index('--source-url') + 1]
    if '--keep-source-shadow' in sys.argv:
        global KILL_SHADOW
        KILL_SHADOW = False
    photo = 'assets/products/%s.jpg' % asin
    im = Image.open(src)
    if im.mode != 'RGB':
        im = im.convert('RGB')
    im.save(photo, quality=93, optimize=True)

    sq = render(asin, photo, (1080, 1080), 0.72, 0.80)
    fp = render(asin, photo, (1080, 1350), 0.80, 0.82, seed=11)
    os.makedirs('assets/scenes/thumb', exist_ok=True)
    os.makedirs('assets/scenes/card', exist_ok=True)
    sq.save('assets/scenes/thumb/%s_11.jpg' % asin, quality=90, optimize=True)
    fp.save('assets/scenes/%s_45.jpg' % asin, quality=90, optimize=True)
    fp.resize((480, 600), Image.LANCZOS).save('assets/scenes/card/%s_45.jpg' % asin, quality=86, optimize=True)
    print('wrote', photo, 'and 3 renders for', asin, '| source', url or '(none)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
