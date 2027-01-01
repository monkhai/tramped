"""Make an interactive copy of a saved flight shape. Run in Blender background mode."""

import argparse
import json
import struct
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# Approximate triangle counts on the mobile copy. Keep more triangles
# at high curvature, especially the knuckles and the two loaded grips.
BUDGET = {
    'Arm and hand': 49200,
    'Head and neck': 13100,
    'Ear': 1100,
    'Competition trousers': 56200,
    'Ribbed sock': 5200,
    'Competition singlet': 96000,
    'Waistband': 8400,
    'Hairline': 2980,
    'Ankle binding': 2420,
    'Nail': 440,
    'Thumbnail': 442,
}


def simplify_curve(ob):
    # Outer fibres catch highlights in the offline render. Keep their
    # thicker curl guides and root layers on the interactive model.
    curls = ob.name.startswith('Curls')
    if curls and ob.data.materials[0].name != 'Hair':
        return False
    src = ob.data
    curves = bpy.data.curves.new(ob.name + ' guides', 'CURVE')
    curves.dimensions = '3D'
    curves.bevel_depth = src.bevel_depth
    curves.bevel_resolution = 0
    curves.materials.append(src.materials[0])
    for path in src.splines:
        n = len(path.points)
        radii = np.empty(n, np.float32)
        path.points.foreach_get('radius', radii)
        if curls and max(radii) < 1.18:
            continue
        p = np.empty(4 * n, np.float32)
        path.points.foreach_get('co', p)
        stride = 3 if curls else 4 if n > 600 else 2
        samples = np.arange(0, n, stride)
        if not path.use_cyclic_u and samples[-1] != n - 1:
            samples = np.append(samples, n - 1)
        ring = curves.splines.new('POLY')
        ring.points.add(len(samples) - 1)
        ring.points.foreach_set('co', p.reshape(n, 4)[samples].ravel())
        gauge = radii[samples] * (1.16 if curls else 1.0)
        ring.points.foreach_set('radius', gauge)
        ring.use_cyclic_u = path.use_cyclic_u
    ob.data = curves
    return True


