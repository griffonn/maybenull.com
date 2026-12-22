"""Renders empire mode's pictures: a map and building sprites in the style of late-90s
strategy games. Like the art of that time, they are 3D models rendered ahead of time
from one fixed isometric camera, then cut down to 256 colors. All of it is modeled here.

    pip install bpy pillow numpy          # Blender as a Python module
    python scripts/set/render.py wide day out.png [--samples 64]
    python scripts/set/render.py building:temple night out.png

Views: wide and narrow (the home page's map, for big windows and phones),
strip (the clearing at the top of every other page), building:<name> (one building with
its shadow on a transparent background), ball (the burning shot that is the dot of the
"?"), icon:wood and icon:gold (the counters). wide and narrow also write out.json: where the
buildings, the "?" and the ball's stops are, in pixels from the middle of the top edge.
scripts/set/render_all.sh makes every picture the site uses.

x right, y away from the camera, z up. The camera looks down at 30 degrees, so a square
turned 45 degrees comes out twice as wide as it is high. PX pixels to the unit.
"""
import argparse
import json
import math
import os
import random

import bpy
import numpy as np
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from mathutils.geometry import tessellate_polygon

ap = argparse.ArgumentParser()
ap.add_argument("view")
ap.add_argument("mode", choices=["day", "night"])
ap.add_argument("out")
ap.add_argument("--samples", type=int, default=64)
ap.add_argument("--items", default="ziggurat,elders,granary,ring,market,colossus", help="buildings on the map, left to right")
ap.add_argument("--gone", action="store_true", help="render only the patch around the dot of the ?, without the dot")
args = ap.parse_args()
NIGHT = args.mode == "night"
PX = 60
HERE = os.path.dirname(os.path.abspath(__file__))
GLYPHS = json.load(open(os.path.join(HERE, "glyphs.json")))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
random.seed(4)
rng = np.random.default_rng(4)


# ---------- Materials ----------

def lin(h):
    """'#rrggbb' to linear RGBA."""
    v = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v], 1)


class Mat:
    """A few helpers around a node tree."""

    def __init__(self, name):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.bsdf = self.t.nodes["Principled BSDF"]
        self.pos = self.node("ShaderNodeTexCoord").outputs["Object"]

    def node(self, kind, inputs=None, **props):
        n = self.t.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            self.set(n.inputs[k], v)
        return n

    def set(self, sock, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, sock)
        else:
            sock.default_value = v

    def math(self, op, a, b=0.0, c=0.0):
        return self.node("ShaderNodeMath", {0: a, 1: b, 2: c}, operation=op).outputs[0]

    def noise(self, scale, detail=6.0, rough=0.55, distort=0.0, vec=None):
        n = self.node("ShaderNodeTexNoise", {"Vector": vec or self.pos, "Scale": scale, "Detail": detail, "Roughness": rough, "Distortion": distort})
        return n.outputs[0]

    def ramp(self, fac, stops):
        n = self.node("ShaderNodeValToRGB", {"Fac": fac})
        el = n.color_ramp.elements
        while len(el) < len(stops):
            el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position, e.color = p, (c if isinstance(c, tuple) else (c, c, c, 1))
        return n.outputs[0]

    def mix(self, fac, a, b, blend="MIX"):
        n = self.node("ShaderNodeMix", data_type="RGBA", blend_type=blend)
        for s, v in ((n.inputs[0], fac), (n.inputs[6], a), (n.inputs[7], b)):
            self.set(s, v)
        return n.outputs[2]

    def bump(self, height, strength, distance, normal=None):
        n = self.node("ShaderNodeBump", {"Height": height, "Strength": strength, "Distance": distance})
        if normal:
            self.set(n.inputs["Normal"], normal)
        return n.outputs[0]

    def done(self, **inputs):
        for k, v in inputs.items():
            self.set(self.bsdf.inputs[k.replace("_", " ")], v)
        return self.m


def shade(c, k):
    return (*[min(1, x * k) for x in c[:3]], 1)


def grain(m, col, amount=0.22, scale=30):
    """Hard speckle, so surfaces don't turn to plastic at this size."""
    return m.mix(amount, col, m.ramp(m.noise(scale, 3, 0.7), [(0.35, 0.0), (0.65, 1.0)]), "OVERLAY")


def rough(name, color, scale=3.0, vary=0.28):
    m, c = Mat(name), lin(color)
    col = m.mix(m.ramp(m.noise(scale, 6, 0.65), [(0.3, 0.0), (0.7, 1.0)]), shade(c, 1 - vary), shade(c, 1 + vary))
    n = m.bump(m.noise(scale * 4, 6, 0.65), 0.6, 0.05)
    return m.done(Base_Color=grain(m, col), Roughness=0.95, Normal=n, Specular_IOR_Level=0.15)


def masonry(name, color, w=0.34, h=0.17, joint="#4a3d2c", vary=0.24, gap=0.05):
    """Courses of cut stone, on every upright face."""
    m, c = Mat(name), lin(color)
    p = m.node("ShaderNodeSeparateXYZ", {0: m.pos}).outputs
    nrm = m.node("ShaderNodeSeparateXYZ", {0: m.node("ShaderNodeTexCoord").outputs["Normal"]}).outputs
    row = m.math("DIVIDE", m.math("ADD", p[2], 20.0), h)
    shift = m.math("MULTIPLY", m.math("MODULO", m.math("FLOOR", row), 2.0), 0.5)
    top = m.math("GREATER_THAN", m.math("ABSOLUTE", nrm[2]), 0.72)
    # Along the wall: x + y runs along either wall direction well enough, even around a drum.
    along = m.mix(m.math("GREATER_THAN", m.math("ABSOLUTE", nrm[0]), 0.72), p[0], p[1])
    u = m.math("ADD", m.math("DIVIDE", m.math("ADD", along, 20.0), w), shift)
    v = m.node("ShaderNodeMix", {0: top, 2: row, 3: m.math("DIVIDE", m.math("ADD", p[1], 20.0), w)}, data_type="FLOAT").outputs[0]
    eu = m.math("ABSOLUTE", m.math("SUBTRACT", m.math("FRACT", u), 0.5))
    ev = m.math("ABSOLUTE", m.math("SUBTRACT", m.math("FRACT", v), 0.5))
    line = m.math("MAXIMUM", m.math("GREATER_THAN", eu, 0.5 - gap), m.math("GREATER_THAN", ev, 0.5 - gap * w / h))
    cell = m.node("ShaderNodeCombineXYZ", {0: m.math("FLOOR", u), 1: m.math("FLOOR", v)}).outputs[0]
    tone = m.node("ShaderNodeTexWhiteNoise", {"Vector": cell}, noise_dimensions="3D").outputs["Value"]
    col = m.mix(tone, shade(c, 1 - vary), shade(c, 1 + vary))
    col = m.mix(m.ramp(m.noise(1.8, 6, 0.65), [(0.45, 0.0), (0.8, 0.45)]), col, shade(c, 0.6))
    col = m.mix(line, grain(m, col, 0.25), lin(joint))
    n = m.bump(m.math("SUBTRACT", 1.0, line), 0.9, 0.03)
    return m.done(Base_Color=col, Roughness=0.92, Normal=n, Specular_IOR_Level=0.2)


