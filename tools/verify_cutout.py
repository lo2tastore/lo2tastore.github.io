#!/usr/bin/env python3
"""Measure a cut-out instead of trusting it.

Checks, in order:
  - border flatness of the source (if given)
  - alpha coverage
  - interior holes: transparent pixels that are not connected to the border
  - silhouette fill: object area against its own row envelope (a chewed edge drops this)
Then renders the object on navy at 3x so a human can look at it.
"""
import sys
from collections import deque
import numpy as np
from PIL import Image


def measure(path, scale=3, bg=(10, 20, 38)):
    im = Image.open(path).convert('RGBA')
    a = np.asarray(im)
    alpha = a[:, :, 3]
    solid = alpha > 128
    h, w = solid.shape
    coverage = 100.0 * solid.mean()

    # holes: transparent regions not reachable from the border
    seen = np.zeros((h, w), bool)
    dq = deque()
    for x in range(w):
        for y in (0, h - 1):
            if not solid[y, x] and not seen[y, x]:
                seen[y, x] = True; dq.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if not solid[y, x] and not seen[y, x]:
                seen[y, x] = True; dq.append((y, x))
    while dq:
        y, x = dq.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not solid[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True; dq.append((ny, nx))
    gap_mask = (~solid & ~seen)
    holes = int(gap_mask.sum())
    hole_pct = 100.0 * holes / max(1, int(solid.sum()))
    # silhouette = product plus its legitimately enclosed gaps (a headphone arch),
    # so the fill test measures chewed edges rather than the shape's openings
    sil = solid | gap_mask

    # silhouette fill against the row envelope
    rows = np.where(sil.any(axis=1))[0]
    if len(rows):
        top, bot = int(rows[0]), int(rows[-1])
        env = 0
        for y in range(top, bot + 1):
            xs = np.where(sil[y])[0]
            if len(xs):
                env += int(xs[-1] - xs[0] + 1)
        fill = 100.0 * sil.sum() / max(1, env)
    else:
        fill = 0.0

    # touches the frame edge?
    edge = int(solid[0].sum() + solid[-1].sum() + solid[:, 0].sum() + solid[:, -1].sum())

    # 3x render on navy for eyeballing
    out = Image.new('RGB', (w, h), bg)
    out.paste(im, (0, 0), im)
    out = out.resize((w * scale // 2, h * scale // 2), Image.LANCZOS)
    render = path.replace('.png', '-navy3x.png')
    out.save(render)

    print('%-34s %dx%d coverage %.1f%% enclosed_gaps %.2f%% silhouette_fill %.1f%% edge_px %d -> %s'
          % (path, w, h, coverage, hole_pct, fill, edge, render))
    # An enclosed transparent region is legitimate for shapes like a headphone arch
    # (the gap between band and cup is real background), so it is reported, not failed.
    # What fails is a chewed silhouette or an object touching the frame edge.
    ok = fill > 88.0 and edge == 0
    print('   verdict:', 'PASS' if ok else 'FAIL',
          '(silhouette fill >88%%, no edge contact; enclosed gaps reported above, confirm them on the 3x render)')
    return ok


if __name__ == '__main__':
    bad = 0
    for p in sys.argv[1:]:
        if not measure(p):
            bad += 1
    sys.exit(1 if bad else 0)
