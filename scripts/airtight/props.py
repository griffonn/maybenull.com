"""Everything that stands in a room of Airtight, modeled in code. studio.py has the shapes, materials and the camera.

A prop is a function with its size: @prop(width, depth, height). It is modeled facing the viewer and rendered facing all
four ways; with sym=2 it looks the same from behind, with sym=4 from everywhere, and those views are not rendered.
This is a space station: things are bolted to plinths, plants live in trays under grow lights or in glass pods, and
whatever could float away has a strap, a lid or a rail. Shapes are big and few, because a cell is 30 to 60 pixels wide.
"""
import math
import random

import studio
from studio import *

PROPS = {}


def prop(w, d, h, sym=1, shadow=True, **more):
    def keep(fn):
        PROPS[fn.__name__.strip('_').replace('_', '-')] = dict(make=fn, w=w, d=d, h=h, sym=sym, shadow=shadow, **more)
        return fn
    return keep


# ---------- parts that many things share ----------

SHELL = lambda: col('#cdd1d2', 0.42, vary=0.05)   # the white plastic everything on a station is made of
SHELL2 = lambda: col('#a7afb6', 0.45, vary=0.06)
TRIM = lambda: col('#3a404b', 0.5)
RUBBER = lambda: col('#24262c', 0.8)
ORANGE = lambda: col('#e07b28', 0.5)
YELLOW = lambda: col('#edb92e', 0.5)
TEAL = lambda: col('#2f8f8b', 0.55)
NAVY = lambda: col('#2c4370', 0.7)
LINEN = lambda: col('#f0ebdf', 0.85)
PINK = lambda: glow('#ff5fb0', 4)
CYAN = lambda: glow('#5fe3f0', 3)
AMBER = lambda: glow('#ffb347', 3)
GREENLED = lambda: glow('#7dff8a', 3)
FIRE = lambda: glow('#ff7a1a', 6)


def plinth(w, d, h, mat=None, x=0, y=0, z=0, stripe=None):
    """A bolted-down base: a dark foot and a pale shell."""
    box(x, y, z, w * 0.94, d * 0.92, 0.03, TRIM(), 0.004)
    box(x, y, z + 0.025, w, d, h - 0.025, mat or SHELL(), 0.025)
    if stripe:
        box(x, y - d / 2, z + h * 0.45, w * 0.86, 0.012, 0.025, stripe, 0)


def growlight(w, y, z, h, tilt=50):
    """A bar of pink light on two posts, along the back."""
    for s in (-1, 1):
        pipe([(s * (w / 2 - 0.02), y, z), (s * (w / 2 - 0.02), y, h)], 0.012, STEEL(), smooth=False)
    box(0, y, h, w, 0.05, 0.03, TRIM(), 0.008)
    box(0, y - 0.03, h + 0.004, w * 0.94, 0.02, 0.022, PINK(), 0.004)


def tray(w, d, h, fill=None, x=0, y=0, stripe=None):
    """A hydroponic tray: a white trough on a dark foot. Returns the height of what is in it."""
    plinth(w, d, h, x=x, y=y, stripe=stripe)
    box(x, y, h - 0.01, w - 0.07, d - 0.07, 0.014, fill or SOIL(), 0.004)
    return h


def dome(r, z, h, x=0, y=0, rim=None, tint='#dff5f3', alpha=0.2):
    ring(x, y, z, r, 0.022, rim or STEEL())
    lathe([(r * math.cos(a), h * math.sin(a)) for a in np.linspace(0, math.pi / 2, 14)], glass(tint, alpha), x, y, z)
    # A window reflection, so that it reads as glass.
    pts = [(r * 1.01 * math.cos(e) * math.cos(math.radians(130)), r * 1.01 * math.cos(e) * math.sin(math.radians(130)), h * 1.01 * math.sin(e)) for e in np.linspace(0.45, 1.1, 8)]
    pipe(pts, r * 0.035, glow('#ffffff', 0.9), (x, y, z))


def leafy(x, y, z, r, seed=0, tint=None, lump=0.3):
    ball(x, y, z, r, tex('leaves', 0.7, tint, light=2.0, bump=0.5), lump=lump, seed=seed)


def rosette(x, y, z, r, mat, n=9, up=0.5, w=0.42, turn=0, rows=2):
    """Leaves around a middle: lettuce, cress, a succulent."""
    for k in range(rows):
        q = 1 - 0.38 * k
        for i in range(n - 2 * k):
            a = turn + 2 * math.pi * (i + 0.5 * k) / (n - 2 * k)
            l = r * q
            sheet(lambda u, v, l=l, k=k: (l * v, (u - 0.5) * 2 * w * l * math.sin(math.pi * min(1, 0.12 + v * 0.9)) ** 0.7, l * (up + 0.4 * k) * v ** 1.5 + 0.12 * l * abs(u - 0.5)), mat, 4, 6, (x, y, z), (0, 0, math.degrees(a)))


def gauge(x, y, z, r, face='#f6f1e0', rot=(90, 0, 0)):
    cyl(x, y, z, r, 0.02, BRASS(), rot=rot)
    o = cyl(0, 0, 0.02, r * 0.78, 0.006, col(face, 0.4), bevel=0)
    h = cyl(0, 0, 0.026, 0.006, 0.001, RED(), bevel=0)
    for q in (o, h):
        q.rotation_euler = [math.radians(a) for a in rot]
        q.location = Vector((x, y, z)) + Matrix.Rotation(math.radians(rot[0]), 3, 'X') @ Vector((0, 0, 0.02))


def mug(x, y, z, mat, r=0.035, inside='#4a2a18'):
    cyl(x, y, z, r, r * 1.9, mat)
    cyl(x, y, z + r * 1.85, r * 0.8, 0.004, col(inside, 0.3), bevel=0)
    ring(x + r * 1.1, y, z + r, r * 0.55, r * 0.2, mat, (90, 0, 0), n=16)


def puffs(x, y, z, r, n=4, h='#e9ebee', rise=0.1):
    for i in range(n):
        ball(x + 0.05 * math.sin(i * 2.3), y + 0.02 * i, z + i * rise, r * (0.7 + 0.18 * i), _mist(h), lump=0.18, seed=i, freq=1.5)


def _mist(h):
    return glass(h, 0.55)


def crate(x, y, z, s, mat=None, rot=0, h=None):
    box(x, y, z, s, s, h or s * 0.8, mat or SHELL2(), 0.02, (0, 0, rot))
    box(x, y, z, s * 1.02, s * 0.16, (h or s * 0.8) * 1.02, ORANGE(), 0.006, (0, 0, rot))


# ---------- quarters ----------

def _bunk(cloth, stripe):
    plinth(0.9, 0.48, 0.16, stripe=stripe)
    box(-0.42, 0, 0.12, 0.07, 0.48, 0.2, SHELL(), 0.03)
    soft(0.03, 0, 0.13, 0.8, 0.42, 0.09, LINEN(), 9)
    soft(0.13, 0, 0.145, 0.6, 0.45, 0.1, cloth, 9)
    soft(-0.29, 0, 0.18, 0.16, 0.32, 0.08, WHITE(), 3.4)
    box(0.2, 0, 0.235, 0.05, 0.47, 0.014, TRIM(), 0.004)  # the strap that keeps you in
    box(0.2, -0.04, 0.24, 0.07, 0.06, 0.018, STEEL(), 0.004)


@prop(0.92, 0.5, 0.32)
def bunk(): _bunk(tex('patchwork', 0.7, light=1.15), CYAN())


@prop(0.92, 0.5, 0.32)
def bunk_red(): _bunk(stripes('#c14a38', '#efe3cf', 7), AMBER())


@prop(0.22, 0.22, 0.4, sym=4, light='warm')
def lamp():
    plinth(0.2, 0.2, 0.18)
    cyl(0, 0, 0.18, 0.05, 0.02, BRASS())
    lathe([(0.03, 0), (0.075, 0.02), (0.085, 0.07), (0.05, 0.13), (0, 0.145)], glow('#ffe2a6', 2.2), z=0.2)


BOOKS = ['#b5402f', '#e0a33a', '#2f6f73', '#e8dcc0', '#38507f', '#7b9a4d', '#c96f3b', '#703a3a']


@prop(0.9, 0.26, 0.46)
def bookshelf():
    box(0, 0.09, 0, 0.9, 0.08, 0.46, SHELL2(), 0.015)
    for s in (-1, 1): box(s * 0.43, 0, 0, 0.045, 0.25, 0.46, SHELL(), 0.012)
    for z in (0, 0.2, 0.42): box(0, 0, z, 0.88, 0.25, 0.035, SHELL(), 0.01)
    rnd = random.Random(3)
    for z in (0.035, 0.235):
        x = -0.4
        while x < 0.37:
            w = rnd.uniform(0.035, 0.065)
            box(x + w / 2, -0.02, z, w * 0.93, 0.15, rnd.uniform(0.12, 0.16), col(rnd.choice(BOOKS), 0.7), 0.005)
            x += w
        pipe([(-0.42, -0.115, z + 0.06), (0.42, -0.115, z + 0.06)], 0.009, ORANGE(), smooth=False)  # the cord across the books
    for x, r, c in ((-0.2, 12, BOOKS[1]), (0.1, -8, BOOKS[4])): box(x, 0, 0.455, 0.2, 0.14, 0.04, col(c, 0.7), 0.006, (0, 0, r))


@prop(0.66, 0.4, 0.34)
def desk():
    plinth(0.16, 0.34, 0.2, x=-0.2)
    plinth(0.16, 0.34, 0.2, x=0.2)
    box(0, 0, 0.19, 0.66, 0.4, 0.04, WOOD(), 0.015)
    for s in (-1, 1): box(s * 0.066, -0.05, 0.232, 0.13, 0.17, 0.022, col('#f7f0dc', 0.8), 0.008, (0, s * -6, 0))
    box(0, -0.05, 0.228, 0.28, 0.19, 0.008, col('#a3372a', 0.7), 0.003)
    cyl(0.24, 0.1, 0.23, 0.04, 0.02, BRASS())
    pipe([(0.24, 0.1, 0.24), (0.27, 0.12, 0.34), (0.18, 0.06, 0.37)], 0.009, BRASS())
    ball(0.16, 0.05, 0.36, 0.045, glow('#ffe2a6', 2.5))


def _armchair(cloth, cloth2, doily=False):
    cyl(0, 0, 0, 0.13, 0.05, TRIM())
    soft(0, 0, 0.03, 0.42, 0.4, 0.14, cloth, 5)
    soft(0, -0.04, 0.12, 0.27, 0.29, 0.1, cloth2, 4)
    soft(0, 0.16, 0.06, 0.4, 0.13, 0.34, cloth, 5)
    for s in (-1, 1): soft(s * 0.175, -0.02, 0.06, 0.1, 0.34, 0.21, cloth, 5)
    if doily:
        cyl(0, 0.15, 0.39, 0.09, 0.008, WHITE(), sy=0.6, bevel=0)
        for s in (-1, 1): cyl(s * 0.175, -0.05, 0.265, 0.05, 0.008, WHITE(), bevel=0, sy=1.5)


@prop(0.44, 0.44, 0.38)
def armchair(): _armchair(col('#cf8a30', 0.85), col('#dd9d45', 0.85))


@prop(0.44, 0.44, 0.38)
def armchair_teal(): _armchair(col('#2e7d80', 0.85), col('#3c9294', 0.85))


@prop(0.44, 0.44, 0.38)
def armchair_doily(): _armchair(col('#b0525f', 0.85), col('#c96b76', 0.85), True)


@prop(0.9, 0.24, 0.46)
def pigeonholes():
    box(0, 0.08, 0, 0.9, 0.08, 0.46, TRIM(), 0.01)
    rnd = random.Random(5)
    for i in range(7): box(-0.44 + i * 0.1467, 0, 0, 0.025, 0.24, 0.46, SHELL(), 0.006)
    for z in (0, 0.15, 0.3, 0.44): box(0, 0, z, 0.9, 0.24, 0.022, SHELL(), 0.006)
    for i in range(6):
        for z in (0.022, 0.172, 0.322):
            if rnd.random() < 0.8:
                box(-0.367 + i * 0.1467, -0.04, z, 0.1, 0.14, rnd.choice((0.03, 0.06, 0.1)), col(rnd.choice(['#f5ecd6', '#e9d3a4', '#c9dbe6', '#e6b9a4']), 0.8), 0.004)
    box(0.2, 0, 0.462, 0.24, 0.16, 0.08, col('#c89a62', 0.85), 0.008, (0, 0, 9))


@prop(0.8, 0.38, 0.34)
def sorting():
    plinth(0.7, 0.3, 0.2, stripe=AMBER())
    box(0, 0, 0.19, 0.8, 0.38, 0.035, SHELL(), 0.015)
    rnd = random.Random(9)
    for i in range(11):
        x, y, r = rnd.uniform(-0.3, 0.3), rnd.uniform(-0.12, 0.12), rnd.uniform(-40, 40)
        box(x, y, 0.225 + i * 0.004, 0.15, 0.1, 0.007, col(rnd.choice(['#f8f1de', '#f1dfb8', '#d5e3ea']), 0.8), 0.002, (0, 0, r))
        box(x, y, 0.233 + i * 0.004, 0.025, 0.02, 0.003, RED(), 0, (0, 0, r))


@prop(0.32, 0.32, 0.36, sym=2)
def mailsack():
    ball(0, 0, 0.13, 0.16, col('#c9a877', 0.95), (1, 0.95, 0.95), lump=0.18, freq=2)
    lathe([(0.07, 0.22), (0.05, 0.26), (0.085, 0.33), (0.06, 0.34), (0.03, 0.27)], col('#d6b88a', 0.95), wave=0.1)
    ring(0, 0, 0.26, 0.055, 0.012, RED())
    box(0.02, -0.155, 0.1, 0.12, 0.012, 0.08, WHITE(), 0.002, (8, 0, 12))


@prop(0.46, 0.38, 0.38)
def parcels():
    card = col('#c4935a', 0.9)
    box(-0.08, 0.02, 0, 0.27, 0.27, 0.17, card, 0.012, (0, 0, 5))
    box(0.13, -0.05, 0, 0.17, 0.2, 0.12, col('#8ba6b8', 0.8), 0.01, (0, 0, -10))
    box(-0.07, 0.03, 0.17, 0.2, 0.17, 0.12, col('#d2a569', 0.9), 0.01, (0, 0, -14))
    box(-0.08, 0.02, 0.001, 0.05, 0.275, 0.172, YELLOW(), 0.002, (0, 0, 5))
    box(-0.07, 0.03, 0.171, 0.205, 0.035, 0.121, RED(), 0.002, (0, 0, -14))
    box(-0.07, 0.03, 0.171, 0.035, 0.175, 0.121, RED(), 0.002, (0, 0, -14))


@prop(1.1, 1.05, 0.5)
def beanbag():
    ball(0, 0, 0.17, 0.5, col('#d9702a', 0.9), (1, 0.95, 0.42), lump=0.12, freq=1.6)
    ball(0, 0.3, 0.3, 0.3, col('#d9702a', 0.9), (1.3, 0.62, 0.6), lump=0.15, freq=1.7, seed=3)
    ball(0, -0.07, 0.31, 0.3, col('#b85a20', 0.9), (1, 0.85, 0.3), lump=0.1, seed=2)
    sheet(lambda u, v: (0.14 + 0.44 * u, -0.36 + 0.6 * v, 0.41 - 0.42 * max(0, u - 0.45) ** 1.6 * 1.5 + 0.025 * math.sin(9 * v + 5 * u) - 0.12 * (1 - v) ** 3), stripes('#33567c', '#e8ddc6', 5), thick=0.02)
    soft(-0.17, 0.2, 0.36, 0.3, 0.17, 0.16, LINEN(), 3, (35, 0, 14))


@prop(0.2, 0.2, 0.2)
def tissues():
    box(0, 0, 0, 0.18, 0.13, 0.08, col('#6fa3bd', 0.6), 0.015)
    ball(0, 0, 0.1, 0.05, WHITE(), (0.9, 0.7, 1.2), lump=0.5, seed=2)
    ball(0.02, -0.095, 0.02, 0.028, WHITE(), lump=0.4, seed=5)


@prop(0.46, 0.44, 0.56)
def booth():
    shell = col('#b93a2e', 0.4)
    plinth(0.46, 0.42, 0.06, shell)
    box(0, 0.17, 0.05, 0.44, 0.06, 0.48, shell, 0.02)
    for s in (-1, 1): box(s * 0.2, 0.02, 0.05, 0.045, 0.32, 0.48, shell, 0.02)
    soft(0, 0.05, 0.05, 0.32, 0.2, 0.14, col('#e8c98d', 0.9), 5)
    box(0, 0.13, 0.22, 0.16, 0.03, 0.16, TRIM(), 0.01)
    pipe([(-0.05, 0.1, 0.34), (-0.07, 0.07, 0.3), (-0.05, 0.1, 0.25)], 0.017, BRASS())
    box(0, 0.02, 0.5, 0.46, 0.36, 0.05, shell, 0.025)
    box(0, -0.165, 0.51, 0.3, 0.01, 0.03, glow('#ffe9b8', 2.5), 0)


@prop(0.9, 0.3, 0.44)
def blankets():
    box(0, 0.12, 0, 0.9, 0.06, 0.4, SHELL2(), 0.012)
    for s in (-1, 0, 1): box(s * 0.43, 0, 0, 0.04, 0.29, 0.4, SHELL(), 0.012)
    for z in (0, 0.19, 0.37): box(0, 0, z, 0.88, 0.28, 0.03, SHELL(), 0.01)
    c = ['#c14a38', '#e6b04a', '#39728c', '#eee3cb', '#7c9b62', '#d98a5a']
    for k, z in enumerate((0.03, 0.22)):
        for i, x in enumerate((-0.32, -0.11, 0.11, 0.32)):
            for j in range(3): soft(x, -0.02, z + j * 0.045, 0.19, 0.24, 0.05, col(c[(i * 2 + j + k * 3) % 6], 0.95), 7)
    for i, x in enumerate((-0.27, 0.05)):
        for j in range(2): soft(x, 0, 0.4 + j * 0.04, 0.26, 0.24, 0.05, col(c[(i + j * 2) % 6], 0.95), 7)


@prop(0.44, 0.4, 0.36, sym=2)
def blanketpile():
    c = ['#e6b04a', '#39728c', '#eee3cb', '#c14a38', '#7c9b62']
    for j in range(5): soft(0.015 * math.sin(j * 3), 0.01 * math.cos(j * 2), j * 0.058, 0.42 - 0.02 * j, 0.36 - 0.015 * j, 0.068, col(c[j], 0.95), 7, (0, 0, 6 * math.sin(j * 2.1)))
    box(0, 0, 0.005, 0.05, 0.375, 0.292, TRIM(), 0.01)


@prop(0.36, 0.36, 0.26, sym=4)
def rolls():
    lathe([(0.13, 0), (0.17, 0.02), (0.175, 0.13), (0.155, 0.13), (0.14, 0.04), (0, 0.04)], col('#c7a067', 0.9), wave=0.02, waves=16)
    for i, c in enumerate(['#c14a38', '#39728c', '#e6b04a', '#eee3cb']):
        a = i * math.pi / 2 + 0.5
        cyl(0.075 * math.cos(a), 0.075 * math.sin(a), 0.05, 0.066, 0.16 + 0.02 * (i % 2), col(c, 0.95), bevel=0.02)
        ring(0.075 * math.cos(a), 0.075 * math.sin(a), 0.21 + 0.02 * (i % 2), 0.03, 0.008, col('#6d5138', 0.9), n=16)


