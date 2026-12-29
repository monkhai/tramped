"""Read the indexed surfaces exported by plates.js, in Blender metres."""

from pathlib import Path
import json

import bpy
import numpy as np


def game_to_blender(values):
    return np.ascontiguousarray(values[:, (0, 2, 1)] * np.array([1., -1., 1.], dtype='f'))


def read_mesh(folder, part):
    n, faces = part['count'], part['faces']
    raw = np.fromfile(folder / f"{part['id']}.mesh", dtype='<f4')
    if len(raw) != 8*n + 3*faces:
        raise ValueError('Incomplete surface buffer')
    points, normals = raw[:8*n].reshape(2, n, 4)
    indices = raw[8*n:].view('<u4').reshape(faces, 3)
    if indices.max() >= n or not np.isfinite(points).all() or not np.isfinite(normals).all():
        raise ValueError('Damaged surface geometry')
    return game_to_blender(points), game_to_blender(normals), indices, points[:, 3] > .5


def mesh_object(name, xyz, normals, indices):
    n = len(indices)
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(xyz))
    mesh.vertices.foreach_set('co', xyz.ravel())
    mesh.loops.add(3*n)
    mesh.loops.foreach_set('vertex_index', indices.astype('i').ravel())
    mesh.polygons.add(n)
    mesh.polygons.foreach_set('loop_start', np.arange(0, 3*n, 3, dtype='i'))
    mesh.polygons.foreach_set('use_smooth', np.ones(n, dtype=bool))
    mesh.update(calc_edges=True)
    mesh.normals_split_custom_set_from_vertices(normals.tolist())
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def manifest(folder):
    data = json.loads((Path(folder) / 'figure.json').read_text())
    if data['version'] != 1:
        raise ValueError('Unknown athlete format')
    return data


def character(folder, *, dress=True, open_grip=False, offset=(0., 0., 0.), on_floor=False):
    folder = Path(folder)
    data = manifest(folder)
    female = data['who'] == 'female'
    shapes = []
    for part in data['parts']:
        if not dress and part['part'] == 'wisps':
            continue
        xyz, normals, indices, palm = read_mesh(folder, part)
        if open_grip and palm.any():
            indices = indices[~palm[indices].any(axis=1)]
        shapes.append((part, xyz, normals, indices))
    shift = np.array(offset, dtype='f')
    if on_floor:
        shift[2] -= min(p[:, 2].min() for _, p, _, _ in shapes)
    objects = []
    for part, xyz, normals, indices in shapes:
        name = f"{data['who']} · {part['part']} {part['id']}"
        obj = mesh_object(name, xyz+shift, normals, indices)
        if dress:
            from surface import dress_mesh
            dress_mesh(obj, folder, part, female)
            if part['part'] == 'wisps' or part.get('locks'):
                from filaments import build_strands
                build_strands(folder, obj, part)
        objects.append(obj)
    bpy.context.view_layer.update()
    return objects
