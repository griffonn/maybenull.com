"""Renders everything in the rooms of Airtight: furniture, hatches, crew and floors. No picture is drawn by hand or by an
image model: props.py models the things, studio.py lights them, and this saves them for the game.

    pip install bpy pillow numpy              # Blender as a Python module
    python3 scripts/airtight/render.py        # everything, about 8 minutes on 4 cores
    python3 scripts/airtight/render.py bunk crew floors walls [--samples 40] [--sheet look.png]

Writes public/airtight/sprites/<prop>-<0…3>.webp (quarter turns clockwise), crew-<n>.webp, floor-<type>.webp, wall-<type>.webp, sky.webp and
src/airtight/sprites.js: for each prop its footprint in cells, its height, and where each picture goes around the
middle of the footprint, in board units (20 to the cell). --sheet also puts the pictures on one page to look at.
"""
import argparse
import contextlib
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / '../../public/airtight/sprites'
LIST = HERE / '../../src/airtight/sprites.js'
WALL_LIST = HERE / '../../src/airtight/walls.js'
UNIT = 20  # board units per cell, U in art.js
FLOORS = dict(quarters='cabin', garden='hydro', tank='wet', engine='plates', reactor='heat', tube='mat', hub='deck')
CELLS = 4  # a floor picture covers this many cells each way

HEAD = '// Made by scripts/airtight/render.py, which says what the numbers are. Do not edit.\nexport default '

ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('names', nargs='*')
ap.add_argument('--samples', type=int, default=40)
ap.add_argument('--sheet')
ap.add_argument('--part', help='for the processes this starts itself')
a = ap.parse_args()


@contextlib.contextmanager
def quiet():
    """Blender reports every picture it saves."""
    sys.stdout.flush()
    old, null = os.dup(1), os.open(os.devnull, os.O_WRONLY)
    os.dup2(null, 1)
    try:
        yield
    finally:
        os.dup2(old, 1)
        os.close(null)


def listed():
    return json.loads(LIST.read_text().removeprefix(HEAD).rstrip(';\n')) if LIST.exists() else {}


def tidy(path):
    """Takes the last breath of shadow off the edges, so that no picture ends in a visible line. Returns it cut to size."""
    import numpy as np
    from PIL import Image
    p = np.asarray(Image.open(path).convert('RGBA')).astype(float)
    h, w = p.shape[:2]
    edge = np.minimum(np.minimum(np.arange(w), np.arange(w)[::-1])[None, :], np.minimum(np.arange(h), np.arange(h)[::-1])[:, None])
    p[..., 3] = np.clip((p[..., 3] - 7) * 255 / 248, 0, 255) * np.clip(edge / 9, 0, 1)
    im = Image.fromarray(p.astype('uint8'), 'RGBA')
    box = im.getchannel('A').point(lambda v: 255 if v > 2 else 0).getbbox()
    return im.crop(box), box


