"""Seamless textures for empire mode's interface: carved stone, dark wood, parchment.

    python scripts/set/make_textures.py      # needs numpy and pillow; writes public/empire/

They shade whatever color is under them (black or white with alpha), so the colors
stay tokens and work in light and dark.
"""
import os

import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/empire")
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


def noise(h, w, slope, low=1, high=1e9, stretch=1):
    """Noise that repeats: random phases with a power-law spectrum. Mean 0, deviation 1."""
    fy, fx = np.meshgrid(np.fft.fftfreq(h) * h, np.fft.fftfreq(w) * w * stretch, indexing="ij")
    r = np.hypot(fy, fx)
    amp = np.where((r >= low) & (r <= high), np.maximum(r, 1.0) ** -slope, 0)
    x = np.fft.ifft2(np.fft.fft2(rng.normal(size=(h, w))) * amp).real
    return (x - x.mean()) / x.std()


def save(name, light):
    """light: below 0 darkens, above 0 lightens; 1 is all the way. In 24 steps, like old art."""
    light = np.round(light * 60) / 60
    px = np.zeros((*light.shape, 4), np.uint8)
    px[..., :3] = np.where(light[..., None] > 0, 255, 0)
    px[..., 3] = np.clip(np.abs(light) * 255, 0, 255)
    px[px[..., 3] == 0, :3] = 0
    Image.fromarray(px).save(f"{OUT}/{name}.webp", lossless=True, method=6)


# Stone blocks, 128 by 64, each course shifted by half, with a lit and a shaded edge.
n, bw, bh = 256, 128, 64
stone = noise(n, n, 1.1, 3) * 0.035 + noise(n, n, 2.0, 2, 20) * 0.02
for row in range(n // bh):
    for col in range(n // bw):
        tone = rng.normal(0, 0.025)
        ys = np.arange(row * bh, (row + 1) * bh)
        xs = (np.arange(col * bw, (col + 1) * bw) + (row % 2) * bw // 2) % n
        block = np.full((bh, bw), tone)
        block[0, :] = block[:, 0] = -0.42
        block[1:3, 1:] += 0.15
        block[1:, 1:3] += 0.10
        block[-2:, 1:] -= 0.15
        block[1:, -2:] -= 0.10
        stone[np.ix_(ys, xs)] += block
save("stone", stone)

# Planks along x, 32 high.
wood = noise(128, 256, 1.0, 3, stretch=9) * 0.07
for k in range(4):
    wood[k * 32 : (k + 1) * 32] += rng.normal(0, 0.035)
    wood[k * 32] -= 0.35
    wood[k * 32 + 1] += 0.10
save("timber", wood)

# Parchment: faint blotches and fibers, light enough to read on.
save("parchment", np.clip(noise(256, 256, 1.8, 2, 40) * 0.013 + noise(256, 256, 0.6, 20) * 0.007, -0.035, 0.05))