def stripes(name, a, b, axis, width, bump=0.05):
    """Rows of something: roof tiles, thatch, planks, furrows."""
    m = Mat(name)
    p = m.node("ShaderNodeSeparateXYZ", {0: m.pos}).outputs[axis]
    wob = m.math("MULTIPLY", m.math("SUBTRACT", m.noise(6, 3), 0.5), width * 0.7)
    f = m.math("FRACT", m.math("DIVIDE", m.math("ADD", m.math("ADD", p, 20.0), wob), width))
    ridge = m.math("SUBTRACT", 1.0, m.math("MULTIPLY", m.math("ABSOLUTE", m.math("SUBTRACT", f, 0.5)), 2.0))
    col = m.mix(ridge, lin(b), lin(a))
    col = m.mix(m.ramp(m.noise(2.2, 6, 0.7), [(0.4, 0.0), (0.7, 0.35)]), col, shade(lin(b), 0.75))
    return m.done(Base_Color=grain(m, col, 0.3), Roughness=0.95, Normal=m.bump(ridge, 1.0, bump), Specular_IOR_Level=0.1)


def plain(name, color, roughness=0.8, metallic=0.0, glow=None):
    m = Mat(name)
    m.done(Base_Color=grain(m, lin(color), 0.15), Roughness=roughness, Metallic=metallic, Specular_IOR_Level=0.3)
    if glow:
        m.done(Emission_Color=lin(glow[0]), Emission_Strength=glow[1])
    return m.m


def lava(name):
    """The burning shot: dark crust, bright cracks."""
    m = Mat(name)
    k = m.ramp(m.math("ABSOLUTE", m.math("SUBTRACT", m.noise(5, 5, 0.6, 1.0), 0.5)), [(0.0, 1.0), (0.09, 0.0)])
    m.done(Base_Color=lin("#e8480c"), Roughness=0.7, Emission_Color=m.mix(k, lin("#f04a08"), lin("#ffd040")))
    return m.done(Emission_Strength=m.math("ADD", 0.55, m.math("MULTIPLY", k, 1.0)))


def foliage(name, a, b):
    m = Mat(name)
    r = m.node("ShaderNodeNewGeometry").outputs["Random Per Island"]
    o = m.node("ShaderNodeObjectInfo").outputs["Random"]
    col = m.mix(r, lin(a), lin(b))
    col = m.mix(m.math("MULTIPLY", o, 0.35), col, shade(lin(a), 0.6))
    return m.done(Base_Color=col, Roughness=0.8, Specular_IOR_Level=0.1)


def terrain(shore):
    """Grass in diamond tiles, worn to dirt in places, then sand, then water.
    shore(m, x, y) gives a height-like value: land above 0.10, sand down to 0, water below."""
    m = Mat("terrain")
    p = m.node("ShaderNodeSeparateXYZ", {0: m.pos}).outputs
    s = math.sqrt(0.5)
    u = m.math("MULTIPLY", m.math("ADD", p[0], p[1]), s)
    v = m.math("MULTIPLY", m.math("SUBTRACT", p[1], p[0]), s)
    tile = m.node("ShaderNodeCombineXYZ", {0: m.math("FLOOR", u), 1: m.math("FLOOR", v)}).outputs[0]
    tone = m.node("ShaderNodeTexWhiteNoise", {"Vector": tile}, noise_dimensions="3D").outputs["Value"]
    grass = m.mix(m.ramp(m.noise(0.5, 4), [(0.35, 0.0), (0.65, 1.0)]), lin("#4f7a24"), lin("#74992f"))
    grass = m.mix(m.math("MULTIPLY", tone, 0.28), grass, lin("#3c651c"))
    tuft = m.noise(16, 4, 0.75)
    grass = m.mix(m.ramp(tuft, [(0.5, 0.0), (0.62, 0.75)]), grass, lin("#2f5214"))
    grass = m.mix(m.ramp(m.noise(21, 4, 0.75), [(0.58, 0.0), (0.68, 0.7)]), grass, lin("#a9bf4a"))
    dirt = m.mix(m.ramp(m.noise(14, 5, 0.7), [(0.35, 0.0), (0.65, 1.0)]), lin("#8f6b37"), lin("#c39a58"))
    worn = m.math("ADD", m.noise(0.42, 3), m.math("MULTIPLY", m.math("SUBTRACT", m.noise(9, 4, 0.8), 0.5), 0.22))
    land = m.mix(m.ramp(worn, [(0.585, 0.0), (0.62, 1.0)]), grass, dirt)
    h = m.math("ADD", shore(m, p[0], p[1]), m.math("MULTIPLY", m.math("SUBTRACT", m.noise(1.4, 7, 0.65), 0.5), 0.3))
    sand = m.mix(m.ramp(m.noise(18, 4, 0.7), [(0.35, 0.0), (0.65, 1.0)]), lin("#d3b070"), lin("#ecd49a"))
    col = m.mix(m.math("GREATER_THAN", h, 0.1), sand, land)
    wave = m.node("ShaderNodeMapping", {"Vector": m.pos, "Scale": (1.0, 2.6, 1.0)}).outputs[0]
    water = m.mix(m.ramp(h, [(0.0, 1.0), (0.0, 1.0)]), lin("#1f5f9e"), lin("#2f86b4"))
    water = m.mix(m.ramp(m.noise(2.6, 6, 0.65, 0.6, wave), [(0.48, 0.0), (0.62, 0.8)]), water, lin("#4aa3cb"))
    water = m.mix(m.ramp(m.noise(5.5, 5, 0.7, 0.6, wave), [(0.63, 0.0), (0.68, 0.9)]), water, lin("#bfe3ea"))
    foam = m.math("MULTIPLY", m.math("GREATER_THAN", h, -0.035), 0.8)
    col = m.mix(m.math("LESS_THAN", h, 0.0), col, m.mix(foam, water, lin("#dff0ee")))
    n = m.bump(tuft, 0.5, 0.06)
    return m.done(Base_Color=col, Roughness=0.95, Normal=n, Specular_IOR_Level=0.05)


FIRE = ("#ffb040", 6.0)
M = {
    "sand": masonry("sandstone", "#d2ab68"),
    "limestone": masonry("limestone", "#e4d6b4", 0.4, 0.2, "#8a7654", 0.14),
    "gray": masonry("gray stone", "#9a958a", 0.3, 0.16, "#45413a"),
    "letters": masonry("letter stone", "#efe3c2", 0.3, 0.185, "#8a7450", 0.13, 0.045),
    "paving": masonry("paving", "#b9a67e", 0.5, 0.5, "#6d5c3e", 0.2, 0.035),
    "rock": rough("rock", "#8d887c", 2.5),
    "goldore": rough("gold ore", "#e8b322", 4, 0.4),
    "plaster": rough("plaster", "#eadfc4", 1.6, 0.12),
    "brown": rough("brown stone", "#a9784a"),
    "marble": rough("marble", "#efe9da", 2.0, 0.1),
    "roof": stripes("clay tiles", "#d8693a", "#8f3517", 0, 0.12, 0.06),
    "thatch": stripes("thatch", "#d9b45c", "#8d6a2a", 0, 0.07, 0.04),
    "planks": stripes("planks", "#9a6b3a", "#573816", 0, 0.12, 0.04),
    "crop": stripes("wheat rows", "#e0bd4c", "#7a5a26", 0, 0.21, 0.16),
    "soil": rough("soil", "#7d5a30", 8),
    "wood": rough("wood", "#6e4a26", 6),
    "blue": plain("player blue", "#1f56d8"),
    "red": plain("player red", "#c9281c"),
    "bronze": plain("bronze", "#d79a35", 0.35, 0.9),
    "ember": plain("ember stone", "#f2540e", 0.6, 0, ("#ff5a0a", 0.55 if NIGHT else 0.12)),
    "shot": lava("shot"),
    "fire": plain("fire", "#ff9a20", 1, 0, FIRE),
    "dark": plain("dark", "#1c140c", 1),
    "lit": plain("lit window", "#ffb040", 1, 0, ("#ffb040", 2.2)) if NIGHT else plain("window", "#2a1d10", 1),
    "skin": plain("skin", "#c98a5a"),
    "linen": plain("linen", "#e8dcc0"),
    "wool": rough("wool", "#f0ead9", 12, 0.12),
    "oak": foliage("oak", "#244d14", "#6d9a30"),
    "pine": foliage("pine", "#143a1c", "#3d7434"),
    "palm": foliage("palm", "#3a6a1c", "#8fb43c"),
    "berry": plain("berry", "#c92a20", 0.4),
}


