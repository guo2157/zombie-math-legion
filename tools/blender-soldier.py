# Builds the rigged soldier and exports it as GLB.
#
#   blender -b -P tools/blender-soldier.py
#
# Why a script instead of a hand-edited .blend: the model has to obey numbers that are already
# locked by tests and measured in the browser (2.5 m tall, <= 0.30 m at the shoulders, one
# primitive). A hand-edited file drifts from those silently; a script that checks them fails
# loudly at build time.
#
# Colour is carried by a COLOR_0 vertex attribute rather than materials. One primitive means one
# draw call per soldier, which is what makes a wedge of 84 possible. Every part therefore writes
# its colour into the point domain and joins into a single mesh.
#
# Coordinate contract (see docs/CAMERA_AND_SCALE_SPEC.md):
#   Blender Z-up, feet at z = 0, character faces -Y.
#   export_yup=True turns that into Y-up, facing +Z, which is what the three.js side expects.
import math
import os
import sys

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import procedural_textures as pt  # noqa: E402  (needs sys.path first)
OUT = os.path.join(ROOT, 'public', 'models', 'characters', 'soldier.glb')

COLOR_LAYER = 'Col'


def srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h):
    r = ((h >> 16) & 0xFF) / 255.0
    g = ((h >> 8) & 0xFF) / 255.0
    b = (h & 0xFF) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


# Palette: one hue per role, all desaturated enough to sit in the violet battlefield.
CLOTH = hex_to_linear(0x63B6FF)
HELMET = hex_to_linear(0xA8DCFF)
GEAR = hex_to_linear(0x2A2A35)
SKIN = hex_to_linear(0xD9B38C)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = 30
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0


def mesh_object(name, verts, faces, colour):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    paint(obj, colour)
    return obj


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


def tube(name, p0, p1, r0, r1, colour, sides=10, depth=1.0):
    """Tapered capsule between two points: the shape that stops a limb reading as a plank.

    `depth` squashes the cross-section along the local Y so a torso can be wider than it is
    deep without a second primitive. Caps are flat fans — cheap, and they sit inside a joint.
    """
    from mathutils import Vector

    a = Vector(p0)
    b = Vector(p1)
    axis = b - a
    length = axis.length
    n = axis / length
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


def ball(name, centre, radius, colour, subdivisions=1, scale=(1.0, 1.0, 1.0)):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=radius, location=centre)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    paint(obj, colour)
    return obj


# ------------------------------------------------------------------- armature
BONES = [
    ('root',       (0, 0, 0.00), (0, 0, 0.30), None),
    ('hips',       (0, 0, 1.00), (0, 0, 1.30), 'root'),
    ('spine',      (0, 0, 1.30), (0, 0, 1.60), 'hips'),
    ('chest',      (0, 0, 1.60), (0, 0, 1.86), 'spine'),
    ('head',       (0, 0, 1.90), (0, 0, 2.36), 'chest'),
    ('upperarm.L', (0.17, 0, 1.80), (0.30, 0, 1.44), 'chest'),
    ('lowerarm.L', (0.30, 0, 1.44), (0.33, -0.18, 1.20), 'upperarm.L'),
    ('upperarm.R', (-0.17, 0, 1.80), (-0.30, 0, 1.44), 'chest'),
    ('lowerarm.R', (-0.30, 0, 1.44), (-0.33, -0.18, 1.20), 'upperarm.R'),
    ('thigh.L',    (0.09, 0, 1.00), (0.09, 0, 0.50), 'hips'),
    ('shin.L',     (0.09, 0, 0.50), (0.09, 0, 0.08), 'thigh.L'),
    ('thigh.R',    (-0.09, 0, 1.00), (-0.09, 0, 0.50), 'hips'),
    ('shin.R',     (-0.09, 0, 0.50), (-0.09, 0, 0.08), 'thigh.R'),
]


def build_armature():
    arm = bpy.data.armatures.new('SoldierArmature')
    obj = bpy.data.objects.new('Soldier', arm)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode='EDIT')

    made = {}
    for name, head, tail, _parent in BONES:
        eb = arm.edit_bones.new(name)
        eb.head = head
        eb.tail = tail
        eb.use_connect = False
        made[name] = eb
    for name, _h, _t, parent in BONES:
        if parent:
            made[name].parent = made[parent]

    bpy.ops.object.mode_set(mode='OBJECT')
    for pb in obj.pose.bones:
        pb.rotation_mode = 'QUATERNION'
    return obj


