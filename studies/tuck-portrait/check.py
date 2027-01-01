"""Inspect an independently reopened, full-resolution Tuck.blend in Blender."""

import json
import time
from itertools import pairwise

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
        'Arm and hand.001',
        'Head and neck',
        'Ear',
        'Ear.001',
        'Waistband',
        'Ankle binding',
        'Ankle binding.001',
        'Ribbed sock',
        'Ribbed sock.001',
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


def inspect_waist(scene):
    """Follow the raised edge of the elastic, measuring towards the shirt.

    A ray must land on the jersey within the thickness of the roll and
    backing. Test all the way round, including the two hip creases.
    """
    waist = scene.objects['Waistband']
    shirt = scene.objects['Competition singlet']
    tree = BVHTree.FromObject(shirt, bpy.context.evaluated_depsgraph_get())
    transform = shirt.matrix_world.inverted() @ waist.matrix_world
    vertices = waist.data.vertices

    def lip(label):
        index = waist.vertex_groups[label].index
        return [transform @ v.co for v in vertices if any(g.group == index for g in v.groups)]

    gaps = []
    for j, (outer, inside) in enumerate(zip(lip('Outer lip'), lip('Inner lip'), strict=True)):
        direction = (inside - outer).normalized()
        pos, normal, _, dist = tree.ray_cast(outer, direction, 0.030)
        assert pos is not None and normal.dot(direction) < 0, f'Waistband lost contact at {j}'
        gaps.append(dist * 1000)
    assert len(gaps) >= 64
    assert max(gaps) < 8.0, f'Waistband is {max(gaps):.2f} mm from jersey'
    return {
        'waist.samples': len(gaps),
        'waist.largest_mm': round(max(gaps), 3),
        'waist.back_mm': round(gaps[0], 3),
        'waist.mean_mm': round(float(np.mean(gaps)), 3),
    }


def seam_samples(path, transform, bevel):
    """Measure between the knots, including the last segment of a closed armhole."""
    assert path.type == 'POLY' and len(path.points) > 1
    knots = [(transform @ point.co.xyz, bevel * point.radius) for point in path.points]
    if path.use_cyclic_u:
        knots.append(knots[0])
    for (a, ra), (b, rb) in pairwise(knots):
        for t in (0, 0.25, 0.5, 0.75):
            yield a.lerp(b, t), ra + t * (rb - ra)
    if not path.use_cyclic_u:
        yield knots[-1]


def outer_fabric(vest):
    """Get the visible side of the jersey before its inward-facing lining is added."""
    lining = vest.modifiers['Folded fabric']
    previous = lining.show_viewport
    try:
        lining.show_viewport = False
        mesh = vest.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        vertices = [vest.matrix_world @ v.co for v in mesh.vertices]
        faces = [face.vertices[:] for face in mesh.polygons]
        return vertices, faces
    finally:
        lining.show_viewport = previous


def inspect_armholes(scene):
    """The binding can press into the shoulder, but its centre must stay outside the skin."""
    vest = scene.objects['Competition singlet']
    vertices, faces = outer_fabric(vest)
    deps = bpy.context.evaluated_depsgraph_get()
    trim = scene.objects['Bound edges']
    openings = {}
    for loop in trim.data.splines:
        # The neck loop alone straddles the centre of the body.
        sides = {np.sign(point.co.y) for point in loop.points}
        if len(sides) == 1:
            openings[sides.pop()] = loop
    assert set(openings) == {-1, 1}
    clearances, gaps = [], []
    backing = vest.modifiers['Folded fabric'].thickness
    for name in ('Arm and hand', 'Arm and hand.001'):
        arm = scene.objects[name]
        to_arm = arm.matrix_world.inverted()
        transform = to_arm @ trim.matrix_world
        tree = BVHTree.FromObject(arm, deps)
        loop = openings.pop(np.sign(transform[1][1]))
        assert loop.use_cyclic_u
        for p, radius in seam_samples(loop, transform, trim.data.bevel_depth):
            nearest, normal, _, _ = tree.find_nearest(p)
            clearance = (p - nearest).dot(normal)
            gap = clearance - radius
            assert clearance >= 0, f'{name} covers the binding centre by {-clearance * 1000:.2f} mm'
            assert gap <= backing, f'{name} lifted away from its binding by {gap * 1000:.2f} mm'
            clearances.append(clearance * 1000)
            gaps.append(gap * 1000)
        # Skin can emerge below the armhole even when the entire binding fits.
        shell = BVHTree.FromPolygons([to_arm @ v for v in vertices], faces)
        assert not tree.overlap(shell), f'{name} crosses the outer surface of the singlet'
        del tree, shell
    return {
        'armholes.samples': len(gaps),
        'armholes.min_clearance_mm': round(min(clearances), 3),
        'armholes.max_gap_mm': round(max(gaps), 3),
    }