# ---------- Shapes ----------

def link(ob, parent=None):
    scene.collection.objects.link(ob)
    ob.parent = parent
    return ob


def mesh(name, verts, faces, mat, parent=None, smooth=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.materials.append(M[mat])
    if smooth:
        me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    return link(bpy.data.objects.new(name, me), parent)


def bevel(ob, width, segments=3):
    b = ob.modifiers.new("bevel", "BEVEL")
    b.width, b.segments, b.limit_method, b.angle_limit = width, segments, "ANGLE", math.radians(40)
    b.harden_normals = False
    return ob


def box(w, d, h, mat, x=0.0, y=0.0, z=0.0, parent=None, r=0.014):
    """z is the bottom."""
    a, b = w / 2, d / 2
    v = [(sx * a, sy * b, sz * h) for sz in (0, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    ob = mesh("box", v, f, mat, parent)
    ob.location = (x, y, z)
    return bevel(ob, min(r, w / 4, d / 4, h / 4))


def lathe(profile, mat, x=0.0, y=0.0, z=0.0, parent=None, seg=96):
    """Turn a profile [(radius, height), …] around z."""
    v, f = [], []
    for r, h in profile:
        v += [(r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), h) for k in range(seg)]
    for i in range(len(profile) - 1):
        for k in range(seg):
            j = (k + 1) % seg
            f.append((i * seg + k, i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k))
    f += [tuple(range(seg))[::-1], tuple(range((len(profile) - 1) * seg, len(profile) * seg))]
    ob = mesh("lathe", v, f, mat, parent, True)
    ob.data.set_sharp_from_angle(angle=math.radians(35))
    ob.location = (x, y, z)
    return ob


def drum(r, h, mat, x=0.0, y=0.0, z=0.0, parent=None, r2=None, e=0.014):
    r2 = r if r2 is None else r2
    if r2 < 0.02:
        return lathe([(r - e, 0), (r, e), (0.004, h)], mat, x, y, z, parent)
    return lathe([(r - e, 0), (r - e * 0.3, e * 0.3), (r, e), (r2, h - e), (r2 - e * 0.3, h - e * 0.3), (r2 - e, h)], mat, x, y, z, parent)


def sphere(r, mat, x=0.0, y=0.0, z=0.0, parent=None):
    n = 48
    ob = lathe([(max(0.0005, r * math.sin(math.pi * i / n)), -r * math.cos(math.pi * i / n)) for i in range(n + 1)], mat, x, y, z, parent)
    ob.data.polygons.foreach_set("use_smooth", [True] * len(ob.data.polygons))
    return ob


def arc(cx, cz, r, a0, a1, n=48):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]


def inset(loop, r):
    """Move a loop toward the solid by r. The solid is on the left of the direction of travel."""
    out = []
    for k, p in enumerate(loop):
        a, b = Vector(loop[k - 1]), Vector(loop[(k + 1) % len(loop)])
        q = Vector(p)
        d0, d1 = (q - a).normalized(), (b - q).normalized()
        n0, n1 = Vector((-d0.y, d0.x)), Vector((-d1.y, d1.x))
        m = (n0 + n1).normalized()
        out.append(tuple(q + m * (r / max(0.35, m.dot(n0)))))
    return out


def prism(outline, depth, mat, x=0.0, y=0.0, z=0.0, parent=None, holes=(), r=0.014, side=None):
    """An outline in (x, z), pulled along y and centered on it, with rounded edges."""
    loops = []
    for pts in (outline, *holes):
        keep = [tuple(p) for k, p in enumerate(pts) if math.dist(p, pts[k - 1]) > 1e-3]
        area2 = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(keep, keep[1:] + keep[:1]))
        loops.append(keep if (area2 > 0) == (not loops) else keep[::-1])  # outline counterclockwise, holes clockwise
    # Rings from the front face to the back: inset at the faces, full size in between.
    h = depth / 2
    turn = [(r * (1 - math.sin(a)), r * (1 - math.cos(a))) for a in np.linspace(0, math.pi / 2, 4)]
    rings = [(i, -h + d) for i, d in turn] + [(i, h - d) for i, d in turn[::-1]]
    v, starts = [], []
    for i, dy in rings:
        for loop in loops:
            starts.append(len(v))
            v += [(px, dy, pz) for px, pz in (inset(loop, i) if i > 1e-6 else loop)]
    n = len(v) // len(rings)
    face = [(a, c) for a, _, c in v[:n]]
    f = []
    for t in tessellate_polygon([[Vector((*q, 0)) for q in inset(loop, r)] for loop in loops]):
        a, b, c = (face[k] for k in t)
        if (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 0:
            t = t[::-1]
        f += [tuple(t), tuple(k + n * (len(rings) - 1) for k in t[::-1])]
    caps = len(f)
    for i in range(len(rings) - 1):
        for li, loop in enumerate(loops):
            s0, s1 = starts[i * len(loops) + li], starts[(i + 1) * len(loops) + li]
            for k in range(len(loop)):
                j = (k + 1) % len(loop)
                f.append((s0 + j, s0 + k, s1 + k, s1 + j))
    ob = mesh("prism", v, f, mat, parent, True)
    if side:
        ob.data.materials.append(M[side])
        ob.data.polygons.foreach_set("material_index", [0] * caps + [1] * (len(f) - caps))
    ob.data.set_sharp_from_angle(angle=math.radians(35))
    # Flat faces shade flat, whatever their neighbors do.
    w = ob.modifiers.new("normals", "WEIGHTED_NORMAL")
    w.keep_sharp = True
    ob.location = (x, y, z)
    return ob


U = 1 / 500  # font units to meters
STEP = GLYPHS["advance"] * U
DEPTH = 0.5


def letter(ch, mat, side, x, y, z):
    loops = []
    for contour in GLYPHS["glyphs"][ch]:
        pts = []
        for op, *v in contour:
            p = [(v[i] * U, v[i + 1] * U) for i in range(0, len(v), 2)]
            if op in "ML":
                pts.append(p[0])
                continue
            ctrl = [pts[-1], *p]
            for t in np.linspace(0, 1, 13)[1:]:
                q = ctrl
                while len(q) > 1:  # de Casteljau
                    q = [tuple(a[k] + t * (b[k] - a[k]) for k in (0, 1)) for a, b in zip(q, q[1:])]
                pts.append(q[0])
        loops.append(pts)
    return prism(loops[0], DEPTH, mat, x, y + DEPTH / 2, z, None, loops[1:], 0.014, side)


def cone(r, h, mat, x=0.0, y=0.0, z=0.0, parent=None, seg=96):
    return lathe([(r, 0), (r, 0.02), (0.004, h)], mat, x, y, z, parent, seg)


def gable(w, d, h, mat, z, parent, over=0.12, gablemat="plaster", x=0.0, y=0.0):
    """A pitched roof; the ridge runs along x."""
    a, b, t = w / 2 + over, d / 2 + over, 0.07
    for s in (-1, 1):
        v = [(-a, s * b, 0), (a, s * b, 0), (a, 0, h), (-a, 0, h), (-a, s * b, t), (a, s * b, t), (a, 0, h + t), (-a, 0, h + t)]
        f = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (3, 0, 4, 7)]
        mesh("roof", v, f, mat, parent).location = (x, y, z)
    k = 1 - over / b
    mesh("gable", [(-w / 2, -d / 2, 0), (-w / 2, d / 2, 0), (-w / 2, 0, h * k), (w / 2, -d / 2, 0), (w / 2, d / 2, 0), (w / 2, 0, h * k)], [(0, 1, 2), (3, 4, 5)], gablemat, parent).location = (x, y, z)


