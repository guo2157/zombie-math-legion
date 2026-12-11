"""Procedural cloth / skin / metal maps, generated inside Blender and packed into the GLB.

Why generate instead of download: the project's rule is that the characters are not sourced from
an asset library. A texture that is *written by code* keeps that rule while giving the model what
a vertex colour cannot — weave, stains, pores, rust, and a normal map so the light reads form
instead of flat facets.

Layout: a 512 x 512 atlas split into four zones, each with its own pattern. Every part of the
body is UV-projected into the zone that matches its material, so the whole figure stays a single
primitive with a single material (one draw call per character).

    +-----------+-----------+
    |  cloth    |   skin    |   0.52..0.98 on u, 0.5..0.98 on v
    +-----------+-----------+
    |  gear     |  helmet   |   0.02..0.48 / 0.5..0.98 on u, 0.02..0.48 on v
    +-----------+-----------+
"""

import math

import bpy

SIZE = 320

# (u0, v0, u1, v1) per zone. The 0.02 inset keeps bilinear filtering from bleeding across zones.
ZONES = {
    'cloth': (0.02, 0.50, 0.48, 0.98),
    'skin': (0.52, 0.50, 0.98, 0.98),
    'gear': (0.02, 0.02, 0.48, 0.48),
    'helmet': (0.52, 0.02, 0.98, 0.48),
}


def _hash(x, y, seed=0):
    """Deterministic value noise in [0, 1). No RNG state, so two runs produce identical maps."""
    n = (x * 374761393 + y * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    n = (n ^ (n >> 13)) * 1274126177 & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


def _lerp(a, b, t):
    return a + (b - a) * t


def _smooth_noise(u, v, freq, seed):
    """Bilinear-smoothed value noise — cheap, but enough for cloth and rust at this scale."""
    x = u * freq
    y = v * freq
    ix, iy = int(x), int(y)
    fx, fy = x - ix, y - iy
    fx = fx * fx * (3 - 2 * fx)
    fy = fy * fy * (3 - 2 * fy)
    a = _hash(ix, iy, seed)
    b = _hash(ix + 1, iy, seed)
    c = _hash(ix, iy + 1, seed)
    d = _hash(ix + 1, iy + 1, seed)
    return _lerp(_lerp(a, b, fx), _lerp(c, d, fx), fy)


def _height(zone, u, v):
    """Base-colour value and a height field (0..1) used to derive the normal map."""
    if zone == 'cloth':
        # Three scales, because a 150 px figure only resolves the coarse ones: a twill weave that
        # is nearly invisible at gameplay distance, broad stains, and horizontal crease bands.
        weave = (math.sin(u * 260.0) * 0.5 + 0.5) * (math.sin(v * 260.0) * 0.5 + 0.5)
        stain = _smooth_noise(u, v, 5.0, 11)
        crease = abs(math.sin(v * 34.0 + _smooth_noise(u, v, 3.0, 31) * 3.0))
        base = 0.78 + 0.10 * weave
        if stain > 0.55:
            base -= 0.30 * (stain - 0.55) / 0.45
        base -= 0.18 * (1.0 - crease) ** 3  # crease shadow
        grit = _smooth_noise(u, v, 40.0, 3) * 0.06
        return base - grit, 0.35 * weave + 0.35 * stain + 0.3 * crease
    if zone == 'skin':
        # Mottled, slightly blotchy; undead variants keep the same map and rely on vertex tint.
        mottle = _smooth_noise(u, v, 9.0, 7)
        pores = _smooth_noise(u, v, 60.0, 5)
        base = 0.88 + 0.10 * (mottle - 0.5) - 0.05 * pores
        # Sunken cheeks / eye sockets: a broad dark patch, the only facial cue that survives
        # at gameplay distance.
        socket = _smooth_noise(u * 2.0, v * 2.0, 7.0, 41)
        if socket > 0.6:
            base -= 0.22 * (socket - 0.6) / 0.4
        return base, pores * 0.5 + mottle * 0.3 + socket * 0.2
    if zone == 'gear':
        # Scratched, rusty metal: long streaks plus rust speckle.
        streak = _smooth_noise(u * 0.15, v, 40.0, 13)
        rust = _smooth_noise(u, v, 26.0, 17)
        base = 0.60 + 0.14 * streak
        if rust > 0.5:
            base -= 0.26 * (rust - 0.5) / 0.5
        return base, streak * 0.5 + rust * 0.5
    # helmet: brushed shell with a few deep scratches
    brush = _smooth_noise(u * 3.0, v * 0.35, 60.0, 19)
    scratch = _smooth_noise(u, v * 0.2, 18.0, 23)
    base = 0.86 + 0.06 * brush
    if scratch > 0.72:
        base -= 0.3 * (scratch - 0.72) / 0.28
    return base, brush * 0.6 + scratch * 0.4


def _zone_of(u, v):
    for name, (u0, v0, u1, v1) in ZONES.items():
        if u0 <= u <= u1 and v0 <= v <= v1:
            return name
    return 'cloth'


def build_maps(name_base='BodyBase', name_normal='BodyNormal'):
    """Create two packed images: an sRGB-ish base map and a tangent-space normal map."""
    base = bpy.data.images.new(name_base, width=SIZE, height=SIZE, alpha=False)
    normal = bpy.data.images.new(name_normal, width=SIZE, height=SIZE, alpha=False, is_data=True)

    base_px = [0.0] * (SIZE * SIZE * 4)
    norm_px = [0.0] * (SIZE * SIZE * 4)
    eps = 1.0 / SIZE

    for y in range(SIZE):
        v = y / SIZE
        for x in range(SIZE):
            u = x / SIZE
            zone = _zone_of(u, v)
            value, h = _height(zone, u, v)
            _, hx = _height(zone, min(1.0, u + eps), v)
            _, hy = _height(zone, u, min(1.0, v + eps))
            # Central differences → normal, with a per-zone bump strength.
            strength = 6.5 if zone in ('cloth', 'skin') else 4.0
            nx = (h - hx) * strength * SIZE * eps * 60.0
            ny = (h - hy) * strength * SIZE * eps * 60.0
            nz = 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            i = (y * SIZE + x) * 4
            base_px[i] = value
            base_px[i + 1] = value
            base_px[i + 2] = value
            base_px[i + 3] = 1.0
            norm_px[i] = 0.5 + 0.5 * nx * inv
            norm_px[i + 1] = 0.5 + 0.5 * ny * inv
            norm_px[i + 2] = 0.5 + 0.5 * nz * inv
            norm_px[i + 3] = 1.0

    base.pixels = base_px
    normal.pixels = norm_px
    for img in (base, normal):
        img.pack()
    return base, normal


def assign_uv(obj, zone):
    """Planar-project a part into its material zone, so one atlas covers the whole figure."""
    me = obj.data
    layer = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    u0, v0, u1, v1 = ZONES[zone]

    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    mins = (min(xs), min(ys), min(zs))
    maxs = (max(xs), max(ys), max(zs))

    for poly in me.polygons:
        n = poly.normal
        ax = abs(n.x)
        ay = abs(n.y)
        az = abs(n.z)
        if az >= ax and az >= ay:
            ia, ib = 0, 1
        elif ax >= ay:
            ia, ib = 1, 2
        else:
            ia, ib = 0, 2
        span_a = max(1e-6, maxs[ia] - mins[ia])
        span_b = max(1e-6, maxs[ib] - mins[ib])
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            fa = (co[ia] - mins[ia]) / span_a
            fb = (co[ib] - mins[ib]) / span_b
            layer.data[li].uv = (u0 + (u1 - u0) * fa, v0 + (v1 - v0) * fb)
