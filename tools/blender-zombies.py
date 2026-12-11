# Builds the five rigged zombies and exports one GLB per variant.
#
#   blender -b -P tools/blender-zombies.py
#
# Same contract as blender-soldier.py (the reasoning lives there): numbers locked by tests and
# measured in the browser, COLOR_0 vertex colours instead of materials, one primitive per
# zombie, rigid single-bone binding, headless-reproducible.
#
# The silhouettes mirror src/entities/ZombieVariants.ts, because the on-screen percentages
# were measured against those. Gear is identity - the rule that stops five recolours passing
# as five types: one skin colour for everyone, the outline tells them apart.
#
#   walker   arms reaching forward, nothing else             2.30 m
#   runner   leaning body, long thin legs                     2.15 m
#   brute    1.38x shoulders, thick limbs                    3.17 m
#   bucket   steel bucket over the head plus a chest plate   2.42 m
#   shooter  a long rifle that sticks out past the body      2.30 m
#
# Coordinate contract: Blender Z-up, feet at z = 0, facing -Y. export_yup=True turns that into
# Y-up facing +Z, which is the direction the horde walks toward the squad - so unlike the
# soldier there is no PI rotation on the three.js side.
import math
import os
import sys

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import procedural_textures as pt  # noqa: E402  (needs sys.path first)
OUT_DIR = os.path.join(ROOT, 'public', 'models', 'characters', 'zombies')

COLOR_LAYER = 'Col'
TRIANGLE_BUDGET = 3500


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h):
    r = ((h >> 16) & 0xFF) / 255.0
    g = ((h >> 8) & 0xFF) / 255.0
    b = (h & 0xFF) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


# One skin colour for all five (ZombieVariants.ts); identity comes from the silhouette.
SKIN = hex_to_linear(0x7FAE6A)
CLOTH = hex_to_linear(0x4A4458)
METAL = hex_to_linear(0x9AA4B2)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0


def paint(obj, colour):
    """Flat-fill every point of `obj` with one linear RGBA colour."""
    me = obj.data
    attr = me.color_attributes.get(COLOR_LAYER)
    if attr is None:
        attr = me.color_attributes.new(name=COLOR_LAYER, type='FLOAT_COLOR', domain='POINT')
    for datum in attr.data:
        datum.color = colour
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = me.color_attributes.find(COLOR_LAYER)


def mesh_object(name, verts, faces, colour):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    paint(obj, colour)
    return obj


def box(name, centre, size, colour):
    cx, cy, cz = centre
    sx, sy, sz = (s * 0.5 for s in size)
    verts = [
        (cx - sx, cy - sy, cz - sz), (cx + sx, cy - sy, cz - sz),
        (cx + sx, cy + sy, cz - sz), (cx - sx, cy + sy, cz - sz),
        (cx - sx, cy - sy, cz + sz), (cx + sx, cy - sy, cz + sz),
        (cx + sx, cy + sy, cz + sz), (cx - sx, cy + sy, cz + sz),
    ]
    faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1),
             (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
    return mesh_object(name, verts, faces, colour)


def ball(name, centre, radius, colour):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=radius, location=centre)
    obj = bpy.context.active_object
    obj.name = name
    paint(obj, colour)
    return obj


def tube(name, centre, radius, height, colour):
    # Cylinders are Z-aligned in Blender, which is exactly what the bucket needs.
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius, depth=height, location=centre)
    obj = bpy.context.active_object
    obj.name = name
    paint(obj, colour)
    return obj


# --------------------------------------------------------------------- walker
def zone_for(colour):
    """Nearest palette colour → atlas zone. Reads the module-level constants set per variant."""
    # This file's palette is only SKIN / CLOTH / METAL; metal covers both gear and helmet zones,
    # and the atlas patterns for those two are close enough to share.
    refs = {'cloth': CLOTH, 'skin': SKIN, 'gear': METAL, 'helmet': METAL}
    best, dist = 'cloth', 1e9
    for name, ref in refs.items():
        d = sum((colour[i] - ref[i]) ** 2 for i in range(3))
        if d < dist:
            best, dist = name, d
    return best


