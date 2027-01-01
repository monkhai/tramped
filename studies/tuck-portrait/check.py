"""Inspect an independently reopened, full-resolution pose in Blender."""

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
        openings[sides.pop() if len(sides) == 1 else 0] = loop
    assert len(trim.data.splines) == 3 and set(openings) == {-1, 0, 1}
    clearances, gaps = [], []
    for name in ('Arm and hand', 'Arm and hand.001', 'Head and neck'):
        skin = scene.objects[name]
        local = skin.matrix_world.inverted()
        transform = local @ trim.matrix_world
        tree = BVHTree.FromObject(skin, deps)
        shell = BVHTree.FromPolygons([local @ v for v in vertices], faces)
        side = 0 if name == 'Head and neck' else np.sign(transform[1][1])
        loop = openings.pop(side)
        assert loop.use_cyclic_u
        for p, radius in seam_samples(loop, transform, trim.data.bevel_depth):
            nearest, normal, _, distance = tree.find_nearest(p)
            clearance = (p - nearest).dot(normal)
            gap = distance - radius
            assert clearance >= 0, f'{name} covers the binding centre by {-clearance * 1000:.2f} mm'
            assert gap <= 0, f'{name} lifted away from its binding by {gap * 1000:.2f} mm'
            assert shell.find_nearest(p)[3] <= radius, f'Binding at {name} misses the jersey'
            if side:
                clearances.append(clearance * 1000)
                # A negative gap is the margin still seated in the piping.
                gaps.append(gap * 1000)
        # An arm can emerge through a panel even when the entire binding fits.
        if side:
            assert not tree.overlap(shell), f'{name} crosses the outer surface of the singlet'
        del tree, shell
    return {
        'armholes.samples': len(gaps),
        'armholes.min_clearance_mm': round(min(clearances), 3),
        'armholes.max_gap_mm': round(max(gaps), 3),
    }


def inspect_stitching(scene, trousers, tree):
    """The distance to the cloth must stay within the radius of the thread."""
    for name in ('Outseam', 'Outseam.001', 'Centre seam'):
        thread = scene.objects[name]
        transform = trousers.matrix_world.inverted() @ thread.matrix_world
        (path,) = thread.data.splines
        for i, (point, radius) in enumerate(seam_samples(path, transform, thread.data.bevel_depth)):
            _, _, _, gap = tree.find_nearest(point)
            assert gap <= radius, f'{name} missed the cloth by {1000 * (gap - radius):.3f} mm at sample {i}'


def inspect_crown(scene):
    """Keep the scalp behind the ear bowls and hair and clear of the raised arms."""
    pose = scene.get('pose', 'tuck')
    deps = bpy.context.evaluated_depsgraph_get()
    head = scene.objects['Head and neck']
    local = head.matrix_world.inverted()
    tree = BVHTree.FromObject(head, deps)
    for name in ('Ear', 'Ear.001'):
        ear = scene.objects[name]
        to_head = local @ ear.matrix_world
        bowl = ear.vertex_groups['Concha'].index
        points = [to_head @ v.co for v in ear.data.vertices if any(g.group == bowl for g in v.groups)]
        assert points, f'{name} has no bowl samples'
        for p in points:
            q, n, _, _ = tree.find_nearest(p)
            assert (p - q).dot(n) > 0, f'Skull breaks through the bowl of {name}'
    if pose == 'tuck':
        return
    cap = scene.objects['Hairline']
    transform = local @ cap.matrix_world
    crown = cap.vertex_groups['Crown'].index
    vertices = [transform @ v.co for v in cap.data.vertices if any(g.group == crown for g in v.groups)]
    assert vertices, 'Missing crown samples'
    for p in vertices:
        q, n, _, _ = tree.find_nearest(p)
        assert (p - q).dot(n) > 0, 'Scalp breaks through the hair'
    if pose == 'takeoff':
        cap_mesh = cap.evaluated_get(deps).data
        roots = BVHTree.FromPolygons(
            [transform @ v.co for v in cap_mesh.vertices], [f.vertices[:] for f in cap_mesh.polygons]
        )
        ears = []
        for name in ('Ear', 'Ear.001'):
            ear = scene.objects[name].evaluated_get(deps)
            to_head = local @ ear.matrix_world
            ears.append(
                BVHTree.FromPolygons(
                    [to_head @ v.co for v in ear.data.vertices], [f.vertices[:] for f in ear.data.polygons]
                )
            )
        for name in ('Arm and hand', 'Arm and hand.001'):
            arm = scene.objects[name].evaluated_get(deps)
            to_head = local @ arm.matrix_world
            skin = BVHTree.FromPolygons(
                [to_head @ v.co for v in arm.data.vertices], [f.vertices[:] for f in arm.data.polygons]
            )
            assert not tree.overlap(skin) and not roots.overlap(skin), f'{name} crosses the head'
            assert not any(ear.overlap(skin) for ear in ears), f'{name} crosses an ear'