@prop(0.62, 0.62, 0.32, sym=4)
def breakfast():
    cyl(0, 0, 0, 0.17, 0.03, TRIM())
    cyl(0, 0, 0.02, 0.06, 0.18, STEEL())
    cyl(0, 0, 0.19, 0.3, 0.035, SHELL(), n=56)
    ring(0, 0, 0.215, 0.297, 0.013, BRASS())
    for i in range(3):
        a = i * 2 * math.pi / 3 + 0.4
        x, y = 0.17 * math.cos(a), 0.17 * math.sin(a)
        lathe([(0, 0.004), (0.06, 0.004), (0.088, 0.018), (0.082, 0.02), (0.055, 0.009), (0, 0.009)], col('#3f8290', 0.35), x, y, 0.224)
        for t in range(2): box(x, y, 0.236 + 0.02 * t, 0.085, 0.08, 0.02, col('#c98a43', 0.9), 0.008, (0, 0, 40 * i + 14 * t))
        box(x, y, 0.276, 0.03, 0.028, 0.012, YELLOW(), 0.004, (0, 0, 20 * i))
        b = a + 1.05
        mug(0.2 * math.cos(b), 0.2 * math.sin(b), 0.225, WHITE(), 0.03)
    cyl(0, 0, 0.225, 0.035, 0.06, RED())


@prop(0.22, 0.22, 0.18, sym=4)
def stool():
    cyl(0, 0, 0, 0.08, 0.02, TRIM())
    cyl(0, 0, 0.015, 0.025, 0.1, STEEL())
    soft(0, 0, 0.11, 0.21, 0.21, 0.065, col('#d98b34', 0.8), 2.4)


@prop(1.2, 1.2, 0.02, shadow=True, flat=True)
def carpet():
    box(0, 0, 0, 1.2, 1.2, 0.014, tex('rug', fit=True, rough=0.95), 0)


@prop(0.9, 0.42, 0.02, sym=2, flat=True)
def runner():
    box(0, 0, 0, 0.9, 0.42, 0.012, stripes('#a63b32', '#d9b071', 6), 0)
    box(0, 0, 0.003, 0.9, 0.3, 0.012, col('#a63b32', 0.95), 0)


@prop(0.7, 0.5, 0.02, sym=2, flat=True)
def mat_blue():
    soft(0, 0, 0, 0.7, 0.5, 0.02, stripes('#37608c', '#e9dfca', 6), 8)


@prop(1.5, 1.5, 0.02, sym=4, flat=True)
def starmap():
    cyl(0, 0, 0, 0.75, 0.012, col('#23355f', 0.9), n=80, bevel=0.004)
    for r in (0.72, 0.5, 0.3): ring(0, 0, 0.012, r, 0.008, BRASS(), n=90)
    rnd = random.Random(4)
    for i in range(46):
        a, r = rnd.uniform(0, 6.3), 0.7 * math.sqrt(rnd.random())
        cyl(r * math.cos(a), r * math.sin(a), 0.012, rnd.choice((0.008, 0.012, 0.02)), 0.004, glow('#ffedc2', 1.1), bevel=0, n=10)


@prop(0.46, 0.46, 0.34, sym=4)
def teatable():
    cyl(0, 0, 0, 0.12, 0.03, TRIM())
    cyl(0, 0, 0.02, 0.035, 0.17, WALNUT())
    cyl(0, 0, 0.18, 0.21, 0.03, WALNUT())
    lathe([(0, 0.004), (0.2, 0.004), (0.225, -0.03)], LINEN(), z=0.21, wave=0.05, waves=14, n=112)
    lathe([(0.035, 0), (0.065, 0.03), (0.06, 0.07), (0.025, 0.09), (0.012, 0.105), (0, 0.11)], col('#e8b7bb', 0.3), z=0.215)
    pipe([(0.05, 0, 0.24), (0.09, 0, 0.27), (0.1, 0, 0.3)], 0.012, col('#e8b7bb', 0.3))
    ring(-0.07, 0, 0.26, 0.03, 0.008, col('#e8b7bb', 0.3), (90, 0, 0), n=16)
    for a in (1.2, 3.6, 5.2): mug(0.14 * math.cos(a), 0.14 * math.sin(a), 0.215, col('#f4e9e2', 0.3), 0.026)


@prop(0.26, 0.2, 0.56)
def clock():
    box(0, 0, 0, 0.24, 0.18, 0.07, WALNUT(), 0.012)
    box(0, 0, 0.06, 0.18, 0.14, 0.34, WALNUT(), 0.012)
    box(0, 0, 0.38, 0.23, 0.18, 0.16, WALNUT(), 0.02)
    cyl(0, -0.085, 0.46, 0.065, 0.015, BRASS(), rot=(90, 0, 0))
    cyl(0, -0.1, 0.46, 0.053, 0.004, col('#fbf4e0', 0.5), rot=(90, 0, 0), bevel=0)
    box(0, -0.106, 0.455, 0.008, 0.004, 0.045, DARK(), 0)
    box(0.014, -0.106, 0.455, 0.032, 0.004, 0.008, DARK(), 0)
    box(0, -0.07, 0.1, 0.1, 0.012, 0.24, DARK(), 0.004)
    cyl(0.01, -0.08, 0.17, 0.032, 0.008, BRASS(), rot=(90, 0, 0))


@prop(0.72, 0.72, 0.56)
def telescope():
    cyl(0, 0, 0, 0.2, 0.05, TRIM())
    ring(0, 0, 0.05, 0.19, 0.018, BRASS())
    for a in (90, 210, 330): pipe([(0.17 * math.cos(math.radians(a)), 0.17 * math.sin(math.radians(a)), 0.04), (0, 0, 0.3)], 0.016, IRON(), smooth=False)
    ball(0, 0, 0.3, 0.055, IRON())
    r = (-58, 0, 35)
    M = Matrix.Rotation(math.radians(r[2]), 3, 'Z') @ Matrix.Rotation(math.radians(r[0]), 3, 'X')
    def on(t): return Vector((0, 0, 0.33)) + M @ Vector((0, 0, t))
    for t, rad, l, m in ((-0.34, 0.045, 0.16, BRASS()), (-0.2, 0.065, 0.3, NAVY()), (0.08, 0.085, 0.3, SHELL()), (0.05, 0.095, 0.05, BRASS()), (0.34, 0.1, 0.06, BRASS())):
        p = on(t)
        cyl(*p, rad, l, m, rot=r)
    cyl(*on(0.401), 0.08, 0.004, col('#6fb7d8', 0.1, coat=1), rot=r, bevel=0)


@prop(0.86, 0.38, 0.32)
def sofa():
    c, c2 = col('#40618f', 0.9), col('#5277a8', 0.9)
    box(0, 0, 0, 0.74, 0.28, 0.05, TRIM(), 0.01)
    soft(0, 0, 0.03, 0.86, 0.37, 0.13, c, 7)
    soft(0, 0.14, 0.05, 0.84, 0.12, 0.28, c, 6)
    for s in (-1, 1):
        soft(s * 0.19, -0.03, 0.12, 0.36, 0.28, 0.09, c2, 5)
        soft(s * 0.385, -0.01, 0.05, 0.09, 0.34, 0.2, c, 5)
    soft(-0.24, 0.05, 0.2, 0.17, 0.08, 0.15, YELLOW(), 3, (-25, 0, 12))


def _hammock(a, b):
    for s in (-1, 1):
        cyl(s * 0.43, 0, 0, 0.06, 0.025, TRIM())
        cyl(s * 0.43, 0, 0, 0.02, 0.3, STEEL())
        ball(s * 0.43, 0, 0.3, 0.028, ORANGE())
        for k in (-1, 0, 1): pipe([(s * 0.43, 0, 0.27), (s * 0.31, 0.1 * k, 0.2)], 0.006, LINEN(), smooth=False)
    sheet(lambda u, v: ((u - 0.5) * 0.64, (v - 0.5) * (0.23 + 0.13 * math.sin(math.pi * u)), 0.2 - 0.12 * math.sin(math.pi * u) * math.sin(math.pi * (0.15 + 0.7 * v)) + 0.02 * abs(v - 0.5)), stripes(a, b, 8), thick=0.012)
    soft(-0.17, 0, 0.12, 0.13, 0.2, 0.06, LINEN(), 3)


@prop(0.94, 0.38, 0.32, sym=1)
def hammock(): _hammock('#c8452f', '#f1e5cd')


@prop(0.94, 0.38, 0.32, sym=1)
def hammock_green(): _hammock('#3f8a72', '#f1e5cd')


SOCKS = ['#c8452f', '#e6b04a', '#39728c', '#eee3cb', '#6f9a58', '#d77f9b', '#2c4370']


def sock(x, y, z, c, s=1.0, rot=(0, 0, 0)):
    pipe([(0, 0, 0.13 * s), (0, 0, 0.05 * s), (0.015 * s, -0.01, 0.015 * s), (0.06 * s, -0.01, 0.01 * s)], 0.022 * s, col(c, 0.95), (x, y, z), rot)
    ring(x, y, z + 0.125 * s, 0.019 * s, 0.008 * s, LINEN(), rot, n=14)


@prop(0.9, 0.22, 0.42)
def sockline():
    for s in (-1, 1):
        cyl(s * 0.42, 0, 0, 0.06, 0.025, TRIM())
        cyl(s * 0.42, 0, 0, 0.018, 0.4, STEEL())
    for y, z in ((0.05, 0.38), (-0.05, 0.24)):
        pipe([(-0.42, y, z), (0, y, z - 0.015), (0.42, y, z)], 0.007, LINEN())
        for i in range(7): sock(-0.34 + i * 0.105, y - 0.01, z - 0.15, SOCKS[(i * 3 + (y > 0)) % 7], 1.05)


@prop(0.36, 0.32, 0.26)
def sockbasket():
    box(0, 0, 0, 0.34, 0.28, 0.17, SHELL(), 0.03, taper=1.05)
    box(0, 0, 0.16, 0.29, 0.23, 0.02, TRIM(), 0.02)
    rnd = random.Random(1)
    for i in range(16):
        ball(rnd.uniform(-0.12, 0.12), rnd.uniform(-0.09, 0.09), 0.18 + 0.03 * rnd.random(), 0.042, col(SOCKS[i % 7], 0.95), (1.4, 0.8, 0.8), (0, 0, rnd.uniform(0, 180)), 0.25, seed=i, detail=3)


@prop(0.44, 0.5, 0.46)
def barberchair():
    cyl(0, 0, 0, 0.17, 0.03, STEEL())
    cyl(0, 0, 0.02, 0.05, 0.12, STEEL())
    red = col('#b8322b', 0.35, coat=0.5)
    soft(0, -0.01, 0.13, 0.34, 0.32, 0.1, red, 5)
    soft(0, 0.15, 0.18, 0.33, 0.1, 0.25, red, 5, (-14, 0, 0))
    soft(0, 0.2, 0.39, 0.2, 0.08, 0.09, red, 4)
    for s in (-1, 1):
        box(s * 0.185, 0, 0.24, 0.05, 0.26, 0.035, STEEL(), 0.015)
        cyl(s * 0.185, 0.02, 0.15, 0.015, 0.1, STEEL())
    box(0, -0.21, 0.05, 0.24, 0.07, 0.02, STEEL(), 0.008, (20, 0, 0))
    pipe([(0, -0.12, 0.1), (0, -0.2, 0.06)], 0.014, STEEL(), smooth=False)


@prop(0.9, 0.26, 0.5)
def mirrors():
    plinth(0.9, 0.24, 0.2, stripe=CYAN())
    box(0, 0, 0.19, 0.92, 0.26, 0.025, col('#3f4a57', 0.3, coat=0.6), 0.01)
    for s in (-1, 1):
        cyl(s * 0.22, 0.11, 0.36, 0.13, 0.025, BRASS(), rot=(90, 0, 0), sy=1)
        cyl(s * 0.22, 0.083, 0.36, 0.115, 0.004, col('#bfe0ec', 0.08, 0.3, 0.02, 1), rot=(90, 0, 0), bevel=0)
    for i, (x, c) in enumerate(((-0.36, '#4aa3b8'), (-0.05, '#d9a441'), (0.02, '#b93a2e'), (0.37, '#79a35a'))): cyl(x, -0.03, 0.215, 0.025, 0.08 + 0.02 * (i % 2), col(c, 0.2, coat=1))


@prop(0.16, 0.16, 0.56, sym=4)
def pole():
    cyl(0, 0, 0, 0.07, 0.05, STEEL())
    cyl(0, 0, 0.05, 0.045, 0.4, WHITE())
    for k in range(2):
        for c, o in (('#c23127', 0), ('#2c5a9e', math.pi / 2)):
            pipe([(0.044 * math.cos(o + k * math.pi + t * 9), 0.044 * math.sin(o + k * math.pi + t * 9), 0.06 + 0.38 * t) for t in np.linspace(0, 1, 24)], 0.01, col(c, 0.4), smooth=False)
    cyl(0, 0, 0.45, 0.06, 0.03, STEEL())
    ball(0, 0, 0.5, 0.05, glow('#fff0cf', 2))


def _picture(paint):
    turned = bpy.data.objects.new('lean', None)
    scene.collection.objects.link(turned)
    turned.parent, turned.location, turned.rotation_euler = studio.root, (0, -0.14, 0.02), (math.radians(-48), 0, 0)
    for s in (-1, 1): pipe([(s * 0.12, -0.1, 0), (s * 0.12, 0.16, 0.3), (s * 0.12, 0.17, 0)], 0.014, IRON(), smooth=False)
    root, studio.root = studio.root, turned
    box(0, 0.02, 0, 0.36, 0.05, 0.03, TRIM(), 0.008)
    box(0, 0, 0.02, 0.38, 0.035, 0.46, BRASS(), 0.014)
    box(0, -0.02, 0.055, 0.3, 0.012, 0.39, col('#e9dfc6', 0.8), 0.003)
    paint(-0.03)
    studio.root = root


@prop(0.42, 0.42, 0.36)
def portrait():
    def face(y):
        box(0, y + 0.002, 0.065, 0.28, 0.006, 0.37, col('#4f6b5c', 0.8), 0)
        cyl(0, y, 0.12, 0.1, 0.012, col('#2b2f3f', 0.8), rot=(90, 0, 0), sy=0.9)
        cyl(0, y - 0.006, 0.255, 0.068, 0.012, col('#e6b48e', 0.7), rot=(90, 0, 0), sy=1.2)
        pipe([(-0.05, y - 0.02, 0.235), (0, y - 0.022, 0.25), (0.05, y - 0.02, 0.235)], 0.012, col('#59341f', 0.9))
        box(0, y - 0.012, 0.325, 0.13, 0.012, 0.045, col('#1d1f27', 0.6), 0.004)
        for s in (-1, 1): ball(s * 0.022, y - 0.02, 0.275, 0.008, DARK(), detail=2)
    _picture(face)


@prop(0.42, 0.42, 0.36)
def portrait_pink():
    def face(y):
        box(0, y + 0.002, 0.065, 0.28, 0.006, 0.37, col('#a65447', 0.8), 0)
        cyl(0, y, 0.12, 0.1, 0.012, col('#e0c069', 0.8), rot=(90, 0, 0), sy=0.9)
        ball(0, y + 0.01, 0.285, 0.09, col('#d9d4cc', 0.9), (1, 0.18, 0.95), lump=0.2)
        cyl(0, y - 0.012, 0.25, 0.06, 0.012, col('#c98d63', 0.7), rot=(90, 0, 0), sy=1.2)
        for s in (-1, 1): ring(s * 0.024, y - 0.028, 0.265, 0.017, 0.004, BRASS(), (90, 0, 0), n=14)
        pipe([(-0.02, y - 0.028, 0.218), (0, y - 0.028, 0.212), (0.02, y - 0.028, 0.218)], 0.005, RED())
    _picture(face)


@prop(0.6, 0.22, 0.14, sym=2)
def bench():
    for s in (-1, 1): box(s * 0.22, 0, 0, 0.05, 0.16, 0.08, TRIM(), 0.01)
    soft(0, 0, 0.07, 0.6, 0.21, 0.08, col('#7d3a32', 0.6), 8)


@prop(0.95, 0.92, 0.42)
def bigbed():
    plinth(0.95, 0.9, 0.17, stripe=AMBER())
    box(0, 0.42, 0.05, 0.95, 0.07, 0.36, WALNUT(), 0.03)
    soft(0, -0.01, 0.14, 0.88, 0.84, 0.1, LINEN(), 10)
    soft(0, -0.12, 0.155, 0.92, 0.66, 0.11, NAVY(), 9)
    box(0, 0.16, 0.255, 0.9, 0.12, 0.022, LINEN(), 0.01)
    for s in (-1, 1): soft(s * 0.21, 0.3, 0.2, 0.33, 0.19, 0.1, WHITE(), 3.4)
    for y in (-0.03, -0.32): box(0, y, 0.255, 0.93, 0.03, 0.018, BRASS(), 0.005)
    gear(0, -0.18, 0.258, 0.09, 0.012, BRASS(), 8, 0)


@prop(0.74, 0.42, 0.36)
def mapdesk():
    plinth(0.62, 0.32, 0.2)
    box(0, 0, 0.19, 0.74, 0.42, 0.035, WALNUT(), 0.015)
    box(-0.06, -0.01, 0.226, 0.44, 0.3, 0.006, col('#e9d5a3', 0.8), 0.002, (0, 0, -6))
    ring(-0.12, 0, 0.234, 0.08, 0.004, NAVY(), n=30)
    pipe([(-0.22, -0.08, 0.235), (-0.05, 0.04, 0.235), (0.1, -0.02, 0.235)], 0.005, RED())
    cyl(0.27, 0.06, 0.225, 0.06, 0.02, BRASS())
    ball(0.27, 0.06, 0.32, 0.075, col('#c9764a', 0.5, vary=0.35))
    ring(0.27, 0.06, 0.32, 0.105, 0.008, BRASS(), (25, 10, 0))


@prop(0.56, 0.26, 0.54)
def wardrobe():
    box(0, 0, 0, 0.52, 0.22, 0.03, TRIM(), 0.004)
    box(0, 0, 0.025, 0.56, 0.26, 0.5, SHELL(), 0.03)
    for s in (-1, 1):
        box(s * 0.135, -0.125, 0.06, 0.24, 0.02, 0.42, SHELL2(), 0.012)
        box(s * 0.03, -0.142, 0.24, 0.016, 0.018, 0.09, BRASS(), 0.005)
        for z in (0.38, 0.4, 0.42): box(s * 0.15, -0.137, z, 0.12, 0.006, 0.008, TRIM(), 0)


@prop(0.36, 0.76, 0.3)
def deckchair():
    for s in (-1, 1):
        pipe([(s * 0.16, -0.36, 0.02), (s * 0.16, -0.3, 0.12), (s * 0.16, 0.08, 0.12), (s * 0.16, 0.34, 0.28)], 0.014, STEEL(), smooth=False)
        cyl(s * 0.16, 0.22, 0, 0.012, 0.2, STEEL())
    c = stripes('#e0872e', '#f5ead3', 5)
    sheet(lambda u, v: ((u - 0.5) * 0.3, -0.32 + 0.4 * v, 0.125 - 0.02 * math.sin(math.pi * v)), c, thick=0.012)
    sheet(lambda u, v: ((u - 0.5) * 0.3, 0.08 + 0.26 * v, 0.125 + 0.16 * v - 0.015 * math.sin(math.pi * v)), c, thick=0.012)
    soft(0, 0.28, 0.26, 0.2, 0.09, 0.06, TEAL(), 3, (30, 0, 0))


@prop(0.46, 0.4, 0.58, light='warm')
def sunlamp():
    cyl(0, 0, 0, 0.13, 0.03, TRIM())
    cyl(0, 0, 0.02, 0.022, 0.3, STEEL())
    cyl(0, 0.03, 0.4, 0.2, 0.05, BRASS(), rot=(62, 0, 0))
    o = cyl(0, -0.02, 0.427, 0.17, 0.012, glow('#ffd35a', 5), rot=(62, 0, 0))
    for i in range(12):
        a = i * math.pi / 6
        v = Matrix.Rotation(math.radians(62), 3, 'X') @ Vector((0.215 * math.cos(a), 0.215 * math.sin(a), 0.03))
        ball(v.x, v.y + 0.02, v.z + 0.41, 0.018, AMBER(), detail=2)


