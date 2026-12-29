"""Load the static frame and safety equipment in Blender floor metres."""

import json

import bpy
import numpy as np

from model import mesh_object
from surface import map_node


def _windings(uv):
    # hardware.js models the winding on a cylindrical envelope. Unwrap
    # each triangle across the angular seam before interpolating 44 turns.
    x, angle = uv[..., 0], uv[..., 1]
    centre = x.mean(axis=1)
    angle -= np.rint(angle - angle[:, :1])
    uv[..., 0] = (x - .029) * (44 / .142) - angle
    uv[..., 1] = .5
    uv[(centre < .029) | (centre > .171)] = 0  # plain hooks and anchor bars

    # One period of circular wire. At the installed pitch a 1.9 mm
    # peak-to-trough height gives the same normal slope as the game.
    valley = .5 - .5 * np.cos(2*np.pi*(np.arange(64)+.5)/64)
    tile = np.empty((1, 64, 4), dtype='u1')
    tile[0, :, :3] = np.round(255*(1-valley[:, None]))
    tile[0, :, 3] = np.round(255*np.clip(1.03-.64*valley**2, 0, 1))
    return tile


def _finish(obj, kind, rows, faces, tile):
    mesh = obj.data
    mat = bpy.data.materials.new(obj.name)
    mesh.materials.append(mat)
    mat.use_nodes = True
    tree = mat.node_tree
    new, link = tree.nodes.new, tree.links.new
    bsdf = tree.nodes['Principled BSDF'].inputs

    # RGB is already scene-linear. Alpha carries roughness, including the
    # different finishes of the plated steel, pins, rubber shoes and straps.
    dye = mesh.color_attributes.new(name='Finish', type='FLOAT_COLOR', domain='POINT')
    dye.data.foreach_set('color', rows[:, 6:10].ravel())
    paint = new('ShaderNodeVertexColor')
    paint.layer_name = dye.name
    colour = paint.outputs['Color']
    link(paint.outputs['Alpha'], bsdf['Roughness'])
    if kind != 'mats':
        name = 'Print' if kind == 'pads' else 'Metallic'
        field = mesh.attributes.new(name=name, type='FLOAT', domain='POINT')
        field.data.foreach_set('value', rows[:, 10].ravel())
        attr = new('ShaderNodeAttribute')
        attr.attribute_name = name
        factor = attr.outputs['Fac']
        if kind != 'pads':
            link(factor, bsdf['Metallic'])

    if kind != 'steel':
        uv = rows[faces, 11:13]
        if kind == 'springs':
            tile = _windings(uv)
            depth = .0019
        else:
            # Coated polyester. The game tile stores broad folds, smaller
            # ridges and pebble grain in RGB. Keep alpha for the printed ink.
            bsdf['IOR'].default_value = 1.49
            tile = tile.astype('f')
            relief = (tile[..., :3]-127.5) @ np.array([.69, .27, .018], dtype='f')
            tile[..., :3] = 127.5 + relief[..., None]
            depth = .005 if kind == 'pads' else .004
        layer = mesh.uv_layers.new(name='Surface')
        layer.data.foreach_set('uv', uv.ravel())
        tex = map_node(tree, obj.name + ' · relief', tile)
        tex['Color'].node.extension = 'REPEAT'
        bump = new('ShaderNodeBump')
        bump.inputs['Distance'].default_value = depth
        link(tex['Color'], bump.inputs['Height'])
        link(bump.outputs['Normal'], bsdf['Normal'])

        if kind == 'pads':
            # Both image buffers are bottom-up. Only the two gold patches
            # use the stencil, even where the rest of the vinyl repeats.
            stencil = new('ShaderNodeMath')
            stencil.operation = 'MULTIPLY'
            link(factor, stencil.inputs[0])
            link(tex['Alpha'], stencil.inputs[1])
            ink = new('ShaderNodeMixRGB')
            link(stencil.outputs[0], ink.inputs[0])
            link(colour, ink.inputs[1])
            ink.inputs[2].default_value = (.005, .013, .036, 1.)
            colour = ink.outputs[0]
        elif kind == 'springs':
            trough = new('ShaderNodeVectorMath')
            trough.operation = 'SCALE'
            link(colour, trough.inputs[0])
            link(tex['Alpha'], trough.inputs['Scale'])
            colour = trough.outputs['Vector']
    link(colour, bsdf['Base Color'])


def apparatus(folder):
    """Add the exported apparatus at rest and return its objects."""
    info = json.loads((folder / 'apparatus.json').read_text())
    if info['version'] != 1:
        raise ValueError('Unknown apparatus format')
    parts = []
    with (folder / 'apparatus.bin').open('rb') as stream:
        for part in info['parts']:
            count, size = part['count'], part['faces']
            if part['kind'] not in ('steel', 'springs', 'pads', 'mats') or min(count, size) < 1:
                raise ValueError('Invalid apparatus part')
            rows = np.frombuffer(stream.read(4*13*count), '<f4').reshape(count, 13)
            faces = np.frombuffer(stream.read(12*size), '<u4').reshape(size, 3)
            if not np.isfinite(rows).all() or faces.max() >= count:
                raise ValueError('Invalid apparatus mesh: ' + part['name'])
            tile = None
            if part['kind'] in ('pads', 'mats'):
                w, h = part['tile']
                tile = np.frombuffer(stream.read(4*w*h), 'u1').reshape(h, w, 4)
            parts.append((part, rows, faces, tile))
        if stream.read(1):
            raise ValueError('Unexpected trailing apparatus data')

    objects = []
    for part, rows, faces, tile in parts:
        obj = mesh_object(part['name'], rows[:, :3].copy(), rows[:, 3:6].copy(), faces)
        _finish(obj, part['kind'], rows, faces, tile)
        objects.append(obj)
    bpy.context.view_layer.update()
    return objects
