"""Unloaded Ultimate bed for Cycles. Pattern dimensions below are millimetres."""

import bpy
import numpy as np


# Half spans from studies/trampoline/dimensions.js. The outer two anchors on
# each rail carry the heavier corner hooks. The hardware owns the wire and bar.
_X, _Y = 2130, 1065
_LONG = np.r_[-2069, 108*np.arange(-18, 19), 2069]
_END = np.r_[-1004, 106*(np.arange(18)-8.5), 1004]


def _offset(t, hooks):
    return t - hooks[np.searchsorted((hooks[1:]+hooks[:-1])*.5, t)]


def _falloff(t):
    t = np.clip(t, 0., 1.)
    return (1-t)**2 * (1+2*t)


def _grid(indices):
    """Quads between adjacent sections. Both dimensions wrap unless sliced."""
    pair = np.stack((indices, np.roll(indices, -1, axis=-2)), axis=-1)
    return np.concatenate((pair, np.roll(pair, -1, axis=-2)[..., ::-1]), axis=-1)


def _xyz(x, y, z, quarter=False):
    if quarter:
        x, y = -y, x
    return np.stack(np.broadcast_arrays(x, y, z), axis=-1)


def _loom(rng):
    # 27 openings per half square, then 27 more to the outer rule. Rotate
    # the second family a quarter turn so each crossing has opposite parity.
    k = np.arange(106)+.5
    x = (np.minimum(k, 27)*529 + np.maximum(k-27, 0)*536)/27
    x = np.r_[-x[::-1], x] + rng.uniform(-.36, .36, 212)
    y = (np.arange(106)-52.5)*530/27 + rng.uniform(-.36, .36, 106)
    for quarter, along, across, half in ((False, x, y, _X), (True, y, -x[::-1], _Y)):
        for phase in (0, 1):
            # A short flat saddle over each neighbour, a single low station
            # underneath. The cut ends disappear inside the double fold.
            a, b = along[::2], along[1::2]
            runs = (a-2.4, a+2.4, b) if not phase else (a, b-2.4, b+2.4)
            rise = (.61, .61, -.82) if not phase else (-.82, .61, .61)
            u = np.r_[30-half, np.column_stack(runs).ravel(), half-30]
            h = np.pad(np.tile(rise, len(a)), 1, mode='edge')
            v = across[phase::2, None]
            grain = rng.uniform(-1, 1, v.shape)
            wave = np.sin(.016*u + rng.uniform(-np.pi, np.pi, v.shape))
            width = 2 + .08*grain + .04*wave
            centre = v + .12*wave
            p = _xyz(u[:, None], centre[..., None] + width[..., None]*[-1, 1, 1, -1],
                     h[:, None] + np.array([.59, .59, -.59, -.59]), quarter)
            # Tension fans out through the last 142 mm. Displace both sets
            # together, including the saddles, so their registration survives.
            for axis, span, hooks in ((0, _Y, _LONG), (1, _X, _END)):
                d = _offset(p[..., axis], hooks)
                pull = _falloff((span - abs(p[..., 1-axis]) - 20)/122)
                p[..., axis] -= .21*d*_falloff(abs(d)/51)*pull
            wear = _falloff((1.15*p[..., 0, 0]**2 + 3.4*p[..., 0, 1]**2)/1e6)
            gain = .956 + .036*grain + .012*wave - .034*wear
            rgb = gain[..., None, None] * np.array([.965, .954, .922])
            idx = np.arange(p.size//3).reshape(p.shape[:-1])
            faces = _grid(idx)[:, :-1].reshape(-1, 4)
            caps = np.concatenate((idx[:, 0], idx[:, -1, ::-1]))
            smooth = np.r_[np.arange(len(faces)) % 2 == 0, np.zeros(len(caps), bool)]
            yield p, rgb, np.concatenate((faces, caps)), smooth, [0, 1, 1, 0]


def _binding():
    # Inset and height around the double fold, including the two pressed
    # channels and the rolled navy sleeve over the sewn-in retaining bar.
    inset = np.array([0, 1, 3, 11, 16, 21, 23, 24, 25, 26, 26.2, 28, 32, 34, 35.5,
                      36, 36, 35, 26, 16, 11, 3, 1, 0])
    height = np.array([.4, 1.7, 2.2, 2.6, 2.35, 2.35, 2.25, 1.85, 2.15, 2.1, 1.85,
                       2, 2, 1.66, 1.8, 1.54, -1.54, -1.88, -2, -2.3, -3, -3, -2.5, -1.5])
    base = np.where((inset <= 26)[:, None], [.023, .069, .18], [.66, .69, .68])
    base[[7, 13]] *= .62
    strips, colours, slots = [], [], []
    for quarter, a, b, hooks in ((False, _X, _Y, _LONG), (True, _Y, _X, _END)):
        t = (hooks[:, None] + [-44, -26, -16, -13, -6, -4, 0, 4, 6, 13, 16, 26, 44]).ravel()
        t = np.r_[-a, t[abs(t) < a-39]]
        d = abs(_offset(t, hooks))
        gather = _falloff(d/51)
        loop = _falloff((d-13)/4)
        scallop = 2.8*(.5-gather)
        v = inset + scallop[:, None]*np.minimum(1., inset/16)
        v[:, 0] = v[:, -1] = .86*(1-gather)
        # The eye is centred on a hook 6 mm inside the edge. Ease the
        # inner lip around its loaded bend, leaving the slot open through.
        v[:, [3, -4]] += 4.2*_falloff(d[:, None]/7)
        h = height + loop[:, None]*np.where(height < 0, -3.55, .56)*_falloff((inset-10)/6)
        u = np.broadcast_to(t[:, None], v.shape).astype(float)
        u[0] += v[0]  # shared mitre with the preceding rail
        strips.append(_xyz(u, v-b, h, quarter))
        colours.append(base*(.94+.14*loop[:, None, None]))
        slots.append(d == 0)

        # Lock stitches follow the same scallop. The ends turn down into
        # the sleeve, both rows on a 6 mm pitch.
        along = 6*np.arange(-((a-41)//6), (a-41)//6+1)[:, None, None]
        along = along + np.array([-2.45, -1.4, 1.4, 2.45])[:, None]
        seam = np.interp(along, t, scallop) + [-.68, 0, .68]
        arch = np.array([-.25, .4, .4, -.25])[:, None] - [.54, 0, .54]
        for margin, z in ((18, 2.35), (30, 2.)):
            p = _xyz(along, seam + (margin-b), z + arch, quarter)
            p = np.concatenate((p, p*[-1, -1, 1]))
            idx = np.arange(p.size//3).reshape(p.shape[:-1])
            yield p, [.74, .78, .79], _grid(idx)[:, :-1, :-1], True, .5

    half = np.concatenate(strips)
    p = np.concatenate((half, half*[-1, -1, 1]))
    idx = np.arange(p.size//3).reshape(p.shape[:-1])
    faces = _grid(idx)
    # Remove four cells on each face of every eye and join the cut edges.
    eyes = np.flatnonzero(np.tile(np.concatenate(slots), 2))[:, None]
    rows = eyes + np.arange(-2, 2)
    faces[rows, 2] = faces[rows, -4] = -1
    rim = eyes + np.r_[-2:3, 2:-3:-1]
    lip = np.repeat([2, 3], 5)
    walls = _grid(np.stack((idx[rim, lip], idx[rim, -1-lip]), axis=-1))[:, :, 0]
    quads = np.concatenate((faces[faces[..., 0] >= 0], walls.reshape(-1, 4)))
    yield p, np.concatenate(colours*2), quads, True, .5


def _nylon():
    mat = bpy.data.materials.new('Landing bed · interlaced nylon')
    mat.use_nodes = True
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new

    def op(kind, *args):
        node = nodes.new('ShaderNodeMath')
        node.operation = kind
        for port, value in zip(node.inputs, args):
            if isinstance(value, float):
                port.default_value = value
            else:
                link(value, port)
        return node.outputs[0]

    # web/film/webbing.js webInk, in object metres. Stencil the actual
    # strands and bindings, leaving the openings completely clear.
    axes = nodes.new('ShaderNodeSeparateXYZ')
    link(nodes.new('ShaderNodeTexCoord').outputs['Object'], axes.inputs[0])
    x, y = (op('ABSOLUTE', axes.outputs[i]) for i in (0, 1))
    border = op('MAXIMUM', op('COMPARE', x, 1.065, .010), op('COMPARE', y, .530, .010))
    square = op('MULTIPLY', op('COMPARE', x, .529, .011), op('LESS_THAN', y, .530))
    cross = op('MULTIPLY', op('LESS_THAN', op('MINIMUM', x, y), .012),
               op('LESS_THAN', op('MAXIMUM', x, y), .350))
    ink = op('MAXIMUM', border, op('MAXIMUM', square, cross))
    cloth = nodes.new('ShaderNodeVertexColor')
    cloth.layer_name = 'Nylon'
    dye = nodes.new('ShaderNodeMixRGB')
    dye.blend_type = 'MULTIPLY'
    link(ink, dye.inputs[0])
    link(cloth.outputs['Color'], dye.inputs[1])
    dye.inputs[2].default_value = (.64, .035, .027, 1.)
    bsdf = nodes['Principled BSDF'].inputs
    link(dye.outputs[0], bsdf['Base Color'])
    link(op('MULTIPLY_ADD', ink, -.105, .86), bsdf['Roughness'])
    # Alpha measures distance across a tape, constant on walls and trim.
    # Reproduce the edge roll and longitudinal bundles without extra loops.
    lateral = op('MULTIPLY_ADD', cloth.outputs['Alpha'], 2., -1.)
    radial = op('MULTIPLY', lateral, lateral)
    roll = op('SUBTRACT', 1., op('MULTIPLY', radial, radial))
    yarn = op('COSINE', op('MULTIPLY', lateral, 15.08))
    bump = nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = .00014
    link(op('MULTIPLY_ADD', yarn, .08, roll), bump.inputs['Height'])
    link(bump.outputs['Normal'], bsdf['Normal'])
    bsdf['Sheen Weight'].default_value = .12
    bsdf['Sheen Roughness'].default_value = .68
    return mat


def webbing():
    """Add one static, metre-scale bed to the active scene and return it."""
    points, colours, faces, smooth = [], [], [], []
    count = 0
    for pieces in (_loom(np.random.default_rng(81241)), _binding()):
        for p, rgb, quads, shading, lateral in pieces:
            points.append(p.reshape(-1, 3))
            rgba = np.empty((*p.shape[:-1], 4), dtype='f')
            rgba[..., :3] = rgb
            rgba[..., 3] = lateral
            colours.append(rgba.reshape(-1, 4))
            faces.append(quads.reshape(-1, 4) + count)
            smooth.append(np.broadcast_to(shading, (quads.size//4,)))
            count += p.size//3

    mesh = bpy.data.meshes.new('4 mm woven bed · 4260 × 2130')
    xyz = np.concatenate(points)*.001
    xyz[:, 2] += 1.15
    quads = np.concatenate(faces).astype('i')
    mesh.vertices.add(count)
    mesh.vertices.foreach_set('co', xyz.astype('f').ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set('vertex_index', quads.ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype='i'))
    mesh.polygons.foreach_set('use_smooth', np.concatenate(smooth))
    mesh.update(calc_edges=True)
    layer = mesh.color_attributes.new(name='Nylon', type='FLOAT_COLOR', domain='POINT')
    layer.data.foreach_set('color', np.concatenate(colours).ravel())
    mesh.materials.append(_nylon())
    obj = bpy.data.objects.new('Jumping bed', mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj
