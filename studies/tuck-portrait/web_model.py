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
from mathutils import Vector, interpolate
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# Approximate triangle counts on the mobile copy. Keep more triangles
# at high curvature, especially the knuckles and the two loaded grips.
BUDGET = {
    'Arm and hand': 59400,
    'Head and neck': 18200,
    'Ear': 1800,
    'Competition trousers': 76500,
    'Ribbed sock': 7400,
    'Competition singlet': 96000,
    'Waistband': 8400,
    'Hairline': 2980,
    'Ankle binding': 2420,
    'Nail': 440,
    'Thumbnail': 442,
}


def curl_samples(points, radii, bevel):
    """Keep a curl's centre line and taper within a fraction of a millimetre."""
    # Test every skipped point against the proposed chord. Local tangent
    # changes alone miss a gradual turn that adds up over several segments.
    curve = np.column_stack((points, bevel * radii))
    limit = np.interp(radii.max(), [0.5, 1.6], [0.00046, 0.00028])
    n = len(curve)
    stride = np.ones(n, dtype=int)
    for length in range(2, min(n, 6)):
        delta = (curve[length:] - curve[:-length]) / length
        accept = np.ones(n - length, dtype=bool)
        for k in range(1, length):
            error = curve[k : n - length + k] - curve[:-length] - k * delta
            accept &= np.sum(error * error, axis=1) <= limit**2
        stride[: n - length][accept] = length

    samples = [0]
    while samples[-1] < n - 1:
        i = samples[-1]
        samples.append(i + stride[i])
    return np.array(samples)


def simplify_curve(ob, cloth, thread):
    # Outer fibres catch highlights in the offline render. Keep their
    # thicker curl guides and root layers on the interactive model.
    curls = ob.name.startswith('Curls')
    stitch = ob.name.startswith(('Outseam', 'Centre seam'))
    if curls and ob.data.materials[0].name != 'Hair':
        return False
    src = ob.data
    curves = bpy.data.curves.new(ob.name + ' guides', 'CURVE')
    curves.dimensions = '3D'
    curves.bevel_depth = src.bevel_depth
    curves.bevel_resolution = 1 if curls or stitch or ob.name == 'Bound edges' else 0
    curves.materials.append(thread if stitch else src.materials[0])
    if stitch:
        # Refit to the reduced trouser mesh. A fraction of a millimetre
        # is enough for the thread to disappear beneath a knee fold.
        to_cloth = cloth.matrix_world.inverted() @ ob.matrix_world
        local = to_cloth.inverted()
        tree = BVHTree.FromObject(cloth, bpy.context.evaluated_depsgraph_get())
    for path in src.splines:
        n = len(path.points)
        radii = np.empty(n, np.float32)
        path.points.foreach_get('radius', radii)
        # A few slender strands break up the silhouette, particularly
        # where the fringe covers the roots beside each ear.
        if curls and radii.max() < 0.395:
            continue
        p = np.empty(4 * n, np.float32)
        path.points.foreach_get('co', p)
        if curls:
            samples = curl_samples(p.reshape(n, 4)[:, :3], radii, src.bevel_depth)
        else:
            samples = np.arange(0, n, 2 if n > 600 else 1)
            if not path.use_cyclic_u and samples[-1] != n - 1:
                samples = np.append(samples, n - 1)
        ring = curves.splines.new('POLY')
        ring.points.add(len(samples) - 1)
        coords = p.reshape(n, 4)[samples]
        if stitch:
            for pt in coords:
                nearest, _, _, _ = tree.find_nearest(to_cloth @ Vector(pt[:3]))
                pt[:3] = local @ nearest
        ring.points.foreach_set('co', coords.ravel())
        gauge = radii[samples] * (1.015 if curls else 1.0)
        ring.points.foreach_set('radius', gauge)
        ring.use_cyclic_u = path.use_cyclic_u
    ob.data = curves
    return bool(curves.splines)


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


