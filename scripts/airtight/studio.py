"""The studio that Airtight's furniture is photographed in: shapes, materials, one camera and one light.

Everything on the board is seen the same way: from above and a little from the front, so the floor plan stays exact
(a square stays a square) and height shows as a shift up the screen, TILT cells per cell of height. The light comes from
the upper left. Props are rendered facing all four ways, so a room can turn without its light turning with it.

Units are cells. x right, y away from the viewer, z up. A prop stands around 0,0 and faces the viewer (-y).
"""
import math
import random
from pathlib import Path

import bpy  # first: it brings the next ones along
import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise

PX = 120    # pixels per cell
TILT = 0.6   # how far up the screen one cell of height goes
TEXTURES = Path(__file__).with_name('textures')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
root = None


# ---------- materials ----------

def lin(h, a=1):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v], a)


_mats = {}


def _mat(key, build):
    if key not in _mats:
        m = bpy.data.materials.new(str(key)[:60])
        m.use_nodes = True
        build(m.node_tree, m.node_tree.nodes['Principled BSDF'])
        _mats[key] = m
    return _mats[key]


def col(h, rough=0.6, metal=0.0, vary=0.12, coat=0.0, scale=9):
    """A plain color with a little unevenness, as if it had been used."""
    def build(t, p):
        p.inputs['Roughness'].default_value = rough
        p.inputs['Metallic'].default_value = metal
        p.inputs['Coat Weight'].default_value = coat
        n = t.nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = 3
        c = t.nodes.new('ShaderNodeTexCoord')
        t.links.new(c.outputs['Object'], n.inputs['Vector'])
        r = t.nodes.new('ShaderNodeValToRGB')
        base = lin(h)
        r.color_ramp.elements[0].position, r.color_ramp.elements[1].position = 0.3, 0.7
        r.color_ramp.elements[0].color = (*[v * (1 - vary) for v in base[:3]], 1)
        r.color_ramp.elements[1].color = (*[min(1, v * (1 + vary)) for v in base[:3]], 1)
        t.links.new(n.outputs['Fac'], r.inputs['Fac'])
        t.links.new(r.outputs['Color'], p.inputs['Base Color'])
    return _mat(('col', h, rough, metal, vary, coat, scale), build)


def tex(name, size=2.0, tint=None, rough=0.7, fit=False, turn=0, bump=0.0, light=1.0):
    """A painted texture. `size`: how many cells the picture covers; `fit`: stretched over the top of the object instead."""
    def build(t, p):
        p.inputs['Roughness'].default_value = rough
        i = t.nodes.new('ShaderNodeTexImage')
        i.image = bpy.data.images.load(str(TEXTURES / f'{name}.jpg'), check_existing=True)
        c = t.nodes.new('ShaderNodeTexCoord')
        m = t.nodes.new('ShaderNodeMapping')
        m.inputs['Rotation'].default_value[2] = math.radians(turn)
        if fit:
            t.links.new(c.outputs['Generated'], m.inputs['Vector'])
        else:
            i.projection = 'BOX'
            i.projection_blend = 0.3
            m.inputs['Scale'].default_value = [1 / size] * 3
            t.links.new(c.outputs['Object'], m.inputs['Vector'])
        t.links.new(m.outputs['Vector'], i.inputs['Vector'])
        out = i.outputs['Color']
        if tint or light != 1:
            x = t.nodes.new('ShaderNodeMix')
            x.data_type, x.blend_type = 'RGBA', 'MULTIPLY'
            x.inputs['Factor'].default_value = 1
            x.clamp_result = False
            t.links.new(out, x.inputs[6])
            x.inputs[7].default_value = (*[v * light for v in lin(tint or '#ffffff')[:3]], 1)
            out = x.outputs[2]
        t.links.new(out, p.inputs['Base Color'])
        if bump:
            b = t.nodes.new('ShaderNodeBump')
            b.inputs['Strength'].default_value = bump
            b.inputs['Distance'].default_value = 0.02
            t.links.new(i.outputs['Color'], b.inputs['Height'])
            t.links.new(b.outputs['Normal'], p.inputs['Normal'])
    return _mat(('tex', name, size, tint, rough, fit, turn, bump, light), build)