def capsule(name, centre, size, colour, sides=10):
    """A box spec turned into an organic capsule.

    Every part in this file is authored as (centre, size), so one conversion gives all five
    variants rounded limbs and torsos without rewriting five tables by hand: the capsule runs
    along whichever axis is longest and takes its radius from the shorter two.
    """
    cx, cy, cz = centre
    sx, sy, sz = size
    if sz >= sx and sz >= sy:
        p0, p1 = (cx, cy, cz - sz / 2), (cx, cy, cz + sz / 2)
        r = min(sx, sy) / 2.0
        depth = (max(sx, sy) / 2.0) / r if r > 0 else 1.0
    elif sy >= sx:
        p0, p1 = (cx, cy - sy / 2, cz), (cx, cy + sy / 2, cz)
        r = min(sx, sz) / 2.0
        depth = (max(sx, sz) / 2.0) / r if r > 0 else 1.0
    else:
        p0, p1 = (cx - sx / 2, cy, cz), (cx + sx / 2, cy, cz)
        r = min(sy, sz) / 2.0
        depth = (max(sy, sz) / 2.0) / r if r > 0 else 1.0
    if r <= 0:
        return box(name, centre, size, colour)
    return capsule_tube(name, p0, p1, r, r, colour, sides=sides, depth=depth)


def capsule_tube(name, p0, p1, r0, r1, colour, sides=10, depth=1.0):
    """Tapered capsule between two points (see tools/blender-soldier.py for the rationale).

    Named `capsule_tube` because this file already has a `tube(name, centre, radius, height,
    colour)` for upright cylinders, and shadowing it would silently change every torso.
    """
    from mathutils import Vector

    a = Vector(p0)
    b = Vector(p1)
    axis = b - a
    if axis.length == 0:
        return box(name, (a.x, a.y, a.z), (r0 * 2, r0 * 2, r0 * 2), colour)
    n = axis / axis.length
    up = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((0, 1, 0))
    u = n.cross(up).normalized()
    v = n.cross(u).normalized()

    verts = []
    rings = []
    for centre, radius in ((a, r0), (b, r1)):
        ring = []
        for i in range(sides):
            ang = 2.0 * math.pi * i / sides
            pt = centre + u * (radius * math.cos(ang)) + v * (radius * depth * math.sin(ang))
            ring.append(len(verts))
            verts.append((pt.x, pt.y, pt.z))
        rings.append(ring)

    faces = []
    for i in range(sides):
        j = (i + 1) % sides
        faces.append((rings[0][i], rings[0][j], rings[1][j], rings[1][i]))
    for ring, centre in ((rings[0], a), (rings[1], b)):
        tip = len(verts)
        verts.append((centre.x, centre.y, centre.z))
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((ring[i], ring[j], tip))
    return mesh_object(name, verts, faces, colour)


def walker_bones():
    return [
        ('root',       (0, 0, 0.00), (0, 0, 0.28), None),
        ('hips',       (0, 0, 1.02), (0, 0, 1.28), 'root'),
        ('spine',      (0, 0, 1.28), (0, 0, 1.52), 'hips'),
        ('chest',      (0, 0, 1.52), (0, 0, 1.78), 'spine'),
        ('head',       (0, 0, 1.82), (0, 0, 2.16), 'chest'),
        ('upperarm.L', (0.19, 0, 1.70), (0.24, -0.26, 1.60), 'chest'),
        ('lowerarm.L', (0.24, -0.26, 1.60), (0.29, -0.52, 1.50), 'upperarm.L'),
        ('upperarm.R', (-0.19, 0, 1.70), (-0.24, -0.26, 1.60), 'chest'),
        ('lowerarm.R', (-0.24, -0.26, 1.60), (-0.29, -0.52, 1.50), 'upperarm.R'),
        ('thigh.L',    (0.10, 0, 1.05), (0.10, 0, 0.55), 'hips'),
        ('shin.L',     (0.10, 0, 0.55), (0.10, 0, 0.08), 'thigh.L'),
        ('thigh.R',    (-0.10, 0, 1.05), (-0.10, 0, 0.55), 'hips'),
        ('shin.R',     (-0.10, 0, 0.55), (-0.10, 0, 0.08), 'thigh.R'),
    ]


def walker_parts():
    return [
        ('box', 'pelvis', 'hips', (0, 0, 1.14), (0.30, 0.20, 0.26), CLOTH),
        ('box', 'waist', 'spine', (0, 0, 1.40), (0.30, 0.18, 0.28), CLOTH),
        ('box', 'chest', 'chest', (0, 0, 1.64), (0.34, 0.20, 0.30), CLOTH),
        ('box', 'neck', 'head', (0, 0, 1.80), (0.12, 0.10, 0.10), SKIN),
        ('ball', 'head', 'head', (0, 0, 2.075), 0.225, SKIN),
        ('box', 'thigh.L', 'thigh.L', (0.10, 0, 0.80), (0.14, 0.15, 0.52), CLOTH),
        ('box', 'shin.L', 'shin.L', (0.10, 0, 0.30), (0.12, 0.13, 0.46), CLOTH),
        ('box', 'thigh.R', 'thigh.R', (-0.10, 0, 0.80), (0.14, 0.15, 0.52), CLOTH),
        ('box', 'shin.R', 'shin.R', (-0.10, 0, 0.30), (0.12, 0.13, 0.46), CLOTH),
        ('box', 'upperarm.L', 'upperarm.L', (0.215, -0.13, 1.65), (0.11, 0.32, 0.12), CLOTH),
        ('box', 'lowerarm.L', 'lowerarm.L', (0.265, -0.39, 1.55), (0.10, 0.30, 0.11), SKIN),
        ('box', 'upperarm.R', 'upperarm.R', (-0.215, -0.13, 1.65), (0.11, 0.32, 0.12), CLOTH),
        ('box', 'lowerarm.R', 'lowerarm.R', (-0.265, -0.39, 1.55), (0.10, 0.30, 0.11), SKIN),
    ]