def preserve_contacts(scene, obj, modifier, neighbours, distance, *, weight, factor):
    """Limit the spread of baked contact shadows along long triangles."""
    deps = bpy.context.evaluated_depsgraph_get()
    guards = []
    for name in neighbours:
        other = scene.objects[name]
        guards.append((BVHTree.FromObject(other, deps), other.matrix_world.inverted() @ obj.matrix_world))
    edges = obj.vertex_groups.new(name='Contact shadows')
    ids = [
        v.index
        for v in obj.data.vertices
        if any(tree.find_nearest(convert @ v.co, distance)[0] is not None for tree, convert in guards)
    ]
    edges.add(ids, weight, 'REPLACE')
    modifier.vertex_group = edges.name
    modifier.invert_vertex_group = True
    modifier.vertex_group_factor = factor


def keep_wrist(arm, modifier):
    """Keep the tuck's thin wrist tendons between the elbow and knuckles."""
    coords = np.empty((len(arm.data.vertices), 3), np.float32)
    arm.data.vertices.foreach_get('co', coords.ravel())
    x, _, z = coords.T
    # The wrist runs across the shin in both arms. Its underside is
    # seated on fabric, so reserve the extra density for the back.
    band = (x > 0.094) & (x < 0.228) & (abs(z) < 0.08) & (abs(coords[:, 1]) > 0.18)
    wrist = arm.vertex_groups.new(name='Wrist')
    # A weight of one would lock every vertex in the band. There are
    # more of those than the budget for the entire arm. Bias the cost of
    # short edges slightly and let the reducer work across the whole limb.
    wrist.add(np.flatnonzero(band).tolist(), 0.5, 'REPLACE')
    modifier.vertex_group = wrist.name
    modifier.invert_vertex_group = True
    modifier.vertex_group_factor = 0.000012


def check_limb(arm):
    """Reject a reducer that spent the whole mesh budget on one feature."""
    mesh = arm.data
    p = np.empty((len(mesh.vertices), 3), np.float32)
    mesh.vertices.foreach_get('co', p.ravel())
    pairs = np.empty((len(mesh.edges), 2), np.int32)
    mesh.edges.foreach_get('vertices', pairs.ravel())
    # A few long edges are possible on the flat inner cap. Across the
    # outer arm and hand, triangles should remain much smaller than a palm.
    lengths = np.linalg.norm(p[pairs[:, 0]] - p[pairs[:, 1]], axis=1)
    if not np.isfinite(lengths).all() or np.percentile(lengths, 99.9) > 0.05:
        raise ValueError(f'{arm.name} lost its shape during mesh reduction')


def keep_normals(ob):
    """Carry smooth normals through edge collapses in the final object's frame."""
    mesh = ob.data
    vectors = np.empty((len(mesh.vertices), 3), np.float32)
    mesh.vertices.foreach_get('normal', vectors.ravel())
    # The singlet, active when we join the meshes, has an identity transform.
    vectors = vectors @ np.asarray(ob.matrix_world.to_3x3().inverted(), dtype=np.float32)
    attr = mesh.attributes.new('Sculpt normal', 'FLOAT_VECTOR', 'POINT')
    attr.data.foreach_set('vector', vectors.ravel())


def restore_normals(mesh):
    """Replace creases from long, thin triangles with the original surface slope."""
    attr = mesh.attributes['Sculpt normal']
    source = np.empty((len(mesh.vertices), 3), np.float32)
    attr.data.foreach_get('vector', source.ravel())
    mesh.attributes.remove(attr)
    source /= np.maximum(np.linalg.norm(source, axis=1, keepdims=True), 1e-6)
    # At sharp folds, use the reduced mesh's own normal if a collapse
    # combined faces on opposite sides. Zero preserves automatic normals.
    actual = np.empty_like(source)
    mesh.vertices.foreach_get('normal', actual.ravel())
    fallback = (actual * source).sum(axis=1) < 0.72
    source[fallback] = 0
    mesh.normals_split_custom_set_from_vertices(source)
    source[fallback] = actual[fallback]
    return source