def stripes(a, b, n=8, axis='x', rough=0.8):
    """Stripes across the object, n pairs from one end to the other."""
    def build(t, p):
        p.inputs['Roughness'].default_value = rough
        c = t.nodes.new('ShaderNodeTexCoord')
        s = t.nodes.new('ShaderNodeSeparateXYZ')
        t.links.new(c.outputs['Generated'], s.inputs[0])
        m = t.nodes.new('ShaderNodeMath')
        m.operation = 'MULTIPLY'
        m.inputs[1].default_value = n
        t.links.new(s.outputs['XYZ'.index(axis.upper())], m.inputs[0])
        f = t.nodes.new('ShaderNodeMath')
        f.operation = 'FRACT'
        t.links.new(m.outputs[0], f.inputs[0])
        g = t.nodes.new('ShaderNodeMath')
        g.operation = 'GREATER_THAN'
        g.inputs[1].default_value = 0.5
        t.links.new(f.outputs[0], g.inputs[0])
        x = t.nodes.new('ShaderNodeMix')
        x.data_type = 'RGBA'
        t.links.new(g.outputs[0], x.inputs['Factor'])
        x.inputs[6].default_value, x.inputs[7].default_value = lin(a), lin(b)
        t.links.new(x.outputs[2], p.inputs['Base Color'])
    return _mat(('stripes', a, b, n, axis, rough), build)


def glow(h, power=3.0):
    """Something that shines. The camera sees its color, the things around it get its light."""
    def build(t, p):
        p.inputs['Base Color'].default_value = (0, 0, 0, 1)
        p.inputs['Emission Color'].default_value = lin(h)
        see = t.nodes.new('ShaderNodeLightPath')
        mix = t.nodes.new('ShaderNodeMix')
        t.links.new(see.outputs['Is Camera Ray'], mix.inputs['Factor'])
        mix.inputs[2].default_value, mix.inputs[3].default_value = power, min(power, 0.95)
        t.links.new(mix.outputs[0], p.inputs['Emission Strength'])
    return _mat(('glow', h, power), build)


def embers(power=5.0, size=0.6):
    """Coals that shine where they are orange."""
    m = tex('embers', size, bump=0.6)
    p = m.node_tree.nodes['Principled BSDF']
    if not p.inputs['Emission Color'].is_linked:
        i = next(n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE')
        m.node_tree.links.new(i.outputs['Color'], p.inputs['Emission Color'])
        p.inputs['Emission Strength'].default_value = min(power, 3)
    return m


def glass(h='#dff3f5', alpha=0.28):
    """Not real glass, which would be nearly invisible at this size: a thin shiny film."""
    def build(t, p):
        p.inputs['Base Color'].default_value = lin(h)
        p.inputs['Roughness'].default_value = 0.08
        p.inputs['Alpha'].default_value = alpha
        p.inputs['Coat Weight'].default_value = 1
    return _mat(('glass', h, alpha), build)


def water(tint=None, size=1.6, light=1.0):
    return tex('water', size, tint, rough=0.12, light=light)


BRASS = lambda: col('#d9a441', 0.3, 0.75)
COPPER = lambda: col('#c8703f', 0.32, 0.7)
STEEL = lambda: col('#aab2bc', 0.35, 0.6)
IRON = lambda: col('#4a4f59', 0.5, 0.45)
DARK = lambda: col('#2a2c33', 0.6)
WHITE = lambda: col('#e6e1d6', 0.45)
CREAM = lambda: col('#e9dcc0', 0.7)
RED = lambda: col('#b93a2e', 0.5)
WOOD = lambda: tex('wood', 1.2)
OAK = lambda: tex('wood', 1.2, '#b98a63')
WALNUT = lambda: tex('wood', 1.2, '#8a6047')
LEAF = lambda: tex('leaves', 0.7, light=1.9, bump=0.5)
SOIL = lambda: tex('soil', 1.0, bump=0.6, light=1.3)


# ---------- shapes ----------

def _add(bm, mat, at=(0, 0, 0), rot=(0, 0, 0), smooth=40):
    me = bpy.data.meshes.new('m')
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(smooth))
    me.materials.append(mat)
    o = bpy.data.objects.new('o', me)
    scene.collection.objects.link(o)
    o.location = at
    o.rotation_euler = [math.radians(a) for a in rot]
    o.parent = root
    return o