# --------------------------------------------------------------------- runner
def runner_bones():
    # The whole upper body leans forward: spine, chest and head bones carry -Y offsets.
    return [
        ('root',       (0, 0, 0.00), (0, 0, 0.26), None),
        ('hips',       (0, 0, 0.98), (0, 0, 1.22), 'root'),
        ('spine',      (0, 0, 1.22), (0, -0.08, 1.44), 'hips'),
        ('chest',      (0, -0.08, 1.44), (0, -0.20, 1.68), 'spine'),
        ('head',       (0, -0.24, 1.74), (0, -0.38, 2.04), 'chest'),
        ('upperarm.L', (0.17, -0.14, 1.66), (0.21, -0.40, 1.58), 'chest'),
        ('lowerarm.L', (0.21, -0.40, 1.58), (0.25, -0.64, 1.50), 'upperarm.L'),
        ('upperarm.R', (-0.17, -0.14, 1.66), (-0.21, -0.40, 1.58), 'chest'),
        ('lowerarm.R', (-0.21, -0.40, 1.58), (-0.25, -0.64, 1.50), 'upperarm.R'),
        ('thigh.L',    (0.085, 0, 1.00), (0.085, 0, 0.52), 'hips'),
        ('shin.L',     (0.085, 0, 0.52), (0.085, 0, 0.08), 'thigh.L'),
        ('thigh.R',    (-0.085, 0, 1.00), (-0.085, 0, 0.52), 'hips'),
        ('shin.R',     (-0.085, 0, 0.52), (-0.085, 0, 0.08), 'thigh.R'),
    ]


def runner_parts():
    return [
        ('box', 'pelvis', 'hips', (0, 0, 1.10), (0.26, 0.18, 0.24), CLOTH),
        ('box', 'waist', 'spine', (0, -0.04, 1.33), (0.26, 0.17, 0.26), CLOTH),
        ('box', 'chest', 'chest', (0, -0.14, 1.56), (0.28, 0.18, 0.28), CLOTH),
        ('box', 'neck', 'head', (0, -0.22, 1.70), (0.10, 0.10, 0.09), SKIN),
        ('ball', 'head', 'head', (0, -0.31, 1.95), 0.20, SKIN),
        ('box', 'thigh.L', 'thigh.L', (0.085, 0, 0.76), (0.11, 0.12, 0.50), CLOTH),
        ('box', 'shin.L', 'shin.L', (0.085, 0, 0.30), (0.10, 0.11, 0.44), CLOTH),
        ('box', 'thigh.R', 'thigh.R', (-0.085, 0, 0.76), (0.11, 0.12, 0.50), CLOTH),
        ('box', 'shin.R', 'shin.R', (-0.085, 0, 0.30), (0.10, 0.11, 0.44), CLOTH),
        ('box', 'upperarm.L', 'upperarm.L', (0.19, -0.27, 1.62), (0.09, 0.28, 0.10), CLOTH),
        ('box', 'lowerarm.L', 'lowerarm.L', (0.23, -0.52, 1.54), (0.08, 0.26, 0.09), SKIN),
        ('box', 'upperarm.R', 'upperarm.R', (-0.19, -0.27, 1.62), (0.09, 0.28, 0.10), CLOTH),
        ('box', 'lowerarm.R', 'lowerarm.R', (-0.23, -0.52, 1.54), (0.08, 0.26, 0.09), SKIN),
    ]


