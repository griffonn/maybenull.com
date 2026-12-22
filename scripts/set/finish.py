"""Turns a render into game art: 256 colors with dithering, hard edges, checkerboard shadows.

    finish.py in.png out.webp                    # the map and other opaque pictures
    finish.py in.png out.webp --like map.png     # a patch, with the map's own colors
    finish.py in.png out.webp --icon 112         # the building alone, cropped to a square
"""
import argparse

import numpy as np
from PIL import Image, ImageFilter


def colors(rgb):
    """256 colors that keep the rare ones (a blue tunic in a field), not just the common ones."""
    px = np.array(rgb).reshape(-1, 3)
    kinds = np.unique(px // 10, axis=0) * 10 + 5  # each shade counts once...
    some = px[:: max(1, len(px) // (2 * len(kinds)))]  # ...plus a sample of what there is
    both = np.concatenate([kinds, some]).astype(np.uint8)
    return Image.fromarray(both[None]).quantize(256)


ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("out")
ap.add_argument("--like")
ap.add_argument("--icon", type=int)
a = ap.parse_args()

im = Image.open(a.src)
if a.icon:
    # Buildings stand a little left of the middle; their shadow falls to the right.
    im = im.convert("RGBA").crop((12, 6, 224, 218)).resize((a.icon, a.icon), Image.LANCZOS)
alpha = np.array(im)[..., 3] if im.mode == "RGBA" else None
rgb = im.convert("RGB").filter(ImageFilter.UnsharpMask(0.8, 60, 0))
if a.like:
    palette = Image.open(a.like).convert("RGB").filter(ImageFilter.UnsharpMask(0.8, 60, 0))
    rgb = rgb.quantize(palette=colors(palette), dither=Image.Dither.FLOYDSTEINBERG).convert("RGB")
else:
    dither = Image.Dither.FLOYDSTEINBERG if alpha is None else Image.Dither.NONE
    rgb = rgb.quantize(palette=colors(rgb), dither=dither).convert("RGB")
if alpha is None:
    rgb.save(a.out, quality=82, method=6)
else:
    px = np.dstack([np.array(rgb), np.zeros_like(alpha)])
    dark = np.array(im)[..., :3].max(-1) < 26
    y, x = np.indices(alpha.shape)
    shadow = (alpha > 60) & (alpha < 235) & dark
    px[alpha >= 128, 3] = 255
    px[shadow, 3] = 0
    if not a.icon:
        px[shadow & ((x + y) % 2 == 0)] = (12, 10, 6, 255)
    px[px[..., 3] == 0, :3] = 0
    Image.fromarray(px).save(a.out, lossless=True, method=6)