@prop(0.44, 0.44, 0.52, sym=4)
def palm():
    lathe([(0.09, 0), (0.12, 0.02), (0.14, 0.14), (0.12, 0.14), (0, 0.13)], SHELL())
    cyl(0, 0, 0.13, 0.115, 0.01, SOIL(), bevel=0)
    pipe([(0, 0, 0.13), (0.01, 0, 0.36)], 0.022, OAK())
    g = col('#4f8a3c', 0.5, vary=0.3)
    for i in range(9):
        a = i * 40 + (i % 2) * 12
        sheet(lambda u, v: (0.27 * v, (u - 0.5) * 0.11 * math.sin(math.pi * min(1, 0.1 + 0.9 * v)), 0.17 * math.sin(math.pi * 0.72 * v) - 0.04 * abs(u - 0.5)), g, 4, 8, (0, 0, 0.35), (0, 0, a))


# ---------- gardens: trays, pods and grow lights ----------

@prop(0.86, 0.86, 0.8, sym=4, light='grow')
def treepod():
    cyl(0, 0, 0, 0.36, 0.04, TRIM(), n=56)
    cyl(0, 0, 0.03, 0.4, 0.1, SHELL(), n=56, bevel=0.03)
    ring(0, 0, 0.08, 0.402, 0.008, PINK(), n=70)
    cyl(0, 0, 0.12, 0.35, 0.014, tex('moss', 0.6, bump=0.5), bevel=0)
    pipe([(0, 0, 0.1), (0.015, 0.01, 0.25), (0, 0, 0.36)], 0.035, OAK())
    for i in range(8):
        a = i * 2 * math.pi / 7
        r = 0.17 if i else 0
        leafy(r * math.cos(a), r * math.sin(a), 0.4 + (0 if i else 0.12), 0.145, i)
    for i in range(13):
        a = i * 2.4
        r = 0.1 + 0.18 * (i % 3) / 2
        ball(r * math.cos(a), r * math.sin(a), 0.63 - r * 0.75, 0.042, col('#d02c1e', 0.25, coat=0.6), detail=3)
    dome(0.375, 0.13, 0.62, alpha=0.1)