# --------------------------------------------------------------------- brute
def brute_bones():
    return [
        ('root',       (0, 0, 0.00), (0, 0, 0.38), None),
        ('hips',       (0, 0, 1.42), (0, 0, 1.78), 'root'),
        ('spine',      (0, 0, 1.78), (0, 0, 2.12), 'hips'),
        ('chest',      (0, 0, 2.12), (0, 0, 2.50), 'spine'),
        ('head',       (0, 0, 2.56), (0, 0, 3.00), 'chest'),
        ('upperarm.L', (0.40, 0, 2.44), (0.40, 0, 2.02), 'chest'),
        ('lowerarm.L', (0.40, 0, 2.02), (0.40, -0.08, 1.62), 'upperarm.L'),
        ('upperarm.R', (-0.40, 0, 2.44), (-0.40, 0, 2.02), 'chest'),
        ('lowerarm.R', (-0.40, 0, 2.02), (-0.40, -0.08, 1.62), 'upperarm.R'),
        ('thigh.L',    (0.17, 0, 1.42), (0.17, 0, 0.76), 'hips'),
        ('shin.L',     (0.17, 0, 0.76), (0.17, 0, 0.10), 'thigh.L'),
        ('thigh.R',    (-0.17, 0, 1.42), (-0.17, 0, 0.76), 'hips'),
        ('shin.R',     (-0.17, 0, 0.76), (-0.17, 0, 0.10), 'thigh.R'),
    ]


def brute_parts():
    return [
        ('box', 'pelvis', 'hips', (0, 0, 1.58), (0.40, 0.24, 0.30), CLOTH),
        ('box', 'waist', 'spine', (0, 0, 1.95), (0.42, 0.22, 0.32), CLOTH),
        ('box', 'chest', 'chest', (0, 0, 2.30), (0.46, 0.24, 0.36), CLOTH),
        ('box', 'shoulders', 'chest', (0, 0, 2.52), (0.68, 0.24, 0.36), CLOTH),
        ('box', 'neck', 'head', (0, 0, 2.56), (0.14, 0.12, 0.12), SKIN),
        ('ball', 'head', 'head', (0, 0, 2.925), 0.245, SKIN),
        ('box', 'thigh.L', 'thigh.L', (0.17, 0, 1.10), (0.24, 0.26, 0.66), CLOTH),
        ('box', 'shin.L', 'shin.L', (0.17, 0, 0.44), (0.22, 0.24, 0.60), CLOTH),
        ('box', 'thigh.R', 'thigh.R', (-0.17, 0, 1.10), (0.24, 0.26, 0.66), CLOTH),
        ('box', 'shin.R', 'shin.R', (-0.17, 0, 0.44), (0.22, 0.24, 0.60), CLOTH),
        ('box', 'upperarm.L', 'upperarm.L', (0.40, 0, 2.23), (0.20, 0.44, 0.22), CLOTH),
        ('box', 'lowerarm.L', 'lowerarm.L', (0.40, -0.04, 1.82), (0.18, 0.42, 0.20), SKIN),
        ('box', 'upperarm.R', 'upperarm.R', (-0.40, 0, 2.23), (0.20, 0.44, 0.22), CLOTH),
        ('box', 'lowerarm.R', 'lowerarm.R', (-0.40, -0.04, 1.82), (0.18, 0.42, 0.20), SKIN),
    ]
# --------------------------------------------------------------------- bucket
def bucket_bones():
    # Walker posture with slightly longer legs (1.10 m); the bucket rides on the head bone.
    return [
        ('root',       (0, 0, 0.00), (0, 0, 0.28), None),
        ('hips',       (0, 0, 1.08), (0, 0, 1.34), 'root'),
        ('spine',      (0, 0, 1.34), (0, 0, 1.58), 'hips'),
        ('chest',      (0, 0, 1.58), (0, 0, 1.84), 'spine'),
        ('head',       (0, 0, 1.88), (0, 0, 2.22), 'chest'),
        ('upperarm.L', (0.20, 0, 1.76), (0.25, -0.24, 1.66), 'chest'),
        ('lowerarm.L', (0.25, -0.24, 1.66), (0.30, -0.48, 1.56), 'upperarm.L'),
        ('upperarm.R', (-0.20, 0, 1.76), (-0.25, -0.24, 1.66), 'chest'),
        ('lowerarm.R', (-0.25, -0.24, 1.66), (-0.30, -0.48, 1.56), 'upperarm.R'),
        ('thigh.L',    (0.10, 0, 1.10), (0.10, 0, 0.57), 'hips'),
        ('shin.L',     (0.10, 0, 0.57), (0.10, 0, 0.08), 'thigh.L'),
        ('thigh.R',    (-0.10, 0, 1.10), (-0.10, 0, 0.57), 'hips'),
        ('shin.R',     (-0.10, 0, 0.57), (-0.10, 0, 0.08), 'thigh.R'),
    ]


