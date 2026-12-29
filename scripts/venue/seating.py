"""Lower-tier seats and railings for the camera-translated competition halls.

The plate still receives their bounced light and shadows. This pass samples
the actual linked Blender objects at every vertex, sharing just the shapes
between placements. Only the optical centre for glossy highlights is fixed.
"""

from collections import Counter
from contextlib import ExitStack
from heapq import heappop, heappush
from json import dumps, loads
from math import cos, pi, sin
from struct import pack

import bpy

from props import _change, _display_rgb


class Seating:
    """Record a bay's repeated parts as its normal competition batch is built."""

    def __init__(self, batch):
        self.batch = batch
        self.forms = {}
        self.parts = []

    def _record(self, points, center, yaw=0.):
        # Rotate into Three coordinates. Local geometry has finer precision
        # than the translations, so the narrow rolled edges survive packing.
        xyz = tuple(round(c*4096) for x, y, z in points for c in (x, z, -y))
        shape = self.forms.setdefault(xyz, len(self.forms))
        self.parts.append((shape, center, yaw))

    def _hardware(self, start, center):
        x, y, z = center
        self._record(((a-x, b-y, c-z) for a, b, c in self.batch.vertices[start:]), center)

    def block(self, material, center, size):
        start = len(self.batch.vertices)
        self.batch.block(material, center, size)
        self._hardware(start, center)

    def pipe(self, material, start, end, radius, sides=6):
        offset = len(self.batch.vertices)
        self.batch.pipe(material, start, end, radius, sides)
        self._hardware(offset, tuple((a+b)*.5 for a, b in zip(start, end)))

    def stamp(self, prototype, center, yaw):
        self.batch.stamp(prototype, center, yaw)
        self._record(prototype.vertices, center, yaw)

    def mesh(self, bank):
        mesh = self.batch.mesh('Seating | ' + bank)
        # Use Blender's triangulation, including the concave return flanges.
        # Keep only the first occurrence of each repeated part in the bay.
        mesh.calc_loop_triangles()
        forms = list(self.forms)
        elements = [[] for _ in forms]
        first, offset = {}, 0
        for shape, _, _ in self.parts:
            count = len(forms[shape]) // 3
            if shape not in first:
                first[shape] = offset
            offset += count
        owners = {}
        for shape, start in first.items():
            for i in range(len(forms[shape]) // 3):
                owners[start+i] = (elements[shape], start)
        for triangle in mesh.loop_triangles:
            ids = triangle.vertices
            owner = owners.get(ids[0])
            if owner:
                indices, start = owner
                indices.extend(i-start for i in ids)
        mesh['seat_parts'] = dumps((list(zip(forms, elements)), self.parts), separators=(',', ':'))
        return mesh


def _assemble(mesh, sources):
    """One bake target, with separate lighting even for linked copies of a bay."""
    vertices, faces, slots, smooth, materials = [], [], [], [], {}
    forms, layouts = {}, {}
    for obj in sources:
        source = obj.data
        if source not in layouts:
            shapes, parts = loads(source['seat_parts'])
            groups = [forms.setdefault(tuple(points), (indices, [])) for points, indices in shapes]
            layouts[source] = [(len(shapes[i][0])//3, groups[i][1], center, yaw)
                               for i, center, yaw in parts]

        # competition._Hall.link places these bays by translation and Z yaw.
        # Keep the same order in the bake points and the per-part colour spans.
        base = len(vertices)
        angle = obj.rotation_euler.z
        c, s = cos(angle), sin(angle)
        x, y, z = obj.location
        offset = base
        for count, copies, (u, v, w), yaw in layouts[source]:
            position = (x+c*u-s*v, z+w, -y-s*u-c*v)
            copies.append((position, angle+yaw, offset))
            offset += count
        world = obj.matrix_world
        vertices.extend(world @ v.co for v in source.vertices)
        if offset != len(vertices):
            raise ValueError('Seating layout does not match the bake points')

        remap = [materials.setdefault(m, len(materials)) for m in source.materials]
        for poly in source.polygons:
            faces.append(tuple(base+i for i in poly.vertices))
            slots.append(remap[poly.material_index])
            smooth.append(poly.use_smooth)

    mesh.from_pydata(vertices, [], faces)
    for material in materials:
        mesh.materials.append(material)
    mesh.polygons.foreach_set('material_index', slots)
    mesh.polygons.foreach_set('use_smooth', smooth)
    mesh.update()
    colors = mesh.color_attributes
    colors.active_color = colors.new(name='Seating light', type='FLOAT_COLOR', domain='POINT')
    colors.render_color_index = 0
    mesh.update()
    return forms


def _palette(rgb):
    """Adapt 12-bit indices to this hall's dark finishes and bright rail glints."""
    pixels = list(zip(rgb[::3], rgb[1::3], rgb[2::3]))
    weights = Counter(pixels)
    groups = []

    def add(colors):
        counts = sum(weights[p] for p in colors)
        bounds = [(max(channel) - min(channel), i) for i, channel in enumerate(zip(*colors))]
        span, axis = max(bounds)
        # Prioritise large regions and rare highlights with a large error.
        heappush(groups, (-span*span*counts, axis, colors))

    add(list(weights))
    while len(groups) < 4096 and groups[0][0]:
        _, axis, colors = heappop(groups)
        split = sum(p[axis]*weights[p] for p in colors) // sum(weights[p] for p in colors)
        add([p for p in colors if p[axis] <= split])
        add([p for p in colors if p[axis] > split])

    lookup, palette = {}, bytearray()
    for index, (_, _, colors) in enumerate(groups):
        lookup.update((p, index) for p in colors)
        total = sum(weights[p] for p in colors)
        for axis in range(3):
            palette.append(round(sum(p[axis]*weights[p] for p in colors)/total))
    return palette, [lookup[p] for p in pixels]


def _pack(forms, rgb):
    """SEA1 little endian. See web/film/seats.js for the corresponding decoder."""
    palette, light = _palette(rgb)
    n_indices = sum(len(indices)*len(copies) for indices, copies in forms.values())
    data = bytearray(pack('<4sHHII', b'SEA1', len(palette)//3, len(forms), len(light), n_indices))
    data.extend(palette)
    for xyz, (indices, copies) in forms.items():
        count = len(xyz)//3
        if not count or count > 256 or count % 2 or not indices or max(indices) >= count:
            raise ValueError('Invalid seating prototype')
        data.extend(pack('<3H', count, len(indices), len(copies)))
        data.extend(pack(f'<{len(xyz)}h', *xyz))
        data.extend(bytes(indices))
        for position, yaw, start in copies:
            angle = round(yaw * 32768/pi)
            data.extend(pack('<3hH', *(round(c*512) for c in position), angle % 65536))
            for i in range(start, start+count, 2):
                a, b = light[i], light[i+1]
                data.extend((a & 255, (a >> 8) | ((b & 15) << 4), b >> 4))
    return data


def bake_seating(scene, out):
    """Bake seats.bin in the lit hall, restoring originals and camera on exit."""
    sources = [o for o in scene.objects if o.type == 'MESH' and o.name.startswith('Seating |')]
    if not sources:
        raise ValueError('No lower-tier seating found in the competition hall')
    layer = bpy.context.view_layer
    layer.update()
    with ExitStack() as cleanup:
        cleanup.callback(layer.update)
        mesh = bpy.data.meshes.new('Seating bake geometry')
        cleanup.callback(bpy.data.meshes.remove, mesh)
        forms = _assemble(mesh, sources)
        target = bpy.data.objects.new('Seating bake target', mesh)
        cleanup.callback(bpy.data.objects.remove, target, do_unlink=True)
        scene.collection.objects.link(target)
        camera = bpy.data.cameras.new('Seating eye')
        cleanup.callback(bpy.data.cameras.remove, camera)
        eye = bpy.data.objects.new('Seating eye', camera)
        cleanup.callback(bpy.data.objects.remove, eye, do_unlink=True)
        scene.collection.objects.link(eye)
        eye.location, eye.rotation_euler = (1.8, -11, 3.85), (pi/2, 0, 0)
        _change(cleanup, scene, 'camera', eye)
        _change(cleanup, scene.render.bake, 'view_from', 'ACTIVE_CAMERA')
        _change(cleanup, scene.render.bake, 'target', 'VERTEX_COLORS')
        _change(cleanup, scene.cycles, 'use_denoising', False)
        for obj in sources:
            _change(cleanup, obj, 'hide_render', True)
        for obj in bpy.context.selected_objects:
            cleanup.callback(obj.select_set, True)
            obj.select_set(False)
        layer.update()
        target.select_set(True)
        _change(cleanup, layer.objects, 'active', target)
        print('Baking seats', len(sources), 'bays,', len(mesh.vertices), 'vertices', flush=True)
        result = bpy.ops.object.bake(
            type='COMBINED', target='VERTEX_COLORS', use_selected_to_active=False,
            pass_filter={'DIRECT', 'INDIRECT', 'COLOR', 'DIFFUSE', 'GLOSSY', 'TRANSMISSION', 'EMIT'},
            use_clear=True, margin=0, save_mode='INTERNAL')
        if 'FINISHED' not in result:
            raise RuntimeError(f'Seating bake failed: {result}')
        rgb = _display_rgb(scene, mesh.color_attributes.active_color)
        data = _pack(forms, rgb)
        path = out / 'seats.bin'
        path.write_bytes(data)
        print('Wrote', path, len(forms), 'shapes,', len(data), 'bytes', flush=True)
