"""Studio materials in scene-linear colour. All distances are metres."""

import bpy


class Finish:
    """A compact Principled shader with an editable node graph."""

    def __init__(self, name, color, roughness, spec=0.4):
        mat = bpy.data.materials.new(name)
        self.mat = mat
        mat.use_nodes = True
        mat.diffuse_color = (*color, 1)
        mat.roughness = roughness
        self.tree = mat.node_tree
        shader = self.tree.nodes.get('Principled BSDF')
        shader.inputs['Base Color'].default_value = (*color, 1)
        shader.inputs['Roughness'].default_value = roughness
        shader.inputs['Specular IOR Level'].default_value = spec
        self.inputs = shader.inputs
        self.color = color

    def node(self, kind, name, x, y):
        node = self.tree.nodes.new('ShaderNode' + kind)
        node.location = x, y
        node.label = name
        return node

    def plug(self, source, socket):
        self.tree.links.new(source, socket)

    def grain(self, scale, detail, distance, amount):
        space = self.node('TexCoord', 'Physical scale', -1050, -330)
        noise = self.node('TexNoise', 'Fine grain', -815, -330)
        noise.inputs['Scale'].default_value = scale
        noise.inputs['Detail'].default_value = detail
        noise.inputs['Roughness'].default_value = 0.58
        self.plug(space.outputs['Object'], noise.inputs['Vector'])
        bump = self.node('Bump', 'Surface relief', -300, -355)
        bump.inputs['Distance'].default_value = distance
        bump.inputs['Strength'].default_value = amount
        self.plug(noise.outputs['Fac'], bump.inputs['Height'])
        self.plug(bump.outputs['Normal'], self.inputs['Normal'])

    def variation(self, scale, amount, rough):
        # A second, intermediate scale breaks up the highlights without
        # tinting the deep creases or baking a light direction into the mesh.
        xyz = self.node('TexCoord', 'Surface', -1390, -749)
        variation = self.node('TexNoise', 'Mottling', -1135, -735)
        variation.inputs['Scale'].default_value = scale
        variation.inputs['Detail'].default_value = 5.0
        variation.inputs['Roughness'].default_value = 0.67
        variation.inputs['Distortion'].default_value = 0.26
        self.plug(xyz.outputs['Object'], variation.inputs['Vector'])
        tone = self.node('MixRGB', 'Reflectance variation', -337, -809)
        tone.blend_type = 'OVERLAY'
        tone.inputs[0].default_value = amount
        self.plug(self.inputs['Base Color'].links[0].from_socket, tone.inputs[1])
        self.plug(variation.outputs['Fac'], tone.inputs[2])
        self.plug(tone.outputs[0], self.inputs['Base Color'])
        sheen = self.node('MapRange', 'Highlight breadth', -799, -797)
        sheen.inputs['To Min'].default_value = rough[0]
        sheen.inputs['To Max'].default_value = rough[1]
        self.plug(variation.outputs['Fac'], sheen.inputs[0])
        self.plug(sheen.outputs[0], self.inputs['Roughness'])

    def pigment(self, dark, light, scale, occlusion=0):
        xyz = self.node('TexCoord', 'Object space', -1165, 135)
        noise = self.node('TexNoise', 'Broad variations', -928, 135)
        noise.inputs['Scale'].default_value = scale
        noise.inputs['Detail'].default_value = 4
        noise.inputs['Roughness'].default_value = 0.56
        self.plug(xyz.outputs['Object'], noise.inputs['Vector'])
        tone = self.node('MixRGB', 'Pigment', -668, 135)
        tone.inputs[1].default_value = (*dark, 1)
        tone.inputs[2].default_value = (*light, 1)
        self.plug(noise.outputs['Fac'], tone.inputs[0])
        signal = tone.outputs[0]
        if occlusion:
            ao = self.node('AmbientOcclusion', 'Contact', -685, 395)
            ao.inputs['Distance'].default_value = 0.082
            ao.samples = 8
            self.contact = ao.outputs['Color']
            shade = self.node('MixRGB', 'Cavity tone', -360, 205)
            shade.blend_type = 'MULTIPLY'
            shade.inputs[0].default_value = occlusion
            self.plug(signal, shade.inputs[1])
            self.plug(ao.outputs['Color'], shade.inputs[2])
            signal = shade.outputs[0]
        self.plug(signal, self.inputs['Base Color'])


