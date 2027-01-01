"""Studio materials in scene-linear colour. All distances are metres."""

from functools import cached_property

import bpy


class Finish:
    """A compact Principled shader with an editable node graph."""

    def __init__(self, name, color, roughness, spec=0.4):
        mat = bpy.data.materials.new(name)
        self.mat = mat
        self.color = color
        mat.use_nodes = True
        mat.diffuse_color = (*color, 1)
        mat.roughness = roughness
        self.tree = mat.node_tree
        shader = self.tree.nodes.get('Principled BSDF')
        self.inputs = shader.inputs
        self.inputs['Base Color'].default_value = (*color, 1)
        self.inputs['Roughness'].default_value = roughness
        self.inputs['Specular IOR Level'].default_value = spec

    def node(self, kind, name, x, y):
        node = self.tree.nodes.new('ShaderNode' + kind)
        node.location = x, y
        node.label = name
        return node

    def plug(self, source, socket):
        self.tree.links.new(source, socket)

    @cached_property
    def geometry(self):
        # The arms are mirrored in the studio and joined for the web bake.
        # Keep pigmentation continuous across parts in both versions.
        return self.node('NewGeometry', 'Surface in metres', -1880, 100).outputs

    @property
    def position(self):
        return self.geometry['Position']

    def noise(self, name, scale, detail, y):
        texture = self.node('TexNoise', name, -1610, y)
        texture.inputs['Scale'].default_value = scale
        texture.inputs['Detail'].default_value = detail
        texture.inputs['Roughness'].default_value = 0.55
        self.plug(self.position, texture.inputs['Vector'])
        return texture.outputs['Fac']

    def mix(self, name, factor, low, high, x, y):
        tone = self.node('MixRGB', name, x, y)
        self.plug(factor, tone.inputs[0])
        tone.inputs[1].default_value = (*low, 1)
        tone.inputs[2].default_value = (*high, 1)
        return tone.outputs[0]

    def multiply(self, name, base, tint, x, y):
        tone = self.node('MixRGB', name, x, y)
        tone.blend_type = 'MULTIPLY'
        tone.inputs[0].default_value = 1.0
        if isinstance(base, tuple):
            tone.inputs[1].default_value = (*base, 1)
        else:
            self.plug(base, tone.inputs[1])
        self.plug(tint, tone.inputs[2])
        return tone.outputs[0]

    def contact(self, pigment, distance, shadow):
        # Limit extra occlusion to nearby folds and points of contact. The
        # lights and diffuse bounces already describe the large forms.
        ao = self.node('AmbientOcclusion', 'Contact', -815, 720)
        ao.inputs['Distance'].default_value = distance
        ao.samples = 8
        tone = self.mix('Cavity colour', ao.outputs['AO'], shadow, (1, 1, 1), -585, 720)
        color = self.multiply('Pigment in shadow', pigment, tone, -275, 300)
        self.plug(color, self.inputs['Base Color'])

    def grain(self, name, scale, distance, amount):
        fibre = self.noise(name, scale, 1.7, -715)
        self.bump(fibre, distance, amount)

    def bump(self, height, distance, amount, x=-305):
        bump = self.node('Bump', 'Surface relief', x, -715)
        bump.inputs['Distance'].default_value = distance
        bump.inputs['Strength'].default_value = amount
        self.plug(height, bump.inputs['Height'])
        self.plug(bump.outputs['Normal'], self.inputs['Normal'])
        return bump.outputs['Normal']

    def variation(self, name, scale, tint, roughness_spread):
        # Millimetre-scale variation in both tint and highlight width. Keep
        # sub-millimetre detail in the normal so it cannot stipple the dye.
        field = self.noise(name, scale, 2.6, -245)
        width = self.node('MapRange', 'Highlight breadth', -575, -270)
        width.inputs['From Min'].default_value = 0.25
        width.inputs['From Max'].default_value = 0.75
        width.inputs['To Min'].default_value = self.mat.roughness - roughness_spread
        width.inputs['To Max'].default_value = self.mat.roughness + roughness_spread
        self.plug(field, width.inputs[0])
        self.plug(width.outputs[0], self.inputs['Roughness'])
        low = tuple(1 - v for v in tint)
        high = tuple(1 + v for v in tint)
        return self.mix('Local colour', field, low, high, -1300, -190)