@prop(0.34, 0.3, 0.24)
def applecrate():
    box(0, 0, 0, 0.32, 0.27, 0.14, SHELL2(), 0.02)
    box(0, 0, 0.13, 0.28, 0.23, 0.02, TRIM(), 0.01)
    rnd = random.Random(2)
    for i in range(14): ball(-0.105 + 0.07 * (i % 4), -0.075 + 0.07 * (i // 4), 0.155 + 0.01 * rnd.random(), 0.038, col(rnd.choice(['#d02c1e', '#c8451f', '#b9b23a']), 0.25, coat=0.6), detail=3)
    box(0, -0.137, 0.04, 0.12, 0.008, 0.06, ORANGE(), 0.002)


def fern_plant(x, y, z, r, n=9, seed=0):
    m = col('#5d9a3c', 0.55, vary=0.35)
    for i in range(n):
        a = 360 / n * i + 25 * math.sin(i * 3 + seed)
        l = r * (0.85 + 0.15 * math.sin(i * 5 + seed))
        for s in (-1, 1):
            sheet(lambda u, v, l=l, s=s: (l * v + 0.05 * l * math.sin(v * 40), s * u * 0.24 * l * math.sin(math.pi * min(1, 0.12 + 0.88 * v)) * (0.72 + 0.28 * math.sin(v * 40)), l * (0.75 * math.sin(math.pi * 0.7 * v)) - 0.08 * l * u), m, 2, 24, (x, y, z), (0, 0, a))


@prop(0.6, 0.6, 0.36, sym=4)
def fernpot():
    cyl(0, 0, 0, 0.14, 0.03, TRIM())
    lathe([(0.12, 0.02), (0.18, 0.04), (0.18, 0.12), (0.15, 0.12), (0, 0.11)], SHELL())
    fern_plant(0, 0, 0.11, 0.31, 11)


@prop(0.92, 0.42, 0.4, light='grow')
def ferntray():
    z = tray(0.9, 0.34, 0.13, tex('moss', 0.6, bump=0.4), stripe=PINK())
    growlight(0.9, 0.16, 0.1, 0.38)
    for i, x in enumerate((-0.28, 0, 0.28)): fern_plant(x, -0.02, z, 0.2, 9, i)


@prop(0.86, 0.42, 0.34)
def mosssofa():
    m = tex('moss', 0.55, light=1.15, bump=0.7)
    box(0, 0, 0, 0.8, 0.32, 0.06, SHELL(), 0.02)
    soft(0, 0, 0.04, 0.84, 0.38, 0.14, m, 6)
    soft(0, 0.15, 0.06, 0.84, 0.13, 0.28, m, 5)
    for s in (-1, 1): soft(s * 0.38, 0, 0.06, 0.11, 0.36, 0.2, m, 5)
    soft(-0.19, 0.02, 0.17, 0.19, 0.12, 0.15, ORANGE(), 3, (-25, 0, 16))
    for i, (x, y, z) in enumerate(((0.12, 0.13, 0.35), (0.22, -0.08, 0.18), (0.37, -0.08, 0.27), (-0.38, 0.03, 0.27), (0.02, -0.1, 0.18))): ball(x, y, z, 0.02, col('#f3e9f0', 0.6), detail=2)


@prop(0.5, 0.42, 0.18, sym=2)
def mossmound():
    m = tex('moss', 0.5, light=1.1, bump=0.8)
    ball(-0.04, 0.02, 0.03, 0.19, m, (1.05, 0.9, 0.65), lump=0.15)
    ball(0.13, -0.06, 0.02, 0.12, m, (1, 0.9, 0.6), lump=0.15, seed=2)
    for i in range(6): ball(-0.15 + 0.07 * i, 0.07 * math.sin(i * 2.5) - 0.02, 0.135 - 0.02 * abs(i - 2), 0.016, YELLOW(), detail=2)


@prop(0.42, 0.42, 0.62, sym=2)
def cactuspod():
    cyl(0, 0, 0, 0.16, 0.03, TRIM())
    cyl(0, 0, 0.02, 0.19, 0.1, SHELL(), bevel=0.02)
    cyl(0, 0, 0.115, 0.165, 0.01, col('#d8b67c', 0.95), bevel=0)
    g = col('#4c8a55', 0.6, vary=0.2)
    def arm(p, r): pipe(p, r, g, smooth=True)
    lathe([(0.065, 0), (0.075, 0.1), (0.075, 0.28), (0.055, 0.35), (0, 0.375)], g, z=0.12, wave=0.09, waves=9, n=90)
    arm([(0.05, 0, 0.27), (0.13, 0, 0.29), (0.14, 0, 0.38)], 0.034)
    ball(0.14, 0, 0.385, 0.036, g, detail=3)
    arm([(-0.05, 0, 0.22), (-0.13, 0, 0.24), (-0.135, 0, 0.31)], 0.03)
    ball(-0.135, 0, 0.315, 0.032, g, detail=3)
    rosette(0, 0, 0.49, 0.06, col('#e8478a', 0.5), 7, 0.5)


@prop(0.42, 0.42, 0.4, sym=4)
def cactusball():
    cyl(0, 0, 0, 0.16, 0.03, TRIM())
    cyl(0, 0, 0.02, 0.19, 0.1, ORANGE(), bevel=0.02)
    cyl(0, 0, 0.115, 0.165, 0.01, col('#d8b67c', 0.95), bevel=0)
    lathe([(0.08, 0), (0.15, 0.06), (0.16, 0.13), (0.12, 0.21), (0.05, 0.24), (0, 0.235)], col('#5f9a4e', 0.6, vary=0.15), z=0.11, wave=0.08, waves=13, n=130)
    for i in range(13):
        a = 2 * math.pi * i / 13
        for r, z in ((0.17, 0.24), (0.135, 0.31), (0.08, 0.345)): ball(r * math.cos(a), r * math.sin(a), z, 0.0085, col('#f7efd2', 0.6), detail=1)
    for i in range(5):
        a = i * 1.257
        rosette(0.045 * math.cos(a), 0.045 * math.sin(a), 0.34, 0.045, col('#f08a2c', 0.5), 6, 0.8)


@prop(0.9, 0.36, 0.4, light='grow')
def cactustray():
    tray(0.9, 0.32, 0.13, col('#d8b67c', 0.95), stripe=PINK())
    growlight(0.9, 0.15, 0.1, 0.38)
    g = [col('#5f9a4e', 0.6), col('#3f7d5a', 0.6), col('#86a94e', 0.6)]
    for i, x in enumerate((-0.33, -0.17, 0, 0.17, 0.33)):
        if i % 2: lathe([(0.05, 0), (0.055, 0.12), (0.04, 0.18), (0, 0.195)], g[1], x, -0.02, 0.13, wave=0.1, waves=8, n=64)
        else: ball(x, -0.03, 0.17, 0.075, g[(i // 2) * 2 % 3], (1, 1, 0.9))
        rosette(x, -0.03, (0.32 if i % 2 else 0.235), 0.035, col(('#e8478a', '#f0b52c')[i % 2], 0.5), 6, 0.6)


def bee(x, y, z, a, s=1.0):
    ball(x, y, z, 0.026 * s, YELLOW(), (1.4, 1, 1), (0, 0, a), detail=3)
    ball(x, y, z, 0.0268 * s, DARK(), (0.35, 1, 1), (0, 0, a), detail=3)
    for t in (-1, 1): ball(x + 0.02 * s * math.sin(math.radians(a)) * t, y - 0.02 * s * math.cos(math.radians(a)) * t, z + 0.02 * s, 0.02 * s, glass('#ffffff', 0.6), (0.7, 1.1, 0.25), (0, 0, a), detail=2)


@prop(0.9, 0.9, 0.62)
def hive():
    cyl(0, 0, 0, 0.4, 0.04, TRIM(), n=6, bevel=0.01)
    cyl(0, 0, 0.03, 0.44, 0.08, SHELL(), n=6, bevel=0.02)
    c, c2 = col('#e2a53a', 0.75), col('#c98a26', 0.75)
    for i in range(6):
        t = i / 5
        r = 0.33 * math.sqrt(max(0.05, 1 - (t * 0.93) ** 2.2))
        ring(0, 0, 0.14 + i * 0.075, r, 0.047, c if i % 2 else c2, n=40)
    ball(0, 0, 0.3, 0.3, c2, (1, 1, 0.95))
    cyl(0, -0.335, 0.13, 0.07, 0.03, DARK(), rot=(80, 0, 0))
    box(0, -0.38, 0.1, 0.2, 0.09, 0.016, WALNUT(), 0.004)
    for i, (x, y, z) in enumerate(((0.12, -0.38, 0.2), (-0.16, -0.28, 0.42), (0.25, -0.1, 0.5), (-0.3, 0.12, 0.4), (0.03, 0.05, 0.62), (-0.03, -0.39, 0.13))): bee(x, y, z, i * 57)


@prop(0.42, 0.34, 0.42)
def hivebox():
    for i, c in enumerate(('#e7b23f', '#f0e6cd', '#e7b23f')): box(0, 0, 0.03 + i * 0.11, 0.38, 0.3, 0.105, col(c, 0.6), 0.012)
    box(0, 0, 0, 0.34, 0.26, 0.04, TRIM(), 0.004)
    box(0, 0, 0.36, 0.42, 0.34, 0.03, STEEL(), 0.01)
    box(0, -0.152, 0.05, 0.18, 0.012, 0.03, DARK(), 0)
    bee(0.1, -0.16, 0.12, 20)
    bee(-0.08, -0.16, 0.24, 70)
    bee(0.05, -0.02, 0.41, 140)


FLOWERS = ['#f0b52c', '#e8547e', '#f4efe2', '#e0662b']


@prop(0.46, 0.4, 0.26, sym=2, light='grow')
def flowers():
    tray(0.44, 0.36, 0.11, tex('moss', 0.5, bump=0.4), stripe=PINK())
    rnd = random.Random(6)
    for i in range(13):
        x, y = -0.15 + 0.1 * (i % 4) + 0.03 * rnd.random(), -0.11 + 0.075 * (i // 4) + 0.03 * rnd.random()
        z = 0.17 + 0.05 * rnd.random()
        pipe([(x, y, 0.1), (x, y, z)], 0.006, col('#4f8a3c', 0.6), smooth=False)
        rosette(x, y, z, 0.05, col(FLOWERS[i % 4], 0.5), 7, 0.25, 0.5, i)
        ball(x, y, z + 0.018, 0.014, col('#7a4a1a', 0.8), detail=2)


@prop(1.3, 1.3, 0.3, sym=2)
def maze():
    m = LEAF()
    box(0, 0, 0, 1.3, 1.3, 0.05, SHELL(), 0.02)
    box(0, 0, 0.045, 1.2, 1.2, 0.012, col('#d9cfb8', 0.9), 0)
    def h(x0, y0, x1, y1): box((x0 + x1) / 2, (y0 + y1) / 2, 0.05, abs(x1 - x0) + 0.1 + random.uniform(0, 0.012), abs(y1 - y0) + 0.1 + random.uniform(0, 0.012), 0.17 + random.uniform(0, 0.012), m, 0.025 + random.uniform(0, 0.004))
    e = 0.56
    for s in (-1, 1):
        h(-e * s, -e * s, 0.36 * s, -e * s); h(-e * s, -e * s, -e * s, 0.36 * s)
        h(e * s, -e * s, e * s, -0.1 * s); h(e * s, 0.12 * s, e * s, 0.3 * s)
        h(-0.34 * s, -0.33 * s, -0.34 * s, 0.1 * s); h(-0.34 * s, -0.33 * s, -0.05 * s, -0.33 * s)
        h(0.14 * s, -0.33 * s, 0.34 * s, -0.33 * s); h(-0.12 * s, -0.12 * s, -0.12 * s, 0.1 * s)
    cyl(0, 0, 0.05, 0.05, 0.14, SHELL())
    ball(0, 0, 0.22, 0.05, AMBER())


@prop(0.9, 0.26, 0.3, sym=2)
def hedge():
    tray(0.88, 0.24, 0.1, stripe=None)
    box(0, 0, 0.09, 0.82, 0.18, 0.2, LEAF(), 0.04)


@prop(0.3, 0.3, 0.34, sym=4)
def hedgecube():
    plinth(0.26, 0.26, 0.1)
    box(0, 0, 0.09, 0.24, 0.24, 0.24, LEAF(), 0.04)


GREENS = lambda: col('#8fc04a', 0.5, vary=0.25)
REDS = lambda: col('#8e3b4a', 0.5, vary=0.3)


@prop(0.92, 0.92, 0.26, light='grow')
def saladbed():
    """A quarter of a ring, with its middle at the front left corner of the footprint."""
    o = -0.46
    outer = circle(0.92, 24, 6, 84.01, o, o)
    inner = circle(0.3, 10, 14, 76.01, o, o)[::-1]
    plate(outer + inner, 0, 0.13, SHELL(), 0.012)
    k = lambda r0, r1, a0, a1: circle(r1, 24, a0, a1 + 0.01, o, o) + circle(r0, 10, a0, a1 + 0.01, o, o)[::-1]
    plate(k(0.35, 0.87, 10, 80), 0.122, 0.014, SOIL())
    for r, n, m in ((0.44, 3, REDS()), (0.6, 4, GREENS()), (0.77, 5, GREENS())):
        for i in range(n):
            a = math.radians(16 + 58 * (i + 0.5) / n - 0)
            rosette(o + r * math.cos(a), o + r * math.sin(a), 0.13, 0.095, REDS() if (r > 0.7 and i % 2) else m, 8, 0.7, 0.55, i)


@prop(0.5, 0.5, 0.6, sym=4, light='grow')
def growtower():
    cyl(0, 0, 0, 0.18, 0.04, TRIM())
    cyl(0, 0, 0.03, 0.2, 0.09, SHELL(), bevel=0.02)
    cyl(0, 0, 0.1, 0.07, 0.42, SHELL())
    for k in range(3):
        for i in range(6):
            a = math.pi / 3 * (i + 0.5 * k)
            rosette(0.1 * math.cos(a), 0.1 * math.sin(a), 0.2 + 0.12 * k, 0.085, GREENS() if (i + k) % 3 else REDS(), 6, 0.6, 0.55, i, 1)
    cyl(0, 0, 0.52, 0.1, 0.03, SHELL())
    ring(0, 0, 0.55, 0.085, 0.012, PINK(), n=30)


@prop(0.9, 0.3, 0.44, light='grow')
def herbs():
    box(0, 0.1, 0, 0.9, 0.05, 0.36, SHELL2(), 0.012)
    for s in (-1, 1): box(s * 0.43, 0, 0, 0.035, 0.28, 0.3, SHELL(), 0.012)
    for z, y in ((0.02, -0.02), (0.2, 0.03)):
        box(0, y, z, 0.88, 0.2, 0.03, SHELL(), 0.01)
        for i in range(6):
            x = -0.35 + i * 0.14
            cyl(x, y - 0.03, z + 0.03, 0.045, 0.065, col(('#d07a45', '#e9e2d2', '#4c8b93')[i % 3], 0.6), 0.055)
            m = [GREENS(), col('#4f8a3c', 0.6, vary=0.3), col('#9cb45e', 0.6, vary=0.3), REDS()][(i + (z > 0.1)) % 4]
            ball(x, y - 0.03, z + 0.13, 0.062, m, lump=0.45, freq=4, seed=i, detail=3)
    growlight(0.86, 0.08, 0.3, 0.4)


@prop(0.24, 0.24, 0.26, sym=4)
def herbpot():
    cyl(0, 0, 0, 0.075, 0.1, col('#d07a45', 0.7), 0.1)
    cyl(0, 0, 0.09, 0.085, 0.008, SOIL(), bevel=0)
    rosette(0, 0, 0.09, 0.13, GREENS(), 9, 0.8, 0.4)


def shroom(x, y, z, r, h, cap, dots=True, seed=0):
    lathe([(r * 0.36, 0), (r * 0.28, h * 0.5), (r * 0.3, h)], col('#f2e7d0', 0.8), x, y, z)
    lathe([(r * 0.3, -0.02 * r), (r * 0.95, -0.1 * r), (r, 0.05 * r), (r * 0.85, 0.38 * r), (r * 0.5, 0.62 * r), (0, 0.72 * r)], cap, x, y, z + h)
    if dots:
        for i in range(9):
            a, q = i * 2.4 + seed, 0.2 + 0.62 * ((i * 0.37) % 1)
            ball(x + r * q * math.cos(a), y + r * q * math.sin(a), z + h + r * (0.7 - 0.52 * q ** 2.2), r * 0.1, WHITE(), (1, 1, 0.5), detail=2)


@prop(0.6, 0.56, 0.42, sym=1)
def mushrooms():
    ball(0, 0, 0.02, 0.27, SOIL(), (1, 0.95, 0.3), lump=0.1)
    red = col('#c8321f', 0.35, coat=0.4)
    shroom(-0.07, 0.06, 0.06, 0.17, 0.17, red)
    shroom(0.15, -0.03, 0.05, 0.12, 0.11, red, seed=2)
    shroom(-0.1, -0.16, 0.04, 0.09, 0.07, red, seed=4)
    shroom(0.07, -0.19, 0.04, 0.055, 0.05, red, seed=1)


@prop(0.9, 0.34, 0.34, light='grow')
def shroomlog():
    plinth(0.88, 0.28, 0.08, stripe=PINK())
    cyl(-0.4, 0.02, 0.17, 0.095, 0.8, WALNUT(), rot=(0, 90, 0))
    for s in (-1, 1): cyl(s * 0.4 - (0.004 if s < 0 else 0), 0.02, 0.17, 0.08, 0.006, OAK(), rot=(0, 90, 0), bevel=0)
    for i in range(9):
        shroom(-0.34 + i * 0.085, -0.05 + 0.05 * (i % 2) * 1.6, 0.21 + 0.02 * (i % 2), 0.055 + 0.015 * math.sin(i * 2), 0.05, col(('#d9954a', '#e9d6b0', '#b9643a')[i % 3], 0.6), False)


@prop(0.94, 0.42, 0.24, sym=1, light='grow')
def paddy():
    plinth(0.94, 0.4, 0.1, stripe=PINK())
    for k, (y, d, z) in enumerate(((0.13, 0.13, 0.15), (0, 0.13, 0.11), (-0.13, 0.13, 0.07))):
        box(0, y, 0.03, 0.92, d, z + 0.012, SHELL2(), 0.012)
        box(0, y, z + 0.034, 0.87, d - 0.035, 0.012, water('#a9d8c4'), 0)
        for i in range(11):
            x = -0.39 + i * 0.078
            for t in range(5):
                a = t * 1.26 + i
                pipe([(x, y, z + 0.04), (x + 0.018 * math.cos(a), y + 0.018 * math.sin(a), z + 0.11), (x + 0.04 * math.cos(a), y + 0.035 * math.sin(a), z + 0.13)], 0.0055, col('#8cc23f', 0.6, vary=0.2))


@prop(0.34, 0.34, 0.6, sym=4)
def topiary():
    plinth(0.24, 0.24, 0.13)
    box(0, 0, 0.125, 0.2, 0.2, 0.01, SOIL(), 0)
    cyl(0, 0, 0.13, 0.018, 0.14, OAK())
    leafy(0, 0, 0.32, 0.15, 1, lump=0.06)
    leafy(0, 0, 0.5, 0.09, 2, lump=0.06)


@prop(0.5, 0.3, 0.68)
def topgiraffe():
    plinth(0.46, 0.24, 0.12)
    box(0, 0, 0.115, 0.42, 0.2, 0.01, SOIL(), 0)
    for x in (-0.12, 0.09):
        for y in (-0.05, 0.05): pipe([(x, y, 0.12), (x, y, 0.28)], 0.024, LEAF(), smooth=False)
    ball(-0.015, 0, 0.32, 0.105, LEAF(), (1.65, 0.85, 0.8), lump=0.06)
    pipe([(0.1, 0, 0.33), (0.15, 0, 0.47), (0.17, 0, 0.6)], 0.04, LEAF())
    ball(0.2, 0, 0.62, 0.055, LEAF(), (1.6, 0.9, 0.85), lump=0.06)
    for y in (-0.02, 0.02): pipe([(0.165, y, 0.65), (0.16, y, 0.69)], 0.008, OAK(), smooth=False)


@prop(0.94, 0.38, 0.32, light='grow')
def cress():
    plinth(0.92, 0.34, 0.12, stripe=CYAN())
    box(0, 0, 0.11, 0.86, 0.28, 0.014, water('#9fd6cf'), 0)
    growlight(0.92, 0.17, 0.1, 0.32)
    rnd = random.Random(8)
    for i in range(24):
        x, y = -0.38 + 0.76 * rnd.random(), -0.1 + 0.17 * rnd.random()
        rosette(x, y, 0.12, 0.06, col(rnd.choice(['#5fa03c', '#7ab648', '#4b8d3a']), 0.5, vary=0.2), 5, 0.4, 0.6, i, 1)


@prop(0.94, 0.4, 0.32, light='grow')
def cabbages():
    z = tray(0.92, 0.36, 0.12, stripe=PINK())
    growlight(0.92, 0.18, 0.1, 0.32)
    for i in range(8):
        x, y = -0.33 + 0.22 * (i % 4), -0.09 + 0.15 * (i // 4)
        m = col(('#a9cc72', '#7fae5a')[(i + i // 4) % 2], 0.6, vary=0.15)
        rosette(x, y, z, 0.1, m, 8, 0.55, 0.6, i)
        ball(x, y, z + 0.045, 0.048, col('#c5de93', 0.6), detail=3)


@prop(0.94, 0.4, 0.32, light='grow')
def carrots():
    z = tray(0.92, 0.36, 0.12, stripe=PINK())
    growlight(0.92, 0.18, 0.1, 0.32)
    for i in range(14):
        x, y = -0.38 + 0.127 * (i % 7), -0.09 + 0.15 * (i // 7)
        cyl(x, y, z - 0.01, 0.034, 0.045, col('#ea7a23', 0.5), 0.03)
        for t in range(6):
            a = t * 1.05 + i
            pipe([(x, y, z + 0.03), (x + 0.02 * math.cos(a), y + 0.02 * math.sin(a), z + 0.1), (x + 0.055 * math.cos(a), y + 0.05 * math.sin(a), z + 0.12)], 0.007, col('#58a03d', 0.6, vary=0.25))


@prop(0.54, 0.46, 0.28)
def pumpkins():
    tray(0.52, 0.44, 0.08, tex('moss', 0.5, bump=0.4))
    for x, y, r in ((-0.09, 0.04, 0.135), (0.13, -0.08, 0.095), (0.14, 0.12, 0.07)):
        lathe([(0, 0.05), (r * 0.6, 0), (r, r * 0.45), (r * 0.95, r * 0.9), (r * 0.55, r * 1.25), (0, r * 1.15)], col('#e2761f', 0.45, vary=0.15), x, y, 0.08, wave=0.07, waves=9, n=90)
        cyl(x, y, 0.08 + r * 1.12, r * 0.13, r * 0.35, col('#5f7a35', 0.7), rot=(12, 10, 0))
    pipe([(-0.09, 0.04, 0.24), (0.02, -0.12, 0.13), (0.13, -0.08, 0.2)], 0.008, col('#5f9a3c', 0.6))


@prop(0.6, 0.34, 0.3)
def barrow():
    box(0.03, 0, 0.1, 0.36, 0.28, 0.13, ORANGE(), 0.03, taper=1.15)
    ball(0.03, 0, 0.21, 0.17, SOIL(), (1.05, 0.8, 0.45), lump=0.15)
    cyl(-0.23, 0.025, 0.07, 0.07, 0.05, RUBBER(), rot=(90, 0, 0))
    for s in (-1, 1):
        pipe([(-0.2, s * 0.06, 0.08), (0.1, s * 0.13, 0.12), (0.32, s * 0.13, 0.2)], 0.013, STEEL(), smooth=False)
        pipe([(0.14, s * 0.12, 0.13), (0.17, s * 0.12, 0)], 0.013, STEEL(), smooth=False)
        ball(0.32, s * 0.13, 0.2, 0.02, RUBBER(), (1.5, 1, 1), detail=2)


@prop(0.66, 0.66, 0.36, sym=4, light='grow')
def roses():
    cyl(0, 0, 0, 0.28, 0.04, TRIM())
    cyl(0, 0, 0.03, 0.31, 0.1, SHELL(), bevel=0.02, n=56)
    ring(0, 0, 0.08, 0.312, 0.007, PINK(), n=60)
    ball(0, 0, 0.17, 0.27, LEAF(), (1, 1, 0.55), lump=0.2)
    for i in range(12):
        q = math.sqrt((i + 0.6) / 12) * 0.24
        a = i * 2.4
        x, y, z = q * math.cos(a), q * math.sin(a), 0.32 - q * q * 1.7
        m = col(('#cf2a3f', '#e8627c', '#cf2a3f')[i % 3], 0.6)
        ball(x, y, z, 0.034, m, detail=2)
        rosette(x, y, z - 0.012, 0.058, m, 6, 0.6, 0.6, i, 1)


@prop(0.76, 0.76, 0.3, sym=4, light='cool')
def fountain():
    cyl(0, 0, 0, 0.34, 0.03, TRIM(), n=56)
    lathe([(0.35, 0.02), (0.38, 0.04), (0.38, 0.13), (0.335, 0.13), (0.32, 0.08), (0, 0.08)], SHELL(), n=64)
    cyl(0, 0, 0.09, 0.33, 0.012, water(size=1.1), n=56, bevel=0)
    ring(0, 0, 0.135, 0.357, 0.008, CYAN(), n=64)
    lathe([(0.05, 0.1), (0.035, 0.17), (0.14, 0.2), (0.15, 0.23), (0.12, 0.225), (0, 0.21)], SHELL())
    cyl(0, 0, 0.215, 0.12, 0.006, water(size=0.8, light=1.2), bevel=0)
    for i in range(8):
        a = i * math.pi / 4
        pipe([(0.02 * math.cos(a), 0.02 * math.sin(a), 0.22), (0.12 * math.cos(a), 0.12 * math.sin(a), 0.29), (0.23 * math.cos(a), 0.23 * math.sin(a), 0.1)], 0.009, glass('#e9fbff', 0.75))


@prop(1.1, 0.66, 0.36)
def compost():
    plinth(1.1, 0.64, 0.1)
    for y in (-0.29, 0.29): box(0, y, 0.09, 1.08, 0.05, 0.14, SHELL(), 0.015)
    for x in (-0.52, 0.52): box(x, 0, 0.09, 0.05, 0.62, 0.14, SHELL(), 0.015)
    ball(0, 0, 0.12, 0.5, SOIL(), (0.96, 0.52, 0.42), lump=0.16)
    rnd = random.Random(3)
    for i in range(26):
        a, q = rnd.uniform(0, 6.3), math.sqrt(rnd.random())
        x, y = 0.4 * q * math.cos(a), 0.2 * q * math.sin(a)
        c = rnd.choice(['#e2882f', '#8fc04a', '#c8451f', '#efe3c4', '#e7c23f', '#6d9a3f'])
        ball(x, y, 0.32 - 0.13 * q * q, 0.038, col(c, 0.7), (1.3, 0.8, 0.55), (0, 0, rnd.uniform(0, 180)), 0.4, seed=i, detail=2)
    box(0.3, -0.322, 0.13, 0.2, 0.01, 0.06, GREENLED(), 0.002)
    for x in (-0.4, -0.28): cyl(x, -0.33, 0.15, 0.035, 0.03, TRIM(), rot=(90, 0, 0))


@prop(0.42, 0.34, 0.5)
def nutrients():
    """The tank with plant food that every hydroponic garden has."""
    plinth(0.42, 0.32, 0.07)
    for x, c in ((-0.1, '#7ed06a'), (0.1, '#58c4d8')):
        cyl(x, 0, 0.07, 0.085, 0.3, glow(c, 0.9))
        cyl(x, 0, 0.07, 0.09, 0.33, glass('#ffffff', 0.25))
        cyl(x, 0, 0.38, 0.095, 0.04, SHELL())
        for z in (0.07, 0.22): ring(x, 0, z, 0.092, 0.01, STEEL(), n=30)
    pipe([(-0.1, 0, 0.42), (-0.1, 0.0, 0.47), (0.1, 0.0, 0.47), (0.1, 0, 0.42)], 0.016, STEEL())


# ---------- tanks ----------

@prop(0.98, 0.54, 0.34, light='cool')
def bathtub():
    w = WHITE()
    soft(0, 0, 0, 0.96, 0.52, 0.26, w, 3.4)
    box(0, 0, 0.2, 0.0101, 0.0101, 0.01, w, 0)
    soft(0, 0, 0.165, 0.84, 0.41, 0.07, w, 3)
    cyl(0, 0, 0.245, 0.4, 0.013, water(size=0.9), bevel=0, sy=0.48, n=60)
    ring(0, 0, 0.253, 0.41, 0.03, w, s=0.49, n=70)
    for i, (x, y, r) in enumerate(((-0.25, 0.07, 0.06), (-0.3, -0.03, 0.05), (-0.18, -0.08, 0.045), (-0.2, 0.0, 0.055), (0.05, 0.12, 0.04))): ball(x, y, 0.262, r, col('#ffffff', 0.5), (1, 1, 0.6), lump=0.12, seed=i)
    pipe([(0.45, 0, 0.24), (0.45, 0, 0.34), (0.36, 0, 0.35), (0.34, 0, 0.31)], 0.018, BRASS())
    for s in (-1, 1): ball(0.45, s * 0.07, 0.29, 0.024, BRASS())
    ball(0.12, -0.05, 0.285, 0.05, YELLOW(), (1.2, 0.85, 0.7))
    ball(0.16, -0.055, 0.33, 0.032, YELLOW())
    ball(0.195, -0.057, 0.325, 0.014, ORANGE(), (1.4, 1, 0.6), detail=2)


@prop(0.5, 0.34, 0.02, sym=2, flat=True)
def bathmat():
    soft(0, 0, 0, 0.5, 0.34, 0.02, stripes('#e9dfca', '#d98b34', 5), 7)


@prop(0.98, 0.46, 0.34, light='cool')
def eeltank():
    plinth(0.98, 0.46, 0.18, stripe=CYAN())
    box(0, 0, 0.175, 0.9, 0.38, 0.012, water('#2a6f8f'), 0)
    for y in (-0.21, 0.21): box(0, y, 0.17, 0.98, 0.035, 0.05, SHELL(), 0.01)
    for x in (-0.47, 0.47): box(x, 0, 0.17, 0.035, 0.46, 0.05, SHELL(), 0.01)
    for k, (y, c, p) in enumerate(((0.09, '#f2c53a', 0), (-0.07, '#3f4a3a', 2), (0.01, '#f0e06a', 4))):
        pts = [(-0.34 + 0.62 * t + 0.04 * k, y + 0.055 * math.sin(t * 8 + p), 0.195 + 0.01 * k) for t in np.linspace(0, 1, 10)]
        pipe(pts, 0.026, col(c, 0.25, coat=1) if k == 1 else glow(c, 0.7), r2=0.01)
        ball(*pts[0], 0.032, col(c, 0.25) if k == 1 else glow(c, 0.7), (1.3, 1, 0.9), detail=3)
        for s in (-1, 1): ball(pts[0][0] - 0.015, pts[0][1] + s * 0.015, pts[0][2] + 0.025, 0.007, DARK(), detail=2)
    box(0, 0, 0.215, 0.92, 0.4, 0.004, glass('#c8f1f5', 0.16), 0)


@prop(1.3, 0.92, 0.2, sym=2)
def spongepool():
    soft(0, 0, 0, 1.3, 0.92, 0.14, SHELL(), 6)
    cyl(0, 0, 0.13, 0.56, 0.014, water('#5fb6b9', 1.3), bevel=0, sy=0.66, n=60)
    ring(0, 0, 0.135, 0.575, 0.03, SHELL2(), s=0.67, n=70)
    rnd = random.Random(2)
    for i, (x, y) in enumerate(((-0.33, 0.12), (-0.13, 0.2), (0.12, 0.17), (0.34, 0.08), (0.28, -0.14), (0.02, -0.02), (-0.2, -0.16), (-0.4, -0.08), (0.08, -0.24))):
        ball(x, y, 0.15, rnd.uniform(0.075, 0.115), col(['#f0a03a', '#e8628a', '#f3d15a', '#e0662b', '#f4b6a0'][i % 5], 0.95, vary=0.3, scale=26), (1.1, 1, 0.75), lump=0.32, freq=4.5, seed=i)


@prop(0.44, 0.38, 0.24, sym=2)
def sponges():
    for i, (x, y, r, c) in enumerate(((-0.08, 0.05, 0.13, '#f0a03a'), (0.12, 0.04, 0.1, '#e8628a'), (0.03, -0.1, 0.095, '#f3d15a'))):
        ball(x, y, r * 0.7, r, col(c, 0.95, vary=0.35, scale=26), lump=0.32, freq=4.5, seed=i)


def frog(x, y, z, s, a=0, c='#5f9e3a'):
    g = col(c, 0.4, coat=0.5)
    R = Matrix.Rotation(math.radians(a), 3, 'Z')
    def at(px, py, pz): v = R @ Vector((px, py, pz)); return (x + v.x * s, y + v.y * s, z + v.z * s)
    ball(*at(0, 0.02, 0.08), 0.12 * s, g, (1, 1.15, 0.75), (0, 0, a))
    ball(*at(0, -0.1, 0.12), 0.095 * s, g, (1.15, 0.8, 0.7), (0, 0, a))
    for t in (-1, 1):
        ball(*at(t * 0.06, -0.09, 0.19), 0.035 * s, g, detail=3)
        ball(*at(t * 0.062, -0.113, 0.198), 0.022 * s, col('#f7e27a', 0.2), detail=2)
        ball(*at(t * 0.063, -0.13, 0.202), 0.011 * s, DARK(), detail=2)
        ball(*at(t * 0.13, 0.05, 0.05), 0.07 * s, g, (0.7, 1.3, 0.7), (0, 0, a))
        ball(*at(t * 0.12, -0.11, 0.02), 0.035 * s, g, (1.2, 1.5, 0.5), (0, 0, a), detail=3)


def lily(x, y, z, r, a=0, flower=False):
    pts = [(0, 0)] + circle(r, 22, 18, 342)
    plate([(px * math.cos(a) - py * math.sin(a) + x, px * math.sin(a) + py * math.cos(a) + y) for px, py in pts], z, 0.01, col('#5da047', 0.45, vary=0.2))
    if flower:
        rosette(x, y, z + 0.01, r * 0.6, col('#f7d9e6', 0.5), 9, 0.8, 0.4)
        ball(x, y, z + 0.04, r * 0.14, YELLOW(), detail=2)


@prop(1.7, 1.7, 0.3, light='cool')
def pond():
    cyl(0, 0, 0, 0.8, 0.04, TRIM(), n=80)
    lathe([(0.8, 0.02), (0.85, 0.05), (0.85, 0.12), (0.76, 0.14), (0.74, 0.09), (0, 0.09)], SHELL(), n=80)
    cyl(0, 0, 0.1, 0.755, 0.01, water('#4f9f94', 1.5), n=80, bevel=0)
    ring(0, 0, 0.143, 0.805, 0.012, CYAN(), n=90)
    for i, (x, y, r) in enumerate(((-0.4, 0.3, 0.19), (0.35, 0.36, 0.15), (0.45, -0.18, 0.2), (-0.15, -0.42, 0.18), (-0.52, -0.14, 0.12), (0.02, 0.5, 0.12), (0.2, -0.52, 0.1))): lily(x, y, 0.112, r, i * 1.7, i in (1, 4))
    frog(-0.4, 0.3, 0.12, 0.95, 20)
    frog(0.45, -0.18, 0.12, 1.0, -35, '#86a83a')
    frog(-0.12, -0.42, 0.12, 0.8, 10, '#4f8f52')


@prop(0.86, 0.7, 0.26, light='cool')
def pondsmall():
    plinth(0.86, 0.7, 0.12, stripe=CYAN())
    box(0, 0, 0.11, 0.76, 0.6, 0.014, water('#4f9f94', 1.3), 0.004)
    for i, (x, y, r) in enumerate(((-0.18, 0.12, 0.15), (0.21, -0.1, 0.13), (0.22, 0.18, 0.08), (-0.24, -0.18, 0.08))): lily(x, y, 0.125, r, i * 1.9, i == 2)
    frog(-0.18, 0.11, 0.135, 0.85, 15)


@prop(0.34, 0.36, 0.28)
def bigfrog(): frog(0, 0.02, 0, 1.2, 0)


def _umbrella(c):
    lathe([(0.29, 0), (0.26, 0.07), (0.17, 0.135), (0.07, 0.165), (0, 0.17)], col(c, 0.5), z=0.2, wave=0.035, waves=8, n=64, rot=(10, -8, 0))
    for i in range(8):
        a = math.radians(45 * i)
        pipe([(0.297 * math.cos(a), 0.297 * math.sin(a), 0), (0.18 * math.cos(a), 0.18 * math.sin(a), 0.135), (0, 0, 0.175)], 0.006, LINEN(), (0, 0, 0.2), (10, -8, 0))
    pipe([(0.03, 0.03, 0.35), (0.035, 0.035, 0.42)], 0.012, BRASS(), smooth=False)
    pipe([(0, 0, 0.0), (0.02, 0.02, 0.35)], 0.012, STEEL(), smooth=False)
    cyl(0, 0, 0, 0.09, 0.03, TRIM())


@prop(0.62, 0.62, 0.44, sym=4)
def umbrella(): _umbrella('#cf3f2f')


@prop(0.62, 0.62, 0.44, sym=4)
def umbrella_yellow(): _umbrella('#eab32e')


@prop(0.56, 0.4, 0.01, sym=2, flat=True, shadow=False)
def puddle():
    for i, (x, y, r) in enumerate(((-0.08, 0.02, 0.18), (0.12, -0.04, 0.12), (0.02, 0.1, 0.1))): lathe([(0, 0.002 + 0.0005 * i), (r, 0)], water('#7fc8d4', 1.2, 1.1), x, y, 0.004, sy=0.75, wave=0.04, waves=3)


@prop(0.94, 0.3, 0.6)
def rainrig():
    """Pipes that rain indoors."""
    box(0, 0, 0, 0.94, 0.28, 0.05, SHELL(), 0.015)
    box(0, 0, 0.045, 0.86, 0.2, 0.01, water('#7fc8d4', 1.2), 0)
    for s in (-1, 1): pipe([(s * 0.43, 0.08, 0.05), (s * 0.43, 0.08, 0.55)], 0.022, COPPER(), smooth=False)
    pipe([(-0.43, 0.08, 0.55), (0.43, 0.08, 0.55)], 0.026, COPPER(), smooth=False)
    for i in range(5):
        x = -0.32 + 0.16 * i
        cyl(x, 0.05, 0.5, 0.055, 0.03, BRASS(), 0.03)
        for k in range(3): pipe([(x + 0.03 * (k - 1), 0.04, 0.47 - 0.05 * k), (x + 0.03 * (k - 1), 0.04, 0.4 - 0.05 * k)], 0.007, glow('#bfeeff', 0.8), smooth=False)
        for k in range(3): pipe([(x + 0.03 * (k - 1), 0.02, 0.27 - 0.05 * k), (x + 0.03 * (k - 1), 0.02, 0.19 - 0.05 * k)], 0.007, glow('#bfeeff', 0.8), smooth=False)


@prop(0.34, 0.38, 0.5)
def mop():
    lathe([(0.1, 0), (0.13, 0.17), (0.115, 0.17), (0.1, 0.12), (0, 0.12)], col('#3b7fb0', 0.4))
    cyl(0, 0, 0.13, 0.112, 0.008, water('#8fb8b0'), bevel=0)
    ring(0, 0, 0.17, 0.125, 0.01, STEEL(), n=30)
    pipe([(0.02, -0.02, 0.14), (0.08, 0.12, 0.5)], 0.014, WOOD(), smooth=False)
    for i in range(14):
        a = i * 0.45
        pipe([(0.02, -0.02, 0.19), (0.02 + 0.06 * math.cos(a), -0.02 + 0.06 * math.sin(a), 0.18), (0.02 + 0.085 * math.cos(a), -0.02 + 0.085 * math.sin(a), 0.13)], 0.013, LINEN())


@prop(0.8, 0.22, 0.44)
def cleaning():
    box(0, 0.08, 0, 0.8, 0.05, 0.42, SHELL2(), 0.01)
    for s in (-1, 1): box(s * 0.385, 0, 0, 0.035, 0.21, 0.42, SHELL(), 0.01)
    for z in (0, 0.2, 0.38): box(0, 0, z, 0.78, 0.2, 0.025, SHELL(), 0.008)
    c = ['#d8473a', '#4aa3b8', '#edb92e', '#79a35a', '#f1ede4', '#e07b28']
    for k, z in enumerate((0.025, 0.225)):
        for i in range(7):
            x = -0.31 + i * 0.103
            cyl(x, -0.03, z, 0.035, 0.09, col(c[(i + 2 * k) % 6], 0.35), 0.03)
            cyl(x, -0.03, z + 0.088, 0.014, 0.03, DARK())
    for i in range(3): soft(-0.24 + 0.2 * i, 0, 0.405, 0.17, 0.15, 0.05, col(c[i * 2 % 6], 0.95), 6)


@prop(1.9, 1.9, 0.26, sym=1, light='cool')
def wavepool():
    cyl(0, 0, 0, 0.9, 0.04, TRIM(), n=80)
    lathe([(0.9, 0.02), (0.95, 0.05), (0.95, 0.14), (0.86, 0.16), (0.84, 0.09), (0, 0.09)], SHELL(), n=90)
    def wave(u, v):
        r, a = 0.855 * v, 2 * math.pi * u
        s = math.sin(r * 15 - a * 2)
        return (r * math.cos(a), r * math.sin(a), 0.125 + 0.035 * s * min(1, v * 3) * (1.15 - v))
    sheet(wave, water('#3f9fb0', 1.5, 1.05), 120, 50)
    for arm in range(2):
        for t in np.linspace(0.16, 0.98, 110):
            r = 0.8 * t
            a = (r * 15 - math.pi / 2 - 0.2) / 2 + arm * math.pi
            ball(r * math.cos(a), r * math.sin(a), 0.15, 0.02 + 0.018 * math.sin(t * 90) ** 2 * t, WHITE(), (1.3, 1.3, 0.6), detail=2, lump=0.2, seed=int(t * 99))
    ring(0, 0, 0.165, 0.905, 0.012, CYAN(), n=100)
    ball(0.33, -0.3, 0.2, 0.17, col('#ef8a2c', 0.3, coat=1), (1.5, 0.42, 0.12), (0, 0, 28))
    ball(0.33, -0.3, 0.205, 0.17, WHITE(), (1.35, 0.09, 0.125), (0, 0, 28))


@prop(0.96, 0.28, 0.26, sym=2, light='cool')
def coolant():
    box(0, 0, 0, 0.92, 0.2, 0.04, SHELL2(), 0.01)
    cyl(-0.48, 0, 0.14, 0.085, 0.96, glow('#4fdcec', 1.0), rot=(0, 90, 0))
    cyl(-0.48, 0, 0.14, 0.1, 0.96, glass('#e2fbff', 0.3), rot=(0, 90, 0))
    for x in (-0.4, 0, 0.4): cyl(x - 0.035, 0, 0.14, 0.115, 0.07, SHELL(), rot=(0, 90, 0))
    for x in (-0.47, 0.44): cyl(x, 0, 0.14, 0.108, 0.03, STEEL(), rot=(0, 90, 0))


@prop(0.42, 0.42, 0.44, sym=4, light='cool')
def coolpump():
    cyl(0, 0, 0, 0.19, 0.04, TRIM())
    cyl(0, 0, 0.03, 0.2, 0.12, SHELL(), bevel=0.02)
    cyl(0, 0, 0.14, 0.12, 0.2, glow('#4fdcec', 1.0))
    cyl(0, 0, 0.14, 0.135, 0.2, glass('#e2fbff', 0.3))
    cyl(0, 0, 0.33, 0.16, 0.06, SHELL(), bevel=0.02)
    for i in range(6): cyl(0.125 * math.cos(i * 1.047), 0.125 * math.sin(i * 1.047), 0.38, 0.017, 0.015, STEEL(), n=6)


@prop(0.42, 0.4, 0.44)
def washer():
    plinth(0.42, 0.38, 0.42)
    box(0, -0.18, 0.35, 0.38, 0.025, 0.05, TRIM(), 0.006)
    ball(0.13, -0.195, 0.375, 0.016, ORANGE(), detail=2)
    box(-0.09, -0.194, 0.365, 0.12, 0.005, 0.02, GREENLED(), 0)
    ring(0, -0.195, 0.185, 0.125, 0.022, STEEL(), (90, 0, 0), n=40)
    cyl(0, -0.19, 0.185, 0.12, 0.006, col('#22384c', 0.2, coat=1), rot=(90, 0, 0), bevel=0)
    for i, c in enumerate(['#c8452f', '#e6b04a', '#eee3cb', '#39728c', '#d77f9b']):
        a = i * 1.257
        ball(0.055 * math.cos(a), -0.195, 0.185 + 0.055 * math.sin(a), 0.045, col(c, 0.9), (1.2, 0.4, 0.8), (0, math.degrees(-a) + 90, 0), 0.2, seed=i, detail=3)
    box(0.02, 0.02, 0.418, 0.3, 0.26, 0.006, SHELL2(), 0.002)


@prop(0.44, 0.36, 0.3)
def laundry():
    box(0, 0, 0, 0.42, 0.33, 0.17, col('#5a9ba6', 0.6), 0.03, taper=1.08)
    c = ['#eee3cb', '#c8452f', '#39728c', '#f1ede4', '#e6b04a', '#d77f9b']
    for i, (x, y) in enumerate(((-0.1, 0.05), (0.08, 0.06), (0, -0.05), (-0.13, -0.06), (0.13, -0.05), (0, 0.03))): ball(x, y, 0.19 + 0.03 * (i == 5), 0.095, col(c[i], 0.95), (1, 0.85, 0.65), lump=0.3, freq=2, seed=i)


@prop(0.38, 0.38, 0.34, sym=4)
def iceblock():
    plinth(0.38, 0.38, 0.05, SHELL2())
    m = col('#bfe6f2', 0.06, coat=1, vary=0.1, scale=5)
    box(-0.03, 0.02, 0.05, 0.27, 0.27, 0.23, m, 0.035, (0, 0, 9))
    box(0.12, -0.1, 0.05, 0.13, 0.13, 0.11, m, 0.02, (0, 0, -20))
    box(-0.06, 0.05, 0.281, 0.12, 0.03, 0.002, WHITE(), 0, (0, 0, 35))
    ball(-0.13, -0.13, 0.05, 0.07, WHITE(), (1.2, 1, 0.5), lump=0.2)


@prop(0.42, 0.42, 0.66)
def snowman():
    ball(0, 0, 0.03, 0.2, WHITE(), (1.05, 1.05, 0.35), lump=0.1)
    ball(0, 0, 0.16, 0.17, WHITE(), lump=0.03)
    ball(0, 0, 0.36, 0.125, WHITE(), lump=0.03)
    ball(0, 0, 0.515, 0.09, WHITE(), lump=0.03)
    ring(0, 0, 0.44, 0.085, 0.025, RED(), n=30)
    pipe([(0.04, -0.09, 0.44), (0.07, -0.13, 0.36)], 0.02, RED())
    lathe([(0.018, 0), (0, 0.09)], ORANGE(), 0, -0.08, 0.515, rot=(90, 0, 0))
    for s in (-1, 1):
        ball(s * 0.03, -0.08, 0.545, 0.011, DARK(), detail=2)
        pipe([(s * 0.11, 0, 0.38), (s * 0.2, -0.03, 0.44)], 0.01, WALNUT(), smooth=False)
    for z in (0.33, 0.39): ball(0, -0.122, z, 0.013, DARK(), detail=2)
    cyl(0, 0, 0.58, 0.095, 0.014, DARK())
    cyl(0, 0, 0.59, 0.06, 0.08, DARK())
    ring(0, 0, 0.605, 0.061, 0.008, ORANGE(), n=24)


@prop(1.5, 1.6, 0.62)
def igloo():
    snow, line = col('#eef5f8', 0.7, vary=0.05), col('#a9c9d8', 0.8)
    ball(0, 0.08, 0, 0.76, snow, (1.02, 1.0, 0.12), lump=0.08)
    ball(0, 0.12, 0, 0.6, snow, (1, 1, 0.92), detail=5)
    for k in range(1, 5):
        e = k * 0.31
        ring(0, 0.12, 0.555 * math.sin(e), 0.606 * math.cos(e), 0.009, line, n=60)
    for k in range(4):
        n = 11 - 2 * k
        for i in range(n):
            a = 2 * math.pi * (i + 0.5 * (k % 2)) / n
            e = np.linspace(k * 0.31, (k + 1) * 0.31, 5)
            pipe([(0.606 * math.cos(t) * math.cos(a), 0.12 + 0.606 * math.cos(t) * math.sin(a), 0.555 * math.sin(t)) for t in e], 0.008, line)
    cyl(0, -0.3, 0, 0.25, 0.42, snow, rot=(90, 0, 0))
    cyl(0, -0.7, 0, 0.18, 0.024, glow('#ffc56b', 1.5), rot=(90, 0, 0), bevel=0)
    ring(0, -0.72, 0, 0.215, 0.036, snow, (90, 0, 0), n=40)


def _bucket(c, x=0, y=0, s=1.0):
    lathe([(0.075 * s, 0), (0.105 * s, 0.16 * s), (0.092 * s, 0.16 * s), (0.08 * s, 0.11 * s), (0, 0.11 * s)], c, x, y)
    cyl(x, y, 0.115 * s, 0.088 * s, 0.006, water(), bevel=0)
    ring(x, y, 0.16 * s, 0.1 * s, 0.008, STEEL(), n=26)


@prop(0.24, 0.24, 0.18, sym=4)
def bucket(): _bucket(STEEL())


@prop(0.62, 0.5, 0.2, sym=2)
def buckets():
    for x, y, c, s in ((-0.17, 0.08, COPPER(), 1.15), (0.1, 0.11, col('#4aa3b8', 0.4), 1), (-0.05, -0.12, col('#d8473a', 0.4), 1), (0.19, -0.1, STEEL(), 0.95)): _bucket(c, x, y, s)


@prop(0.66, 0.4, 0.58)
def dripper():
    """A leaking joint and the tub under it."""
    lathe([(0.17, 0), (0.24, 0.17), (0.215, 0.17), (0.2, 0.12), (0, 0.12)], SHELL(), y=-0.05)
    cyl(0, -0.05, 0.125, 0.205, 0.008, water(), bevel=0)
    ring(0, -0.05, 0.136, 0.06, 0.005, WHITE(), n=24)
    ring(0, -0.05, 0.136, 0.12, 0.004, WHITE(), n=30)
    for s in (-1, 1): pipe([(s * 0.29, 0.13, 0), (s * 0.29, 0.13, 0.42), (s * 0.24, 0.05, 0.5), (s * 0.05, -0.02, 0.5)], 0.032, COPPER())
    cyl(-0.07, -0.02, 0.5, 0.055, 0.14, BRASS(), rot=(0, 90, 0))
    for z in (0.4, 0.29): ball(0, -0.05, z, 0.022, glow('#bfeeff', 0.8), (0.8, 0.8, 1.3), detail=3)


@prop(1.6, 1.02, 0.3)
def bilge():
    box(0, 0, 0, 1.6, 1.02, 0.12, SHELL2(), 0.05)
    box(0, 0, 0.11, 1.44, 0.86, 0.014, water('#3f6a45', 1.7), 0.004)
    for x in np.linspace(-0.7, 0.7, 8):
        for y in (-0.47, 0.47): box(x, y, 0.118, 0.1, 0.05, 0.006, YELLOW(), 0)
    crate(-0.38, 0.14, 0.07, 0.27, OAK(), 18, 0.17)
    cyl(0.32, -0.2, 0.17, 0.09, 0.27, ORANGE(), rot=(0, 90, 24))
    for t in (0.07, 0.19):
        a = math.radians(24)
        cyl(0.32 + t * math.cos(a), -0.2 + t * math.sin(a), 0.17, 0.094, 0.02, IRON(), rot=(0, 90, 24))
    ball(0.05, 0.22, 0.14, 0.075, col('#d8473a', 0.35), (1.2, 1, 0.7))
    pipe([(-0.1, -0.2, 0.13), (-0.02, -0.14, 0.14), (0.05, -0.22, 0.13), (-0.03, -0.28, 0.13), (-0.12, -0.23, 0.14)], 0.018, LINEN())
    box(0.52, 0.2, 0.125, 0.24, 0.07, 0.02, WALNUT(), 0.004, (0, 0, -30))
    for i in range(9): ball(-0.6 + 0.14 * i, 0.32 * math.sin(i * 2.4), 0.127, 0.02, glass('#d8e8c0', 0.7), (1, 1, 0.5), detail=2)


@prop(0.5, 0.36, 0.38)
def pump():
    plinth(0.5, 0.34, 0.07)
    cyl(-0.16, 0, 0.19, 0.12, 0.22, TEAL(), rot=(0, 90, 0))
    cyl(0.05, 0, 0.19, 0.08, 0.14, STEEL(), rot=(0, 90, 0))
    for i in range(4): cyl(-0.12 + 0.05 * i, 0, 0.19, 0.127, 0.012, TRIM(), rot=(0, 90, 0))
    pipe([(0.17, 0, 0.19), (0.21, 0, 0.21), (0.21, 0.05, 0.36)], 0.035, COPPER())
    gauge(-0.05, -0.12, 0.3, 0.05, rot=(55, 0, 0))


@prop(0.28, 0.28, 0.34, sym=4)
def barrel():
    lathe([(0.115, 0), (0.13, 0.02), (0.13, 0.1), (0.137, 0.115), (0.13, 0.13), (0.13, 0.2), (0.137, 0.215), (0.13, 0.23), (0.13, 0.31), (0.12, 0.325), (0.105, 0.31), (0, 0.31)], TEAL())
    cyl(0.05, 0.03, 0.305, 0.022, 0.02, STEEL())


@prop(1.0, 0.52, 0.26, light='cool')
def hotpool():
    soft(0, 0, 0, 1.0, 0.52, 0.17, SHELL(), 7)
    box(0, 0, 0.155, 0.86, 0.38, 0.02, water('#8fd6cf', 1.2, 1.1), 0.01)
    ring(0, 0, 0.17, 0.44, 0.012, AMBER(), s=0.45, n=70)
    for i, (x, y) in enumerate(((-0.28, 0.05), (0.0, -0.06), (0.25, 0.07), (0.12, 0.1))): ball(x, y, 0.21, 0.085, _mist('#ffffff'), (1.4, 0.8, 0.5), lump=0.3, seed=i, freq=1.6)


@prop(0.7, 0.2, 0.4)
def radiator():
    box(0, 0.03, 0, 0.66, 0.1, 0.05, TRIM(), 0.01)
    for i in range(8): soft(-0.29 + i * 0.083, 0, 0.04, 0.072, 0.17, 0.34, WHITE(), 5)
    for z in (0.1, 0.32): pipe([(-0.34, 0, z), (0.34, 0, z)], 0.018, STEEL(), smooth=False)
    ball(0.345, -0.02, 0.1, 0.035, ORANGE(), detail=3)


@prop(0.8, 0.6, 0.56)
def kettle():
    cyl(0, 0, 0, 0.24, 0.04, TRIM())
    cyl(0, 0, 0.04, 0.22, 0.02, FIRE())
    lathe([(0.24, 0), (0.29, 0.05), (0.27, 0.17), (0.19, 0.27), (0.1, 0.31), (0.09, 0.33), (0, 0.345)], COPPER(), z=0.06)
    ball(0, 0, 0.43, 0.035, DARK())
    pipe([(-0.24, 0, 0.17), (-0.34, 0, 0.24), (-0.38, 0, 0.38)], 0.05, COPPER(), r2=0.03)
    pipe([(0.21, 0, 0.3), (0.3, 0, 0.5), (0.0, 0, 0.56), (-0.16, 0, 0.42), (-0.14, 0, 0.33)], 0.02, BRASS())


@prop(0.34, 0.26, 0.16)
def mugs():
    for x, y, c in ((-0.09, 0.05, '#d8473a'), (0.07, 0.06, '#f1ede4'), (-0.02, -0.07, '#39728c')): mug(x, y, 0, col(c, 0.35), 0.05)


# ---------- engines ----------

@prop(1.2, 1.2, 0.56, sym=1)
def drum():
    cyl(0, 0, 0, 0.5, 0.04, TRIM(), n=64)
    cyl(0, 0, 0.03, 0.54, 0.3, col('#b8322b', 0.4, coat=0.4), n=80, bevel=0.01)
    for z in (0.05, 0.31): ring(0, 0, z, 0.548, 0.024, BRASS(), n=80)
    for i in range(12):
        a = i * math.pi / 6
        pipe([(0.56 * math.cos(a), 0.56 * math.sin(a), 0.06), (0.56 * math.cos(a), 0.56 * math.sin(a), 0.33)], 0.014, BRASS(), smooth=False)
    cyl(0, 0, 0.325, 0.51, 0.014, col('#f2e8d2', 0.7), n=72, bevel=0.004)
    ring(0, 0, 0.34, 0.2, 0.006, col('#d8c9a8', 0.8), n=50)
    for a, y in ((28, 0.06), (-34, -0.1)):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        pipe([(-0.18 * c, y - 0.18 * s, 0.37), (0.5 * c, y + 0.5 * s, 0.46)], 0.02, WOOD(), smooth=False)
        ball(-0.2 * c, y - 0.2 * s, 0.375, 0.045, WOOD(), (1.3, 1, 1), (0, 0, a))


@prop(0.98, 0.56, 0.44)
def tuba():
    b = BRASS()
    plinth(0.8, 0.3, 0.07)
    for x in (-0.2, 0.15): box(x, 0, 0.06, 0.05, 0.2, 0.1, TRIM(), 0.015)
    lathe([(0.03, 0), (0.05, 0.12), (0.08, 0.2), (0.14, 0.27), (0.25, 0.32), (0.262, 0.33), (0.24, 0.32), (0.12, 0.26), (0.05, 0.16), (0, 0.14)], b, 0.12, 0, 0.23, rot=(0, 78, 0), n=48)
    pipe([(0.16, 0, 0.23), (-0.2, 0.02, 0.21), (-0.38, 0.1, 0.21), (-0.4, 0.2, 0.21), (-0.2, 0.22, 0.21), (0.08, 0.2, 0.21), (0.14, 0.12, 0.22)], 0.042, b)
    pipe([(0.1, -0.13, 0.21), (-0.3, -0.14, 0.21), (-0.42, -0.06, 0.21), (-0.36, 0.04, 0.23)], 0.032, b)
    for i in range(3):
        cyl(-0.15 + 0.08 * i, -0.05, 0.2, 0.03, 0.14, STEEL())
        cyl(-0.15 + 0.08 * i, -0.05, 0.35, 0.024, 0.02, WHITE())
    pipe([(-0.3, 0.05, 0.25), (-0.4, -0.05, 0.34), (-0.44, -0.12, 0.38)], 0.014, b)


@prop(0.92, 0.92, 0.36, sym=4)
def turbine():
    cyl(0, 0, 0, 0.42, 0.04, TRIM(), n=64)
    lathe([(0.42, 0.03), (0.45, 0.06), (0.45, 0.24), (0.42, 0.27), (0.385, 0.25), (0.37, 0.1), (0, 0.1)], SHELL(), n=72)
    cyl(0, 0, 0.1, 0.37, 0.01, glow('#ff6a3a', 0.8), bevel=0, n=60)
    ring(0, 0, 0.268, 0.42, 0.012, AMBER(), n=80)
    for i in range(14):
        a = 360 / 14 * i
        sheet(lambda u, v: (0.08 + 0.29 * v, (u - 0.5) * (0.07 + 0.09 * v), 0.17 + (u - 0.5) * 0.12), STEEL(), 3, 5, (0, 0, 0), (0, 0, a), thick=0.008)
    lathe([(0.1, 0.14), (0.1, 0.22), (0.05, 0.3), (0, 0.32)], ORANGE())


@prop(0.34, 0.28, 0.5)
def speaker():
    box(0, 0, 0, 0.3, 0.22, 0.03, TRIM(), 0)
    box(0, 0, 0.02, 0.34, 0.27, 0.46, col('#383c47', 0.6), 0.03)
    for z, r in ((0.15, 0.115), (0.37, 0.07)):
        ring(0, -0.137, z, r, 0.014, ORANGE(), (90, 0, 0), n=36)
        lathe([(0, -0.01), (r * 0.35, -0.012), (r * 0.4, -0.035), (r * 0.95, 0.003)], col('#17181d', 0.5), 0, -0.135, z, rot=(90, 0, 0))


@prop(0.26, 0.26, 0.6)
def mic():
    cyl(0, 0, 0, 0.11, 0.025, TRIM())
    ring(0, 0, 0.025, 0.1, 0.01, glow('#ff5fb0', 3), n=30)
    pipe([(0, 0, 0.02), (0, 0, 0.46), (0, -0.05, 0.5)], 0.012, STEEL(), smooth=False)
    cyl(0, -0.03, 0.48, 0.026, 0.07, DARK(), rot=(60, 0, 0))
    ball(0, -0.115, 0.53, 0.048, col('#c9ced6', 0.35, 0.6, 0.4, scale=60), detail=3)


@prop(0.94, 0.7, 0.62, light='cool')
def thruster():
    plinth(0.66, 0.36, 0.1, y=0.12)
    lathe([(0.1, 0), (0.12, 0.05), (0.13, 0.12), (0.17, 0.24), (0.24, 0.38), (0.3, 0.46), (0.31, 0.47), (0.285, 0.46), (0.2, 0.32), (0.12, 0.14), (0, 0.12)], STEEL(), 0, 0.2, 0.31, rot=(90, 0, 0), n=56)
    for t, r in ((0.05, 0.135), (0.24, 0.18), (0.38, 0.248)): ring(0, 0.2 - t, 0.31, r, 0.014, COPPER(), (90, 0, 0), n=50)
    cyl(0, 0.07, 0.31, 0.12, 0.004, glow('#7fd4ff', 5), rot=(90, 0, 0), bevel=0)
    cyl(0, 0.32, 0.31, 0.15, 0.14, SHELL(), rot=(90, 0, 0), bevel=0.03)
    for s in (-1, 1):
        cyl(s * 0.27, 0.2, 0.1, 0.075, 0.26, YELLOW(), bevel=0.03)
        pipe([(s * 0.27, 0.2, 0.35), (s * 0.25, 0.25, 0.44), (s * 0.1, 0.27, 0.42)], 0.018, COPPER())


def pin(x, y, z=0, s=1.0):
    lathe([(0.028 * s, 0), (0.048 * s, 0.07 * s), (0.04 * s, 0.14 * s), (0.019 * s, 0.2 * s), (0.027 * s, 0.25 * s), (0.018 * s, 0.285 * s), (0, 0.29 * s)], WHITE(), x, y, z)
    ring(x, y, z + 0.195 * s, 0.022 * s, 0.006 * s, RED(), n=18)


@prop(0.94, 0.42, 0.34)
def skittles():
    box(0, 0, 0, 0.94, 0.4, 0.05, SHELL2(), 0.015)
    box(0, 0, 0.045, 0.9, 0.3, 0.012, WOOD(), 0)
    for r in range(4):
        for i in range(r + 1): pin(0.1 + r * 0.095, (i - r / 2) * 0.085, 0.055, 0.9)
    ball(-0.26, -0.02, 0.13, 0.075, col('#2c4d8f', 0.12, coat=1), detail=4)
    for i in range(3): plate([(-0.12 + 0.05 * i, -0.02), (-0.09 + 0.05 * i, 0), (-0.12 + 0.05 * i, 0.02)], 0.058, 0.002, ORANGE())


@prop(0.24, 0.24, 0.24, sym=4)
def bowl():
    cyl(0, 0, 0, 0.07, 0.03, TRIM())
    ball(0, 0, 0.12, 0.1, col('#c8452f', 0.12, coat=1))


def horn(x, y, z, a, s=1.0, mat=None):
    lathe([(0.035 * s, 0), (0.05 * s, 0.1 * s), (0.09 * s, 0.2 * s), (0.15 * s, 0.26 * s), (0.13 * s, 0.25 * s), (0.06 * s, 0.14 * s), (0, 0.12 * s)], mat or BRASS(), x, y, z, rot=(78, 0, a), n=36)


@prop(1.0, 1.0, 0.44, sym=4)
def shouter():
    plinth(0.52, 0.52, 0.1)
    box(0, 0, 0.09, 0.42, 0.42, 0.22, col('#c23a2b', 0.4, coat=0.3), 0.04)
    for i in range(4): box(0, 0, 0.13 + 0.045 * i, 0.44, 0.44, 0.014, TRIM(), 0.006)
    cyl(0, 0, 0.31, 0.13, 0.05, STEEL())
    gear(0, 0, 0.355, 0.1, 0.03, BRASS(), 9)
    for a in range(4):
        r = math.radians(a * 90)
        horn(0.2 * math.sin(r), -0.2 * math.cos(r), 0.2, a * 90, 1.05)
        for s in (-1, 1): cyl(0.17 * math.cos(r + s * 0.78), 0.17 * math.sin(r + s * 0.78), 0.3, 0.02, 0.03, STEEL(), n=6)


@prop(0.46, 0.5, 0.4)
def megaphone():
    cyl(0, 0.06, 0, 0.11, 0.03, TRIM())
    cyl(0, 0.06, 0.02, 0.022, 0.18, STEEL())
    horn(0, 0.12, 0.2, 0, 1.35, ORANGE())
    cyl(0, 0.18, 0.21, 0.055, 0.1, WHITE(), rot=(78, 0, 0))


@prop(1.7, 1.7, 0.4, sym=4)
def flywheel():
    cyl(0, 0, 0, 0.82, 0.03, TRIM(), n=80)
    ring(0, 0, 0.06, 0.8, 0.035, YELLOW(), n=90)
    for i in range(16):
        a = i * math.pi / 8
        box(0.8 * math.cos(a), 0.8 * math.sin(a), 0.07, 0.05, 0.09, 0.03, DARK(), 0, (0, 0, math.degrees(a) + 35))
    lathe([(0.6, 0.12), (0.72, 0.12), (0.74, 0.15), (0.74, 0.25), (0.72, 0.28), (0.6, 0.28), (0.585, 0.25), (0.585, 0.15), (0.6, 0.12)], col('#5b7a8c', 0.35, 0.5), n=90)
    for i in range(6):
        a = i * 60
        box(0.38 * math.cos(math.radians(a)), 0.38 * math.sin(math.radians(a)), 0.16, 0.48, 0.1, 0.08, col('#5b7a8c', 0.35, 0.5), 0.03, (0, 0, a))
    cyl(0, 0, 0.05, 0.2, 0.27, BRASS(), bevel=0.03)
    cyl(0, 0, 0.31, 0.12, 0.05, STEEL())
    gear(0, 0, 0.35, 0.09, 0.03, COPPER(), 10)
    for i in range(12): cyl(0.66 * math.cos(i * 0.5236), 0.66 * math.sin(i * 0.5236), 0.275, 0.022, 0.02, BRASS(), n=6)


@prop(1.12, 0.62, 0.86)
def hamster():
    plinth(1.0, 0.56, 0.08, stripe=AMBER())
    R, z = 0.36, 0.45
    for y in (0.17, -0.17): ring(0, y, z, R, 0.024, ORANGE() if y < 0 else STEEL(), (90, 0, 0), n=60)
    for i in range(26):
        a = 2 * math.pi * i / 26
        if math.sin(a) < 0.75: pipe([(R * math.cos(a), -0.17, z + R * math.sin(a)), (R * math.cos(a), 0.17, z + R * math.sin(a))], 0.01, STEEL(), smooth=False)
    for a in (0, 60, 120): pipe([(R * math.cos(math.radians(a)), 0.17, z + R * math.sin(math.radians(a))), (-R * math.cos(math.radians(a)), 0.17, z - R * math.sin(math.radians(a)))], 0.013, STEEL(), smooth=False)
    for s in (-1, 1): pipe([(s * 0.3, 0.24, 0.07), (0, 0.24, z)], 0.024, TRIM(), smooth=False)
    f = col('#d99a4e', 0.9, vary=0.2)
    ball(-0.02, 0, 0.22, 0.125, f, (1.25, 0.95, 0.9), lump=0.05)
    ball(0.13, 0, 0.27, 0.085, f, (1.1, 1, 0.95))
    ball(0.03, -0.05, 0.19, 0.09, WHITE(), (1.2, 0.9, 0.8))
    for s in (-1, 1):
        ball(0.11, s * 0.06, 0.345, 0.028, col('#e8a9a0', 0.8), detail=3)
        ball(0.185, s * 0.045, 0.29, 0.013, DARK(), detail=2)
    ball(0.222, 0, 0.265, 0.012, col('#e07a86', 0.5), detail=2)
    cyl(0.4, 0.05, 0.08, 0.1, 0.13, COPPER())
    cyl(0.4, 0.05, 0.2, 0.04, 0.03, STEEL())


@prop(0.24, 0.22, 0.16)
def seeds():
    lathe([(0.08, 0), (0.105, 0.05), (0.09, 0.055), (0.075, 0.03), (0, 0.03)], col('#39728c', 0.4))
    ball(0, 0, 0.045, 0.07, col('#c99b52', 0.9, vary=0.5, scale=60), (1, 1, 0.45), lump=0.2, freq=6)


@prop(0.9, 0.44, 0.44)
def exhaust():
    plinth(0.9, 0.42, 0.07)
    pipe([(-0.42, 0.06, 0.24), (-0.05, 0.06, 0.24), (0.14, 0.02, 0.24), (0.2, -0.16, 0.24)], 0.11, STEEL())
    for x in (-0.38, -0.2, -0.02): cyl(x, 0.06, 0.24, 0.128, 0.045, COPPER(), rot=(0, 90, 0))
    ring(0.2, -0.18, 0.24, 0.112, 0.02, COPPER(), (90, 0, 0), n=36)
    cyl(0.2, -0.17, 0.24, 0.1, 0.006, glow('#ff7a3a', 1.6), rot=(90, 0, 0), bevel=0)
    pipe([(-0.42, -0.12, 0.15), (0.0, -0.13, 0.15)], 0.045, COPPER(), smooth=False)


@prop(0.44, 0.44, 0.3, sym=4)
def fan():
    plinth(0.44, 0.44, 0.22)
    cyl(0, 0, 0.215, 0.185, 0.012, DARK(), bevel=0)
    ring(0, 0, 0.23, 0.185, 0.018, ORANGE(), n=44)
    for i in range(5): sheet(lambda u, v: (0.03 + 0.135 * v, (u - 0.5) * (0.05 + 0.1 * v), 0.235 + 0.03 * (u - 0.5)), STEEL(), 3, 4, rot=(0, 0, 72 * i), thick=0.006)
    cyl(0, 0, 0.225, 0.04, 0.035, STEEL())
    for r in (0.09, 0.14): ring(0, 0, 0.265, r, 0.005, IRON(), n=36)


@prop(1.5, 0.66, 0.44)
def pistons():
    plinth(1.5, 0.6, 0.08)
    box(0, 0, 0.07, 1.36, 0.36, 0.16, IRON(), 0.03)
    for s in (-1, 1):
        box(0, s * 0.17, 0.14, 1.3, 0.24, 0.1, col('#a8433a', 0.4), 0.03, (s * -24, 0, 0))
        for i in range(5):
            x, up = -0.52 + 0.26 * i, 0.06 * ((i + (s > 0)) % 2)
            cyl(x, s * 0.19, 0.2, 0.085, 0.1 + up, STEEL(), rot=(s * -24, 0, 0))
            q = Matrix.Rotation(math.radians(s * -24), 3, 'X') @ Vector((0, 0, 0.1 + up))
            cyl(x, s * 0.19 + q.y, 0.2 + q.z, 0.05, 0.03, BRASS(), rot=(s * -24, 0, 0))
    pipe([(-0.66, 0, 0.27), (0.66, 0, 0.27)], 0.035, COPPER(), smooth=False)
    cyl(0.68, 0, 0.17, 0.17, 0.05, STEEL(), rot=(0, 90, 0))
    gear(0.735, 0, 0.17, 0.12, 0.03, BRASS(), 12, rot=(0, 90, 0))


@prop(0.92, 0.4, 0.4)
def pistonsmall():
    plinth(0.92, 0.36, 0.08)
    box(0, 0, 0.07, 0.84, 0.28, 0.15, col('#a8433a', 0.4), 0.03)
    for i in range(4):
        x, up = -0.29 + 0.193 * i, 0.07 * (i % 2)
        cyl(x, 0, 0.2, 0.08, 0.07 + up, STEEL())
        cyl(x, 0, 0.27 + up, 0.05, 0.03, BRASS())
    pipe([(-0.4, -0.15, 0.15), (0.4, -0.15, 0.15)], 0.022, COPPER(), smooth=False)


@prop(1.3, 0.5, 0.78)
def organ():
    plinth(1.3, 0.48, 0.2, WALNUT())
    box(0, 0.08, 0.19, 1.26, 0.3, 0.1, WALNUT(), 0.02)
    for i in range(13):
        t = (i - 6) / 6
        h = 0.2 + 0.24 * (1 - abs(t)) ** 0.8 + 0.05
        x = t * 0.56
        cyl(x, 0.1, 0.28, 0.037, h, BRASS() if i % 2 else COPPER())
        cyl(x, 0.1, 0.28 + h, 0.028, 0.004, DARK(), bevel=0)
        box(x, 0.064, 0.34, 0.035, 0.01, 0.03, DARK(), 0.002)
    box(0, -0.15, 0.2, 0.86, 0.15, 0.03, SHELL2(), 0.006)
    box(0, -0.16, 0.228, 0.8, 0.12, 0.012, WHITE(), 0.002)
    for i in range(14):
        if i % 7 not in (2, 6): box(-0.357 + 0.057 * i, -0.135, 0.238, 0.024, 0.07, 0.014, DARK(), 0.003)
    for x in (-0.5, 0.5): puffs(x * 1.05, 0.12, 0.56, 0.055, 3, rise=0.07)


@prop(0.66, 0.6, 0.3)
def gears():
    b, c, s = BRASS(), COPPER(), STEEL()
    cyl(0, 0, 0, 0.28, 0.04, TRIM())
    gear(-0.09, 0.06, 0.04, 0.23, 0.06, b, 14, 0.2)
    gear(0.17, -0.08, 0.05, 0.15, 0.06, s, 11, 0.25)
    gear(-0.1, -0.16, 0.1, 0.12, 0.05, c, 10, 0.25)
    gear(0.12, 0.16, 0.1, 0.11, 0.05, IRON(), 9, 0.25)
    gear(-0.04, 0.05, 0.13, 0.13, 0.05, c, 12, 0.3)
    pipe([(0.2, -0.24, 0.05), (0.0, -0.22, 0.06)], 0.018, s, smooth=False)


@prop(0.9, 0.26, 0.46)
def partshelf():
    box(0, 0.1, 0, 0.9, 0.05, 0.44, TRIM(), 0.01)
    for s in (-1, 1): box(s * 0.43, 0, 0, 0.035, 0.25, 0.44, ORANGE(), 0.01)
    for z in (0.02, 0.21, 0.4): box(0, 0, z, 0.86, 0.24, 0.022, SHELL2(), 0.008)
    for i, x in enumerate((-0.32, -0.11, 0.1, 0.31)):
        c = ('#39728c', '#e0a33a', '#c8452f', '#6f9a58')[i]
        box(x, -0.02, 0.042, 0.18, 0.18, 0.09, col(c, 0.6), 0.012)
        for k in range(4): ball(x - 0.05 + 0.034 * k, -0.02 + 0.03 * (k % 2), 0.135, 0.026, (BRASS(), STEEL())[k % 2], detail=2)
    gear(-0.28, -0.06, 0.3, 0.075, 0.04, BRASS(), 10, rot=(90, 0, 0))
    cyl(-0.06, 0, 0.232, 0.06, 0.12, COPPER())
    gear(0.13, -0.06, 0.3, 0.07, 0.04, STEEL(), 9, rot=(90, 0, 0))
    cyl(0.3, 0, 0.232, 0.05, 0.1, RED())
    pipe([(-0.35, 0, 0.44), (0.05, 0.02, 0.44)], 0.025, STEEL(), smooth=False)
    box(0.25, 0, 0.42, 0.2, 0.15, 0.08, ORANGE(), 0.01, (0, 0, 8))


@prop(0.36, 0.36, 0.3, sym=2)
def cratebox(): crate(0, 0, 0, 0.34, rot=0, h=0.28)


@prop(0.38, 0.24, 0.24)
def toolbox():
    box(0, 0, 0, 0.36, 0.19, 0.13, RED(), 0.02)
    box(0, 0, 0.125, 0.37, 0.2, 0.035, RED(), 0.012)
    pipe([(-0.09, 0, 0.15), (-0.09, 0, 0.21), (0.09, 0, 0.21), (0.09, 0, 0.15)], 0.014, STEEL(), smooth=False)
    for x in (-0.1, 0.1): box(x, -0.1, 0.1, 0.035, 0.012, 0.05, STEEL(), 0.003)


@prop(0.8, 0.36, 0.38)
def workbench():
    plinth(0.72, 0.3, 0.19, IRON())
    box(0, 0, 0.18, 0.8, 0.35, 0.04, OAK(), 0.01)
    box(-0.27, -0.03, 0.22, 0.13, 0.09, 0.08, TEAL(), 0.015)
    box(-0.27, -0.1, 0.23, 0.13, 0.03, 0.07, TEAL(), 0.01)
    pipe([(-0.27, -0.12, 0.26), (-0.27, -0.17, 0.26)], 0.012, STEEL(), smooth=False)
    pipe([(-0.08, -0.08, 0.232), (0.1, 0.02, 0.232)], 0.014, STEEL(), smooth=False)
    ring(0.12, 0.03, 0.232, 0.03, 0.012, STEEL(), arc=280, n=20)
    gear(0.26, 0.03, 0.222, 0.09, 0.04, BRASS(), 11)
    cyl(0.05, 0.11, 0.22, 0.035, 0.08, YELLOW())
    pipe([(0.33, 0.13, 0.22), (0.33, 0.13, 0.36), (0.24, 0.06, 0.38)], 0.01, TRIM())
    ball(0.23, 0.05, 0.37, 0.035, AMBER())


@prop(0.96, 0.36, 0.34, sym=2)
def belt():
    box(0, 0, 0, 0.94, 0.3, 0.05, TRIM(), 0.015)
    for s in (-1, 1):
        cyl(s * 0.3, 0, 0.04, 0.14, 0.15, STEEL())
        for z in (0.05, 0.18): cyl(s * 0.3, 0, z, 0.165, 0.02, BRASS())
        cyl(s * 0.3, 0, 0.19, 0.045, 0.06, COPPER())
        for a in range(4): cyl(s * 0.3 + 0.095 * math.cos(a * 1.571), 0.095 * math.sin(a * 1.571), 0.196, 0.022, 0.006, IRON(), bevel=0)
    for s in (-1, 1): box(0, s * 0.145, 0.07, 0.6, 0.012, 0.1, col('#7d4a2c', 0.8), 0.002)
    for s in (-1, 1): pipe([(s * 0.3 + s * 0.147 * math.cos(a), 0.147 * math.sin(a), 0.12) for a in np.linspace(-1.571, 1.571, 14)], 0.03, col('#7d4a2c', 0.8), smooth=False)


@prop(0.66, 0.3, 0.46)
def bike():
    box(0, 0, 0, 0.56, 0.08, 0.03, TRIM(), 0.01)
    for x in (-0.25, 0.25): box(x, 0, 0, 0.06, 0.26, 0.035, TRIM(), 0.01)
    cyl(0.17, 0.03, 0.16, 0.12, 0.06, ORANGE(), rot=(90, 0, 0))
    cyl(0.17, 0.034, 0.16, 0.05, 0.068, STEEL(), rot=(90, 0, 0))
    pipe([(-0.17, 0, 0.03), (-0.13, 0, 0.32)], 0.02, SHELL(), smooth=False)
    pipe([(-0.14, 0, 0.2), (0.16, 0, 0.14), (0.24, 0, 0.4)], 0.02, SHELL(), smooth=False)
    soft(-0.13, 0, 0.31, 0.16, 0.12, 0.05, RUBBER(), 3)
    pipe([(0.2, -0.12, 0.42), (0.25, 0, 0.41), (0.2, 0.12, 0.42)], 0.015, RUBBER())
    box(0.25, 0, 0.41, 0.03, 0.08, 0.05, CYAN(), 0.004)
    pipe([(0.0, -0.03, 0.14), (0.05, -0.09, 0.08)], 0.012, STEEL(), smooth=False)
    box(0.05, -0.11, 0.07, 0.06, 0.05, 0.018, RUBBER(), 0.004)


@prop(0.44, 0.44, 0.8, sym=4)
def chimney():
    cyl(0, 0, 0, 0.19, 0.04, TRIM())
    lathe([(0.2, 0.03), (0.19, 0.1), (0.13, 0.17), (0.12, 0.38), (0.15, 0.41), (0.15, 0.45), (0.115, 0.45), (0.1, 0.4), (0, 0.4)], IRON())
    for z in (0.12, 0.26): ring(0, 0, z, 0.135 if z > 0.2 else 0.185, 0.014, COPPER(), n=36)
    for i, (x, y, z, r) in enumerate(((0.01, 0, 0.5, 0.1), (0.07, 0.04, 0.6, 0.12), (0.0, 0.09, 0.7, 0.1))): ball(x, y, z, r, _mist('#dfe2e6'), lump=0.2, seed=i, freq=1.6)


# ---------- reactors ----------

def _toast(x, y, z):
    soft(x, y, z, 0.27, 0.075, 0.27, col('#c98a43', 0.9, vary=0.2), 5)
    box(x, y - 0.034, z + 0.03, 0.2, 0.012, 0.2, col('#e8bd74', 0.9, vary=0.2), 0.004)


@prop(0.98, 0.64, 0.62, light='warm')
def toaster():
    box(0, 0, 0, 0.86, 0.5, 0.05, RUBBER(), 0.01)
    soft(0, 0, 0.03, 0.94, 0.58, 0.4, col('#c9d0d6', 0.16, 0.75, 0.05), 7)
    box(0, 0, 0.12, 0.945, 0.3, 0.06, ORANGE(), 0.02)
    for y in (-0.11, 0.11):
        box(0, y, 0.415, 0.72, 0.13, 0.02, DARK(), 0.006)
        box(0, y, 0.42, 0.68, 0.09, 0.02, glow('#ff6a1f', 5), 0.004)
        for x in (-0.18, 0.18): _toast(x, y, 0.28 + (0.04 if y > 0 else 0))
    box(0.48, 0, 0.22, 0.06, 0.09, 0.05, DARK(), 0.015)
    cyl(-0.28, -0.285, 0.18, 0.045, 0.03, DARK(), rot=(90, 0, 0))
    box(0.2, -0.29, 0.16, 0.22, 0.012, 0.045, AMBER(), 0.003)


@prop(0.4, 0.26, 0.24)
def toastrack():
    box(0, 0, 0, 0.38, 0.22, 0.03, STEEL(), 0.01)
    for i in range(4):
        soft(-0.135 + 0.09 * i, 0, 0.03, 0.05, 0.19, 0.18, col('#c98a43', 0.9, vary=0.2), 5)
    for i in range(5): pipe([(-0.18 + 0.09 * i, -0.1, 0.03), (-0.18 + 0.09 * i, 0, 0.17), (-0.18 + 0.09 * i, 0.1, 0.03)], 0.009, STEEL())


@prop(1.3, 1.3, 0.5, light='warm')
def cauldron():
    cyl(0, 0, 0, 0.46, 0.05, TRIM(), n=60)
    ring(0, 0, 0.05, 0.47, 0.03, FIRE(), n=70)
    lathe([(0.42, 0.04), (0.55, 0.12), (0.59, 0.22), (0.58, 0.31), (0.61, 0.33), (0.61, 0.36), (0.54, 0.36), (0.53, 0.28), (0, 0.28)], IRON(), n=80)
    cyl(0, 0, 0.3, 0.535, 0.012, col('#e58a2c', 0.25, vary=0.2, coat=0.8, scale=4), n=70, bevel=0)
    rnd = random.Random(5)
    for i in range(22):
        a, q = i * 2.4, 0.48 * math.sqrt((i + 0.5) / 22)
        x, y = q * math.cos(a), q * math.sin(a)
        k = i % 3
        if k == 0: ring(x, y, 0.318, 0.035, 0.013, col('#b8d77a', 0.5), n=20)
        elif k == 1: cyl(x, y, 0.308, 0.035, 0.018, col('#e0561f', 0.5))
        else: ball(x, y, 0.312, 0.03, col('#f5dfa0', 0.4), (1, 1, 0.5), detail=2)
    pipe([(0.05, -0.12, 0.33), (0.3, 0.16, 0.42), (0.52, 0.4, 0.56)], 0.024, STEEL())
    ball(0.03, -0.14, 0.33, 0.08, STEEL(), (1, 1, 0.5))
    for a in (200, 20):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        ring(0.63 * c, 0.63 * s, 0.25, 0.07, 0.018, BRASS(), (90, 0, a + 90), n=24)


@prop(0.56, 0.24, 0.16)
def leeks():
    for i, (y, z, a) in enumerate(((-0.07, 0.035, 4), (0.0, 0.035, -3), (0.07, 0.035, 2), (-0.03, 0.09, -5), (0.04, 0.09, 5))):
        pipe([(-0.25, y, z), (0.0, y, z)], 0.032, col('#eef0d8', 0.5), smooth=False)
        pipe([(0.0, y, z), (0.15, y + 0.004 * a, z)], 0.032, col('#9cc75a', 0.5), r2=0.04, smooth=False)
        for s in (-1, 1): sheet(lambda u, v, y=y, z=z: (0.13 + 0.14 * v, y + s * 0.035 * v + (u - 0.5) * 0.05 * (1 - v * 0.6), z + 0.02 * v), col('#4f8f3f', 0.5, vary=0.2), 2, 4)
    ring(-0.1, 0, 0.06, 0.085, 0.01, RED(), (0, 90, 0), n=30, s=1.15)


def candle(x, y, h, r=0.055, c='#f3e6c8'):
    cyl(x, y, 0, r, h, col(c, 0.5), bevel=0.012)
    cyl(x, y, h - 0.004, r * 0.75, 0.006, glow('#ffd890', 0.9), bevel=0)
    ball(x, y, h + 0.045, 0.02, glow('#ffbe4a', 9), (0.9, 0.9, 1.9), detail=3)
    pipe([(x + r, y - 0.01, h - 0.01), (x + r * 1.04, y - 0.012, h * 0.55)], 0.01, col(c, 0.5))


@prop(0.66, 0.5, 0.42, light='warm')
def candles():
    cyl(0, 0, 0, 0.3, 0.025, BRASS(), sy=0.78)
    for x, y, h, r, c in ((-0.17, 0.08, 0.24, 0.06, '#f3e6c8'), (0.0, 0.12, 0.32, 0.065, '#e9c9a0'), (0.17, 0.07, 0.2, 0.06, '#f3e6c8'), (-0.08, -0.06, 0.16, 0.06, '#d9674a'), (0.08, -0.07, 0.23, 0.055, '#f3e6c8'), (0.21, -0.07, 0.11, 0.05, '#e9c9a0'), (-0.21, -0.07, 0.1, 0.05, '#e9c9a0')): candle(x, y, h, r, c)


@prop(0.28, 0.26, 0.28, sym=4, light='warm')
def candlesmall():
    cyl(0, 0, 0, 0.12, 0.02, BRASS())
    candle(-0.04, 0.02, 0.17, 0.05)
    candle(0.055, -0.02, 0.1, 0.042, '#d9674a')


@prop(1.5, 1.16, 0.4, light='warm')
def nest():
    """The dragon moved out. He left the heating on."""
    lathe([(0.62, 0), (0.72, 0.04), (0.74, 0.14), (0.68, 0.2), (0.58, 0.16), (0.52, 0.07), (0, 0.07)], IRON(), sy=0.76, n=70)
    ball(0, 0, 0.05, 0.57, embers(), (1, 0.75, 0.2), lump=0.12, freq=5)
    for i in range(26):
        a, q = i * 2.4, 0.5 * math.sqrt((i + 0.5) / 26)
        ball(q * math.cos(a), 0.74 * q * math.sin(a), 0.16 - 0.2 * q * q, 0.045, FIRE() if i % 2 else DARK(), lump=0.35, seed=i, detail=2)
    for i in range(12):
        a = i * math.pi / 6 + 0.2
        lathe([(0.04, 0), (0.035, 0.07), (0, 0.15)], col('#d8cbb0', 0.6), 0.71 * math.cos(a), 0.54 * math.sin(a), 0.13, rot=(0, 25, math.degrees(a)))
    e = col('#5b9a6b', 0.35, vary=0.3, coat=0.4, scale=14)
    ball(-0.12, 0.06, 0.2, 0.15, e, (1, 1, 0.75), lump=0.05)
    lathe([(0.03, 0), (0.12, 0.04), (0.15, 0.13), (0.14, 0.19), (0.125, 0.18), (0.13, 0.12), (0, 0.03)], e, 0.24, -0.04, 0.11, wave=0.07, waves=7, n=70, rot=(18, 22, 0))


@prop(0.4, 0.22, 0.12)
def bone():
    c = col('#efe6d0', 0.6)
    pipe([(-0.13, -0.02, 0.05), (0.13, 0.02, 0.05)], 0.028, c, smooth=False)
    for s in (-1, 1):
        for t in (-1, 1): ball(s * 0.145, s * 0.022 + t * 0.035, 0.05, 0.042, c, detail=3)


@prop(0.66, 0.56, 0.62, light='warm')
def furnace():
    plinth(0.66, 0.54, 0.08, IRON())
    box(0, 0.02, 0.07, 0.6, 0.46, 0.34, col('#a94a34', 0.6), 0.05)
    for z in (0.12, 0.32): box(0, 0.02, z, 0.62, 0.48, 0.03, IRON(), 0.008)
    box(0, -0.215, 0.13, 0.32, 0.03, 0.18, IRON(), 0.02)
    box(0, -0.232, 0.15, 0.25, 0.01, 0.13, FIRE(), 0)
    for i in range(5): box(-0.1 + 0.05 * i, -0.242, 0.145, 0.013, 0.012, 0.14, IRON(), 0)
    cyl(0.12, 0.1, 0.4, 0.085, 0.2, IRON())
    ring(0.12, 0.1, 0.6, 0.085, 0.016, BRASS(), n=36)
    cyl(0.12, 0.1, 0.595, 0.07, 0.006, glow('#ff7a2a', 3), bevel=0)
    gauge(-0.17, -0.02, 0.41, 0.065, rot=(0, 0, 0))


@prop(0.42, 0.34, 0.24)
def peppers():
    box(0, 0, 0, 0.4, 0.31, 0.12, SHELL2(), 0.02)
    box(0, 0, 0.11, 0.35, 0.26, 0.015, DARK(), 0.01)
    rnd = random.Random(4)
    for i in range(16):
        x, y, a = -0.13 + 0.087 * (i % 4), -0.085 + 0.057 * (i // 4), rnd.uniform(0, 6.3)
        m = col(('#d3281c', '#e0471c', '#d3281c', '#e8a02a')[i % 4], 0.2, coat=1)
        z = 0.14 + 0.025 * rnd.random()
        p = [(x - 0.05 * math.cos(a), y - 0.05 * math.sin(a), z), (x, y, z + 0.012), (x + 0.055 * math.cos(a), y + 0.055 * math.sin(a), z)]
        pipe(p, 0.027, m, r2=0.007)
        ball(*p[0], 0.018, col('#4f8f3f', 0.5), detail=2)


@prop(0.8, 0.56, 0.6, light='warm')
def kiln():
    plinth(0.8, 0.54, 0.08, IRON())
    ball(0, 0.03, 0.07, 0.36, col('#d8b08a', 0.8), (1.02, 0.68, 0.98), lump=0.03)
    ring(0, -0.2, 0.2, 0.115, 0.035, col('#8b8f99', 0.6), (78, 0, 0), n=40)
    cyl(0, -0.2, 0.2, 0.105, 0.012, FIRE(), rot=(78, 0, 0), bevel=0)
    cyl(0, 0.08, 0.38, 0.075, 0.18, IRON())
    for s in (-1, 1): pipe([(s * 0.33, 0.03, 0.08), (s * 0.29, 0.03, 0.27), (0, 0.03, 0.43)], 0.016, IRON())
    pipe([(0.0, -0.23, 0.2), (0.27, -0.4, 0.17)], 0.012, STEEL(), smooth=False)
    ball(-0.0, -0.25, 0.2, 0.045, glow('#ffb04a', 3), (1, 1, 0.9), detail=3)


@prop(0.6, 0.28, 0.36)
def vases():
    plinth(0.6, 0.26, 0.08)
    for x, c, p in ((-0.2, '#4ab4c8', [(0.05, 0), (0.08, 0.07), (0.03, 0.17), (0.05, 0.23)]), (-0.02, '#e8862c', [(0.04, 0), (0.07, 0.05), (0.075, 0.12), (0.035, 0.18), (0.045, 0.2)]), (0.17, '#7fb85a', [(0.05, 0), (0.05, 0.13), (0.02, 0.17), (0.022, 0.25)])):
        lathe(p, col(c, 0.08, coat=1), x, 0, 0.08)


@prop(1.7, 1.7, 0.9, sym=4, light='warm')
def smallsun():
    cyl(0, 0, 0, 0.8, 0.04, TRIM(), n=80)
    lathe([(0.8, 0.03), (0.84, 0.06), (0.84, 0.13), (0.72, 0.15), (0.7, 0.05), (0, 0.05)], SHELL(), n=80)
    ring(0, 0, 0.155, 0.78, 0.014, AMBER(), n=90)
    cyl(0, 0, 0.05, 0.7, 0.006, col('#3a2a22', 0.5), n=70, bevel=0)
    def build(t, p):
        n = t.nodes.new('ShaderNodeTexNoise'); n.inputs['Scale'].default_value = 5; n.inputs['Detail'].default_value = 6
        r = t.nodes.new('ShaderNodeValToRGB')
        r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = 0.35, 0.65
        r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = lin('#ff7a12'), lin('#ffe07a')
        c = t.nodes.new('ShaderNodeTexCoord')
        t.links.new(c.outputs['Object'], n.inputs['Vector']); t.links.new(n.outputs['Fac'], r.inputs['Fac'])
        t.links.new(r.outputs['Color'], p.inputs['Emission Color']); t.links.new(r.outputs['Color'], p.inputs['Base Color'])
        p.inputs['Emission Strength'].default_value = 1.15
    ball(0, 0, 0.42, 0.38, studio._mat('sun', build), detail=5, lump=0.015, freq=5)
    li = bpy.data.lights.new('sunlight', 'POINT'); li.energy = 9; li.color = (1, 0.55, 0.2); li.shadow_soft_size = 0.4
    o = bpy.data.objects.new('sunlight', li); scene.collection.objects.link(o); o.location = (0, 0, 0.42); o['prop'] = 1
    for r in ((58, 0, 20), (-50, 10, -30)): ring(0, 0, 0.42, 0.53, 0.02, BRASS(), r, n=80)
    for i in range(4):
        a = i * math.pi / 2 + 0.785
        box(0.6 * math.cos(a), 0.6 * math.sin(a), 0.05, 0.12, 0.12, 0.2, SHELL2(), 0.03, (0, 0, 45))
        ball(0.56 * math.cos(a), 0.56 * math.sin(a), 0.27, 0.035, AMBER())


@prop(0.32, 0.32, 0.6, sym=4)
def battery():
    cyl(0, 0, 0, 0.145, 0.03, TRIM())
    cyl(0, 0, 0.02, 0.15, 0.33, col('#2b2e36', 0.35, coat=0.6), bevel=0.02)
    cyl(0, 0, 0.32, 0.151, 0.14, COPPER(), bevel=0.02)
    cyl(0, 0, 0.455, 0.055, 0.035, STEEL())
    ring(0, 0, 0.12, 0.152, 0.01, GREENLED(), n=40)


@prop(0.94, 0.34, 0.5)
def batteries():
    plinth(0.94, 0.32, 0.08, stripe=GREENLED())
    for i in range(4):
        x, up = -0.33 + 0.22 * i, i != 2
        cyl(x, 0, 0.08, 0.095, 0.33, col('#2b2e36', 0.35, coat=0.6), bevel=0.015)
        cyl(x, 0, 0.29 if up else 0.08, 0.096, 0.12, COPPER(), bevel=0.012)
        if up: cyl(x, 0, 0.405, 0.036, 0.025, STEEL())
    for i in range(3): pipe([(-0.33 + 0.22 * i, 0, 0.43), (-0.22 + 0.22 * i, 0, 0.48), (-0.11 + 0.22 * i, 0, 0.42)], 0.013, RED())


@prop(0.86, 0.22, 0.5)
def fusebox():
    box(0, 0, 0, 0.8, 0.18, 0.03, TRIM(), 0)
    box(0, 0.01, 0.02, 0.86, 0.2, 0.46, SHELL2(), 0.03)
    box(0, -0.085, 0.06, 0.76, 0.02, 0.36, TRIM(), 0.01)
    for r in range(2):
        for i in range(6):
            x, z = -0.31 + 0.124 * i, 0.1 + 0.17 * r
            box(x, -0.1, z, 0.06, 0.03, 0.12, CREAM() if (i + r) % 4 else RED(), 0.01)
            box(x, -0.117, z + 0.03, 0.02, 0.006, 0.06, AMBER() if (i * 3 + r) % 5 else glow('#ff4a3a', 3), 0)
    plate([(-0.03, 0), (0.0, 0.055), (0.03, 0)], 0, 0.004, YELLOW(), at=(0, 0))


@prop(0.38, 0.36, 0.14, sym=4)
def cablecoil():
    for i in range(4): ring(0.008 * math.sin(i * 2), 0.008 * math.cos(i * 3), 0.025 + 0.025 * i, 0.13 - 0.01 * (i % 2), 0.02, (ORANGE(), RUBBER())[i % 2 and 1], n=44)
    pipe([(0.12, -0.04, 0.03), (0.17, -0.12, 0.02), (0.1, -0.17, 0.02)], 0.018, ORANGE())


@prop(0.6, 0.6, 0.66)
def boiler():
    cyl(0, 0, 0, 0.25, 0.05, TRIM(), n=50)
    lathe([(0.25, 0.04), (0.27, 0.07), (0.27, 0.36), (0.2, 0.47), (0.08, 0.52), (0, 0.53)], COPPER(), n=60)
    for z in (0.1, 0.34): ring(0, 0, z, 0.272, 0.014, BRASS(), n=60)
    for i in range(18):
        a = i * math.pi / 9
        for z in (0.1, 0.34): ball(0.285 * math.cos(a), 0.285 * math.sin(a), z, 0.011, BRASS(), detail=1)
    gauge(0, -0.262, 0.25, 0.075)
    cyl(0, 0, 0.52, 0.05, 0.07, BRASS())
    pipe([(0.0, 0, 0.55), (0.0, 0.08, 0.63), (0.2, 0.2, 0.6), (0.26, 0.24, 0.0)], 0.035, COPPER())


@prop(1.3, 1.16, 0.6, light='warm')
def waffle():
    cyl(0, -0.08, 0, 0.42, 0.05, RUBBER(), n=50)
    cyl(0, -0.08, 0.04, 0.5, 0.12, col('#5b616c', 0.35, 0.5), n=70, bevel=0.03)
    cyl(0, -0.08, 0.15, 0.43, 0.05, col('#dc9a44', 0.8, vary=0.2), n=70, bevel=0.015)
    g = col('#f0c06a', 0.8, vary=0.1)
    for i in range(-3, 4):
        l = 2 * math.sqrt(max(0, 0.41 ** 2 - (i * 0.115) ** 2))
        box(i * 0.115, -0.08, 0.185, 0.036, l, 0.04, g, 0.008)
        box(0, -0.08 + i * 0.115, 0.185, l, 0.036, 0.04, g, 0.008)
    cyl(0, 0.4, 0.13, 0.5, 0.09, col('#5b616c', 0.35, 0.5), rot=(68, 0, 0), n=70, bevel=0.03)
    cyl(0, 0.4 - 0.093, 0.165, 0.43, 0.012, glow('#ff7a2a', 0.9), rot=(68, 0, 0), n=60, bevel=0)
    pipe([(-0.12, -0.55, 0.12), (-0.1, -0.64, 0.14), (0.1, -0.64, 0.14), (0.12, -0.55, 0.12)], 0.025, WOOD())
    box(0.1, -0.13, 0.225, 0.11, 0.1, 0.045, col('#f7dc72', 0.4), 0.012, (0, 0, 20))


@prop(0.2, 0.2, 0.34)
def syrup():
    lathe([(0.07, 0), (0.08, 0.03), (0.075, 0.16), (0.03, 0.22), (0.03, 0.27), (0, 0.27)], col('#8a4412', 0.1, coat=1))
    cyl(0, 0, 0.26, 0.036, 0.04, RED())
    box(0, -0.077, 0.06, 0.09, 0.012, 0.07, CREAM(), 0.003)


@prop(1.5, 1.5, 0.86, sym=4, light='cool')
def jar():
    cyl(0, 0, 0, 0.7, 0.05, TRIM(), n=80)
    cyl(0, 0, 0.04, 0.74, 0.1, COPPER(), n=80, bevel=0.03)
    for i in range(12): cyl(0.68 * math.cos(i * 0.5236), 0.68 * math.sin(i * 0.5236), 0.135, 0.025, 0.02, BRASS(), n=6)
    cyl(0, 0, 0.13, 0.58, 0.02, col('#20365a', 0.4), n=70)
    cyl(0, 0, 0.14, 0.12, 0.14, COPPER(), 0.07)
    ball(0, 0, 0.36, 0.11, glow('#d6efff', 3))
    rnd = random.Random(12)
    for i in range(9):
        a = i * 2 * math.pi / 9
        pts = [(0, 0, 0.36)]
        for t in (0.25, 0.45, 0.65, 0.85, 1):
            b = a + rnd.uniform(-0.28, 0.28) * (t < 1)
            pts.append((0.55 * t * math.cos(b), 0.55 * t * math.sin(b), 0.36 + 0.13 * math.sin(t * 3) * rnd.uniform(-0.5, 1.4) - 0.1 * t))
        pipe(pts, 0.015, glow('#8fd8ff', 6), smooth=False, r2=0.007)
    dome(0.6, 0.15, 0.6, rim=BRASS(), tint='#bfe6ff', alpha=0.13)


@prop(0.96, 0.32, 0.32, sym=2)
def duct():
    for x in (-0.36, 0.36): box(x, 0, 0, 0.08, 0.26, 0.1, TRIM(), 0.015)
    m = col('#c7ced4', 0.3, 0.55, 0.06)
    pipe([(-0.47, 0, 0.17), (0.47, 0, 0.17)], 0.115, m, smooth=False)
    for i in range(13): ring(-0.42 + 0.07 * i, 0, 0.17, 0.118, 0.013, m, (0, 90, 0), n=34)
    for x in (-0.455, 0.455): cyl(x - 0.02, 0, 0.17, 0.142, 0.04, ORANGE(), rot=(0, 90, 0))


@prop(0.4, 0.4, 0.36, light='warm')
def vent():
    plinth(0.4, 0.38, 0.32)
    box(0, -0.18, 0.08, 0.3, 0.025, 0.18, TRIM(), 0.01)
    for i in range(4): box(0, -0.196, 0.095 + 0.042 * i, 0.27, 0.012, 0.018, glow('#ff8a3a', 1.7), 0.003)
    ring(0, 0, 0.32, 0.13, 0.015, ORANGE(), n=40)
    cyl(0, 0, 0.315, 0.125, 0.008, DARK(), bevel=0)
    for i in range(5): box(-0.09 + 0.045 * i, 0, 0.32, 0.014, 0.2, 0.012, STEEL(), 0.003)


@prop(1.0, 0.76, 0.56)
def dynamo():
    plinth(1.0, 0.72, 0.09, stripe=AMBER())
    cyl(-0.32, 0, 0.3, 0.2, 0.64, IRON(), rot=(0, 90, 0))
    for i in range(13): ring(-0.21 + 0.035 * i, 0, 0.3, 0.205, 0.022, COPPER(), (0, 90, 0), n=44)
    for x in (-0.3, 0.27): cyl(x - 0.03, 0, 0.3, 0.255, 0.06, SHELL(), rot=(0, 90, 0), bevel=0.015)
    cyl(0.29, 0, 0.3, 0.1, 0.13, STEEL(), rot=(0, 90, 0))
    gear(0.42, 0, 0.3, 0.15, 0.04, BRASS(), 12, rot=(0, 90, 0))
    for s in (-1, 1): box(-0.02, s * 0.27, 0.08, 0.5, 0.12, 0.13, RED(), 0.02)
    ball(-0.3, 0, 0.58, 0.035, AMBER())


@prop(0.44, 0.44, 0.5, sym=4, light='warm')
def coil():
    cyl(0, 0, 0, 0.19, 0.05, TRIM())
    cyl(0, 0, 0.04, 0.12, 0.3, IRON())
    for i in range(9): ring(0, 0, 0.07 + 0.032 * i, 0.125, 0.018, COPPER(), n=40)
    lathe([(0.17, 0), (0.18, 0.02), (0.14, 0.04), (0, 0.04)], SHELL(), z=0.34)
    ball(0, 0, 0.42, 0.07, glow('#ffc56b', 2.5))


@prop(0.92, 0.66, 0.6, light='warm')
def pizzaoven():
    plinth(0.92, 0.64, 0.12)
    ball(0, 0.04, 0.1, 0.42, col('#ece2cf', 0.7), (1, 0.7, 0.85), lump=0.02)
    cyl(0, -0.25, 0.13, 0.18, 0.02, FIRE(), bevel=0, rot=(84, 0, 0))
    pipe([(0.2 * math.cos(a), -0.275, 0.12 + 0.2 * math.sin(a)) for a in np.linspace(0, math.pi, 14)], 0.035, col('#b5573a', 0.7), smooth=False)
    box(0, -0.29, 0.115, 0.46, 0.1, 0.03, col('#8b8f99', 0.6), 0.008)
    cyl(0.13, 0.15, 0.36, 0.07, 0.18, col('#b5573a', 0.7))
    cyl(0.13, 0.15, 0.53, 0.055, 0.012, DARK(), bevel=0)


def _pizza(x, y, z, r, seed=0):
    cyl(x, y, z, r, 0.028, col('#d99a4e', 0.8, vary=0.2), bevel=0.012)
    cyl(x, y, z + 0.022, r * 0.85, 0.01, col('#f0b93f', 0.5, vary=0.25), bevel=0)
    for i in range(7):
        a, q = i * 2.4 + seed, r * 0.7 * math.sqrt((i + 0.4) / 7)
        cyl(x + q * math.cos(a), y + q * math.sin(a), z + 0.03, r * 0.17, 0.006, col('#c0341f', 0.5), bevel=0)
    for i in range(5):
        a, q = i * 2.0 + 1 + seed, r * 0.5
        ball(x + q * math.cos(a), y + q * math.sin(a), z + 0.036, r * 0.07, col('#4f8f3f', 0.6), detail=1)


@prop(0.8, 0.4, 0.3)
def pizzas():
    plinth(0.7, 0.32, 0.19)
    box(0, 0, 0.18, 0.8, 0.4, 0.035, SHELL(), 0.015)
    _pizza(-0.2, 0, 0.215, 0.165)
    _pizza(0.2, 0, 0.215, 0.165, 2)


@prop(0.5, 0.36, 0.5)
def console():
    """For when a room needs someone to be in charge of it."""
    plinth(0.5, 0.3, 0.2)
    box(0, 0.06, 0.19, 0.5, 0.16, 0.2, SHELL2(), 0.02)
    box(0, -0.045, 0.22, 0.42, 0.02, 0.14, glow('#58c9d8', 1.1), 0.004, (-28, 0, 0))
    for i in range(5): box(-0.15 + 0.075 * i, -0.095, 0.2, 0.04, 0.05, 0.02, (ORANGE(), SHELL(), YELLOW(), RED(), TEAL())[i], 0.005)


# ---------- tubes and the hub ----------

@prop(0.16, 0.16, 0.34, sym=4)
def extinguisher():
    cyl(0, 0, 0, 0.06, 0.02, TRIM())
    lathe([(0.05, 0.01), (0.058, 0.03), (0.058, 0.19), (0.03, 0.24), (0.018, 0.27), (0, 0.27)], RED())
    box(0, -0.01, 0.26, 0.03, 0.07, 0.02, DARK(), 0.005)
    pipe([(0, -0.03, 0.25), (0.04, -0.07, 0.18), (0.03, -0.065, 0.08)], 0.01, DARK())


@prop(0.6, 0.26, 0.32)
def shoerack():
    for s in (-1, 1): box(s * 0.28, 0, 0, 0.035, 0.24, 0.28, SHELL(), 0.01)
    for z in (0.04, 0.17): box(0, 0, z, 0.56, 0.22, 0.02, SHELL2(), 0.006)
    for k, z in enumerate((0.06, 0.19)):
        for i in range(3):
            c = col(('#c8452f', '#e0a33a', '#2c4370', '#6d4a33', '#39728c', '#f1ede4')[i + 3 * k], 0.6)
            for s in (-1, 1): ball(-0.18 + 0.18 * i + 0.035 * s, -0.01, z + 0.03, 0.036, c, (0.8, 2, 0.8), detail=3)


@prop(0.34, 0.34, 0.64)
def spacesuit():
    cyl(0, 0, 0, 0.12, 0.025, TRIM())
    cyl(0, 0.04, 0.02, 0.015, 0.45, STEEL())
    w = WHITE()
    for s in (-1, 1):
        pipe([(s * 0.05, 0, 0.24), (s * 0.055, 0, 0.09)], 0.045, w)
        pipe([(s * 0.09, 0, 0.4), (s * 0.145, -0.01, 0.31), (s * 0.13, -0.03, 0.22)], 0.036, w)
        ball(s * 0.13, -0.035, 0.2, 0.036, ORANGE(), detail=3)
    soft(0, 0, 0.21, 0.22, 0.16, 0.24, w, 4)
    box(0, 0.09, 0.22, 0.18, 0.08, 0.22, SHELL2(), 0.03)
    box(0, -0.085, 0.31, 0.1, 0.02, 0.06, ORANGE(), 0.006)
    ball(0, 0, 0.51, 0.095, w)
    ball(0, -0.03, 0.515, 0.08, col('#e8a83a', 0.05, 0.6, 0.05, 1), (1, 0.95, 0.75))


@prop(0.86, 0.86, 0.03, sym=4, flat=True)
def compass():
    """A mark on the floor of the hub: every direction goes somewhere."""
    cyl(0, 0, 0, 0.43, 0.012, col('#c9ccd0', 0.5), n=70, bevel=0.003)
    cyl(0, 0, 0.004, 0.385, 0.012, col('#e07b28', 0.5), n=70, bevel=0)
    cyl(0, 0, 0.008, 0.36, 0.012, col('#eceae4', 0.5), n=70, bevel=0)
    for i in range(4):
        a = math.radians(90 * i)
        t = [(-0.09, 0.1), (0, 0.3), (0.09, 0.1), (0, 0.15)]
        plate([(x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)) for x, y in t][::-1], 0.018, 0.004, TRIM())


@prop(0.86, 0.1, 0.16, sym=2)
def pipes():
    for y, z, r, m in ((0.02, 0.1, 0.032, COPPER()), (-0.02, 0.04, 0.026, STEEL())): pipe([(-0.43, y, z), (0.43, y, z)], r, m, smooth=False)
    for x in (-0.3, 0, 0.3): box(x, 0.01, 0, 0.04, 0.09, 0.14, TRIM(), 0.01)


# ---------- hatches. The wall is behind the middle of the footprint: a hatch faces out, down the screen ----------

def _collar(h=0.24, l=0.22):
    """A docking ring around an opening that leads down (-y), away from the room."""
    s = SHELL2()
    box(0, -l / 2, 0, 0.5, l, 0.025, TRIM(), 0.004)
    for t in (-1, 1):
        box(t * 0.255, -l / 2, 0, 0.07, l, h, s, 0.015)
        box(t * 0.255, -l + 0.01, 0, 0.09, 0.05, h + 0.02, YELLOW(), 0.012)


@prop(0.62, 0.52, 0.26, hatch=True)
def port():
    _collar()
    for i in range(4): box(0, -0.045 - 0.05 * i, 0.025, 0.36, 0.016, 0.006, YELLOW() if i % 2 else SHELL(), 0)
    for t in (-1, 1): ball(t * 0.255, -0.2, 0.275, 0.026, glow('#7fe9ff', 6), detail=3)


@prop(0.6, 0.3, 0.26, hatch=True)
def sill():
    box(0, 0, 0, 0.44, 0.2, 0.012, TRIM(), 0.003)
    for i in range(5): box(-0.16 + 0.08 * i, 0, 0.01, 0.03, 0.16, 0.006, col('#c9ccd0', 0.5), 0)
    for t in (-1, 1): box(t * 0.25, 0, 0, 0.055, 0.15, 0.25, SHELL2(), 0.015)
    for t in (-1, 1): ball(t * 0.25, 0, 0.255, 0.018, glow('#8dff9a', 4), detail=3)


@prop(0.6, 0.3, 0.26, hatch=True)
def shut():
    for t in (-1, 1): box(t * 0.25, 0, 0, 0.06, 0.15, 0.25, SHELL2(), 0.015)
    box(0, 0, 0, 0.46, 0.09, 0.235, col('#b8322b', 0.5), 0.012)
    for i in range(4): box(-0.165 + 0.11 * i, 0, 0.232, 0.05, 0.092, 0.006, YELLOW(), 0, (0, 0, 0))
    for t in (-1, 1): ball(t * 0.25, 0, 0.255, 0.026, glow('#ff3a2a', 6), detail=3)


# ---------- the crew: six people, facing four ways, standing and in two steps ----------

CREW = [dict(suit='#d9682a', hair='#5b3a24', skin='#e3b08a', hat='cap'), dict(suit='#3f74b5', hair='#1f1a1a', skin='#8a5a3c', hat='bun'),
        dict(suit='#3f8f5a', hair='#c98a3a', skin='#f0c8a4', hat='beard'), dict(suit='#e0b13a', hair='#8f9298', skin='#c98d63', hat='helmet'),
        dict(suit='#a63f4e', hair='#d8d2c8', skin='#e9bd98', hat='top'), dict(suit='#5a6478', hair='#a8462c', skin='#f0c8a4', hat='long')]


def person(suit, hair, skin, hat, step=0):
    c, s, h = col(suit, 0.8), col(skin, 0.7), col(hair, 0.9)
    for t in (-1, 1):
        f = step * t * 0.045
        pipe([(t * 0.032, 0, 0.13), (t * 0.034, -f, 0.03)], 0.03, col('#39404d', 0.8), smooth=False)
        ball(t * 0.036, -f - 0.014, 0.018, 0.032, DARK(), (0.9, 1.4, 0.6), detail=3)
        pipe([(t * 0.075, 0, 0.235), (t * 0.1, f * 0.5, 0.18), (t * 0.095, f * 1.2, 0.125)], 0.024, c)
        ball(t * 0.095, f * 1.2, 0.112, 0.023, s, detail=3)
    soft(0, 0, 0.1, 0.16, 0.115, 0.17, c, 3.2)
    box(0, 0, 0.125, 0.155, 0.11, 0.018, DARK(), 0.006)
    ball(0, 0, 0.33, 0.078, s)
    for t in (-1, 1): ball(t * 0.027, -0.072, 0.332, 0.0095, DARK(), detail=2)
    if hat == 'helmet':
        ball(0, 0, 0.335, 0.108, glass('#cfeaf5', 0.25))
        ring(0, 0, 0.26, 0.07, 0.016, WHITE(), n=30)
        ball(0, 0.02, 0.35, 0.08, h, (1, 0.95, 0.9), detail=3)
        box(0, 0.075, 0.13, 0.11, 0.06, 0.12, WHITE(), 0.02)
        return
    ball(0, 0.018, 0.352, 0.082, h, (1, 0.95, 0.88), lump=0.05)
    if hat == 'cap':
        cyl(0, 0.005, 0.365, 0.084, 0.05, col(suit, 0.7), 0.06)
        cyl(0, -0.055, 0.365, 0.06, 0.012, col(suit, 0.7))
    if hat == 'bun': ball(0, 0.045, 0.43, 0.04, h)
    if hat == 'beard':
        ball(0, -0.035, 0.295, 0.058, h, (1, 0.8, 0.9), lump=0.1)
        cyl(0, 0.005, 0.37, 0.088, 0.02, YELLOW(), bevel=0.006)
        ball(0, 0.005, 0.385, 0.07, YELLOW(), (1, 1, 0.75))
    if hat == 'top':
        cyl(0, 0.005, 0.385, 0.095, 0.012, DARK())
        cyl(0, 0.005, 0.39, 0.058, 0.085, DARK(), 0.062)
        ring(0, 0.005, 0.405, 0.06, 0.008, RED(), n=24)
    if hat == 'long': ball(0, 0.04, 0.29, 0.07, h, (1, 0.7, 1.4), lump=0.08)