def lamp(x, y, z, watts, parent=None, r=0.08):
    if NIGHT:
        l = bpy.data.lights.new("lamp", "POINT")
        l.energy, l.color, l.shadow_soft_size = watts, lin("#ffb25a")[:3], r
        link(bpy.data.objects.new("lamp", l), parent).location = (x, y, z)


def torch(x, y, z, parent=None):
    drum(0.035, 0.42, "wood", x, y, z, parent)
    drum(0.07, 0.07, "bronze", x, y, z + 0.4, parent)
    if NIGHT:
        cone(0.075, 0.22, "fire", x, y, z + 0.46, parent, 12)
        lamp(x, y, z + 0.75, 16, parent)


def flag(x, y, z, parent, color="blue", h=0.55):
    drum(0.018, h, "wood", x, y, z, parent)
    v, f, n = [], [], 8
    for i in range(n + 1):
        w = 0.05 * math.sin(i * 1.1)
        v += [(0.36 * i / n, w, 0), (0.36 * i / n, w, 0.2)]
    for i in range(n):
        f.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
    ob = mesh("flag", v, f, color, parent, True)
    ob.location, ob.rotation_euler = (x, y, z + h - 0.21), (0, 0, -math.pi / 4)


# ---------- Buildings: on a footprint about 2 by 2, walls along x and y; the map turns
# them 45 degrees, so you see the -x... and -y sides. Return where the shot lands. ----------

def ziggurat(g):
    """Five steps, for the Muon post."""
    for i in range(5):
        w = 2.1 - i * 0.38
        box(w, w, 0.3, "sand" if i % 2 == 0 else "limestone", 0, 0, i * 0.3, g, 0.012)
    for i in range(15):  # the stair up the front left side
        box(0.44, 0.09, 0.1 * (i + 1), "limestone", 0, -1.2 + i * 0.062, 0, g, 0.004)
    box(0.34, 0.34, 0.26, "plaster", 0, 0, 1.5, g)
    box(0.44, 0.44, 0.07, "blue", 0, 0, 1.76, g)
    for x in (-0.36, 0.36):
        torch(x, -1.12, 0, g)
    return (0, 0, 1.83)


def elders(g):
    """Two stone heads, one older: which? For the pairwise post."""
    box(2.05, 2.05, 0.1, "paving", 0, 0, 0, g)

    def one(x, y, k, mat, beard):
        box(0.72 * k, 0.72 * k, 0.3 * k, "sand", x, y, 0.1, g)
        z = 0.1 + 0.3 * k
        lathe([(0.27 * k, 0), (0.33 * k, 0.22 * k), (0.35 * k, 0.6 * k), (0.31 * k, 0.86 * k), (0.2 * k, 1.0 * k), (0.02, 1.05 * k)], mat, x, y, z, g, 10)
        r = 0.31 * k
        turn = link(bpy.data.objects.new("face", None), g)
        turn.location, turn.rotation_euler = (x, y, z), (0, 0, -math.pi / 4)
        box(0.52 * k, 0.12 * k, 0.09 * k, mat, 0, -r, 0.68 * k, turn)  # brow
        box(0.12 * k, 0.16 * k, 0.3 * k, mat, 0, -r - 0.05 * k, 0.4 * k, turn)  # nose
        box(0.24 * k, 0.1 * k, 0.05 * k, "dark", 0, -r + 0.0, 0.27 * k, turn)
        for s in (-1, 1):
            box(0.12 * k, 0.05 * k, 0.07 * k, "dark", s * 0.14 * k, -r - 0.01 * k, 0.58 * k, turn)
        if beard:
            box(0.32 * k, 0.16 * k, 0.24 * k, "marble", 0, -r + 0.01, -0.02, turn)
        drum(0.37 * k, 0.12 * k, "blue" if beard else "red", x, y, z + 0.86 * k, g)
        return z + 1.05 * k

    one(-0.48, 0.48, 0.86, "brown", False)
    top = one(0.36, -0.36, 1.22, "gray", True)
    return (0.36, -0.36, top)


def granary(g):
    """Everything counted, then sorted: four rising bins of grain. For the CAFS post."""
    box(2.1, 2.1, 0.12, "paving", 0, 0, 0, g)
    for k, n in enumerate((2, 3, 5, 8)):
        x, y = -0.66 + k * 0.44, 0.66 - k * 0.44
        h = n * 0.17
        drum(0.31, h, "plaster" if k % 2 else "sand", x, y, 0.12, g)
        for i in range(n):
            drum(0.325, 0.035, "wood", x, y, 0.12 + i * 0.17 + 0.13, g, e=0.006)
        cone(0.39, 0.3, "thatch", x, y, 0.12 + h, g)
    for x, y in ((-0.62, -0.55), (-0.45, -0.75), (-0.75, -0.8), (-0.8, -0.35)):
        sphere(0.13, "linen", x, y, 0.2, g)  # sacks
    return (0.66, -0.66, 0.12 + 8 * 0.17 + 0.3)


def ring(g):
    """The empty set as a wonder: a stone ring with a stair for a slash. For "Why maybenull"."""
    box(2.0, 2.0, 0.16, "paving", 0, 0, 0, g)
    turn = link(bpy.data.objects.new("turn", None), g)
    turn.rotation_euler = (0, 0, -math.pi / 4)
    box(1.7, 0.75, 0.2, "sand", 0, 0, 0.16, turn)
    prism(arc(0, 0, 0.88, 0, 357, 80), 0.42, "limestone", 0, 0, 1.2, turn, [arc(0, 0, 0.56, 0, 357, 80)], 0.02, "sand")
    for i in range(9):
        t = i / 4 - 1
        box(0.24, 0.56, 0.22, "brown", t * 0.7, 0, 1.2 + t * 0.84 - 0.11, turn, 0.008)
    for x in (-0.75, 0.75):
        torch(x, -0.55, 0.16, turn)
    return (0, 0, 2.08)