def inserts(jersey):
    attr = jersey.node('Attribute', 'Trim placement', -1240, 696)
    attr.attribute_name = 'Panel'
    cut = jersey.node('MapRange', 'Panel boundary', -1020, 696)
    cut.inputs['From Min'].default_value = -0.012
    cut.inputs['From Max'].default_value = 0.012
    jersey.plug(attr.outputs['Fac'], cut.inputs[0])
    colors = jersey.node('MixRGB', 'Competition colours', -220, 368)
    jersey.plug(cut.outputs[0], colors.inputs[0])
    jersey.plug(jersey.inputs['Base Color'].links[0].from_socket, colors.inputs[1])
    colors.inputs[2].default_value = (0.921, 0.206, 0.0021, 1.0)
    # Orange shares the same contact shadows around the arm and neck.
    dye = jersey.node('MixRGB', 'Dye in shadow', -455, 507)
    dye.blend_type = 'MULTIPLY'
    dye.inputs[0].default_value = 0.58
    dye.inputs[1].default_value = colors.inputs[2].default_value
    jersey.plug(jersey.contact, dye.inputs[2])
    jersey.plug(dye.outputs[0], colors.inputs[2])
    jersey.plug(colors.outputs[0], jersey.inputs['Base Color'])


def palette():
    # Retain the clay override for inspection when the color scene reopens.
    Finish('Clay', (0.51, 0.422, 0.348), 0.63).mat.use_fake_user = True
    nail = Finish('Nail', (0.73, 0.371, 0.223), 0.353, 0.42)
    nail.inputs['Subsurface Weight'].default_value = 0.22
    nail.inputs['Subsurface Scale'].default_value = 0.0017
    edge = nail.node('Attribute', 'Short free edge', -727, 153)
    edge.attribute_name = 'Nail tip'
    tip = nail.node('MixRGB', 'Translucent keratin', -372, 233)
    nail.plug(edge.outputs['Fac'], tip.inputs[0])
    tip.inputs[1].default_value = (*nail.color, 1)
    tip.inputs[2].default_value = (0.891, 0.582, 0.387, 1)
    nail.plug(tip.outputs[0], nail.inputs['Base Color'])
    skin = Finish('Skin', (0.67, 0.34, 0.16), 0.431, 0.415)
    skin.inputs['IOR'].default_value = 1.43
    skin.inputs['Subsurface Weight'].default_value = 0.20
    skin.inputs['Subsurface Radius'].default_value = (1, 0.44, 0.23)
    skin.inputs['Subsurface Scale'].default_value = 0.0046
    skin.pigment((0.568, 0.224, 0.099), (0.811, 0.429, 0.218), 8.74, 0.672)
    skin.grain(893.0, 3.1, 0.00019, 0.52)
    flush = skin.node('Attribute', 'Knuckles, elbows and creases', -910, 659)
    flush.attribute_name = 'Blood flow'
    tint = skin.node('MixRGB', 'Warm undertones', -657, 674)
    skin.plug(flush.outputs['Fac'], tint.inputs[0])
    tint.inputs[1].default_value = (1, 1, 1, 1)
    tint.inputs[2].default_value = (0.895, 0.585, 0.44, 1)
    color = skin.node('MixRGB', 'Circulation', -322, 596)
    color.blend_type = 'MULTIPLY'
    color.inputs[0].default_value = 1.0
    skin.plug(skin.inputs['Base Color'].links[0].from_socket, color.inputs[1])
    skin.plug(tint.outputs[0], color.inputs[2])
    skin.plug(color.outputs[0], skin.inputs['Base Color'])
    skin.variation(82.0, 0.123, (0.372, 0.526))
    Finish('Roots', (0.0087, 0.0035, 0.0011), 0.736, 0.035)
    for name, color in [
        ('Hair', (0.0132, 0.0057, 0.0025)),
        ('Chestnut', (0.038, 0.016, 0.0081)),
        ('Fibre', (0.098, 0.050, 0.028)),
    ]:
        curl = Finish(name, color, 0.34, 0.32)
        curl.pigment([x * 0.48 for x in color], [x * 1.6 for x in color], 158.0, 0.41)
        aniso = curl.inputs.get('Anisotropic') or curl.inputs['Anisotropic IOR Level']
        aniso.default_value = 0.57
        curl.inputs['Coat Weight'].default_value = 0.068
        curl.inputs['Coat Roughness'].default_value = 0.31
    for name, color, roughness, soft in [
        ('Shell', (0.0012, 0.0056, 0.049), 0.545, 0.006),
        ('Tangerine', (0.899, 0.18, 0.0013), 0.47, 0.047),
        ('Pearl', (0.57, 0.539, 0.536), 0.625, 0.097),
        ('Welt', (0.572, 0.545, 0.539), 0.655, 0.11),
        ('Sock', (0.888, 0.833, 0.988), 0.72, 0.18),
    ]:
        jersey = Finish(name, color, roughness, 0.196 if name == 'Shell' else 0.27)
        jersey.inputs['Sheen Weight'].default_value = soft
        jersey.inputs['Sheen Roughness'].default_value = 0.68
        jersey.pigment([x * 0.86 for x in color], [x * 1.14 for x in color], 22.0, 0.665)
        jersey.grain(754, 2.3, 0.00029, 0.51)
        if name == 'Shell':
            inserts(jersey)
        jersey.variation(132.0, 0.101, (roughness - 0.08, roughness + 0.08))