def inserts(jersey):
    attr = jersey.node('Attribute', 'Trim placement', -1610, 785)
    attr.attribute_name = 'Panel'
    cut = jersey.node('MapRange', 'Panel boundary', -1370, 785)
    cut.inputs['From Min'].default_value = -0.012
    cut.inputs['From Max'].default_value = 0.012
    jersey.plug(attr.outputs['Fac'], cut.inputs[0])
    # The panel and the body are cut from the same knit. Apply the dye
    # before the common fibre variation and contact shading.
    return jersey.mix('Competition colours', cut.outputs[0], jersey.color, (0.906, 0.191, 0.004), -1110, 785)


def skin_relief(skin, base):
    # The smallest pores resolve only in close-ups. Let them break across
    # shallow, irregular groups a few millimetres wide in a full portrait.
    groups = skin.noise('Pore clusters', 319, 1.3, -705)
    pores = skin.noise('Fine pores', 1030, 1.2, -1175)
    profile = skin.node('MapRange', 'Soft depressions', -1340, -705)
    profile.interpolation_type = 'SMOOTHSTEP'
    profile.inputs['From Min'].default_value = 0.23
    profile.inputs['From Max'].default_value = 0.57
    profile.inputs['To Max'].default_value = 0.34
    skin.plug(groups, profile.inputs[0])
    height = skin.node('Math', 'Pore depth', -1110, -870)
    height.operation = 'MULTIPLY_ADD'
    skin.plug(pores, height.inputs[0])
    height.inputs[1].default_value = 0.42
    skin.plug(profile.outputs[0], height.inputs[2])
    normal = skin.bump(height.outputs[0], 0.00038, 0.61, x=-900)

    # The cross product measures tilt relative to the smooth surface.
    # Removing Bump for the web bake leaves a zero vector, neutralising
    # both the pore tint and the change to the specular level.
    tilt = skin.node('VectorMath', 'Pore slope', -680, -810)
    tilt.operation = 'CROSS_PRODUCT'
    tilt.inputs[1].default_value = (0, 0, 0)
    skin.plug(skin.geometry['Normal'], tilt.inputs[0])
    skin.plug(normal, tilt.inputs[1])
    slope = skin.node('VectorMath', 'Surface tilt', -465, -810)
    slope.operation = 'LENGTH'
    skin.plug(tilt.outputs[0], slope.inputs[0])

    # Softly warm the steeper sides and interrupt the long white glints.
    level = skin.node('MapRange', 'Local specular response', -295, -1090)
    level.inputs['From Max'].default_value = 0.16
    level.inputs['To Min'].default_value = skin.inputs['Specular IOR Level'].default_value
    level.inputs['To Max'].default_value = 0.228
    skin.plug(slope.outputs['Value'], level.inputs[0])
    skin.plug(level.outputs[0], skin.inputs['Specular IOR Level'])
    shade = skin.mix('Pore shadows', slope.outputs['Value'], (1, 1, 1), (0.75, 0.57, 0.48), -885, -215)
    return skin.multiply('Skin surface', base, shade, -520, 180)