def market(g):
    """A town hall with a face in every window. For /faces/."""
    box(2.05, 2.05, 0.1, "paving", 0, 0, 0, g)
    box(1.7, 1.3, 1.0, "plaster", 0, 0.12, 0.1, g)
    box(1.76, 1.36, 0.16, "gray", 0, 0.12, 0.1, g)
    gable(1.7, 1.3, 0.62, "roof", 1.1, g, y=0.12)
    colors = ("red", "blue", "bronze")
    for r in range(2):
        for c in range(3):
            x, z = (c - 1) * 0.52, 0.34 + r * 0.4
            box(0.3, 0.06, 0.3, "lit", x, -0.53, z, g)
            box(0.36, 0.08, 0.04, "wood", x, -0.55, z - 0.03, g)
            sphere(0.075, "skin", x, -0.6, z + 0.19, g)
            box(0.18, 0.08, 0.09, colors[(c + r) % 3], x, -0.6, z + 0.01, g)
    for y in (-0.15, 0.4):
        box(0.06, 0.28, 0.4, "lit", -0.85, y, 0.5, g)
        box(0.06, 0.28, 0.4, "lit", 0.85, y, 0.5, g)
    flag(-0.7, 0.12, 1.75, g)
    lamp(0, -1.0, 0.6, 14, g)
    return (0.1, 0.12, 1.8)


def colossus(g):
    """One big head, half of it still scaffolding. For /gmr/."""
    box(1.9, 1.9, 0.12, "paving", 0, 0, 0, g)
    box(1.1, 1.1, 0.34, "sand", 0, 0, 0.12, g)
    lathe([(0.34, 0), (0.42, 0.25), (0.47, 0.75), (0.42, 1.12), (0.26, 1.34), (0.02, 1.4)], "rock", 0, 0, 0.46, g, 12)
    turn = link(bpy.data.objects.new("face", None), g)
    turn.location, turn.rotation_euler = (0, 0, 0.46), (0, 0, -math.pi / 4)
    box(0.66, 0.16, 0.12, "rock", 0, -0.4, 0.88, turn)
    box(0.15, 0.22, 0.4, "rock", 0, -0.47, 0.5, turn)
    box(0.3, 0.12, 0.06, "dark", 0, -0.42, 0.33, turn)
    for s in (-1, 1):
        box(0.16, 0.08, 0.09, "dark", s * 0.19, -0.42, 0.76, turn)
    for x in (0.12, 0.62):  # scaffolding on the right half
        for y in (-0.66, 0.5):
            drum(0.025, 1.75, "wood", x, y, 0, turn)
    for z in (0.3, 0.85, 1.4):
        box(0.62, 0.22, 0.04, "planks", 0.38, -0.66, z, turn)
        box(0.04, 1.2, 0.04, "wood", 0.64, -0.08, z, turn)
    return (0, 0, 1.88)


def workshop(g):
    """Timber, blocks and a crane. For the design system."""
    box(2.05, 2.05, 0.08, "soil", 0, 0, 0, g)
    for x in (-0.75, 0.35):
        for y in (-0.1, 0.8):
            box(0.09, 0.09, 0.85, "wood", x, y, 0.08, g)
    gable(1.15, 0.95, 0.42, "thatch", 0.92, g, 0.16, "planks", -0.2, 0.35)
    box(1.0, 0.1, 0.7, "planks", -0.2, 0.75, 0.08, g)
    for i, (x, y, z, m) in enumerate(((-0.6, -0.62, 0, "sand"), (-0.2, -0.62, 0, "limestone"), (-0.4, -0.62, 0.3, "gray"), (0.3, -0.7, 0, "brown"))):
        box(0.36, 0.34, 0.3, m, x, y, 0.08 + z, g)
    drum(0.05, 1.7, "wood", 0.75, -0.2, 0.08, g)
    arm = box(1.0, 0.07, 0.07, "wood", 0.45, -0.38, 1.66, g)
    arm.rotation_euler = (0, 0, 0.5)
    drum(0.01, 0.75, "linen", 0.06, -0.58, 0.9, g)
    box(0.24, 0.24, 0.22, "limestone", 0.06, -0.58, 0.7, g)
    lamp(0, 0.1, 0.7, 14, g)
    return (-0.2, 0.35, 1.45)


def gate(g):
    """A triumphal arch. Spare."""
    box(2.0, 1.3, 0.1, "paving", 0, 0, 0, g)
    pts = [(-0.85, 0), (-0.85, 1.5), (0.85, 1.5), (0.85, 0), (0.38, 0), *arc(0, 0.72, 0.38, 0, 180, 24), (-0.38, 0)]
    prism(pts, 0.8, "limestone", 0, 0, 0.1, g, r=0.012)
    box(1.84, 0.94, 0.12, "sand", 0, 0, 1.6, g)
    box(1.4, 0.7, 0.26, "sand", 0, 0, 1.72, g)
    box(1.0, 0.03, 0.12, "blue", 0, -0.36, 1.79, g)
    lamp(0, 0, 0.5, 10, g)
    return (0, 0, 1.98)


def tower(g):
    """A watch tower. Spare."""
    box(1.4, 1.4, 0.14, "gray", 0, 0, 0, g)
    box(0.95, 0.95, 1.4, "gray", 0, 0, 0.14, g)
    box(1.18, 1.18, 0.14, "planks", 0, 0, 1.54, g)
    for a in range(4):
        for b in range(4):
            if a in (0, 3) or b in (0, 3):
                box(0.2, 0.2, 0.22, "gray", -0.48 + a * 0.32, -0.48 + b * 0.32, 1.68, g)
    box(0.24, 0.04, 0.42, "wood", 0, -0.48, 0.14, g)
    for z in (0.75, 1.15):
        box(0.1, 0.04, 0.22, "lit", 0, -0.48, z, g)
        box(0.04, 0.1, 0.22, "lit", -0.48, 0, z, g)
    flag(0, 0, 1.68, g, h=0.8)
    if NIGHT:
        torch(0.3, -0.3, 1.68, g)
    return (0, 0, 1.9)


BUILDINGS = dict(granary=granary, ziggurat=ziggurat, elders=elders, ring=ring, market=market, colossus=colossus, workshop=workshop, gate=gate, tower=tower)


def building(name, x=0.0, y=0.0, z=0.0):
    g = link(bpy.data.objects.new(name, None))
    top = BUILDINGS[name](g)
    g.location, g.rotation_euler = (x, y, z), (0, 0, math.pi / 4)
    bpy.context.view_layer.update()
    return g, g.matrix_world @ Vector(top)


# ---------- The rest of the map ----------

def spray(center, normal, size, n, spread):
    """Small leaf triangles facing about along their normals."""
    nn = normal + rng.normal(0, spread, normal.shape)
    nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    a = np.cross(nn, rng.normal(0, 1, nn.shape))
    a /= np.linalg.norm(a, axis=1, keepdims=True)
    b = np.cross(nn, a)
    return np.stack([center - a * size, center + a * size, center + b * size * 1.6], 1).reshape(-1, 3)