def bucket_parts():
    return [
        ('box', 'pelvis', 'hips', (0, 0, 1.20), (0.30, 0.20, 0.26), CLOTH),
        ('box', 'waist', 'spine', (0, 0, 1.46), (0.30, 0.18, 0.28), CLOTH),
        ('box', 'chest', 'chest', (0, 0, 1.70), (0.34, 0.20, 0.30), CLOTH),
        ('box', 'neck', 'head', (0, 0, 1.86), (0.12, 0.10, 0.10), SKIN),
        ('ball', 'head', 'head', (0, 0, 2.14), 0.22, SKIN),
        # gear: the bucket is the single most important silhouette cue of the whole set
        ('tube', 'bucket', 'head', (0, 0, 2.20), 0.30, 0.44, METAL),
        ('box', 'chestplate', 'chest', (0, 0.20, 1.52), (0.52, 0.12, 0.46), METAL),
        ('box', 'thigh.L', 'thigh.L', (0.10, 0, 0.84), (0.14, 0.15, 0.52), CLOTH),
        ('box', 'shin.L', 'shin.L', (0.10, 0, 0.32), (0.12, 0.13, 0.46), CLOTH),
        ('box', 'thigh.R', 'thigh.R', (-0.10, 0, 0.84), (0.14, 0.15, 0.52), CLOTH),
        ('box', 'shin.R', 'shin.R', (-0.10, 0, 0.32), (0.12, 0.13, 0.46), CLOTH),
        ('box', 'upperarm.L', 'upperarm.L', (0.225, -0.12, 1.71), (0.11, 0.30, 0.12), CLOTH),
        ('box', 'lowerarm.L', 'lowerarm.L', (0.275, -0.36, 1.61), (0.10, 0.28, 0.11), SKIN),
        ('box', 'upperarm.R', 'upperarm.R', (-0.225, -0.12, 1.71), (0.11, 0.30, 0.12), CLOTH),
        ('box', 'lowerarm.R', 'lowerarm.R', (-0.275, -0.36, 1.61), (0.10, 0.28, 0.11), SKIN),
    ]


# -------------------------------------------------------------------- shooter
def shooter_bones():
    # Walker skeleton; the left arm (+x) is posed to carry the rifle at x = 0.34.
    return [
        ('root',       (0, 0, 0.00), (0, 0, 0.28), None),
        ('hips',       (0, 0, 1.02), (0, 0, 1.28), 'root'),
        ('spine',      (0, 0, 1.28), (0, 0, 1.52), 'hips'),
        ('chest',      (0, 0, 1.52), (0, 0, 1.78), 'spine'),
        ('head',       (0, 0, 1.82), (0, 0, 2.16), 'chest'),
        ('upperarm.L', (0.19, 0, 1.70), (0.26, -0.30, 1.62), 'chest'),
        ('lowerarm.L', (0.26, -0.30, 1.62), (0.32, -0.58, 1.54), 'upperarm.L'),
        ('upperarm.R', (-0.19, 0, 1.70), (-0.24, -0.26, 1.60), 'chest'),
        ('lowerarm.R', (-0.24, -0.26, 1.60), (-0.29, -0.50, 1.52), 'upperarm.R'),
        ('thigh.L',    (0.10, 0, 1.05), (0.10, 0, 0.55), 'hips'),
        ('shin.L',     (0.10, 0, 0.55), (0.10, 0, 0.08), 'thigh.L'),
        ('thigh.R',    (-0.10, 0, 1.05), (-0.10, 0, 0.55), 'hips'),
        ('shin.R',     (-0.10, 0, 0.55), (-0.10, 0, 0.08), 'thigh.R'),
    ]


def shooter_parts():
    return [
        ('box', 'pelvis', 'hips', (0, 0, 1.14), (0.30, 0.20, 0.26), CLOTH),
        ('box', 'waist', 'spine', (0, 0, 1.40), (0.30, 0.18, 0.28), CLOTH),
        ('box', 'chest', 'chest', (0, 0, 1.64), (0.34, 0.20, 0.30), CLOTH),
        ('box', 'neck', 'head', (0, 0, 1.80), (0.12, 0.10, 0.10), SKIN),
        ('ball', 'head', 'head', (0, 0, 2.075), 0.225, SKIN),
        # gear: rifle on the left arm, barrel pointing forward (-Y), pack on the back
        ('box', 'rifle', 'lowerarm.L', (0.34, 0.50, 1.50), (0.09, 0.95, 0.12), METAL),
        ('tube_forward', 'barrel', 'lowerarm.L', (0.34, 1.05, 1.50), 0.035, 0.50, METAL),
        ('box', 'backpack', 'chest', (0, 0, 1.33), (0.34, 0.30, 0.30), METAL),
        ('box', 'thigh.L', 'thigh.L', (0.10, 0, 0.80), (0.14, 0.15, 0.52), CLOTH),
        ('box', 'shin.L', 'shin.L', (0.10, 0, 0.30), (0.12, 0.13, 0.46), CLOTH),
        ('box', 'thigh.R', 'thigh.R', (-0.10, 0, 0.80), (0.14, 0.15, 0.52), CLOTH),
        ('box', 'shin.R', 'shin.R', (-0.10, 0, 0.30), (0.12, 0.13, 0.46), CLOTH),
        ('box', 'upperarm.L', 'upperarm.L', (0.225, -0.15, 1.66), (0.11, 0.34, 0.12), CLOTH),
        ('box', 'lowerarm.L', 'lowerarm.L', (0.29, -0.44, 1.58), (0.10, 0.32, 0.11), SKIN),
        ('box', 'upperarm.R', 'upperarm.R', (-0.215, -0.13, 1.65), (0.11, 0.32, 0.12), CLOTH),
        ('box', 'lowerarm.R', 'lowerarm.R', (-0.265, -0.38, 1.56), (0.10, 0.30, 0.11), SKIN),
    ]


