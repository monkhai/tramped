"""Camera-independent Cycles sky visibility for a fitted, opaque athlete."""

from contextlib import ExitStack

import bpy
import numpy as np


def _assemble(mesh, sources, ends):
    """Concatenate world-space meshes without welding coincident garment seams."""
    nv, nc, nf = map(int, ends[-1])
    xyz = np.empty((nv, 3), np.float32)
    normals = np.zeros_like(xyz)
    indices = np.empty(nc, np.int32)
    starts = np.empty(nf, np.int32)
    v = c = f = 0
    for source, (ve, ce, fe) in zip(sources, ends):
        source.vertices.foreach_get("co", xyz[v:ve].ravel())
        source.loops.foreach_get("vertex_index", indices[c:ce])
        source.polygons.foreach_get("loop_start", starts[f:fe])
        indices[c:ce] += v
        starts[f:fe] += c
        # The exporter supplies one custom split normal per indexed vertex.
        # MeshVertex.normal would give the geometric average instead.
        split = np.empty((ce - c, 3), np.float32)
        source.corner_normals.foreach_get("vector", split.ravel())
        normals[indices[c:ce]] = split
        v, c, f = ve, ce, fe

    mesh.vertices.add(nv)
    mesh.loops.add(nc)
    mesh.polygons.add(nf)
    mesh.vertices.foreach_set("co", xyz.ravel())
    mesh.loops.foreach_set("vertex_index", indices)
    mesh.polygons.foreach_set("loop_start", starts)
    mesh.polygons.foreach_set("use_smooth", np.ones(nf, bool))
    mesh.update(calc_edges=True)
    mesh.normals_split_custom_set_from_vertices(normals.tolist())
    colors = mesh.color_attributes
    colors.active_color = colors.new(name="Visibility", type='FLOAT_COLOR', domain='POINT')
    colors.render_color_index = 0
    mesh.update()
    loose = np.ones(nv, bool)
    loose[indices] = False
    return float(np.linalg.norm(np.ptp(xyz, axis=0))), loose


def _temporary(cleanup, owner, **settings):
    for name, value in settings.items():
        cleanup.callback(setattr, owner, name, getattr(owner, name))
        setattr(owner, name, value)


def bake_visibility(scene, objects, samples):
    """Return one linear float32 visibility vector per input, in original vertex order."""
    sources = [obj.data for obj in objects]
    if not any(len(m.polygons) for m in sources):
        return [np.ones(len(m.vertices), np.float32) for m in sources]
    ends = np.cumsum([(len(m.vertices), len(m.loops), len(m.polygons)) for m in sources], axis=0)
    layer = bpy.context.view_layer if bpy.context.scene == scene else scene.view_layers[0]
    with ExitStack() as cleanup:
        cleanup.callback(layer.update)
        mesh = bpy.data.meshes.new("Visibility geometry")
        cleanup.callback(bpy.data.meshes.remove, mesh)
        diagonal, loose = _assemble(mesh, sources, ends)

        # Cycles AO counts escaping cosine-weighted rays about each normal.
        # Beyond the fitted bounds every direction is equally white, including down.
        world = bpy.data.worlds.new("Uniform sky")
        cleanup.callback(bpy.data.worlds.remove, world)
        world.color = (1., 1., 1.)
        world.light_settings.distance = diagonal + .01
        _temporary(cleanup, scene, world=world)
        _temporary(cleanup, scene.cycles, samples=int(samples), use_adaptive_sampling=False,
                   use_denoising=False, use_fast_gi=False)
        _temporary(cleanup, scene.render.bake, view_from='ABOVE_SURFACE', target='VERTEX_COLORS')

        for obj in list(scene.objects):
            if obj.type != 'CAMERA' and not obj.hide_render:
                _temporary(cleanup, obj, hide_render=True)
        target = bpy.data.objects.new("Visibility target", mesh)
        cleanup.callback(bpy.data.objects.remove, target, do_unlink=True)
        scene.collection.objects.link(target)
        layer.update()
        with bpy.context.temp_override(scene=scene, view_layer=layer, active_object=target,
                                       object=target, selected_objects=[target]):
            result = bpy.ops.object.bake(type='AO', target='VERTEX_COLORS',
                                         use_selected_to_active=False, use_clear=True,
                                         margin=0, save_mode='INTERNAL')
        if 'FINISHED' not in result:
            raise RuntimeError(f"Visibility bake failed: {result}")

        # Blender averages corner samples into POINT in linear space.
        rgba = np.empty((len(mesh.vertices), 4), np.float32)
        mesh.color_attributes.active_color.data.foreach_get("color", rgba.ravel())
        if not np.isfinite(rgba).all():
            raise ValueError("Non-finite Cycles visibility")
        visibility = np.clip(rgba[:, 0], 0., 1.)
        visibility[loose] = 1.  # Unused indices have no surface to sample.
        return np.split(visibility, ends[:-1, 0])