def make_tree(kind):
    parts = []
    if kind == "oak":
        for _ in range(9):
            c = np.array([*rng.normal(0, 0.24, 2), 0.85 + rng.normal(0, 0.2)])
            d = rng.normal(0, 1, (330, 3))
            d /= np.linalg.norm(d, axis=1, keepdims=True)
            parts.append(spray(c + d * 0.3, d, 0.05, 330, 0.4))
        trunk = (0.06, 0.7)
    elif kind == "pine":
        t = rng.random(2600) ** 0.7
        a = rng.random(2600) * 2 * np.pi
        r = (1 - t) * 0.46 * (0.72 + 0.28 * np.abs(np.sin(t * 17))) + 0.015
        c = np.stack([r * np.cos(a), r * np.sin(a), 0.3 + t * 1.6], 1)
        parts.append(spray(c, np.stack([np.cos(a), np.sin(a), np.full_like(a, 0.7)], 1), 0.045, 2600, 0.3))
        trunk = (0.05, 0.4)
    else:
        for k in range(11):
            a, L = k * 2 * np.pi / 11 + rng.normal(0, 0.15), 0.62 + rng.random() * 0.15
            t = np.repeat(np.linspace(0.05, 1, 26), 2)
            side = np.tile([-1, 1], 26)
            c = np.stack([np.cos(a) * t * L, np.sin(a) * t * L, 1.35 + 0.28 * t - 0.62 * t**2], 1)
            tip = c + np.stack([-np.sin(a) * side * 0.13 + np.cos(a) * 0.08, np.cos(a) * side * 0.13 + np.sin(a) * 0.08, np.full_like(t, -0.05)], 1) * (1.15 - t)[:, None]
            along = np.stack([np.cos(a) * np.ones_like(t), np.sin(a) * np.ones_like(t), 0 * t], 1) * 0.035
            parts.append(np.stack([c - along, c + along, tip], 1).reshape(-1, 3))
        trunk = (0.045, 1.38)
    v = np.concatenate(parts)
    me = bpy.data.meshes.new(kind)
    me.from_pydata(v.tolist(), [], np.arange(len(v)).reshape(-1, 3).tolist())
    me.materials.append(M[kind])
    return me, trunk


TREES = {}


def tree(kind, x, y, k=1.0):
    if kind not in TREES:
        me, (r, h) = make_tree(kind)
        t = lathe([(r * 1.3, 0), (r, 0.1), (r * 0.8, h)], "wood", seg=8)
        TREES[kind] = (me, t.data)
        bpy.data.objects.remove(t)
    for me in TREES[kind]:
        ob = link(bpy.data.objects.new(kind, me))
        ob.location, ob.scale, ob.rotation_euler = (x, y, 0), (k,) * 3, (0, 0, random.random() * 6.28)


def forest(cx, cy, rx, ry, n, kinds):
    spots = []
    for _ in range(n * 6):
        a, r = random.random() * 2 * math.pi, math.sqrt(random.random())
        p = (cx + rx * r * math.cos(a), cy + ry * r * math.sin(a))
        if all(math.dist(p, q) > 0.5 for q in spots):
            spots.append(p)
            tree(random.choice(kinds), *p, 0.85 + random.random() * 0.4)
        if len(spots) == n:
            break


def heap(x, y, mat, n=16):
    """A gold or stone mine."""
    for _ in range(n):
        a, r = random.random() * 6.28, random.random() * 0.62
        k = 0.13 + 0.17 * random.random()
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=k, location=(x + r * math.cos(a) * 1.2, y + r * math.sin(a), k * 0.5 + (0.62 - r) * 0.42), rotation=(random.random() * 3, random.random() * 3, 0))
        bpy.context.object.data.materials.append(M[mat if random.random() < 0.75 else "rock"])


def bush(x, y):
    d = rng.normal(0, 1, (420, 3))
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    d[:, 2] = np.abs(d[:, 2])
    v = spray(d * np.array([0.32, 0.32, 0.26]), d, 0.05, 420, 0.4)
    mesh("bush", v.tolist(), np.arange(len(v)).reshape(-1, 3).tolist(), "oak").location = (x, y, 0)
    for k in range(9):
        p = d[k] * np.array([0.34, 0.34, 0.29])
        sphere(0.045, "berry", x + p[0], y - abs(p[1]), p[2] + 0.02)


def farm(x, y, s=1.9):
    g = link(bpy.data.objects.new("farm", None))
    g.location, g.rotation_euler = (x, y, 0), (0, 0, math.pi / 4)
    box(s, s, 0.03, "soil", parent=g, r=0.005)
    box(s - 0.2, s - 0.2, 0.1, "crop", parent=g, r=0.02)
    for k in range(9):
        for e in (-1, 1):
            t = (k / 8 - 0.5) * s
            box(0.05, 0.05, 0.22, "wood", t, e * s / 2, 0, g)
            box(0.05, 0.05, 0.22, "wood", e * s / 2, t, 0, g)


def hut(x, y, kind=0, turn=0):
    g = link(bpy.data.objects.new("hut", None))
    g.location, g.rotation_euler = (x, y, 0), (0, 0, math.pi / 4 + turn * math.pi / 2)
    if kind == 0:
        box(1.0, 0.85, 0.55, "plaster", parent=g)
        gable(1.0, 0.85, 0.5, "thatch", 0.55, g)
        box(0.22, 0.04, 0.36, "dark", 0, -0.43, 0, g)
        box(0.04, 0.2, 0.2, "lit", -0.5, 0, 0.25, g)
    else:
        drum(0.45, 0.5, "brown", parent=g)
        cone(0.62, 0.62, "thatch", 0, 0, 0.5, g)
        box(0.2, 0.1, 0.34, "dark", 0, -0.42, 0, g)
    lamp(0, -0.8, 0.3, 5, g)


def villager(x, y, face=0.0, tunic="blue", tool="axe"):
    g = link(bpy.data.objects.new("villager", None))
    g.location, g.rotation_euler, g.scale = (x, y, 0), (0, 0, face), (1.15,) * 3
    for s in (-1, 1):
        drum(0.035, 0.18, "skin", s * 0.05, s * 0.04, 0, g)
        a = drum(0.026, 0.2, "skin", s * 0.11, -0.03, 0.27, g)
        a.rotation_euler = (0.9, 0, 0)
    lathe([(0.115, 0.14), (0.085, 0.26), (0.105, 0.42), (0.04, 0.47)], tunic, parent=g, seg=20)
    drum(0.09, 0.03, "linen", 0, 0, 0.255, g)
    sphere(0.075, "skin", 0, 0, 0.53, g)
    sphere(0.078, "wood", 0, 0.018, 0.55, g)
    if tool:
        t = drum(0.014, 0.42, "wood", 0.11, -0.2, 0.22, g)
        t.rotation_euler = (-0.5, 0.3, 0)
        box(0.12, 0.03, 0.07, "rock" if tool == "axe" else "bronze", 0.21, -0.02, 0.55, g)


def sheep(x, y, face):
    g = link(bpy.data.objects.new("sheep", None))
    g.location, g.rotation_euler = (x, y, 0), (0, 0, face)
    b = sphere(0.15, "wool", 0, 0, 0.23, g)
    b.scale = (1.45, 0.95, 0.95)
    sphere(0.07, "dark", 0.24, 0, 0.29, g)
    for sx in (-0.11, 0.11):
        for sy in (-0.06, 0.06):
            drum(0.02, 0.14, "dark", sx, sy, 0, g)