def work(names, tmp):
    from PIL import Image
    import props
    import studio
    done = {}
    with quiet():
        studio.setup(a.samples, 1)
        for name in names:
            if name.startswith('crew-'):
                frames = []
                for step in (0, 1, -1):
                    studio.clear()
                    props.person(**props.CREW[int(name[5:])], step=step)
                    for h in range(4):
                        ax, ay = studio.shoot(f'{tmp}/{name}.png', 0.3, 0.3, 0.52, h)
                        im, box = tidy(f'{tmp}/{name}.png')
                        frames.append((im, ax - box[0], ay - box[1]))
                left, up = max(f[1] for f in frames), max(f[2] for f in frames)
                w = math.ceil(left + max(f[0].width - f[1] for f in frames))
                hh = math.ceil(up + max(f[0].height - f[2] for f in frames))
                sheet = Image.new('RGBA', (w * 4, hh * 3))
                for i, (im, x, y) in enumerate(frames):
                    sheet.paste(im, (i % 4 * w + round(left - x), i // 4 * hh + round(up - y)))
                sheet.save(OUT / f'{name}.webp', quality=88, method=6)
                q = UNIT / studio.PX
                done[name] = dict(w=round(w * q, 2), h=round(hh * q, 2), x=round(left * q, 2), y=round(up * q, 2))
                continue
            p = props.PROPS[name]
            studio.clear()
            p['make']()
            at = []
            for h in range(4 // p['sym']):
                ax, ay = studio.shoot(f'{tmp}/{name}.png', p['w'], p['d'], p['h'], h, p['shadow'])
                im, box = tidy(f'{tmp}/{name}.png')
                im.save(OUT / f'{name}-{h}.webp', quality=86, alpha_quality=80, method=6)
                q = UNIT / studio.PX
                at.append([round((box[0] - ax) * q, 2), round((box[1] - ay) * q, 2), round(im.width * q, 2), round(im.height * q, 2)])
            done[name] = {k: p[k] for k in ('w', 'd', 'h')} | {k: p[k] for k in ('flat', 'light') if p.get(k)} | {'at': at}
    return done


def floors():
    from PIL import Image
    for kind, texture in FLOORS.items():
        Image.open(HERE / f'textures/{texture}.jpg').resize((CELLS * 96,) * 2, Image.LANCZOS).save(OUT / f'floor-{kind}.webp', quality=74, method=6)


def walls():
    """The kit of walls.py, and src/airtight/walls.js: where each picture goes around the middle of its cell or room."""
    import props
    import studio
    import walls as kit
    done = {}
    with quiet(), tempfile.TemporaryDirectory() as tmp:
        studio.setup(a.samples)
        def keep(file, name, size, build):
            studio.clear()
            build()
            ax, ay = studio.shoot(f'{tmp}/wall.png', size, size, kit.H + 0.06, 0, False)
            im, box = tidy(f'{tmp}/wall.png')
            im.save(OUT / f'{file}.webp', quality=88, alpha_quality=90, method=6)
            q = UNIT / studio.PX
            done[name] = [round((box[0] - ax) * q, 2), round((box[1] - ay) * q, 2), round(im.width * q, 2), round(im.height * q, 2)]

        for kind in kit.TYPES:
            mat = kit.material(kind, tmp)
            for name, size, build in kit.pieces():
                keep(f'wall-{kind}-{name}', f'{kind}-{name}', size, lambda: build(mat, props.SHELL2()))
        for name, build in kit.hatches():
            keep(f'hatch-{name}', f'hatch-{name}', 1, build)
    WALL_LIST.write_text(HEAD + '{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(v)}' for k, v in done.items()) + '\n};\n')


def sky():
    """Space, seen through twelve by twelve cells: thin dust and a lot of stars."""
    import numpy as np
    from PIL import Image, ImageFilter
    rnd = np.random.default_rng(21)
    n = 960
    dust = np.zeros((n, n))
    for k in range(2, 9):
        small = Image.fromarray(rnd.random((2 ** k + 1,) * 2).astype('float32')).resize((n, n), Image.BICUBIC)
        dust += (np.asarray(small) - 0.5) * 0.62 ** k * 3
    y, x = np.mgrid[0:n, 0:n] / n
    band = np.exp(-((x * 0.75 + y - 0.95 + dust * 0.35) / 0.3) ** 2)
    glow = np.clip(dust * 0.9 + 0.35, 0, 1) * band
    im = np.zeros((n, n, 3)) + np.array([13, 17, 33])
    im += glow[..., None] * np.array([34, 48, 84]) + np.clip(glow - 0.45, 0, 1)[..., None] * np.array([70, 38, 40])
    stars = np.zeros((n, n, 3))
    for _ in range(1500):
        i, j, b = *rnd.integers(1, n - 1, 2), rnd.random() ** 5
        c = np.array([[255, 236, 214], [214, 228, 255], [255, 255, 255]][rnd.integers(3)]) * (0.16 + 0.84 * b)
        stars[i, j] += c
        if b > 0.35: stars[i, j - 1] += c * 0.45; stars[i, j + 1] += c * 0.45; stars[i - 1, j] += c * 0.45; stars[i + 1, j] += c * 0.45
    halo = np.asarray(Image.fromarray(np.clip(stars, 0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(3))).astype(float)
    Image.fromarray(np.clip(im + stars + halo * 1.5, 0, 255).astype('uint8')).save(OUT / 'sky.webp', quality=80, method=6)


def look(names, path):
    from PIL import Image, ImageDraw
    data = listed()
    x = y = row = 0
    page = Image.new('RGB', (1500, 12000), '#8d99a3')
    d = ImageDraw.Draw(page)
    for name in names:
        files = [OUT / f'{name}.webp'] if name.startswith('crew') else [OUT / f'{name}-{h}.webp' for h in range(len(data[name]['at']))]
        ims = [Image.open(f).convert('RGBA') for f in files]
        w = sum(i.width for i in ims)
        if x + w > 1500: x, y, row = 0, y + row + 14, 0
        d.text((x + 3, y), name, fill='white')
        for i in ims:
            page.paste(i, (x, y + 12), i)
            x += i.width
        row = max(row, *(i.height for i in ims))
    page.crop((0, 0, 1500, y + row + 14)).save(path)


if a.part:
    with tempfile.TemporaryDirectory() as tmp:
        print(json.dumps(work(a.part.split(','), tmp)))
    sys.exit()

OUT.mkdir(parents=True, exist_ok=True)
FLAT = ['floors', 'sky']  # made from pictures, so they don't need Blender
every = [] if a.names and set(a.names) <= set([*FLAT, 'walls']) else subprocess.run([sys.executable, '-c', 'import props; print(*props.PROPS, *(f"crew-{i}" for i in range(len(props.CREW))))'], cwd=HERE, check=True, capture_output=True, text=True).stdout.split()
crew = [n for n in every if n.startswith('crew-')]
wanted = [m for n in (a.names or [*every, *FLAT, 'walls']) for m in (crew if n == 'crew' else [n])]
unknown = [n for n in wanted if n not in [*every, *FLAT, 'walls']]
if unknown: sys.exit(f'No such prop: {", ".join(unknown)}')
if 'floors' in wanted: floors()
if 'walls' in wanted: walls()
if 'sky' in wanted: sky()
names = [n for n in wanted if n in every]
if names:
    n = min(os.cpu_count(), len(names))
    parts = [subprocess.Popen([sys.executable, __file__, '--samples', str(a.samples), '--part', ','.join(names[i::n])], stdout=subprocess.PIPE, text=True) for i in range(n)]
    data = listed()
    for p in parts:
        out = p.communicate()[0]
        if p.returncode: sys.exit('A part failed, see above.')
        data |= json.loads(out.strip().splitlines()[-1])
    if not a.names:  # everything was asked for: forget what is no longer made
        for f in OUT.glob('*.webp'):
            if f.stem not in ('sky', *(f'floor-{k}' for k in FLOORS)) and not f.stem.startswith(('wall-', 'hatch-')) and f.stem.rsplit('-', 1)[0 if f.stem not in every else 0] not in every and f.stem not in every: f.unlink()
    LIST.write_text(HEAD + '{\n' + ',\n'.join(f'{json.dumps(k)}: {json.dumps(data[k])}' for k in every if k in data) + '\n};\n')
    if a.sheet: look(names, a.sheet)