# ------------------------------------------------------------------ animation
import math


def q(axis, angle):
    import mathutils
    return mathutils.Quaternion(axis, angle)


X = (1, 0, 0)
Z = (0, 0, 1)
ID = q(X, 0.0)


def clear_pose(arm):
    for pb in arm.pose.bones:
        pb.rotation_quaternion = ID
        pb.location = (0, 0, 0)


def key(pb, frame, rot=None, loc=None):
    if rot is not None:
        pb.rotation_quaternion = rot
        pb.keyframe_insert('rotation_quaternion', frame=frame)
    if loc is not None:
        pb.location = loc
        pb.keyframe_insert('location', frame=frame)


def new_action(arm, name):
    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    if arm.animation_data is None:
        arm.animation_data_create()
    arm.animation_data.action = action
    clear_pose(arm)
    return action


# Per-kind shamble stride amplitude. The forward lean of the runner is baked into its bones.
TUNING = {
    'walker':  0.34,
    'runner':  0.55,
    'brute':   0.28,
    'bucket':  0.32,
    'shooter': 0.30,
}


def anim_idle(arm, kind):
    a = new_action(arm, 'idle')
    pb = arm.pose.bones
    # A slow sway; the arms stay in their reaching-forward bind pose on purpose.
    for f, s in ((0, 0.0), (18, 1.0), (36, 0.0)):
        key(pb['root'], f, loc=(0, 0, -0.015 * s))
        key(pb['chest'], f, rot=q(X, 0.03 * s))
        key(pb['head'], f, rot=q(Z, 0.06 * s))
    return a


def anim_walk(arm, kind):
    stride = TUNING[kind]
    a = new_action(arm, 'walk')
    pb = arm.pose.bones
    # 36 frames at 30 fps = 1.2 s per stride, against 1.13-1.53 m/s of zombie speed.
    # The right leg drags at ~0.7x: a shamble, not a march.
    for f, s in ((0, 1), (9, 0), (18, -1), (27, 0), (36, 1)):
        key(pb['thigh.L'], f, rot=q(X, stride * s))
        key(pb['thigh.R'], f, rot=q(X, -stride * 0.72 * s))
        key(pb['shin.L'], f, rot=q(X, max(0.0, -0.50 * s)))
        key(pb['shin.R'], f, rot=q(X, max(0.0, 0.34 * s)))
        key(pb['upperarm.L'], f, rot=q(X, -0.12 * s))
        key(pb['upperarm.R'], f, rot=q(X, 0.12 * s))
        key(pb['root'], f, loc=(0, 0, 0.025 if s == 0 else 0.0))
    # The loll: the head rolls out of phase with the stride.
    for f, r in ((0, 0.05), (18, -0.07), (36, 0.05)):
        key(pb['head'], f, rot=q(Z, r))
    return a


def anim_run(arm, kind):
    a = new_action(arm, 'run')
    pb = arm.pose.bones
    for f, s in ((0, 1), (5, 0), (9, -1), (14, 0), (18, 1)):
        key(pb['thigh.L'], f, rot=q(X, 0.78 * s))
        key(pb['thigh.R'], f, rot=q(X, -0.78 * s))
        key(pb['shin.L'], f, rot=q(X, max(0.0, -0.90 * s)))
        key(pb['shin.R'], f, rot=q(X, max(0.0, 0.90 * s)))
        key(pb['upperarm.L'], f, rot=q(X, -0.50 * s))
        key(pb['upperarm.R'], f, rot=q(X, 0.50 * s))
        key(pb['spine'], f, rot=q(X, 0.22))
        key(pb['root'], f, loc=(0, 0, 0.05 if s == 0 else 0.0))
    return a