def inspect_trouser_contacts(scene):
    """Use one evaluated surface for the stitching and both grips."""
    deps = bpy.context.evaluated_depsgraph_get()
    trousers = scene.objects['Competition trousers']
    tree = BVHTree.FromObject(trousers, deps)
    inspect_stitching(scene, trousers, tree)
    if scene.get('pose', 'tuck') != 'tuck':
        for name in ('Ribbed sock', 'Ribbed sock.001'):
            obj = scene.objects[name].evaluated_get(deps)
            transform = trousers.matrix_world.inverted() @ obj.matrix_world
            sock = BVHTree.FromPolygons(
                [transform @ v.co for v in obj.data.vertices], [p.vertices[:] for p in obj.data.polygons]
            )
            assert not tree.overlap(sock), f'{name} pokes through the trousers'
    if scene.get('pose') == 'pike':
        # The hem and trousers overlap deliberately inside the elastic.
        # In front of it, the compression must leave two distinct surfaces.
        verts, faces = outer_fabric(scene.objects['Competition singlet'])
        local = trousers.matrix_world.inverted()
        points = [local @ v for v in verts]
        chest = [face for face in faces if any(points[i].x > 0.150 for i in face)]
        assert chest and not tree.overlap(BVHTree.FromPolygons(points, chest)), 'Chest crosses the thighs'
        head = scene.objects['Head and neck'].evaluated_get(deps)
        transform = local @ head.matrix_world
        skin = [transform @ v.co for v in head.data.vertices]
        skull = BVHTree.FromPolygons(skin, [f.vertices[:] for f in head.data.polygons])
        assert not tree.overlap(skull), 'The face intersects the shins'
        assert any(tree.find_nearest(v, 0.004)[0] is not None for v in skin if v.x > 0.55), (
            'The pike opened up at the shins'
        )
    return inspect_grip(scene, trousers, tree, deps)


def inspect_grip(scene, trousers, tree, deps):
    """Measure each grip in the coordinate space of the trousers, in mm."""
    arms = [scene.objects[name] for name in ('Arm and hand', 'Arm and hand.001')]
    assert arms[0].data != arms[1].data
    pose = scene.get('pose', 'tuck')
    report = {}
    previous = None
    for arm in arms:
        obj = arm.evaluated_get(deps)
        transform = trousers.matrix_world.inverted() @ obj.matrix_world
        mesh = obj.to_mesh()
        mesh.transform(transform)
        xyz = np.empty(3 * len(mesh.vertices), np.float32)
        mesh.vertices.foreach_get('co', xyz)
        xyz = xyz.reshape(-1, 3)
        side = 'left' if transform[1][1] > 0 else 'right'
        if pose != 'twist':
            assert (xyz[:, 1] * np.sign(transform[1][1]) > 0).all(), 'Arm crossed the midline'
        hand = BVHTree.FromPolygons(xyz, [p.vertices[:] for p in mesh.polygons])
        assert not hand.overlap(tree), 'An arm intersects the trousers'
        if pose == 'twist':
            # One fist deliberately crosses the midline to meet its partner.
            fingers = xyz[(xyz[:, 2] > 0.525) & (xyz[:, 0] > 0.126)]
            assert len(fingers) > 100 and fingers[:, 0].mean() > 0.15, (
                'The fists must stay in front of the chest'
            )
            assert fingers[:, 1].min() > 0, 'Both fists must finish on the same side'
            if previous is not None:
                assert not hand.overlap(previous), 'The two fists intersect'
                assert any(previous.find_nearest(Vector(v), 0.002)[0] is not None for v in fingers), (
                    'The two fists separated'
                )
            previous = hand
        if pose == 'takeoff':
            assert xyz[:, 2].max() > 1.24, 'The arm is short of full extension'
        del hand
        if pose in ('takeoff', 'twist'):
            obj.to_mesh_clear()
            continue
        pads = (
            {}
            if pose == 'straight'
            else {
                obj.vertex_groups[label.title() + ' pad'].index: label
                for label in ('thumb', 'index', 'middle', 'ring', 'little')
            }
        )
        samples = {label: [] for label in pads.values()}
        for vertex in mesh.vertices:
            for g in vertex.groups:
                if g.group in pads and g.weight > 0.5:
                    samples[pads[g.group]].append(vertex.index)
        obj.to_mesh_clear()
        # Select the part of the arm that can reach the trousers.
        if pose == 'pike':
            nearby = np.flatnonzero((xyz[:, 0] > 0.201) & (xyz[:, 0] < 0.8))
        elif pose == 'straight':
            nearby = np.flatnonzero(xyz[:, 2] < 0.02)
        else:
            nearby = np.flatnonzero((xyz[:, 0] > -0.096) & (xyz[:, 2] < 0.142) & (xyz[:, 2] > -0.149))
        distances = np.full(len(xyz), np.inf)
        contact_z = []
        for i in nearby:
            point = Vector(xyz[i])
            nearest, normal, _, gap = tree.find_nearest(point, 0.004)
            if nearest is not None:
                distances[i] = (point - nearest).dot(normal) * 1000.0
                if pose == 'straight' and gap < 0.001:
                    contact_z.append(point.z)
        if pose == 'straight':
            # The wrist and knuckles sit about 60 and 150 mm below the hip.
            # Exclude the wrist blend and allow the finger webs to lift.
            palm = [z for z in contact_z if -0.150 < z < -0.100]
            tips = [z for z in contact_z if z < -0.190]
            for label, patch in (('palm', palm), ('fingertips', tips)):
                assert len(patch) >= 3 and max(patch) - min(patch) >= 0.010, (
                    f'Expected 3 contacts spanning 10 mm between the {side} {label} and thigh'
                )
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
    inspect_crown(scene)
    grip = inspect_trouser_contacts(scene)
    print(
        json.dumps(
            {
                'event': 'tuck.check' if scene.get('pose', 'tuck') == 'tuck' else 'portrait.check',
                'pose': scene.get('pose', 'tuck'),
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