def box(x, y, z, w, d, h, mat, bevel=0.015, rot=(0, 0, 0), taper=1.0):
    """A box on z. taper < 1 makes the top smaller."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1
        v.co = Vector((v.co.x * w * k, v.co.y * d * k, (v.co.z + 0.5) * h))
    b = min(bevel, w * 0.45, d * 0.45, h * 0.45)
    if b > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=3, profile=0.5, affect='EDGES')
    return _add(bm, mat, (x, y, z), (rot, 0, 0) if isinstance(rot, (int, float)) else rot)


def lathe(profile, mat, x=0, y=0, z=0, n=40, rot=(0, 0, 0), sy=1.0, wave=0, waves=8):
    """Turns a line of (radius, height) around the z axis."""
    bm = bmesh.new()
    rings = []
    for r, h in profile:
        ring = []
        for i in range(n):
            a = 2 * math.pi * i / n
            k = r * (1 + wave * math.cos(a * waves))
            ring.append(bm.verts.new((k * math.cos(a), k * math.sin(a) * sy, h)))
        rings.append(ring)
    for p, q in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((p[i], p[j], q[j], q[i]))
    if profile[0][0] > 0.0005:
        bm.faces.new(rings[0][::-1])
    if profile[-1][0] > 0.0005:
        bm.faces.new(rings[-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.0004)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return _add(bm, mat, (x, y, z), rot)


def cyl(x, y, z, r, h, mat, r2=None, bevel=0.012, rot=(0, 0, 0), n=40, sy=1.0):
    r2 = r if r2 is None else r2
    b = min(bevel, r * 0.4, h * 0.4) if min(r, r2) > 0.004 else 0
    side = [(r - b, 0), (r - b * 0.3, b * 0.3), (r, b), (r2, h - b), (r2 - b * 0.3, h - b * 0.3), (r2 - b, h)] if b else [(r, 0), (r2, h)]
    return lathe(side, mat, x, y, z, n, rot, sy)


def ball(x, y, z, r, mat, s=(1, 1, 1), rot=(0, 0, 0), lump=0.0, freq=3.0, seed=0, detail=4):
    """A ball with its middle at z. `lump` makes it a bush, a cushion or a stone."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
    for v in bm.verts:
        k = 1 + lump * noise.noise(v.co * freq + Vector((seed * 7.3, seed * 3.1, 0))) * 1.6
        v.co = Vector((v.co.x * r * s[0] * k, v.co.y * r * s[1] * k, v.co.z * r * s[2] * k))
    return _add(bm, mat, (x, y, z), rot, 180)