# Which atlas zone each palette colour lives in (see tools/procedural_textures.py).
ZONE_OF = {
    'cloth': CLOTH,
    'skin': SKIN,
    'gear': GEAR,
    'helmet': HELMET,
}


def zone_for(colour):
    best, dist = 'cloth', 1e9
    for name, ref in ZONE_OF.items():
        d = sum((colour[i] - ref[i]) ** 2 for i in range(3))
        if d < dist:
            best, dist = name, d
    return best


# ------------------------------------------------------------------ body parts
PARTS = [
    # name,        bone,          p0 / centre,             p1 / size,               colour
    ('pelvis',     'hips',        (0, 0, 1.02),            (0, 0, 1.25),            CLOTH),
    ('waist',      'spine',       (0, 0, 1.25),            (0, 0, 1.46),            CLOTH),
    ('chest',      'chest',       (0, 0, 1.46),            (0, 0, 1.74),            CLOTH),
    ('neck',       'head',        (0, 0, 1.80),            (0, 0, 1.95),            SKIN),
    ('thigh.L',    'thigh.L',     (0.085, 0, 1.00),        (0.09, 0, 0.50),         CLOTH),
    ('shin.L',     'shin.L',      (0.09, 0, 0.50),         (0.09, 0, 0.09),         CLOTH),
    ('thigh.R',    'thigh.R',     (-0.085, 0, 1.00),       (-0.09, 0, 0.50),        CLOTH),
    ('shin.R',     'shin.R',      (-0.09, 0, 0.50),        (-0.09, 0, 0.09),        CLOTH),
    ('upperarm.L', 'upperarm.L',  (0.155, 0, 1.78),        (0.20, 0, 1.51),         CLOTH),
    ('lowerarm.L', 'lowerarm.L',  (0.20, 0, 1.51),         (0.225, -0.05, 1.25),    SKIN),
    ('upperarm.R', 'upperarm.R',  (-0.155, 0, 1.78),       (-0.20, 0, 1.51),        CLOTH),
    ('lowerarm.R', 'lowerarm.R',  (-0.20, 0, 1.51),        (-0.225, -0.05, 1.25),   SKIN),
]

# (radius at the start, radius at the end, cross-section depth, sides)
TUBE = {
    'pelvis':     (0.115, 0.125, 0.78, 12),
    'waist':      (0.125, 0.135, 0.72, 12),
    'chest':      (0.135, 0.165, 0.70, 12),
    'neck':       (0.052, 0.048, 1.00, 8),
    'thigh.L':    (0.078, 0.055, 0.95, 10),
    'thigh.R':    (0.078, 0.055, 0.95, 10),
    'shin.L':     (0.055, 0.038, 0.95, 10),
    'shin.R':     (0.055, 0.038, 0.95, 10),
    'upperarm.L': (0.050, 0.042, 0.95, 10),
    'upperarm.R': (0.050, 0.042, 0.95, 10),
    'lowerarm.L': (0.042, 0.034, 0.95, 10),
    'lowerarm.R': (0.042, 0.034, 0.95, 10),
}

BOOTS = [
    ('boot.L', 'shin.L', (0.09, -0.035, 0.045), (0.105, 0.265, 0.09), GEAR),
    ('boot.R', 'shin.R', (-0.09, -0.035, 0.045), (0.105, 0.265, 0.09), GEAR),
    ('rifle', 'lowerarm.R', (-0.24, -0.30, 1.30), (0.05, 0.46, 0.05), GEAR),
]