def separate_panels(mesh):
    """Split the triangles at the zero contour of the dye mask.

    Bisect in pattern space. Interpolation carries physical height across
    the cut, so the orange and navy edges coincide in the final mesh.
    """
    bm = bmesh.new()
    bm.from_mesh(mesh)
    panel = bm.verts.layers.float['Panel']
    height = bm.verts.layers.float.new('Elevation')
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for v in bm.verts:
        v[height] = v.co.z
        v.co.z = v[panel]
    cut = bmesh.ops.bisect_plane(
        bm, geom=[*bm.verts, *bm.edges, *bm.faces], dist=1e-6, plane_co=(0, 0, 0), plane_no=(0, 0, 1)
    )
    edge = [e for e in cut['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    bmesh.ops.split_edges(bm, edges=edge)
    for v in bm.verts:
        near = v.co.z
        if abs(near) < 1.0e-5:
            near = max((e.other_vert(v).co.z for e in v.link_edges), key=abs, default=0.0)
        v[panel] = 1 if near > 0 else -1
    for v in bm.verts:
        v.co.z = v[height]
    if any(len({v[panel] for v in f.verts}) > 1 for f in bm.faces):
        raise ValueError('A face crosses the dye boundary')
    bm.verts.layers.float.remove(height)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def preserve_seams(scene, cloth, modifier):
    # The direct light drops very quickly below the elastic. Preserve
    # short triangles in this strip to keep contact shadows from bleeding
    # down the thighs and up the shins when interpolated from vertices.
    deps = bpy.context.evaluated_depsgraph_get()
    guards = []
    for name in ('Waistband', 'Ankle binding', 'Ankle binding.001'):
        band = scene.objects[name]
        guards.append((BVHTree.FromObject(band, deps), band.matrix_world.inverted() @ cloth.matrix_world))
    edges = cloth.vertex_groups.new(name='Bound edges')
    ids = [
        v.index
        for v in cloth.data.vertices
        if any(tree.find_nearest(convert @ v.co, 0.012)[0] is not None for tree, convert in guards)
    ]
    edges.add(ids, 1.0, 'REPLACE')
    modifier.vertex_group = edges.name
    modifier.invert_vertex_group = True
    modifier.vertex_group_factor = 0.18


def reduce(scene):
    bpy.ops.object.select_all(action='DESELECT')
    for ob in list(scene.objects):
        if ob.type == 'CURVE':
            if ob.name.startswith(('Outseam', 'Centre seam')) or not simplify_curve(ob):
                bpy.data.objects.remove(ob, do_unlink=True)
                continue
        elif ob.type == 'MESH':
            ob.modifiers.clear()
            budget = BUDGET.get(ob.name.split('.')[0], 2000)
            faces = len(ob.data.polygons)
            if faces > budget / 2:
                mod = ob.modifiers.new('Keep silhouette', 'DECIMATE')
                mod.ratio = budget / (2 * faces)
                if ob.name == 'Competition trousers':
                    preserve_seams(scene, ob, mod)
            if ob.name == 'Competition singlet':
                # Keep the cloth return under each arm and the collar.
                # Without it daylight leaks between skin and binding when
                # looking along the seam. Omit the hidden lining.
                hem = ob.modifiers.new('Turned edges', 'SOLIDIFY')
                hem.use_rim_only = True
                hem.thickness = 0.00255
                hem.offset = -1
        else:
            continue
        ob.select_set(True)
    bpy.context.view_layer.objects.active = scene.objects['Competition singlet']
    bpy.ops.object.convert(target='MESH')
    # Joining mirrored objects in world space requires consistent winding.
    for part in list(bpy.context.selected_objects):
        if part.matrix_world.determinant() < 0:
            part.data.flip_normals()
    separate_panels(scene.objects['Competition singlet'].data)
    bpy.ops.object.join()
    athlete = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    return athlete


def bake(scene, ob, samples, metal):
    mesh = ob.data
    layer = mesh.color_attributes.new(name='Studio', type='FLOAT_COLOR', domain='POINT')
    mesh.color_attributes.active_color = layer
    scene.cycles.samples = samples
    scene.cycles.device = 'CPU'
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    if metal:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.refresh_devices()
        for item in prefs.devices:
            item.use = item.type == 'METAL'
        if not any(item.use for item in prefs.devices):
            raise RuntimeError('No Metal GPU')
        scene.cycles.device = 'GPU'
    # A nail sits less than a millimetre above the skin. A vertex bake
    # would leave the shadow on the fingertip even where a triangle
    # extends past that tiny plate. Reconstruct the nail from its bed.
    if 'Nail' in mesh.materials:
        nodes = mesh.materials['Nail'].node_tree
        nodes.nodes.clear()
        nodes.links.new(
            nodes.nodes.new('ShaderNodeBsdfTransparent').outputs[0],
            nodes.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'],
        )
    bpy.ops.object.bake(
        type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT', 'COLOR'}, target='VERTEX_COLORS', use_clear=True
    )
    count = len(mesh.vertices)
    c = np.empty((count, 4), np.float32)
    layer.data.foreach_get('color', c.ravel())
    # Denoise over the 1-ring, preserving high-contrast edges.
    indices = np.empty(2 * len(mesh.edges), np.int32)
    mesh.edges.foreach_get('vertices', indices)
    i = indices
    j = indices.reshape(-1, 2)[:, ::-1].ravel()
    normals = np.empty_like(c[:, :3], order='C')
    mesh.vertices.foreach_get('normal', normals.ravel())
    align = np.maximum(0, (normals[i] * normals[j]).sum(axis=1))
    weights = align**3 * np.exp(
        -3.2 * np.sum((np.sqrt(np.maximum(0, c[i, :3])) - np.sqrt(np.maximum(0, c[j, :3]))) ** 2, axis=1)
    )
    tot = np.bincount(i, weights, minlength=count)
    for _ in range(2):
        for k in range(3):
            c[:, k] = (1.45 * c[:, k] + np.bincount(i, weights * c[j, k], minlength=count)) / (1.45 + tot)
    # Material response in the fourth channel. The standard opaque
    # material displays the lit RGB alone in other glTF viewers.
    parts = np.empty(count, np.int32)
    first = np.empty(len(mesh.polygons), np.int32)
    loops = np.empty(len(mesh.loops), np.int32)
    material = np.empty_like(first)
    mesh.polygons.foreach_get('loop_start', first)
    mesh.loops.foreach_get('vertex_index', loops)
    mesh.polygons.foreach_get('material_index', material)
    parts[loops] = np.repeat(material, np.diff(np.append(first, len(loops))))
    response = {'Hair': 0.25, 'Roots': 0.25, 'Skin': 0.5, 'Nail': 0.5, 'Shell': 0.75, 'Tangerine': 0.75}
    c[:, 3] = np.array([response.get(m.name, 1) for m in mesh.materials])[parts]
    hair = c[:, 3] == 0.25
    c[hair, :3] = c[hair, :3] * 1.56 + np.array([0.0058, 0.0031, 0.0023])
    light_nails(mesh, parts, c)
    trim = np.isin(parts, [mesh.materials.find(m) for m in ('Tangerine', 'Welt')])
    a, b = i[trim[i]], j[trim[i]]
    degree = np.bincount(a, minlength=count)[trim]
    for _ in range(5):
        for k in range(3):
            c[trim, k] = (2 * c[trim, k] + np.bincount(a, c[b, k], minlength=count)[trim]) / (2 + degree)
    c[:, :3] = np.clip(c[:, :3], 0, 1)
    layer.data.foreach_set('color', c.ravel())


def light_nails(mesh, parts, color):
    """Continue the light on the skin underneath the translucent nail bed.

    Find the lit portion of the fingertip, ignoring creases between fingers
    and the occlusion left by the embedded edge of the plate.
    """
    skin = parts == mesh.materials.find('Skin')
    tree = KDTree(int(skin.sum()))
    for idx in np.flatnonzero(skin):
        tree.insert(mesh.vertices[idx].co, int(idx))
    tree.balance()
    bed = np.zeros_like(color[:, :3])
    for idx in np.flatnonzero(parts == mesh.materials.find('Nail')):
        hits = tree.find_n(mesh.vertices[idx].co, 22)
        samples = color[[n for _, n, _ in hits], :3]
        key = np.mean(samples[np.argsort(samples[:, 0])[-8:]], axis=0)
        color[idx, :3] = key * [1.045, 1.11, 1.19]
        for _, n, d in hits:
            if d < 0.0026:
                bed[n] = np.maximum(bed[n], key * max(0, 1 - d / 0.0048))
    np.maximum(color[:, :3], bed, out=color[:, :3])


def export(ob, dest):
    ob.data.materials.clear()
    ob.name = ob.data.name = dest.stem.title()
    ob.data.color_attributes.active_color = ob.data.color_attributes['Studio']
    bpy.ops.export_scene.gltf(
        filepath=str(dest),
        export_format='GLB',
        use_selection=True,
        export_materials='NONE',
        export_vertex_color='ACTIVE',
        export_active_vertex_color_when_no_material=True,
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=7,
        export_draco_position_quantization=15,
        export_draco_normal_quantization=10,
        export_draco_color_quantization=9,
        export_texcoords=False,
        export_cameras=False,
        export_animations=False,
    )
    mark_unlit(dest)


def mark_unlit(dest):
    """Display the baked light in regular glTF viewers without lighting it twice.

    Blender omits materials when exporting a custom vertex colour attribute.
    Add a single opaque material. The compressed geometry stays byte-identical.
    """
    raw = dest.read_bytes()
    magic, version, total, size, kind = struct.unpack_from('<4sIII4s', raw)
    if (magic, version, total, kind) != (b'glTF', 2, len(raw), b'JSON'):
        raise ValueError('Expected a GLB 2.0 container')
    doc = json.loads(raw[20 : 20 + size])
    (mesh,) = doc['meshes']
    (part,) = mesh['primitives']
    if 'COLOR_0' not in part['attributes'] or 'KHR_draco_mesh_compression' not in part.get('extensions', {}):
        raise ValueError('The flight mesh needs studio colours and Draco compression')
    part['material'] = 0
    doc['materials'] = [{'name': 'Studio', 'doubleSided': True, 'extensions': {'KHR_materials_unlit': {}}}]
    doc['extensionsUsed'].append('KHR_materials_unlit')
    metadata = json.dumps(doc, separators=(',', ':')).encode()
    metadata += b' ' * (-len(metadata) % 4)
    header = struct.pack('<4sIII4s', magic, version, total - size + len(metadata), len(metadata), kind)
    dest.write_bytes(header + metadata + raw[20 + size :])


def main():
    if not bpy.app.background:
        raise RuntimeError('Run on a saved scene in Blender background mode.')
    parser = argparse.ArgumentParser()
    parser.add_argument('out', type=Path)
    parser.add_argument('--metal', action='store_true')
    parser.add_argument('--samples', type=int, default=24)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1 :])
    if args.samples < 1:
        parser.error('Use at least one light sample per vertex.')
    start = time.monotonic()
    scene = bpy.context.scene
    pose = scene.get('pose', 'tuck')
    if pose not in ('tuck', 'pike', 'straight', 'twist', 'takeoff'):
        raise ValueError('Unrecognized flight shape')
    dest = args.out.resolve() / (pose + '.glb')
    dest.parent.mkdir(exist_ok=True, parents=True)
    ob = reduce(scene)
    bake(scene, ob, args.samples, args.metal)
    export(ob, dest)
    print(
        json.dumps(
            {
                'event': 'portrait.model',
                'level': 'INFO',
                'outcome': 'ok',
                'pose': pose,
                'blender': bpy.app.version_string,
                'device': scene.cycles.device,
                'duration_ms': round(1000 * (time.monotonic() - start)),
                'triangles': len(ob.data.loop_triangles),
                'bytes': dest.stat().st_size,
                'samples': args.samples,
            }
        ),
        flush=True,
    )


if __name__ == '__main__':
    main()