def boat(x, y):
    g = link(bpy.data.objects.new("boat", None))
    g.location, g.rotation_euler = (x, y, 0.02), (0, 0, 0.45)
    hull = lathe([(0.02, 0), (0.18, 0.05), (0.27, 0.16), (0.3, 0.26), (0.26, 0.26), (0.2, 0.14)], "planks", parent=g, seg=32)
    hull.scale = (2.6, 1, 1)
    drum(0.025, 1.25, "wood", 0, 0, 0.1, g)
    n, v, f = 8, [], []
    for i in range(n + 1):
        z = 0.45 + 0.75 * i / n
        out = 0.16 * math.sin(math.pi * i / n)
        v += [(-0.42 + out, -0.18 - out, z), (0.42 + out, -0.18 - out, z)]
    for i in range(n):
        f.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    mesh("sail", v, f, "linen", g, True)
    box(0.5, 0.02, 0.16, "blue", 0.16, -0.36, 0.8, g)


# ---------- Light and camera ----------

def light():
    w = scene.world = bpy.data.worlds.new("sky")
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs[0].default_value = lin("#cfdcff") if not NIGHT else lin("#3f8ea6")
    bg.inputs[1].default_value = 0.75 if not NIGHT else 0.6
    s = bpy.data.lights.new("sun", "SUN")
    s.angle = math.radians(1.5)
    s.energy, s.color = (4.6, lin("#fff0cf")[:3]) if not NIGHT else (1.1, lin("#9fd6e6")[:3])
    ob = link(bpy.data.objects.new("sun", s))
    ob.rotation_euler = Vector((0.75, 0.32, -0.72)).to_track_quat("-Z", "Y").to_euler()


def camera(w, h, cx=0.0, cy=0.0):
    """Orthographic, 30 degrees down. (cx, cy, 0) is in the middle of the picture."""
    c = bpy.data.cameras.new("cam")
    ob = link(bpy.data.objects.new("cam", c))
    c.type, c.ortho_scale, c.clip_end = "ORTHO", max(w, h) / PX, 500
    d = Vector((0, -math.cos(math.radians(30)), math.sin(math.radians(30))))
    ob.location = Vector((cx, cy, 0)) + d * 120
    ob.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    scene.camera = ob
    scene.render.resolution_x, scene.render.resolution_y = w, h


def pixel(p):
    """Pixels right of the picture's middle, and down from its top."""
    v = world_to_camera_view(scene, scene.camera, Vector(p))
    return [round((v.x - 0.5) * scene.render.resolution_x, 1), round((1 - v.y) * scene.render.resolution_y, 1)]


# ---------- Views ----------

U = 1 / 500  # font units to scene units
STEP = GLYPHS["advance"] * U
DEPTH = 0.5
BALL = 0.2


def letter(ch, x, y, z):
    loops = []
    for contour in GLYPHS["glyphs"][ch]:
        pts = []
        for op, *v in contour:
            p = [(v[i] * U, v[i + 1] * U) for i in range(0, len(v), 2)]
            if op in "ML":
                pts.append(p[0])
                continue
            ctrl = [pts[-1], *p]
            for t in np.linspace(0, 1, 9)[1:]:
                q = ctrl
                while len(q) > 1:  # de Casteljau
                    q = [tuple(a[k] + t * (b[k] - a[k]) for k in (0, 1)) for a, b in zip(q, q[1:])]
                pts.append(q[0])
        loops.append(pts)
    mat, side = ("ember", "ember") if ch == "?" else ("letters", "sand")
    return prism(loops[0], DEPTH, mat, x, y + DEPTH / 2, z, None, loops[1:], 0.012, side)


