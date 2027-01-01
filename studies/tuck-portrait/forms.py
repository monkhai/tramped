"""Small loft, sweep and joining tools used by the seated tuck sculpture."""

import math

import bmesh
import bpy
import numpy as np

# Drawing coordinates: forward, down, lateral. A unit on the drawing is
# 2.5 mm. Mirroring the third axis makes the near side of the figure.
UNIT = 0.0025
ORIGIN = np.array((190.0, 273.0, 0.0))
TAU = math.tau
cos, sin, pi = np.cos, np.sin, math.pi


def world(points):
    p = np.asarray(points, float) - ORIGIN
    return p[..., [0, 2, 1]] * [UNIT, UNIT, -UNIT]


def drawing(points, side=1):
    """Map Blender positions back to the drawing, reflecting the far side if needed."""
    return np.asarray(points, float)[..., [0, 2, 1]] * [1, -1, side] / UNIT + ORIGIN


def mirror(points, side):
    return points * np.array((1, 1, side))


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-10)


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bell(d, r):
    return np.exp(-np.square(d / r))


def arc(d):
    return np.arctan2(sin(d), cos(d))


def spline(ctrl, subdivisions=4, wrap=False):
    """Interpolate stations with a cardinal spline, including both ends."""
    a = np.asarray(ctrl, float)
    n = len(a) if wrap else len(a) - 1
    i = np.repeat(np.arange(n), subdivisions)
    t = np.tile(np.arange(subdivisions) / subdivisions, n)
    t = t.reshape((-1,) + (1,) * (a.ndim - 1))
    p, q, r, s = np.take(a, [i - 1, i, i + 1, i + 2], axis=0, mode='wrap' if wrap else 'clip')
    v = q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)))
    return v if wrap else np.concatenate([v, a[-1:]])


def group(name):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(c)
    return c


def link(name, data, material, collection):
    obj = bpy.data.objects.new(name, data)
    group(collection).objects.link(obj)
    if material:
        data.materials.append(bpy.data.materials[material])
    return obj


def smooth(obj):
    obj.data.polygons.foreach_set('use_smooth', np.ones(len(obj.data.polygons), dtype=bool))


def subdivide(obj, levels):
    if levels:
        sub = obj.modifiers.new('Surface subdivision', 'SUBSURF')
        sub.levels = min(1, levels)
        sub.render_levels = levels
    return obj


def mesh(name, points, faces, mat, collection='Figure', sub=0):
    geom = bpy.data.meshes.new(name)
    xyz = world(np.asarray(points).reshape(-1, 3))
    if not np.isfinite(xyz).all():
        raise ValueError('Invalid points in ' + name)
    geom.from_pydata(xyz.tolist(), [], faces)
    geom.update()
    bm = bmesh.new()
    bm.from_mesh(geom)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(geom)
    bm.free()
    obj = link(name, geom, mat, collection)
    smooth(obj)
    return subdivide(obj, sub)


def strips(n, m, closed=True, caps=True, loop=False):
    grid = np.arange(n * m).reshape(n, m)
    start = grid if loop else grid[:-1]
    end = np.roll(grid, -1, axis=0)[: len(start)]
    f = np.stack((start, np.roll(start, -1, 1), np.roll(end, -1, 1), end), axis=2)
    if not closed:
        f = f[:, :-1]
    faces = f.reshape(-1, 4).tolist()
    if caps and closed and not loop:
        faces.extend([grid[0, ::-1].tolist(), grid[-1].tolist()])
    return faces


def surface(name, rings, mat, collection='Figure', sub=1, side=1, closed=True, caps=True):
    f = strips(*rings.shape[:2], closed, caps)
    return mesh(name, mirror(rings, side), f, mat, collection, sub)


def section(center, a, b, angle, power=1.0):
    """Span an ellipse in two independently authored radial directions."""

    def shape(t):
        return np.sign(t) * np.abs(t) ** power

    return (
        center[:, None] + a[:, None] * shape(cos(angle))[..., None] + b[:, None] * shape(sin(angle))[..., None]
    )


def loft(ctrl, spans=4, sides=48, power=1.0):
    """Each station is a centre, a sagittal radius vector and a lateral width."""
    c = spline(ctrl, spans)
    b = np.zeros_like(c[:, :3])
    b[:, 2] = c[:, 5]
    if c.shape[1] == 8:
        b[:, :2] = c[:, 6:8]
    a = np.zeros_like(b)
    a[:, :2] = c[:, 3:5]
    angle = np.arange(sides)[None, :] * TAU / sides
    t = np.arange(len(c))[:, None] / spans
    return section(c[:, :3], a, b, angle, power), t, angle


def piping(name, paths, mat, collection, side=1, bevel=2, cyclic=False):
    """One or more centre lines with variable radii in drawing units."""
    data = bpy.data.curves.new(name, type='CURVE')
    data.dimensions = '3D'
    data.resolution_u = 1
    data.bevel_resolution = bevel
    data.bevel_depth = UNIT
    data.use_fill_caps = True
    for path in paths:
        p = np.asarray(path)
        pts = data.splines.new('POLY')
        pts.points.add(len(p) - 1)
        coords = np.ones((len(p), 4))
        coords[:, :3] = world(mirror(p[:, :3], side))
        pts.points.foreach_set('co', coords.ravel())
        pts.points.foreach_set('radius', np.maximum(0.001, p[:, 3]))
        pts.use_cyclic_u = cyclic
    return link(name, data, mat, collection)


def fuse(name, parts, resolution, passes=4, sub=0):
    """Join overlapping sculpt volumes on a signed-distance grid."""
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.object
    obj.name = obj.data.name = name
    obj.data.remesh_voxel_size = resolution * UNIT
    obj.data.use_remesh_preserve_volume = False
    bpy.ops.object.voxel_remesh()
    if passes:
        modifier = obj.modifiers.new('Polish the joins', 'SMOOTH')
        modifier.factor = 0.72
        modifier.iterations = passes
        bpy.ops.object.modifier_apply(modifier=modifier.name)
    smooth(obj)
    return subdivide(obj, sub)
