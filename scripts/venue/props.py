"""Bake the rear equipment while it is still in the path-traced hall."""

from array import array
from contextlib import ExitStack
from math import ceil, isfinite, pi
from pathlib import Path
from struct import pack
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector


class _Assembly:
    """One bake target with independent samples across hard edges and seams."""

    def __init__(self):
        self.points, self.normals = [], []
        self.faces, self.slots, self.smooth = [], [], []
        self.materials, self.edge_samples = {}, {}

    def vertex(self, co, normal):
        self.points.append(co)
        self.normals.append(normal)
        return len(self.points) - 1

    def face(self, indices, slot, smooth):
        self.faces.append(indices)
        self.slots.append(slot)
        self.smooth.append(smooth)

    def sample(self, a, b, i, count):
        if a > b:
            a, b, i = b, a, count-i
        key = a, b, i, count
        if key not in self.edge_samples:
            t = i/count
            pos = self.points[a].lerp(self.points[b], t)
            normal = self.normals[a].lerp(self.normals[b], t).normalized()
            self.edge_samples[key] = self.vertex(pos, normal)
        return self.edge_samples[key]

    def panel(self, ids, slot, smooth):
        # A landing mat's flat cap is a single convex polygon. Give the top
        # interior samples so a wedge can shade only the portion under it.
        if len(ids) > 48:
            centre = sum((self.points[i] for i in ids), Vector()) / len(ids)
            normal = self.normals[ids[0]]
            ring = ids
            if normal.z > .5:
                for t in (.22, .48, .75):
                    inner = [self.vertex(self.points[i].lerp(centre, t), normal) for i in ids]
                    for j in range(len(ids)):
                        self.face((ring[j-1], ring[j], inner[j], inner[j-1]), slot, smooth)
                    ring = inner
            apex = self.vertex(centre, normal)
            for j in range(len(ids)):
                self.face((ring[j-1], ring[j], apex), slot, smooth)
            return

        # Long strips (especially the carpet rolls) otherwise interpolate
        # all the way from a dark floor contact to the sunlit upper edge.
        if len(ids) == 4:
            lengths = [(self.points[ids[i]]-self.points[ids[i-1]]).length for i in range(4)]
            across = min(lengths[1], lengths[3])
            along = min(lengths[0], lengths[2])
            count = ceil(max(across, along)/.30)
            if count > 1:
                a, b, c, d = ids if across >= along else ids[1:] + ids[:1]
                left, right = a, d
                for i in range(1, count):
                    u, v = self.sample(a, b, i, count), self.sample(d, c, i, count)
                    self.face((left, u, v, right), slot, smooth)
                    left, right = u, v
                self.face((left, b, c, right), slot, smooth)
                return
        self.face(ids, slot, smooth)

    def add(self, obj):
        # obj is evaluated, including its parent's pose and bevel modifiers.
        # Deliberately restart the lookup for every instance of a shared mesh.
        mesh = obj.data
        world = obj.matrix_world
        normal_matrix = world.to_3x3().inverted().transposed()
        mirrored = world.is_negative
        materials = [slot.material.original for slot in obj.material_slots]
        slots = [self.materials.setdefault(m, len(self.materials)) for m in materials]
        corners = mesh.corner_normals
        lookup = {}
        for poly in mesh.polygons:
            slot = slots[poly.material_index]
            ids = []
            for loop in poly.loop_indices:
                index = mesh.loops[loop].vertex_index
                normal = poly.normal
                if poly.use_smooth:
                    normal = corners[loop].vector if corners else mesh.vertices[index].normal
                key = index, slot, tuple(normal)
                if key not in lookup:
                    lookup[key] = self.vertex(world @ mesh.vertices[index].co,
                                              (normal_matrix @ normal).normalized())
                ids.append(lookup[key])
            if mirrored:
                ids.reverse()
            self.panel(ids, slot, poly.use_smooth)

    def populate(self, mesh):
        if not 0 < len(self.points) <= 65535:
            raise ValueError(f"Storage needs {len(self.points)} vertices, expected 1..65535")
        mesh.from_pydata(self.points, [], self.faces)
        for material in self.materials:
            mesh.materials.append(material)
        mesh.polygons.foreach_set("material_index", self.slots)
        mesh.polygons.foreach_set("use_smooth", self.smooth)
        mesh.update()
        mesh.normals_split_custom_set_from_vertices(self.normals)
        colors = mesh.color_attributes
        colors.active_color = colors.new(name="Baked light", type="FLOAT_COLOR", domain="POINT")
        colors.render_color_index = 0
        mesh.update()