def home(narrow):
    items = [i for i in args.items.split(",") if i]
    info = {}
    rows = [("maybe?", 6.0), ("null", 2.5)] if narrow else [("maybe?null", 2.6)]
    for text, y in rows:
        n = len(text)
        w = n * STEP + 0.5
        x0 = -n * STEP / 2 + (0.6 if narrow and text == "null" else 0)
        # A low wall for the letters to stand on. The y's tail hangs over its front.
        box(w, 0.95, 0.4, "gray", x0 + n * STEP / 2, y + 0.42, 0, r=0.015)
        box(w + 0.14, 1.05, 0.08, "limestone", x0 + n * STEP / 2, y + 0.42, 0.4, r=0.015)
        for i, ch in enumerate(text):
            x = x0 + i * STEP
            letter(ch, x, y - 0.14, 0.48)
            if ch == "?":
                hx = x + (GLYPHS["dot"][0] + GLYPHS["dot"][2]) / 2 * U
                info["home"] = Vector((hx, y + 0.06, 0.48 + BALL))
                info["ask"] = [(x + 0.15, y - 0.14, 0.42), (x + 1.08, y - 0.14, 0.48 + 1.5)]
        for s in (-1, 1):
            torch(x0 + n * STEP / 2 + s * (w / 2 + 0.3), y - 0.1, 0)
        for k in range(0, n, 2):
            lamp(x0 + (k + 1) * STEP, y - 1.1, 0.5, 16, r=0.3)

    built = []
    if narrow:
        # Three behind, three in front.
        spots = [(-2.95, -1.0), (0, -2.5), (2.95, -1.0), (-2.95, -6.1), (2.95, -6.1), (0, -7.4)]
    else:
        # Close enough together that a small laptop's window shows all six.
        spots = [(-5.6, -1.6), (-3.35, -3.5), (-1.1, -1.7), (1.15, -3.5), (3.4, -1.5), (5.65, -3.4)]
    for name, (x, y) in zip(items, spots):
        built.append((name, *building(name, x, y), (x, y)))

    if narrow:
        w, h, cy = 560, 760, -0.7
        forest(0, 10.4, 5.6, 1.5, 60, ["pine", "oak", "pine"])
        forest(-4.9, 5.0, 0.6, 2.4, 9, ["oak", "pine"])
        forest(5.0, 4.6, 0.7, 2.6, 10, ["pine", "oak"])
        heap(3.3, 2.2, "goldore", 14)
        heap(-3.6, 1.7, "rock", 14)
        for p in ((-4.1, -8.0), (-3.4, -8.5), (-2.5, -8.7)):
            bush(*p)
        sheep(4.1, -8.0, 0.4), sheep(3.2, -8.6, 2.6), sheep(2.1, -8.4, 3.4)
        villager(-2.75, 1.0, 2.2), villager(2.5, 1.2, 1.2), villager(1.5, -4.7, 0.4, tool=None), villager(-1.5, -4.5, 1.0, tool=None)
        shore = lambda m, x, y: m.math("DIVIDE", m.math("ADD", m.math("ADD", y, 9.8), m.math("MULTIPLY", x, 0.12)), 3.0)
        boat(2.4, -11.3)
    else:
        w, h, cy = 2048, 660, -0.55
        forest(-9.6, 5.0, 2.3, 3.0, 46, ["oak", "pine", "oak"])
        forest(-14.6, 1.0, 2.6, 6.5, 90, ["pine", "oak"])
        forest(10.2, 6.4, 3.0, 2.2, 44, ["pine", "pine", "oak"])
        forest(15.0, 3.0, 2.0, 5.0, 60, ["pine", "oak"])
        forest(0, 9.3, 17, 1.9, 190, ["pine", "oak", "pine"])
        for x, y in ((9.4, -5.2), (10.3, -6.4), (8.4, -7.0), (12.6, -4.6), (-1.9, -7.2), (0.1, -7.1), (13.6, -5.6), (3.4, -7.2)):
            tree("palm", x, y, 1.05)
        heap(8.3, 3.0, "goldore", 20)
        heap(-8.1, 0.2, "rock", 18)
        heap(9.4, 2.2, "goldore", 14)
        for p in ((-8.2, -3.8), (-7.5, -4.4), (-8.6, -4.8), (-7.9, -5.3)):
            bush(*p)
        farm(8.6, -1.0), farm(11.4, -1.0)
        hut(-10.9, -1.6), hut(-12.2, -3.8, 1), hut(-10.4, -5.2, 0, 1), hut(12.6, 1.6, 1), hut(10.4, 3.3)
        for i, (x, y) in enumerate(((-6.7, -5.6), (-5.9, -6.2), (-6.9, -6.7), (-5.2, -5.4))):
            sheep(x, y, i * 1.7)
        villager(-7.1, -0.4, 2.0), villager(7.3, 2.2, 1.0), villager(7.7, 3.6, 0.3), villager(-7.0, -3.6, 0.8, tool=None)
        villager(8.3, -1.5, 0.5, tool="hoe"), villager(-2.4, -0.6, -0.6, tool=None), villager(5.0, -0.9, 0.8, "red", None)
        villager(-9.0, 2.6, 2.4), villager(2.4, -5.0, 0.3, tool=None), villager(-4.1, -5.6, 2.8, tool=None)
        shore = lambda m, x, y: m.math("DIVIDE", m.math("ADD", m.math("ADD", y, 8.2), m.math("MULTIPLY", m.math("ABSOLUTE", m.math("SUBTRACT", x, -2.0)), 0.11)), 3.0)
        boat(2.6, -9.6)

    M["ground"] = terrain(shore)
    mesh("ground", [(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [(0, 1, 2, 3)], "ground")
    return w, h, cy, info, built


def home_view(narrow):
    w, h, cy, info, built = home(narrow)
    light()
    if not args.gone:
        sphere(BALL, "shot", *info["home"])
        lamp(info["home"][0], info["home"][1] - 0.5, info["home"][2] + 0.1, 8)
    camera(w, h, 0, cy)
    bpy.context.view_layer.update()
    out = {"width": w, "height": h, "buildings": {}}
    for name, g, top, (x, y) in built:
        pts = [pixel(o.matrix_world @ Vector(c)) for o in g.children_recursive if o.type == "MESH" for c in o.bound_box]
        xs, ys = [p[0] for p in pts], [p[1] for p in pts]
        out["buildings"][name] = {"box": [min(xs), min(ys), max(xs), max(ys)], "foot": pixel((x, y, 0)), "top": pixel(top + Vector((0, 0, BALL)))}
    a, b = (pixel(p) for p in info["ask"])
    out["ask"] = [a[0], b[1], b[0], a[1] + 4]
    hx, hy = pixel(info["home"])
    r = BALL * PX
    left = min(b["box"][0] for b in out["buildings"].values())
    out["ball"] = {"home": [hx, hy], "radius": r, "exit": [left - 60, pixel((0, -3.5, 0))[1]]}
    # The patch that hides the ball, its shadow and its glow while it is away, on whole
    # pixels. Its size is for the night's glow, but day and night share the positions file.
    x0, y0 = round(hx + w / 2 - 10 * r), round(hy - 8 * r)
    x1, y1 = min(w, round(hx + w / 2 + 12.5 * r)), round(hy + 9 * r)
    out["patch"] = [x0 - w // 2, y0, x1 - w // 2, y1]
    if args.gone:
        global CROP
        CROP = (x0 / w, 1 - y1 / h, x1 / w, 1 - y0 / h)
        return
    json.dump(out, open(os.path.splitext(args.out)[0] + ".json", "w"), indent=1)


def alone(name):
    building(name)
    p = mesh("catcher", [(-30, -30, 0), (30, -30, 0), (30, 30, 0), (-30, 30, 0)], [(0, 1, 2, 3)], "plaster")
    p.is_shadow_catcher = True
    light()
    camera(300, 240, 0.55, 1.35)
    scene.render.film_transparent = True


def strip():
    """The clearing along the top of every other page."""
    forest(0, 5.2, 17.5, 1.9, 230, ["pine", "oak", "pine"])
    forest(-13, 2.2, 4.0, 1.5, 34, ["oak", "pine"])
    forest(14, 2.0, 3.5, 1.4, 30, ["pine", "oak"])
    heap(9.6, 0.9, "goldore", 14)
    villager(8.4, 0.5, 1.0), villager(-7.2, 0.3, 0.6, tool=None), villager(-6.5, -0.3, 0.2, tool=None)
    sheep(-8.6, -0.7, 0.5), sheep(-9.6, 0.1, 2.6), sheep(11.8, -1.0, 3.6)
    for x, y in ((-11.6, -1.0), (12.9, -0.4)):
        bush(x, y)
    M["ground"] = terrain(lambda m, x, y: m.math("ADD", y, 50.0))
    mesh("ground", [(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [(0, 1, 2, 3)], "ground")
    light()
    camera(2048, 220, 0, 1.7)


def icon(name):
    """What the bar at the top counts."""
    if name == "wood":
        for x, z in ((-0.16, 0.13), (0.16, 0.13), (0, 0.38)):
            o = drum(0.14, 0.75, "wood", x - 0.2, 0.3, z)
            o.rotation_euler = (math.pi / 2, 0, -0.5)
            e = drum(0.125, 0.02, "crop", x - 0.2 - 0.0, 0.3, z)
            e.rotation_euler = (math.pi / 2, 0, -0.5)
            e.location = (x - 0.2 - 0.76 * math.sin(0.5), 0.3 - 0.76 * math.cos(0.5), z)
        light(), camera(56, 56, -0.36, 0.45)
    else:
        heap(0, 0, "goldore", 12)
        light(), camera(96, 96, 0, 0.3)
    scene.render.film_transparent = True


def ball():
    sphere(BALL, "shot", 0, 0, 0)
    light()
    camera(24, 24)
    scene.render.film_transparent = True


CROP = None
kind, _, which = args.view.partition(":")
{"wide": lambda: home_view(False), "narrow": lambda: home_view(True), "building": lambda: alone(which), "ball": ball, "strip": strip, "icon": lambda: icon(which)}[kind]()

r = scene.render
if CROP:
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_min_y, r.border_max_x, r.border_max_y = CROP
r.engine = "CYCLES"
r.resolution_percentage = 100
r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGBA" if r.film_transparent else "RGB"
r.filepath = os.path.abspath(args.out)
r.filter_size = 0.9  # crisp, a little jagged
c = scene.cycles
c.device, c.samples, c.use_denoising = "CPU", args.samples, True
c.use_adaptive_sampling, c.adaptive_threshold = True, 0.03
c.max_bounces, c.caustics_reflective, c.caustics_refractive, c.sample_clamp_indirect = 4, False, False, 4
c.pixel_filter_type, c.filter_width = "BLACKMAN_HARRIS", 0.95
scene.view_settings.view_transform = "Standard"
scene.view_settings.exposure = 0.0 if not NIGHT else 0.35
bpy.ops.render.render(write_still=True)