def complexion():
    skin = Finish('Skin', (0.655, 0.303, 0.147), 0.404, 0.436)
    skin.inputs['IOR'].default_value = 1.43
    skin.inputs['Subsurface Weight'].default_value = 0.135
    skin.inputs['Subsurface Radius'].default_value = (1, 0.42, 0.21)
    skin.inputs['Subsurface Scale'].default_value = 0.0026

    pigment = skin.noise('Epidermal pigment', 10.2, 2.8, 235)
    base = skin.mix('Warm tan', pigment, (0.578, 0.238, 0.11), (0.732, 0.368, 0.184), -1310, 235)
    flush = skin.node('Attribute', 'Knuckles, ears and creases', -1610, 655)
    flush.attribute_name = 'Blood flow'
    tint = skin.mix('Local flush', flush.outputs['Fac'], (1, 1, 1), (0.973, 0.675, 0.628), -1310, 655)
    base = skin.multiply('Circulation', base, tint, -1040, 305)
    # Vary the green and blue reflectance more than red. The transition
    # between warm and pale areas should survive a diffuse-only bake.
    tone = skin.variation('Capillaries', 106, (0.048, 0.13, 0.155), 0.09)
    base = skin.multiply('Complexion', base, tone, -760, 270)
    skin.contact(skin_relief(skin, base), 0.046, (0.526, 0.405, 0.363))

    nail = Finish('Nail', (0.693, 0.342, 0.211), 0.377, 0.41)
    nail.inputs['Subsurface Weight'].default_value = 0.18
    nail.inputs['Subsurface Scale'].default_value = 0.0012
    edge = nail.node('Attribute', 'Short free edge', -727, 153)
    edge.attribute_name = 'Nail tip'
    tip = nail.mix('Translucent keratin', edge.outputs['Fac'], nail.color, (0.849, 0.584, 0.427), -372, 233)
    nail.plug(tip, nail.inputs['Base Color'])


def curls():
    Finish('Roots', (0.0087, 0.0035, 0.0011), 0.736, 0.035)
    for name, color in [
        ('Hair', (0.0132, 0.0057, 0.0025)),
        ('Chestnut', (0.038, 0.016, 0.0081)),
        ('Fibre', (0.098, 0.050, 0.028)),
    ]:
        curl = Finish(name, color, 0.416, 0.235)
        fibre = curl.noise('Strand colour', 158, 3, 150)
        dye = curl.mix('Chestnut', fibre, [x * 0.48 for x in color], [x * 1.6 for x in color], -1080, 150)
        curl.contact(dye, 0.082, (0.59, 0.59, 0.59))
        aniso = curl.inputs.get('Anisotropic') or curl.inputs['Anisotropic IOR Level']
        aniso.default_value = 0.57
        curl.inputs['Coat Weight'].default_value = 0.033
        curl.inputs['Coat Roughness'].default_value = 0.31


def kit():
    # Smooth, close jersey, fine trouser twill and loftier cotton socks.
    # The longitudinal ribs and the cuff gathers are already in the mesh.
    for name, color, roughness, sheen, gauge, relief in [
        ('Shell', (0.0044, 0.0104, 0.052), 0.493, 0.016, 1160, 0.00019),
        ('Tangerine', (0.883, 0.181, 0.0034), 0.499, 0.031, 1160, 0.00019),
        ('Pearl', (0.518, 0.493, 0.474), 0.493, 0.129, 935, 0.00023),
        ('Welt', (0.549, 0.525, 0.504), 0.554, 0.132, 850, 0.00028),
        ('Sock', (0.837, 0.844, 0.836), 0.708, 0.146, 695, 0.00039),
    ]:
        specular = {'Shell': 0.214, 'Pearl': 0.368, 'Welt': 0.308}.get(name, 0.266)
        jersey = Finish(name, color, roughness, specular)
        jersey.inputs['Sheen Weight'].default_value = sheen
        jersey.inputs['Sheen Roughness'].default_value = 0.66
        field = jersey.noise('Yarn tension', 42, 2.1, 216)
        dye = jersey.mix('Dye uptake', field, (0.962,) * 3, (1.038,) * 3, -1300, 216)
        yarn = jersey.variation('Spun thread', 242, (0.082,) * 3, 0.069)
        weave = jersey.multiply('Knit', dye, yarn, -1010, 130)
        base = inserts(jersey) if name == 'Shell' else color
        fabric = jersey.multiply('Dyed fabric', base, weave, -705, 260)
        jersey.contact(fabric, 0.059, (0.378,) * 3)
        jersey.grain('Fibre relief', gauge, relief, 0.52)


def palette():
    # Retain the clay override for inspection when the color scene reopens.
    Finish('Clay', (0.51, 0.422, 0.348), 0.63).mat.use_fake_user = True
    complexion()
    curls()
    kit()