def soft(x, y, z, w, d, h, mat, power=4.0, rot=(0, 0, 0), puff=1.0):
    """A cushion on z: something between a box and a ball."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1)
    for v in bm.verts:
        c = v.co.normalized()
        k = (abs(c.x) ** power + abs(c.y) ** power + abs(c.z * puff) ** power) ** (-1 / power)
        v.co = Vector((c.x * k * w / 2, c.y * k * d / 2, (c.z * k * puff + 1) * h / 2))
    return _add(bm, mat, (x, y, z), rot, 180)


def ring(x, y, z, R, r, mat, rot=(0, 0, 0), s=1.0, arc=360, n=48):
    """A torus lying flat, or part of one."""
    pts = [(R * math.cos(math.radians(a)), R * math.sin(math.radians(a)) * s, 0) for a in np.linspace(0, arc, n)]
    return pipe(pts, r, mat, (x, y, z), rot, closed=arc == 360, smooth=False)


def pipe(pts, r, mat, at=(0, 0, 0), rot=(0, 0, 0), closed=False, smooth=True, ends=True, r2=None):
    """A round pipe along points, curved through them if `smooth`."""
    cu = bpy.data.curves.new('c', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = r
    cu.bevel_resolution = 5
    cu.use_fill_caps = ends
    if closed:
        pts = pts[:-1]
    if smooth:
        s = cu.splines.new('BEZIER')
        s.bezier_points.add(len(pts) - 1)
        for b, p in zip(s.bezier_points, pts):
            b.co = p
            b.handle_left_type = b.handle_right_type = 'AUTO'
    else:
        s = cu.splines.new('POLY')
        s.points.add(len(pts) - 1)
        for b, p in zip(s.points, pts):
            b.co = (*p, 1)
    if r2 is not None:
        P = s.bezier_points if smooth else s.points
        for i, b in enumerate(P):
            b.radius = 1 + (r2 / r - 1) * i / max(1, len(P) - 1)
    s.use_cyclic_u = closed
    s.resolution_u = 12
    cu.materials.append(mat)
    o = bpy.data.objects.new('o', cu)
    scene.collection.objects.link(o)
    o.location = at
    o.rotation_euler = [math.radians(a) for a in rot]
    o.parent = root
    return o


def plate(pts, z, h, mat, bevel=0.0, at=(0, 0), rot=(0, 0, 0)):
    """A flat shape cut out along x, y points, h thick."""
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, y, 0)) for x, y in pts])
    top = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in top['geom'] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, h))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if bevel:
        bmesh.ops.bevel(bm, geom=[e for e in bm.edges if e.calc_face_angle(0) > 0.5], offset=bevel, segments=2, affect='EDGES')
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    return _add(bm, mat, (*at, z), rot)


def sheet(fn, mat, nx=24, ny=24, at=(0, 0, 0), rot=(0, 0, 0), thick=0.0):
    """A surface: fn(u, v) → x, y, z with u and v from 0 to 1."""
    bm = bmesh.new()
    g = [[bm.verts.new(fn(i / nx, j / ny)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            bm.faces.new((g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]))
    if thick:
        bmesh.ops.solidify(bm, geom=bm.faces[:] + bm.verts[:] + bm.edges[:], thickness=thick)
    return _add(bm, mat, at, rot, 60)


def circle(r, n=32, a0=0, a1=360, x=0, y=0):
    return [(x + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a))) for a in np.linspace(a0, a1, n, endpoint=a1 - a0 < 360)]


def gear(x, y, z, r, h, mat, teeth=10, hole=0.3, rot=(0, 0, 0)):
    pts = []
    for i in range(teeth):
        a = 360 / teeth
        for k, q in ((-0.28, 0.8), (-0.18, 1), (0.18, 1), (0.28, 0.8)):
            t = math.radians((i + k) * a)
            pts.append((r * q * math.cos(t), r * q * math.sin(t)))
    plate(pts, z, h, mat, 0.006, (x, y), rot)
    if hole:
        cyl(x, y, z, r * hole, h * 1.5, IRON(), rot=rot)


# ---------- the camera, the light and the picture ----------

def setup(samples=40, threads=0):
    global cam, catcher
    r = scene.render
    r.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.cycles.transparent_max_bounces = 8
    r.film_transparent = True
    r.use_persistent_data = True
    if threads:
        r.threads_mode, r.threads = 'FIXED', threads
    r.image_settings.file_format = 'PNG'
    r.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'Standard'
    w = bpy.data.worlds.new('w')
    scene.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = lin('#e4e8f5')
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.5
    for travel, power, angle, color in (((0.55, -0.22, -1), 2.45, 14, '#fff1da'), ((0.1, 0.9, -0.7), 0.75, 40, '#dfe8ff')):
        li = bpy.data.lights.new('sun', 'SUN')
        li.energy, li.angle, li.color = power, math.radians(angle), lin(color)[:3]
        o = bpy.data.objects.new('sun', li)
        o.rotation_euler = Vector(travel).to_track_quat('-Z', 'Y').to_euler()
        scene.collection.objects.link(o)
    c = bpy.data.cameras.new('cam')
    c.type = 'ORTHO'
    c.sensor_fit = 'HORIZONTAL'
    cam = bpy.data.objects.new('cam', c)
    scene.collection.objects.link(cam)
    scene.camera = cam
    tilt = math.atan(TILT)
    cam.rotation_euler = (tilt, 0, 0)
    # Stretch the picture back so that a square on the floor is a square.
    r.pixel_aspect_x, r.pixel_aspect_y = 1 / math.cos(tilt), 1
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=6)
    me = bpy.data.meshes.new('floor')
    bm.to_mesh(me)
    catcher = bpy.data.objects.new('floor', me)
    catcher.is_shadow_catcher = True
    scene.collection.objects.link(catcher)


def clear():
    global root
    for o in [o for o in bpy.data.objects if (o.type not in ('CAMERA', 'LIGHT') or 'prop' in o) and o is not catcher]:
        data, kind = o.data, o.type
        bpy.data.objects.remove(o)
        if data and data.users == 0:
            {'MESH': bpy.data.meshes, 'CURVE': bpy.data.curves}.get(kind, bpy.data.lights).remove(data)
    root = bpy.data.objects.new('root', None)
    scene.collection.objects.link(root)
    random.seed(7)


def shoot(path, w, d, h, heading, shadow=True):
    """Photographs what is on the floor. Returns the point of the picture that is 0,0, in pixels. heading: quarter turns clockwise."""
    root.rotation_euler = (0, 0, -math.pi / 2 * heading)
    catcher.hide_render = not shadow
    if heading % 2:
        w, d = d, w
    left, right, up, down = w / 2 + 0.12, w / 2 + 0.15 + 0.5 * h, d / 2 + 0.12 + TILT * h, d / 2 + 0.15 + 0.2 * h
    W, H = math.ceil((left + right) * PX), math.ceil((up + down) * PX)
    scene.render.resolution_x, scene.render.resolution_y = W, H
    cam.data.ortho_scale = W / PX
    # The middle of the picture is this point on the floor.
    cx, cy = W / PX / 2 - left, H / PX / 2 - down
    tilt = math.atan(TILT)
    cam.location = Vector((cx, cy, 0)) + Vector((0, -math.sin(tilt), math.cos(tilt))) * 8
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    return left * PX, H - down * PX
