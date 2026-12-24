"""Cuts the painted sheets of /folly/ into the pictures the game uses.

  python3 scripts/folly/cut.py <folder of painted sheets>      needs pillow, numpy, scipy

A sheet is a picture of 4 (2 x 2) or 6 (3 x 2) things on white, named after a room in data.js.
Each thing is lifted off the white, trimmed and set in a square of its own; a room's
squares go in one file, public/folly/art/<room>.webp, in reading order.
"""
import glob, os, sys
import numpy as np
from PIL import Image
from scipy import ndimage

OUT = os.path.join(os.path.dirname(__file__), '../../public/folly/art')
SQUARE = 160
# Things you can see through: the white inside them is taken out as well.
HOLES = {'boats': [3], 'parrots': [2], 'moon': [2, 3], 'library': [3], 'orchard': [3], 'stairs': [1, 2], 'echo': [1, 3], 'nap': [0], 'ferns': [1],
         'landing': [1], 'whisper': [2], 'croquet': [3], 'gate': [1], 'tuba': [0, 2], 'drums': [1], 'blankets': [2], 'candles': [2], 'rain': [3], 'corridor': [2]}
FACES = {'v1': ['perpetua', 'brisket', 'ottoline', 'umber'], 'v2': ['tansy', 'professor', 'dachshund', 'postman'],
         'v3': ['bricklayer', 'accountant', 'twins', 'goat'], 'v4': ['giantess', 'mouse', 'collector', 'hermit'],
         'rivals': ['basil', 'ivy', 'pemble', 'grout'], 'features': ['boulder', 'oak', 'spring', 'vent']}


def things(path, holes):
    im = np.asarray(Image.open(path).convert('RGB')).astype(int)
    h, w, _ = im.shape
    n = 3 if w > h * 1.2 else 2
    paper = im.min(2) >= (225 if im[:20, w // 2 - 50:w // 2 + 50].min() < 245 else 240)
    areas, _ = ndimage.label(paper)
    rim = np.unique(np.concatenate([areas[0], areas[-1], areas[:, 0], areas[:, -1]]))
    solid = ~np.isin(areas, rim[rim > 0])
    # Bits that belong together (drips, sparks) go with the place on the sheet they are in.
    parts, count = ndimage.label(ndimage.binary_dilation(solid, iterations=5))
    sizes = ndimage.sum(solid, parts, range(1, count + 1))
    middles = ndimage.center_of_mass(solid, parts, range(1, count + 1))
    out = []
    for i in range(n * 2):
        mine = [k + 1 for k, (y, x) in enumerate(middles) if sizes[k] > 60 and int(y // (h / 2)) * n + int(x // (w / n)) == i]
        if name in FACES:  # a portrait is one piece: drops from the neighbour's watering can stay out
            mine = [k for k in mine if sizes[k - 1] > 0.02 * max(sizes[j - 1] for j in mine)]
        mask = np.isin(parts, mine) & solid
        if i in holes:
            inner, m = ndimage.label(mask & (im.min(2) >= 244))
            big = [k + 1 for k, s in enumerate(ndimage.sum(np.ones_like(inner), inner, range(1, m + 1))) if s > 60]
            mask &= ~ndimage.binary_dilation(np.isin(inner, big), iterations=1)
        mask = ndimage.binary_erosion(mask, iterations=1)
        ys, xs = np.nonzero(mask)
        box = np.dstack([im, mask * 255]).astype('uint8')[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        # Shrink with the alpha multiplied in, so no white creeps into the edges.
        a = box[..., 3:] / 255
        pic = Image.fromarray(np.dstack([box[..., :3] * a, box[..., 3]]).round().astype('uint8'), 'RGBA')
        s = (SQUARE - 2) / max(pic.size)
        size = (max(1, round(pic.width * s)), max(1, round(pic.height * s)))
        px = np.dstack([np.asarray(c.resize(size, Image.LANCZOS)) for c in pic.split()]).astype(float)
        al = np.maximum(px[..., 3:], 1) / 255
        pic = Image.fromarray(np.dstack([np.clip(px[..., :3] / al, 0, 255), px[..., 3]]).round().astype('uint8'), 'RGBA')
        square = Image.new('RGBA', (SQUARE, SQUARE))
        square.paste(pic, ((SQUARE - pic.width) // 2, SQUARE - 1 - pic.height if name not in FACES else (SQUARE - pic.height) // 2))
        out.append(square)
    return n, out


os.makedirs(OUT, exist_ok=True)
total = 0
for path in sorted(glob.glob(os.path.join(sys.argv[1], '*.png'))):
    name = os.path.basename(path)[:-4]
    if name == 'lot':
        Image.open(path).resize((720, 720), Image.LANCZOS).save(f'{OUT}/lot.webp', quality=62, method=6)
        continue
    n, squares = things(path, HOLES.get(name, []))
    if name in FACES:
        for who, square in zip(FACES[name], squares):
            square.save(f'{OUT}/{who}.webp', quality=80, method=6)
        continue
    sheet = Image.new('RGBA', (n * SQUARE, 2 * SQUARE))
    for i, square in enumerate(squares):
        sheet.paste(square, (i % n * SQUARE, i // n * SQUARE))
    sheet.save(f'{OUT}/{name}.webp', quality=78, method=6)
print(len(os.listdir(OUT)), 'files,', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) // 1024, 'KB')