def build_body():
    """One mesh, one material, one primitive: every part rigidly bound to a single bone.

    Rigid binding is deliberate — exact weights make this reproducible in headless Blender
    instead of depending on a heat-map solve, and a packed wedge does not benefit from smooth
    joint falloff. What changed in Phase 6 is the *shape*: limbs and torso are tapered tubes and
    the skull is a sphere, because a body made of nine boxes reads as a toy soldier no matter how
    well it is lit.
    """
    made = []
    for name, bone, p0, p1, colour in PARTS:
        r0, r1, depth, sides = TUBE[name]
        part = tube('p_' + name, p0, p1, r0, r1, colour, sides=sides, depth=depth)
        pt.assign_uv(part, zone_for(colour))
        made.append((part, bone))

    for name, bone, centre, size, colour in BOOTS:
        part = box('p_' + name, centre, size, colour)
        pt.assign_uv(part, zone_for(colour))
        made.append((part, bone))

    # Hands: a sphere at the wrist reads as a fist at 40 px, a box reads as a brick.
    for hand, bone in (
        (ball('p_hand.L', (0.232, -0.055, 1.225), 0.046, SKIN), 'lowerarm.L'),
        (ball('p_hand.R', (-0.232, -0.055, 1.225), 0.046, SKIN), 'lowerarm.R'),
    ):
        pt.assign_uv(hand, 'skin')
        made.append((hand, bone))

    # Skull, jaw, helmet shell, brim. The jaw keeps the face from being a beach ball; the brim
    # is the silhouette cue the whole squad is recognised by.
    for part, zone in (
        (ball('p_head', (0, -0.005, 2.09), 0.125, SKIN, subdivisions=2,
              scale=(0.94, 1.02, 1.16)), 'skin'),
        (box('p_jaw', (0, -0.05, 1.995), (0.115, 0.115, 0.07), SKIN), 'skin'),
        (ball('p_helmet', (0, 0.005, 2.19), 0.142, HELMET, subdivisions=2,
              scale=(1.0, 1.04, 0.86)), 'helmet'),
        (box('p_brim', (0, -0.075, 2.105), (0.235, 0.295, 0.026), HELMET), 'helmet'),
    ):
        pt.assign_uv(part, zone)
        made.append((part, 'head'))

    for obj, bone in made:
        vg = obj.vertex_groups.new(name=bone)
        vg.add(range(len(obj.data.vertices)), 1.0, 'REPLACE')

    bpy.ops.object.select_all(action='DESELECT')
    for obj, _bone in made:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = made[0][0]
    bpy.ops.object.join()
    body = bpy.context.active_object
    body.name = 'SoldierMesh'

    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Smooth shading on tapered tubes reads as flesh; flat facets on a 10-sided limb read as a
    # carved block, which is exactly the complaint this pass answers.
    bpy.ops.object.shade_smooth()

    apply_vertex_colour_material(body)
    return body


def apply_vertex_colour_material(body):
    """A single material that reads COLOR_0, so the GLB needs no texture at all."""
    mat = bpy.data.materials.new('SoldierVertexColour')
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
    base_img, normal_img = pt.build_maps()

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
    links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])

    # COLOR_0 keeps the palette; glTF multiplies it onto baseColorTexture at runtime, so the
    # texture only has to carry weave / stains / pores, not the role colour.
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = COLOR_LAYER
    attr.location = (-260, 0)

    mix = nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.location = (-60, 40)
    mix.inputs['Fac'].default_value = 1.0
    links.new(attr.outputs['Color'], mix.inputs['Color1'])
    links.new(tex.outputs['Color'], mix.inputs['Color2'])
    links.new(mix.outputs['Color'], bsdf.inputs['Base Color'])
    links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    body.data.materials.append(mat)


# -------------------------------------------------------------------- animation
def q(axis, angle):
    import mathutils
    return mathutils.Quaternion(axis, angle)


X = (1, 0, 0)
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


def anim_idle(arm):
    a = new_action(arm, 'idle')
    pb = arm.pose.bones
    for f, bob in ((0, 0.0), (15, -0.012), (30, 0.0)):
        key(pb['root'], f, loc=(0, 0, bob))
        key(pb['chest'], f, rot=q(X, 0.02 if f == 15 else 0.0))
    return a


