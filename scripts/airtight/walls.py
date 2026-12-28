"""The walls of Airtight's rooms and the frames of their hatches, as models. render.py walls photographs them.

A room's walls and hatches stand inside its own cells, their outside on the grid line, so two rooms back to back
never overlap and nothing sticks out.
Stations have any shape, so the walls come as a kit: for one cell, a side (solid, or with a doorway) and a post for an
inner corner; for a round room, the back and the front half of its ring, for every way of having hatches.
"""
import math
import re
from pathlib import Path

import bpy
import numpy as np
from PIL import Image

import studio

HERE = Path(__file__).parent
T = 0.1       # thickness of a wall, in cells
H = 0.26      # its height
DOOR = 0.25   # from the middle of a doorway to where the wall starts again
JAMB = 0.07   # width of a door frame, as of the posts of a hatch
TYPES = ('quarters', 'garden', 'tank', 'engine', 'reactor', 'tube')
SIDES = 'nesw'


def material(kind, tmp):
    """textures/wall-<type>.jpg, light and dark, in the colour of --wall-<type> in tokens.css. Tubes are grey."""
    tokens = (HERE / '../../src/styles/tokens.css').read_text()
    token, texture = ('wall-top', 'quarters') if kind == 'tube' else (f'wall-{kind}', kind)
    colour = np.array([int(c, 16) for c in re.search(rf'--{token}: #(\w\w)(\w\w)(\w\w)', tokens).groups()], float)
    grey = np.asarray(Image.open(HERE / f'textures/wall-{texture}.jpg').convert('L').resize((384, 384), Image.LANCZOS), float)
    light = np.clip(1 + (grey - grey.mean()) / grey.std() * (0.08 if kind == 'tube' else 0.22), 0.5, 1.45)[..., None]
    out = np.where(light < 1, colour * light, colour + (255 - colour) * (light - 1))
    path = f'{tmp}/wall-{kind}.png'
    Image.fromarray(out.round().astype(np.uint8)).save(path)
    m = bpy.data.materials.new(f'wall-{kind}')
    m.use_nodes = True
    nodes = m.node_tree.nodes
    p = nodes['Principled BSDF']
    p.inputs['Roughness'].default_value = 0.6
    i = nodes.new('ShaderNodeTexImage')
    i.image = bpy.data.images.load(path)
    m.node_tree.links.new(i.outputs['Color'], p.inputs['Base Color'])
    return m


def band(left, right, along, mat, z=0.0, h=H):
    """
    A wall between two lines of points, seen from above. `along`: how far along the wall each pair of points is, in
    cells, which is also where the material is read: it runs with the wall, straight or curved.
    """
    verts, faces, uvs = [], [], []

    def face(points, uv):
        faces.append(range(len(verts), len(verts) + 4))
        verts.extend(points)
        uvs.extend(uv)

    for i in range(len(left) - 1):
        (a, b), (c, d), u, v = (left[i], left[i + 1]), (right[i], right[i + 1]), along[i], along[i + 1]
        face([(*a, z + h), (*c, z + h), (*d, z + h), (*b, z + h)], [(u, 0), (u, T), (v, T), (v, 0)])
        face([(*a, z), (*b, z), (*b, z + h), (*a, z + h)], [(u, 0.5), (v, 0.5), (v, 0.5 + h), (u, 0.5 + h)])
        face([(*d, z), (*c, z), (*c, z + h), (*d, z + h)], [(v, 0.5), (u, 0.5), (u, 0.5 + h), (v, 0.5 + h)])
    for i, u in ((0, along[0]), (-1, along[-1])):
        a, c = left[i], right[i]
        ends = [(*a, z), (*c, z), (*c, z + h), (*a, z + h)]
        face(ends if i else ends[::-1], [(u, 0), (u + T, 0), (u + T, h), (u, h)])
    me = bpy.data.meshes.new('wall')
    me.from_pydata(verts, [], faces)
    layer = me.uv_layers.new()
    for loop, uv in zip(layer.data, uvs):
        loop.uv = uv
    me.materials.append(mat)
    o = bpy.data.objects.new('wall', me)
    studio.scene.collection.objects.link(o)
    o.parent = studio.root


def turned(x, y, side):
    """A point of the north side of a cell, moved to another side of it."""
    for _ in range(SIDES.index(side)):
        x, y = y, -x
    return x, y


def straight(side, a, b, mat):
    """Along one side of the cell around 0, 0, from a to b of the way from one corner to the other."""
    line = [(a, 0.5), (b, 0.5)]
    # A hair longer than the cell, so that no light shows between two pieces.
    line = [(x + (0.002 if i else -0.002) * (abs(x) > 0.499), y) for i, (x, y) in enumerate(line)]
    band([turned(x, y, side) for x, y in line], [turned(x, y - T, side) for x, y in line], [a, b], mat)


def block(x0, x1, y0, y1, side, mat, z=0.0, h=H + 0.025, bevel=0.012):
    """A box in a doorway of the north side of a cell, moved to another side of it."""
    studio.plate([turned(x, y, side) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))], z, h, mat, bevel)


