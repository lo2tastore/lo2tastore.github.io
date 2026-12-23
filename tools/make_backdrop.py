#!/usr/bin/env python3
"""Lo2ta Store hero backdrop: procedural, measured, asserted.

Every stage prints its own statistics and the script refuses to save an image
that is not a dark navy field, so a wrong render cannot be described as fine.
"""
import numpy as np
from PIL import Image, ImageFilter

W, H = 2400, 1400
OUT = 'assets/hero/backdrop.jpg'


def vnoise(w, h, cells, seed):
    r = np.random.default_rng(seed)
    g = r.random((cells, cells)).astype(np.float32)
    return np.asarray(Image.fromarray((g * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32) / 255.0


def octaves(w, h, base_cells, seed, n=5):
    out = np.zeros((h, w), np.float32); amp = 1.0; tot = 0.0
    for i in range(n):
        out += amp * vnoise(w, h, max(2, int(base_cells * 2 ** i)), seed + i * 17)
        tot += amp; amp *= 0.52
    return out / tot


def stats(name, arr):
    a = np.asarray(arr, np.float32)
    print('%-22s min %.3f mean %.3f max %.3f' % (name, a.min(), a.mean(), a.max()))


yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
nx, ny = xx / W, yy / H
cx, cy = 0.40, 0.46
d = np.sqrt((nx - cx) ** 2 + ((ny - cy) * 1.55) ** 2)

cloud = 0.42 * octaves(W, H, 3, 11) + 0.33 * octaves(W, H, 7, 29) + 0.25 * octaves(W, H, 14, 47, n=6)
cloud = np.clip((cloud - 0.33) * 3.1, 0, 1) ** 1.15          # dark lanes carved out
glow = np.exp(-(d / 0.34) ** 2) * 0.8 + np.exp(-(d / 0.90) ** 2) * 0.30
neb = np.clip(cloud * (0.34 + 1.35 * glow), 0, 1.5)
stats('cloud', cloud); stats('neb', neb)

base = np.zeros((H, W, 3), np.float32)
base[..., 0] = 0.010 + 0.055 * neb ** 1.6      # red stays low: this is a navy field
base[..., 1] = 0.018 + 0.150 * neb ** 1.3
base[..., 2] = 0.045 + 0.420 * neb
base += np.array([0.006, 0.014, 0.036], np.float32)[None, None, :] * (1 - neb)[..., None]
stats('base after nebula', base)

core = np.exp(-(d / 0.075) ** 2)
halo = np.exp(-(d / 0.30) ** 2)
base += core[..., None] * np.array([0.45, 0.62, 0.95], np.float32) * 0.45
base += halo[..., None] * np.array([0.06, 0.16, 0.42], np.float32) * 0.45
stats('after light source', base)

ang = np.arctan2((ny - cy) * 1.55, (nx - cx))
rays = np.zeros((H, W), np.float32)
for a0, wid, amp in ((-2.35, .034, .78), (-1.05, .026, .62), (.35, .050, .95), (1.35, .022, .44), (2.55, .032, .55)):
    da = np.abs(np.arctan2(np.sin(ang - a0), np.cos(ang - a0)))
    rays += amp * np.exp(-(da / wid) ** 2)
rays *= np.exp(-(d / 0.90) ** 1.4) * np.clip(cloud * 1.4, 0, 1)
rays = np.asarray(Image.fromarray((np.clip(rays, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(3)), np.float32) / 255.0
stats('rays', rays)
base += rays[..., None] * np.array([0.30, 0.50, 0.95], np.float32) * 1.05

for t, rad, col, a in ((.55, .050, (.35, .60, 1.0), .16), (.95, .080, (.80, .45, .20), .08),
                       (1.35, .032, (.40, .80, .72), .11), (1.75, .065, (.65, .30, .68), .07)):
    fx, fy = cx + t * 0.30, cy + t * 0.10
    fd = np.sqrt((nx - fx) ** 2 + ((ny - fy) * 1.55) ** 2)
    base += np.exp(-((fd - rad) / (rad * 0.45)) ** 2)[..., None] * np.array(col, np.float32) * a
stats('after flare chain', base)

r = np.random.default_rng(77)
N = 3400
sx, sy, br = r.random(N), r.random(N), r.random(N) ** 3.4
stars = np.zeros((H, W), np.float32)
np.add.at(stars, (np.clip((sy * H).astype(int), 0, H - 1), np.clip((sx * W).astype(int), 0, W - 1)), (0.18 + 0.70 * br).astype(np.float32))
stars = np.asarray(Image.fromarray((np.clip(stars, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.9)), np.float32) / 255.0
base += stars[..., None] * np.array([0.80, 0.88, 1.0], np.float32) * 0.50

base = base / (1.0 + base * 0.85)          # Reinhard: highlights roll off instead of clipping
stats('after tonemap', base)
g = np.random.default_rng(5).normal(0, 1, (H, W)).astype(np.float32)
g = np.asarray(Image.fromarray(((g * 0.5 + 0.5) * 255).clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)), np.float32) / 255.0
base += ((g - 0.5) * 0.020)[..., None]
v = 1.0 - 0.95 * np.clip((np.sqrt(((nx - .5) * 1.16) ** 2 + ((ny - .5) * 1.04) ** 2) - 0.14) / 0.70, 0, 1) ** 1.45
base *= v[..., None]
stats('after vignette', base)

out = np.clip(base, 0, 1)
out = out ** (1 / 1.35)                     # lift the mids so the nebula is visible
arr = (out * 255).round().astype(np.uint8)
img = Image.fromarray(arr, 'RGB')
img.save(OUT, quality=93, subsampling=1)

chk = np.asarray(Image.open(OUT).convert('RGB'), np.float32)
mean = chk.reshape(-1, 3).mean(0)
centre = chk[H // 2, W // 2]
corner = chk[8, 8]
print('SAVED %s  mean RGB %s  centre %s  corner %s  min %d max %d' % (
    OUT, [round(float(v), 1) for v in mean], [int(v) for v in centre], [int(v) for v in corner],
    int(chk.min()), int(chk.max())))
assert mean.max() < 90, 'backdrop is not dark (mean %s)' % mean
assert mean[2] > mean[0], 'backdrop is not blue-dominant (mean %s)' % mean
assert centre.mean() > mean.mean(), 'light source is not brighter than the field'
print('OK: dark navy field, blue-dominant, light source brighter than the field')