def inspect_stitching(scene, trousers, tree):
    """The distance to the cloth must stay within the radius of the thread."""
    for name in ('Outseam', 'Outseam.001'):
        thread = scene.objects[name]
        transform = trousers.matrix_world.inverted() @ thread.matrix_world
        (path,) = thread.data.splines
        for point, radius in seam_samples(path, transform, thread.data.bevel_depth):
            _, _, _, gap = tree.find_nearest(point)
            assert gap <= radius, f'{name} missed the cloth by {1000 * (gap - radius):.3f} mm'


def inspect_trouser_contacts(scene):
    """Use one evaluated surface for the stitching and both grips."""
    deps = bpy.context.evaluated_depsgraph_get()
    trousers = scene.objects['Competition trousers']
    tree = BVHTree.FromObject(trousers, deps)
    inspect_stitching(scene, trousers, tree)
    return inspect_grip(scene, trousers, tree, deps)


def inspect_grip(scene, trousers, tree, deps):
    """Measure each grip in the coordinate space of the trousers, in mm."""
    arms = [scene.objects[name] for name in ('Arm and hand', 'Arm and hand.001')]
    assert arms[0].data != arms[1].data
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
        pads = {
            obj.vertex_groups[label.title() + ' pad'].index: label
            for label in ('thumb', 'index', 'middle', 'ring', 'little')
        }
        samples = {label: [] for label in pads.values()}
        for vertex in mesh.vertices:
            for g in vertex.groups:
                if g.group in pads and g.weight > 0.5:
                    samples[pads[g.group]].append(vertex.index)
        obj.to_mesh_clear()
        # Select the part of the arm that can reach the trousers.
        nearby = np.flatnonzero((xyz[:, 0] > -0.096) & (xyz[:, 2] < 0.142) & (xyz[:, 2] > -0.149))
        distances = np.full(len(xyz), np.inf)
        for i in nearby:
            point = Vector(xyz[i])
            nearest, normal, _, _ = tree.find_nearest(point, 0.004)
            if nearest is not None:
                distances[i] = (point - nearest).dot(normal) * 1000.0
        side = 'left' if transform[1][1] > 0 else 'right'
        report[side + '.samples'] = int(np.isfinite(distances).sum())
        assert distances.min() >= -0.001, f'{side} arm broke through the trousers'
        report[side + '.arm_mm'] = round(float(distances.min()), 3)
        for label, indices in samples.items():
            pad = distances[indices]
            assert np.count_nonzero(pad < 1.0) >= 3, f'{side} {label} lost contact with the shin'
            report[f'{side}.{label}_mm'] = round(float(pad.min()), 3)
    return report


if __name__ == '__main__':
    started = time.monotonic()
    scene = bpy.context.scene
    inspect_scene(scene)
    # Evaluate the same subdivision levels used by the final render.
    for obj in scene.objects:
        for modifier in obj.modifiers:
            if modifier.type == 'SUBSURF':
                modifier.levels = modifier.render_levels
    faces = inspect_folds(scene)
    grip = inspect_trouser_contacts(scene)
    print(
        json.dumps(
            {
                'event': 'tuck.check',
                'level': 'INFO',
                'outcome': 'ok',
                'duration_ms': round(1000 * (time.monotonic() - started)),
                'blender': bpy.app.version_string,
                'faces': faces,
                **inspect_waist(scene),
                **inspect_armholes(scene),
                **grip,
            }
        )
    )