def anim_attack(arm, kind):
    a = new_action(arm, 'attack')
    pb = arm.pose.bones
    # Lunge and claw down: the arms already reach forward in the bind pose, so a positive
    # X swing brings them down onto the squad. The brute hits 1.3x harder.
    heavy = 1.3 if kind == 'brute' else 1.0
    for f, k in ((0, 0.0), (4, 1.0), (7, 0.9), (12, 0.3), (18, 0.0)):
        key(pb['chest'], f, rot=q(X, -0.22 * k * heavy))
        key(pb['upperarm.L'], f, rot=q(X, 0.35 * k))
        key(pb['upperarm.R'], f, rot=q(X, 0.35 * k))
        key(pb['lowerarm.L'], f, rot=q(X, -0.25 * k))
        key(pb['lowerarm.R'], f, rot=q(X, -0.25 * k))
        key(pb['root'], f, loc=(0, -0.10 * k, 0.0))
    return a


def anim_shoot(arm, kind):
    a = new_action(arm, 'shoot')
    pb = arm.pose.bones
    # Recoil: the kick peaks two frames in and holds two more, so it survives at 60 fps.
    for f, kick in ((0, 0.0), (2, 1.0), (4, 1.0), (10, 0.25), (18, 0.0)):
        key(pb['chest'], f, rot=q(X, 0.12 * kick))
        key(pb['upperarm.L'], f, rot=q(X, -0.18 * kick))
        key(pb['lowerarm.L'], f, rot=q(X, 0.15 * kick))
        key(pb['root'], f, loc=(0, 0.03 * kick, 0))
    return a


def anim_hurt(arm, kind):
    a = new_action(arm, 'hurt')
    pb = arm.pose.bones
    for f, k in ((0, 0.0), (3, 1.0), (12, 0.0)):
        key(pb['chest'], f, rot=q(X, 0.28 * k))
        key(pb['head'], f, rot=q(X, 0.20 * k))
        key(pb['root'], f, loc=(0, 0.04 * k, 0))
    return a


def anim_death(arm, kind):
    a = new_action(arm, 'death')
    pb = arm.pose.bones
    # Falls on its face toward the squad; the last frame is held by clampWhenFinished.
    for f, k in ((0, 0.0), (8, 0.55), (18, 1.0), (24, 1.0)):
        key(pb['root'], f, rot=q(X, 1.45 * k), loc=(0, 0, 0.06 * k))
        key(pb['chest'], f, rot=q(X, -0.20 * k))
        key(pb['head'], f, rot=q(X, -0.30 * k))
        key(pb['upperarm.L'], f, rot=q(X, -0.50 * k))
        key(pb['upperarm.R'], f, rot=q(X, -0.50 * k))
    return a


ANIM_BUILDERS = {
    'idle': anim_idle,
    'walk': anim_walk,
    'run': anim_run,
    'attack': anim_attack,
    'shoot': anim_shoot,
    'hurt': anim_hurt,
    'death': anim_death,
}


# ------------------------------------------------------------------ assembly
def tube_forward(name, centre, radius, length, colour):
    # A cylinder lying along -Y (the facing direction), for the rifle barrel.
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius, depth=length, location=centre)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = (math.pi / 2, 0, 0)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    paint(obj, colour)
    return obj


def build_armature(bones):
    arm = bpy.data.armatures.new('ZombieArmature')
    obj = bpy.data.objects.new('Zombie', arm)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')

    made = {}
    for name, head, tail, _parent in bones:
        eb = arm.edit_bones.new(name)
        eb.head = head
        eb.tail = tail
        eb.use_connect = False
        made[name] = eb
    for name, _h, _t, parent in bones:
        if parent:
            made[name].parent = made[parent]

    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return obj


def build_body(parts):
    made = []
    for part in parts:
        shape = part[0]
        if shape == 'box':
            _, name, bone, centre, size, colour = part
            # Boxes are capsules now: the authored (centre, size) table still decides the extent,
            # but the cross-section is round, so a zombie reads as a body rather than a crate.
            objp = capsule('p_' + name, centre, size, colour)
            pt.assign_uv(objp, zone_for(colour))
            made.append((objp, bone))
        elif shape == 'ball':
            _, name, bone, centre, radius, colour = part
            objp = ball('p_' + name, centre, radius, colour)
            pt.assign_uv(objp, zone_for(colour))
            made.append((objp, bone))
        elif shape == 'tube':
            _, name, bone, centre, radius, height, colour = part
            objp = tube('p_' + name, centre, radius, height, colour)
            pt.assign_uv(objp, zone_for(colour))
            made.append((objp, bone))
        else:  # 'tube_forward'
            _, name, bone, centre, radius, length, colour = part
            objp = tube_forward('p_' + name, centre, radius, length, colour)
            pt.assign_uv(objp, zone_for(colour))
            made.append((objp, bone))

    for obj, bone in made:
        vg = obj.vertex_groups.new(name=bone)
        vg.add(range(len(obj.data.vertices)), 1.0, 'REPLACE')

    bpy.ops.object.select_all(action='DESELECT')
    for obj, _bone in made:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = made[0][0]
    bpy.ops.object.join()
    body = bpy.context.active_object
    body.name = 'ZombieMesh'

    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.shade_smooth()

    apply_vertex_colour_material(body)
    return body