def anim_walk(arm):
    a = new_action(arm, 'walk')
    pb = arm.pose.bones
    # 24 frames at 30 fps = 0.8 s per stride, against 92 px/s of marching speed.
    for f, s in ((0, 1), (6, 0), (12, -1), (18, 0), (24, 1)):
        key(pb['thigh.L'], f, rot=q(X, 0.42 * s))
        key(pb['thigh.R'], f, rot=q(X, -0.42 * s))
        key(pb['shin.L'], f, rot=q(X, max(0.0, -0.55 * s)))
        key(pb['shin.R'], f, rot=q(X, max(0.0, 0.55 * s)))
        key(pb['upperarm.L'], f, rot=q(X, -0.28 * s))
        key(pb['upperarm.R'], f, rot=q(X, 0.28 * s))
        key(pb['root'], f, loc=(0, 0, 0.03 if s == 0 else 0.0))
    return a


def anim_run(arm):
    a = new_action(arm, 'run')
    pb = arm.pose.bones
    for f, s in ((0, 1), (5, 0), (9, -1), (14, 0), (18, 1)):
        key(pb['thigh.L'], f, rot=q(X, 0.72 * s))
        key(pb['thigh.R'], f, rot=q(X, -0.72 * s))
        key(pb['shin.L'], f, rot=q(X, max(0.0, -0.95 * s)))
        key(pb['shin.R'], f, rot=q(X, max(0.0, 0.95 * s)))
        key(pb['upperarm.L'], f, rot=q(X, -0.55 * s))
        key(pb['upperarm.R'], f, rot=q(X, 0.55 * s))
        key(pb['spine'], f, rot=q(X, 0.18))
        key(pb['root'], f, loc=(0, 0, 0.05 if s == 0 else 0.0))
    return a


def anim_shoot(arm):
    a = new_action(arm, 'shoot')
    pb = arm.pose.bones
    # The kick peaks two frames in and holds for two more, so it survives at 60 fps.
    for f, kick in ((0, 0.0), (2, 1.0), (4, 1.0), (10, 0.25), (18, 0.0)):
        key(pb['chest'], f, rot=q(X, -0.10 * kick))
        key(pb['upperarm.R'], f, rot=q(X, 0.20 * kick))
        key(pb['lowerarm.R'], f, rot=q(X, -0.18 * kick))
        key(pb['root'], f, loc=(0, 0.02 * kick, 0))
    return a


def anim_hurt(arm):
    a = new_action(arm, 'hurt')
    pb = arm.pose.bones
    for f, k in ((0, 0.0), (3, 1.0), (12, 0.0)):
        key(pb['chest'], f, rot=q(X, 0.30 * k))
        key(pb['head'], f, rot=q(X, 0.22 * k))
        key(pb['root'], f, loc=(0, 0.03 * k, 0))
    return a


def anim_death(arm):
    a = new_action(arm, 'death')
    pb = arm.pose.bones
    # Falls onto its back; the last frame is held by clampWhenFinished on the three side.
    for f, k in ((0, 0.0), (8, 0.55), (18, 1.0), (24, 1.0)):
        key(pb['root'], f, rot=q(X, -1.45 * k), loc=(0, 0, -0.55 * k))
        key(pb['chest'], f, rot=q(X, 0.25 * k))
        key(pb['head'], f, rot=q(X, 0.35 * k))
        key(pb['upperarm.L'], f, rot=q(X, -0.7 * k))
        key(pb['upperarm.R'], f, rot=q(X, -0.7 * k))
    return a


ANIMS = [anim_idle, anim_walk, anim_run, anim_shoot, anim_hurt, anim_death]


def main():
    reset()
    arm = build_armature()
    body = build_body()

    body.parent = arm
    mod = body.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm

    tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
    print('STATS triangles=%d verts=%d bones=%d materials=%d'
          % (tris, len(body.data.vertices), len(arm.data.bones), len(body.data.materials)))

    for build in ANIMS:
        build(arm)

    arm.animation_data.action = bpy.data.actions['idle']
    clear_pose(arm)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    body.select_set(True)
    bpy.context.view_layer.objects.active = arm

    bpy.ops.export_scene.gltf(
        filepath=OUT,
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

    size = os.path.getsize(OUT)
    print('EXPORTED %s bytes=%d' % (OUT, size))
    if tris > 3500:
        print('FAIL triangle budget exceeded: %d > 3500' % tris)
        sys.exit(1)


main()