def reduce(scene):
    bpy.ops.object.select_all(action='DESELECT')
    thread = bpy.data.materials.new('Stitch')
    thread.use_nodes = True
    # Complete all mesh modifiers before fitting the lines of stitching.
    for ob in sorted(scene.objects, key=lambda obj: obj.type == 'CURVE'):
        if ob.type == 'MESH':
            # Keep shaping modifiers on the tuck. Only the additional
            # render subdivisions and the hidden lining cost us detail.
            for mod in list(ob.modifiers):
                if mod.type in ('SUBSURF', 'SOLIDIFY'):
                    ob.modifiers.remove(mod)
                elif mod.type == 'SMOOTH':
                    # Sample the polished grip, including the finger pads,
                    # before simplifying it and recording its normals.
                    bpy.context.view_layer.objects.active = ob
                    bpy.ops.object.modifier_apply(modifier=mod.name)
            if ob.name.startswith(('Arm and hand', 'Head and neck', 'Competition trousers', 'Ear')):
                keep_normals(ob)
            budget = BUDGET.get(ob.name.split('.')[0], 2000)
            faces = len(ob.data.polygons)
            if faces > budget / 2:
                mod = ob.modifiers.new('Keep silhouette', 'DECIMATE')
                mod.ratio = budget / (2 * faces)
                if ob.name == 'Competition trousers':
                    bands = ('Waistband', 'Ankle binding', 'Ankle binding.001')
                    preserve_contacts(scene, ob, mod, bands, 0.012, weight=1, factor=0.18)
                elif ob.name == 'Head and neck':
                    preserve_contacts(scene, ob, mod, ('Ear', 'Ear.001'), 0.008, weight=0.7, factor=0.00016)
                elif ob.name.startswith('Arm and hand') and scene.get('pose', 'tuck') == 'tuck':
                    keep_wrist(ob, mod)
            if ob.name == 'Competition singlet':
                # Keep the cloth return under each arm and the collar.
                # Without it daylight leaks between skin and binding when
                # looking along the seam. Omit the hidden lining.
                hem = ob.modifiers.new('Turned edges', 'SOLIDIFY')
                hem.use_rim_only = True
                hem.thickness = 0.00255
                hem.offset = -1
        elif ob.type == 'CURVE':
            if not simplify_curve(ob, scene.objects['Competition trousers'], thread):
                bpy.data.objects.remove(ob, do_unlink=True)
                continue
        else:
            continue
        ob.select_set(True)
    bpy.context.view_layer.objects.active = scene.objects['Competition singlet']
    bpy.ops.object.convert(target='MESH')
    # Joining mirrored objects in world space requires consistent winding.
    for part in list(bpy.context.selected_objects):
        if part.name.startswith('Arm and hand'):
            check_limb(part)
        if part.matrix_world.determinant() < 0:
            part.data.flip_normals()
    # Carry the continuous surface slope across the two colours.
    vest = scene.objects['Competition singlet']
    keep_normals(vest)
    separate_panels(vest.data)
    bpy.ops.object.join()
    athlete = bpy.context.active_object
    bpy.ops.object.shade_smooth()
    return athlete, restore_normals(athlete.data)