def apply_vertex_colour_material(body):
    # A single material that reads COLOR_0, so the GLB needs no texture at all.
    mat = bpy.data.materials.new('ZombieVertexColour')
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    for node in list(nodes):
        nodes.remove(node)

    out = nodes.new('ShaderNodeOutputMaterial')
    out.location = (320, 0)
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.location = (0, 0)
    bsdf.inputs['Roughness'].default_value = 0.85
    bsdf.inputs['Metallic'].default_value = 0.0
    if 'Specular IOR Level' in bsdf.inputs:
        bsdf.inputs['Specular IOR Level'].default_value = 0.2
    base_img, normal_img = pt.build_maps(name_base='ZombieBase', name_normal='ZombieNormal')

    tex = nodes.new('ShaderNodeTexImage')
    tex.image = base_img
    tex.location = (-520, 80)
    ntex = nodes.new('ShaderNodeTexImage')
    ntex.image = normal_img
    ntex.location = (-520, -200)
    ntex.image.colorspace_settings.name = 'Non-Color'
    nmap = nodes.new('ShaderNodeNormalMap')
    nmap.location = (-260, -200)
    nmap.inputs['Strength'].default_value = 1.2
    links.new(ntex.outputs['Color'], nmap.inputs['Color'])
    links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])

    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = COLOR_LAYER
    attr.location = (-520, -420)

    mix = nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.location = (-60, 40)
    mix.inputs['Fac'].default_value = 1.0
    links.new(attr.outputs['Color'], mix.inputs['Color1'])
    links.new(tex.outputs['Color'], mix.inputs['Color2'])
    links.new(mix.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    body.data.materials.append(mat)


VARIANTS = [
    ('walker', walker_bones(), walker_parts(), ('idle', 'walk', 'attack', 'hurt', 'death')),
    ('runner', runner_bones(), runner_parts(), ('idle', 'walk', 'run', 'attack', 'hurt', 'death')),
    ('brute', brute_bones(), brute_parts(), ('idle', 'walk', 'attack', 'hurt', 'death')),
    ('bucket', bucket_bones(), bucket_parts(), ('idle', 'walk', 'attack', 'hurt', 'death')),
    ('shooter', shooter_bones(), shooter_parts(), ('idle', 'walk', 'shoot', 'attack', 'hurt', 'death')),
]


def export_one(kind, bones, parts, clips):
    reset()
    arm = build_armature(bones)
    body = build_body(parts)

    body.parent = arm
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm

    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print('STATS %s triangles=%d verts=%d bones=%d materials=%d'
          % (kind, tris, len(body.data.vertices), len(arm.data.bones), len(body.data.materials)))

    for clip in clips:
        ANIM_BUILDERS[clip](arm, kind)

    arm.animation_data.action = bpy.data.actions['idle']
    clear_pose(arm)

    out = os.path.join(OUT_DIR, kind + '.glb')
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = arm

    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format='GLB',
        use_selection=True,
        export_apply=False,          # must stay False: applying modifiers destroys the skin
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_vertex_color='ACTIVE',
        export_all_vertex_colors=False,
        export_materials='EXPORT',
        export_skins=True,
        export_def_bones=False,
        # NO BAKED CLIPS (2026-12-11): the requirement is that animation lives in code, not in
        # a GLB produced by Blender. Geometry + the 13-bone skeleton are exported; every pose is
        # computed at runtime by `src/entities/rigPose.ts`.
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_draco_position_quantization=14,
        export_draco_normal_quantization=10,
    )

    size = os.path.getsize(out)
    print('EXPORTED %s bytes=%d' % (out, size))
    return tris


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    failed = False
    for kind, bones, parts, clips in VARIANTS:
        tris = export_one(kind, bones, parts, clips)
        if tris > TRIANGLE_BUDGET:
            print('FAIL %s triangle budget exceeded: %d > %d' % (kind, tris, TRIANGLE_BUDGET))
            failed = True
    if failed:
        sys.exit(1)
    print('ALL_ZOMBIES_EXPORTED')


main()
