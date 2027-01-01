"""Inspect an independently reopened, full-resolution Tuck.blend in Blender."""

import json
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def inspect_scene(scene):
    assert scene.render.engine == 'CYCLES'
    assert 'Clay' in bpy.data.materials
    assert scene.camera and scene.camera.data.type == 'ORTHO'
    assert not bpy.data.libraries and not bpy.data.armatures
    assert not any(image.source == 'FILE' for image in bpy.data.images)
    assert not any(ob.animation_data for ob in scene.objects)
    for mesh in bpy.data.meshes:
        coords = np.empty(3 * len(mesh.vertices), np.float32)
        mesh.vertices.foreach_get('co', coords)
        assert coords.size and np.isfinite(coords).all(), mesh.name


def inspect_folds(scene):
    """Look for intersecting, unrelated faces in each finished surface."""
    deps = bpy.context.evaluated_depsgraph_get()
    count = 0
    for name in (
        'Competition trousers',
        'Competition singlet',
        'Arm and hand',
        'Head and neck',
        'Ear',
        'Waistband',
        'Ankle binding',
        'Ribbed sock',
    ):
        obj = scene.objects[name].evaluated_get(deps)
        faces = obj.data.polygons
        tree = BVHTree.FromObject(obj, deps)
        for i, j in tree.overlap(tree):
            if i < j and set(faces[i].vertices).isdisjoint(faces[j].vertices):
                raise AssertionError(f'{name} folds through itself at faces {i} and {j}')
        count += len(faces)
        del tree
    return count


def inspect_grip(scene):
    """Check evaluated arm vertices against the subdivided cloth.

    Both arms share a sculpt, with one mirrored object. Transform each
    into the coordinate space of the trousers. Distances are in mm.
    """
    deps = bpy.context.evaluated_depsgraph_get()
    trousers = scene.objects['Competition trousers']
    tree = BVHTree.FromObject(trousers, deps)
    sculpt = scene.objects['Arm and hand'].data
    arms = [o for o in scene.objects if o.data == sculpt]
    assert len(arms) == 2
    report = {}
    for arm in arms:
        obj = arm.evaluated_get(deps)
        transform = trousers.matrix_world.inverted() @ obj.matrix_world
        mesh = obj.to_mesh()
        mesh.transform(transform)
        xyz = np.empty(3 * len(mesh.vertices), np.float32)
        mesh.vertices.foreach_get('co', xyz)
        xyz = xyz.reshape(-1, 3)
        # The hands meet near the centre line. Neither should pass through it.
        assert (xyz[:, 1] * np.sign(transform[1][1]) > 0).all(), 'The two hands overlap'
        hand = BVHTree.FromPolygons(xyz, [p.vertices[:] for p in mesh.polygons])
        assert not hand.overlap(tree), 'An arm intersects the trousers'
        del hand
        obj.to_mesh_clear()
        # Select the part of the arm that can reach the trousers.
        xyz = xyz[(xyz[:, 0] > -0.096) & (xyz[:, 2] < 0.142) & (xyz[:, 2] > -0.149)]
        minima = np.full(6, np.inf)
        close = 0
        for row in xyz:
            point = Vector(row)
            nearest, normal, _, _ = tree.find_nearest(point, 0.004)
            if nearest is None:
                continue
            close += 1
            separation = (point - nearest).dot(normal) * 1000.0
            # A sample from each pad, followed by the arm and palm.
            if point.x > 0.247:
                i = sum(point.z < level for level in [0.030, -0.0025, -0.0275, -0.0525])
            else:
                i = 5
            minima[i] = min(minima[i], separation)
        side = 'left' if transform[1][1] > 0 else 'right'
        report[side + '.samples'] = close
        labels = ('thumb', 'index', 'middle', 'ring', 'little', 'arm')
        for part, value in zip(labels, minima, strict=True):
            report[f'{side}.{part}_mm'] = round(float(value), 3)
        assert np.min(minima) >= -0.001, 'Arm broke through the trousers'
        assert np.max(minima) < 1.0, 'Lost contact with the lower leg'
    return report


if __name__ == '__main__':
    started = time.monotonic()
    scene = bpy.context.scene
    inspect_scene(scene)
    faces = inspect_folds(scene)
    grip = inspect_grip(scene)
    print(
        json.dumps(
            {
                'event': 'tuck.check',
                'level': 'INFO',
                'outcome': 'ok',
                'duration_ms': round(1000 * (time.monotonic() - started)),
                'blender': bpy.app.version_string,
                'faces': faces,
                **grip,
            }
        )
    )