def bake(scene, ob, normals, samples, metal):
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
    # Sub-millimetre bump cannot be resolved at the vertex spacing of
    # the GLB. The viewer filters the grain at the actual pixel scale.
    for material in mesh.materials:
        if material.use_nodes:
            for node in list(material.node_tree.nodes):
                if node.type == 'BUMP':
                    material.node_tree.nodes.remove(node)
    # These details are smaller than the spacing between vertices.
    # Baking their shadows onto the underlying skin or cloth would
    # leave dark triangles beside the nail and dots along the seam.
    for name in ('Nail', 'Stitch'):
        if name not in mesh.materials:
            continue
        nodes = mesh.materials[name].node_tree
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
    response = {'Hair': 0.25, 'Roots': 0.25, 'Skin': 0.5, 'Nail': 0.58, 'Shell': 0.75, 'Tangerine': 0.75}
    c[:, 3] = np.array([response.get(m.name, 1) for m in mesh.materials])[parts]
    hair = c[:, 3] == 0.25
    c[hair, :3] = c[hair, :3] * 1.56 + np.array([0.0058, 0.0031, 0.0023])
    # Curve bevel V runs around the lock. Fold it at the seam so
    # opposite values of V on a shared vertex agree. The unused part
    # of the hair response range carries this continuous coordinate,
    # with no texture or second attribute on the rest of the mesh.
    locks = parts == mesh.materials.find('Hair')
    uv = np.empty((len(loops), 2), np.float32)
    mesh.uv_layers['UVMap'].data.foreach_get('uv', uv.ravel())
    phase = np.zeros(count, np.float32)
    phase[loops] = abs(2 * uv[:, 1] - 1)
    c[locks, 3] = 0.075 + 0.245 * phase[locks]
    light_nails(mesh, parts, c)
    light_stitching(mesh, parts, c, normals)
    trim = np.isin(parts, [mesh.materials.find(m) for m in ('Tangerine', 'Welt')])
    a, b = i[trim[i]], j[trim[i]]
    degree = np.bincount(a, minlength=count)[trim]
    for _ in range(5):
        for k in range(3):
            c[trim, k] = (2 * c[trim, k] + np.bincount(a, c[b, k], minlength=count)[trim]) / (2 + degree)
    c[:, :3] = np.clip(c[:, :3], 0, 1)
    layer.data.foreach_set('color', c.ravel())


def light_stitching(mesh, parts, color, normals):
    """Pick up the local cloth lighting across the curved top of the thread."""
    thread = np.flatnonzero(parts == mesh.materials.find('Stitch'))
    if not len(thread):
        return
    # A nearest vertex can jump across the crease at a knee. Project
    # onto the fitted surface and interpolate the triangle underneath
    # each point on the thread.
    cloth = mesh.materials.find('Pearl')
    triangles = np.empty((len(mesh.loop_triangles), 3), np.int32)
    mesh.loop_triangles.foreach_get('vertices', triangles.ravel())
    triangles = triangles[parts[triangles[:, 0]] == cloth]
    coords = [v.co for v in mesh.vertices]
    tree = BVHTree.FromPolygons(coords, triangles, all_triangles=True)
    for idx in thread:
        point, _, face, _ = tree.find_nearest(coords[idx])
        indices = triangles[face]
        weights = interpolate.poly_3d_calc([coords[i] for i in indices], point)
        light = weights @ color[indices, :3]
        slope = weights @ normals[indices]
        curve = np.clip(normals[idx] @ slope, 0, 1)
        color[idx, :3] = light * (0.77 + 0.31 * curve)


def light_nails(mesh, parts, color):
    """Continue the light on the skin underneath the translucent nail bed.

    Find the lit portion of the fingertip, ignoring creases between fingers
    and the occlusion left by the embedded edge of the plate.
    """
    if 'Nail' not in mesh.materials:
        return
    skin = parts == mesh.materials.find('Skin')
    tree = KDTree(int(skin.sum()))
    for idx in np.flatnonzero(skin):
        tree.insert(mesh.vertices[idx].co, int(idx))
    tree.balance()
    # The surface attribute follows each shortened, curved plate through
    # reduction. Use it to recover the pale free edge and crescent at its base.
    edge = np.zeros(len(parts), np.float32)
    if 'Nail tip' in mesh.attributes:
        mesh.attributes['Nail tip'].data.foreach_get('value', edge)
    bed = np.zeros_like(color[:, :3])
    for idx in np.flatnonzero(parts == mesh.materials.find('Nail')):
        hits = tree.find_n(mesh.vertices[idx].co, 22)
        samples = color[[n for _, n, _ in hits], :3]
        key = np.mean(samples[np.argsort(samples[:, 0])[-8:]], axis=0)
        tint = np.array([1.086, 1.175, 1.38]) + edge[idx] * np.array([0.2, 0.66, 1.22])
        color[idx, :3] = key * tint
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
    ob, normals = reduce(scene)
    bake(scene, ob, normals, args.samples, args.metal)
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
