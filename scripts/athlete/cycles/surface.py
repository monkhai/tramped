"""Give each face its registered colour, roughness, normal and fibre direction."""

import numpy as np
import bpy

from cloth import cloth
from hair import hair
from tissue import skin


def coordinates(part):
    # Atlas rows have the same bottom-up order in GL and Blender.
    count, steps, columns = part['faces'], part['step'], part['columns']
    pitch = steps + 3
    cells = np.arange(count, dtype='i') // 2
    origins = np.column_stack((cells % columns, cells // columns)).astype('f') * pitch
    corners = np.array([[0, 0], [steps, 0], [0, steps]], dtype='f') + .5
    uv = origins[:, None, :] + corners
    uv[1::2] = origins[1::2, None, :] + (pitch - corners)
    return uv / np.array([part['width'], part['height']], dtype='f')


def fill_edge(plane, step):
    # At most one bilinear tap can fall past a chart's hypotenuse.
    # Continue both charts independently by one pixel into the gutter.
    pitch = step + 3
    for pixels in (plane, plane[::-1, ::-1]):
        for i in range(1, step+1):
            j = step+1-i
            a = pixels[i-1::pitch, j::pitch].astype('u2')
            b = pixels[i::pitch, j-1::pitch]
            pixels[i::pitch, j::pitch] = (a+b+1)//2


def map_node(tree, label, pixels):
    h, w = pixels.shape[:2]
    image = bpy.data.images.new(label, width=w, height=h, alpha=True, float_buffer=False)
    image.alpha_mode = 'CHANNEL_PACKED'
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set((pixels.astype('f') / 255.).ravel())
    image.update()
    texture = tree.nodes.new('ShaderNodeTexImage')
    texture.image = image
    texture.interpolation = 'Linear'
    texture.extension = 'EXTEND'
    texture.label = label
    return texture.outputs


def vector(tree, operation, source, right=None, extra=None):
    node = tree.nodes.new('ShaderNodeVectorMath')
    node.operation = operation
    tree.links.new(source, node.inputs[0])
    if right is not None:
        if isinstance(right, tuple):
            node.inputs[1].default_value = right
        else:
            tree.links.new(right, node.inputs[1])
    if extra is not None:
        node.inputs[2].default_value = extra
    return node.outputs['Vector']


def decode(tree, socket):
    xyz = vector(tree, 'MULTIPLY_ADD', socket, (2.,)*3, (-1.,)*3)
    return vector(tree, 'NORMALIZE', xyz)


def dress_mesh(obj, folder, part, female):
    if 'step' not in part:
        raise ValueError('The requested view needs material maps. Export again with --steps 10.')
    mat = bpy.data.materials.new(obj.name)
    obj.data.materials.append(mat)
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    uv = obj.data.uv_layers.new(name='Charts')
    uv.data.foreach_set('uv', coordinates(part).ravel())
    planes = np.fromfile(folder / f"{part['id']}.layers", dtype='u1')
    planes = planes.reshape(3, part['height'], part['width'], 4)
    for plane in planes:
        fill_edge(plane, part['step'])
    albedo, surface, flow = [map_node(tree, obj.name + ' · ' + name, plane)
                             for name, plane in zip(('Albedo', 'Normal', 'Fibres'), planes)]
    colour = vector(tree, 'MULTIPLY', albedo['Color'], albedo['Color'])
    normal = decode(tree, surface['Color'])
    tangent = decode(tree, flow['Color'])
    tag = part['part']
    args = (tree, colour, surface['Alpha'], normal, tag, female)
    if tag in ('hair', 'wisps'):
        closure = hair(*args, tangent, flow['Alpha'])
    elif tag == 'body':
        # The scalar in the fibre plate selects knit, satin and hosiery
        # at 0, .5 and 1. Keep the skin mask separate from this mixture.
        def blend(first, second, factor):
            node = tree.nodes.new('ShaderNodeMixShader')
            for index, socket in enumerate((factor, first, second)):
                tree.links.new(socket, node.inputs[index])
            return node.outputs[0]

        def band(offset):
            node = tree.nodes.new('ShaderNodeMath')
            node.operation = 'MULTIPLY_ADD'
            node.use_clamp = True
            tree.links.new(flow['Alpha'], node.inputs[0])
            node.inputs[1].default_value = 2.
            node.inputs[2].default_value = offset
            return node.outputs[0]

        fabric = cloth(*args[:4], 'upper', female, tangent)
        if not female:
            fabric = blend(fabric, cloth(*args[:4], 'leg', False, tangent), band(0.))
        fabric = blend(fabric, cloth(*args[:4], 'sock', female, tangent), band(-1.))
        closure = blend(fabric, skin(*args), albedo['Alpha'])
    elif tag in ('head', 'ear'):
        closure = skin(*args)
    elif tag == 'sock' or (tag == 'leg' and not female):
        closure = cloth(*args, tangent if tag == 'leg' else None)
    else:
        mix = tree.nodes.new('ShaderNodeMixShader')
        tree.links.new(albedo['Alpha'], mix.inputs[0])
        tree.links.new(cloth(*args, tangent), mix.inputs[1])
        tree.links.new(skin(*args), mix.inputs[2])
        closure = mix.outputs[0]
    tree.links.new(closure, tree.nodes.new('ShaderNodeOutputMaterial').inputs['Surface'])