def jamb(s, side, frame):
    x0, x1 = sorted((s * (DOOR - 0.01), s * (DOOR + JAMB)))
    # A hair proud of the wall: faces that lie on each other render black.
    block(x0, x1, 0.5 - T - 0.006, 0.5 + 0.002, side, frame)


def cell_side(side, door, mat, frame):
    if not door:
        straight(side, -0.5, 0.5, mat)
        return
    for s in (-1, 1):
        straight(side, *sorted((s * 0.5, s * DOOR)), mat)
        jamb(s, side, frame)


def post(mat):
    """In the north-east corner of a cell. art.js moves it to the others."""
    band([(0.5 - T, 0.5), (0.5, 0.5)], [(0.5 - T, 0.5 - T), (0.5, 0.5 - T)], [0.5 - T, 0.5], mat)


def hatch(state, side, props):
    """
    What is in a doorway, no thicker or higher than the wall around it: a shut door (blocked), a striped threshold
    under cyan lamps (open to space) or a plain one under green lamps (through to the next room).
    """
    y0, y1 = 0.5 - T, 0.5
    if state == 'shut':
        block(-DOOR, DOOR, y0 + 0.01, y1 - 0.01, side, studio.col('#b8322b', 0.5), h=H - 0.02)
        for i in range(4):
            x = -0.165 + 0.11 * i
            block(x - 0.025, x + 0.025, y0 + 0.008, y1 - 0.008, side, props.YELLOW(), H - 0.02, 0.008, 0)
    else:
        block(-DOOR, DOOR, y0, y1, side, props.TRIM(), h=0.012, bevel=0.003)
        for i in range(5):
            x = -0.16 + 0.08 * i
            stripe = studio.col('#c9ccd0', 0.5) if state == 'link' else props.YELLOW() if i % 2 == 0 else props.SHELL()
            block(x - 0.016, x + 0.016, y0 + 0.012, y1 - 0.012, side, stripe, 0.01, 0.006, 0)
    lamp = studio.glow(dict(open='#7fe9ff', link='#8dff9a', shut='#ff3a2a')[state], 5)
    for s in (-1, 1):
        x, y = turned(s * (DOOR + 0.03), 0.5 - T / 2, side)
        studio.ball(x, y, H + 0.03, 0.028, lamp, detail=3)


def ring(back, doors, mat, frame):
    """Half the wall of a round room, 3 cells across. doors: the sides that have a hatch."""
    R = 1.5
    centre = dict(n=90, e=0, s=270, w=180)
    cut = math.degrees(math.asin(DOOR / (R - T / 2)))
    lo, hi = (0, 180) if back else (180, 360)
    gaps = [(centre[d] + k - cut, centre[d] + k + cut) for d in doors for k in (-360, 0, 360)]
    spans, a = [], lo
    for g0, g1 in sorted(gaps):
        if g1 <= a or g0 >= hi:
            continue
        if g0 > a:
            spans.append((a, g0))
        a = g1
    if a < hi:
        spans.append((a, hi))
    # The material is repeated a whole number of times all the way round.
    around = round(2 * math.pi * (R - T / 2))
    for a0, a1 in spans:
        angles = np.linspace(a0, a1, max(2, int((a1 - a0) / 2) + 1))
        at = lambda r: [(r * math.cos(math.radians(d)), r * math.sin(math.radians(d))) for d in angles]
        band(at(R), at(R - T), [d / 360 * around for d in angles], mat)
    for d in doors:
        # The frame of a doorway reaches from the curve out to the grid line, where the hatch is.
        for t in (-1, 1):
            x0, x1 = sorted((t * (DOOR - 0.01), t * (DOOR + JAMB)))
            # Each half has the doorway on its own side, and of those at the sides the post in its half.
            if d in 'ns' and (d == 'n') != back or d in 'ew' and (turned(x0 + x1, 0, d)[1] > 0) != back:
                continue
            block(x0, x1, R - T - 0.04, R, d, frame)


def pieces():
    """
    Every picture of a kit of one type: name → footprint in cells and how to build it. A wall along the south or east
    side of a cell looks the same as one along the north or west, so there are only those: h and v. art.js moves them.
    """
    for way, side in (('h', 'n'), ('v', 'w')):
        yield f'side-{way}', 1, lambda mat, frame, side=side: cell_side(side, False, mat, frame)
        yield f'door-{way}', 1, lambda mat, frame, side=side: cell_side(side, True, mat, frame)
    yield 'post', 1, lambda mat, frame: post(mat)
    for half, sides in (('back', 'nwe'), ('front', 'swe')):
        for n in range(8):
            doors = ''.join(s for i, s in enumerate(sides) if n >> i & 1)
            name = f'{half}-{"".join(s for s in SIDES if s in doors)}'
            yield name, 3, lambda mat, frame, back=half == 'back', doors=doors: ring(back, doors, mat, frame)


def hatches():
    """What goes in the doorways, the same for every type: hatch-<state>-h and -v."""
    import props
    for state in ('open', 'link', 'shut'):
        for way, side in (('h', 'n'), ('v', 'w')):
            yield f'{state}-{way}', lambda state=state, side=side: hatch(state, side, props)