def _display_rgb(scene, attribute):
    """Run scene-linear radiance through the same AgX look and exposure as the plates."""
    n = len(attribute.data)
    pixels = array('f', [0.]) * (4*n)
    attribute.data.foreach_get("color", pixels)
    if not n or not all(map(isfinite, pixels)):
        raise ValueError(f"{attribute.name} has missing or non-finite vertex colours")
    peak = tuple(max(pixels[c::4]) for c in range(3))
    if max(peak) <= 0:
        raise ValueError(f"{attribute.name} is unlit across all {n} vertices")
    print("Vertex radiance", attribute.name, n, peak, flush=True)

    # Blender addresses both images from the lower left. Read back the
    # display bytes without an input transform or a vertical flip.
    width, height = 256, ceil(n/256)
    pixels.extend([0.] * (4*(width*height-n)))
    pixels[3::4] = array('f', [1.]) * (width*height)
    with TemporaryDirectory(prefix="venue-colors-") as directory, ExitStack() as cleanup:
        path = str(Path(directory) / "display.png")
        image = bpy.data.images.new("Storage radiance", width, height, alpha=True, float_buffer=True)
        cleanup.callback(bpy.data.images.remove, image)
        image.pixels.foreach_set(pixels)
        image.update()
        fmt = scene.render.image_settings
        previous = fmt.file_format, fmt.color_mode, fmt.color_depth, fmt.color_management
        try:
            fmt.file_format, fmt.color_mode, fmt.color_depth = 'PNG', 'RGB', '8'
            fmt.color_management = 'FOLLOW_SCENE'
            image.save_render(filepath=path, scene=scene)
        finally:
            fmt.file_format, fmt.color_mode, fmt.color_depth, fmt.color_management = previous

        encoded = bpy.data.images.load(path, check_existing=False)
        cleanup.callback(bpy.data.images.remove, encoded)
        encoded.colorspace_settings.name = 'Non-Color'
        data = array('f', [0.]) * len(encoded.pixels)
        encoded.pixels.foreach_get(data)
        stride = encoded.channels
        rgb = bytearray(3*n)
        for c in range(3):
            rgb[c::3] = bytes(round(v*255) for v in data[c:n*stride:stride])
        return rgb


def _pack(points, triangles, rgb):
    """STR1 little endian. Header, triangle indices, UNORM16 xyz, sRGB8 rgb."""
    # Rotate by -90 degrees around X. Winding is unchanged, floor height is 0.
    xyz = [(x, z, -y) for x, y, z in points]
    lo = [min(axis) for axis in zip(*xyz)]
    span = [max(axis)-low for axis, low in zip(zip(*xyz), lo)]
    scale = [65535/d if d else 0 for d in span]
    data = bytearray(pack('<4sII6f', b'STR1', len(xyz), 3*len(triangles), *lo, *span))
    for tri in triangles:
        data.extend(pack('<3H', *tri.vertices))
    for p in xyz:
        data.extend(pack('<3H', *(round((p[i]-lo[i])*scale[i]) for i in range(3))))
    data.extend(rgb)
    return data


def _change(cleanup, obj, key, value):
    cleanup.callback(setattr, obj, key, getattr(obj, key))
    setattr(obj, key, value)


def bake_props(scene, objects, out):
    """Write storage.bin, then restore the original scene, even on a failed bake."""
    sources = list(objects)
    layer = bpy.context.view_layer
    layer.update()
    depsgraph = bpy.context.evaluated_depsgraph_get()
    batch = _Assembly()
    for source in sources:
        batch.add(source.evaluated_get(depsgraph))

    with ExitStack() as cleanup:
        cleanup.callback(layer.update)
        mesh = bpy.data.meshes.new("Equipment bake geometry")
        cleanup.callback(bpy.data.meshes.remove, mesh)
        batch.populate(mesh)
        target = bpy.data.objects.new("Equipment bake target", mesh)
        cleanup.callback(bpy.data.objects.remove, target, do_unlink=True)
        scene.collection.objects.link(target)

        # Match the optical centre in bake.py even if the last pass was an
        # overhead contact map or a panorama. Leave its camera intact.
        camera = bpy.data.cameras.new("Equipment eye")
        cleanup.callback(bpy.data.cameras.remove, camera)
        eye = bpy.data.objects.new("Equipment eye", camera)
        cleanup.callback(bpy.data.objects.remove, eye, do_unlink=True)
        scene.collection.objects.link(eye)
        eye.location, eye.rotation_euler = (1.8, -11, 3.85), (pi/2, 0, 0)
        _change(cleanup, scene, "camera", eye)
        _change(cleanup, scene.render.bake, "view_from", 'ACTIVE_CAMERA')
        _change(cleanup, scene.render.bake, "target", 'VERTEX_COLORS')
        # Neighbouring bake pixels may belong to entirely different props.
        _change(cleanup, scene.cycles, "use_denoising", False)
        for source in sources:
            _change(cleanup, source, "hide_render", True)
        for obj in bpy.context.selected_objects:
            cleanup.callback(obj.select_set, True)
            obj.select_set(False)
        layer.update()
        target.select_set(True)
        _change(cleanup, layer.objects, "active", target)
        print("Baking equipment", len(sources), "objects,", len(mesh.vertices), "vertices", flush=True)
        result = bpy.ops.object.bake(
            type='COMBINED', target='VERTEX_COLORS', use_selected_to_active=False,
            pass_filter={'DIRECT', 'INDIRECT', 'COLOR', 'DIFFUSE', 'GLOSSY', 'TRANSMISSION', 'EMIT'},
            use_clear=True, margin=0, save_mode='INTERNAL')
        if 'FINISHED' not in result:
            raise RuntimeError(f"Equipment bake failed: {result}")
        rgb = _display_rgb(scene, mesh.color_attributes.active_color)
        mesh.calc_loop_triangles()
        data = _pack(batch.points, mesh.loop_triangles, rgb)
        path = out / "storage.bin"
        path.write_bytes(data)
        print("Wrote", path, len(mesh.loop_triangles), "triangles,", len(data), "bytes", flush=True)
