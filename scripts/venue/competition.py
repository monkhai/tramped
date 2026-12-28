"""Competition interiors for the film plates. Distances are in metres.

Local coordinates in a seating bay are +X along the row, +Y up the rake.
The side banks and corner fans simply rotate about Z. The playing surface,
apparatus, field lighting, world and camera all belong to the calling scene.
"""

from functools import lru_cache
from math import atan2, cos, hypot, pi, radians, sin
from random import Random
from types import SimpleNamespace

import bpy
from mathutils import Vector

from hall_common import mat
from seating import Seating


_BAY = 8.40
_REAR = 17.50
_END = 3.5 * _BAY
_PITCH = 0.54
_SEATS = 13
_AISLE = _BAY - _PITCH * _SEATS
_PASSAGE = _PITCH * 5
_TUNNEL = _PITCH * 7
_DESK = _PITCH * 9

# Start depth, first tread height, rows, going and rise.
_LOWER = (0., .62, 10, .82, .345)
_UPPER = (8.25, 7.48, 11, .80, .416)
_PORTABLE = (0., .48, 6, .82, .305)

_XYZ = ((1., 0., 0.), (0., 1., 0.), (0., 0., 1.))
_CORNERS = ((-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1),
            (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1))
_SIDES = ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4),
          (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))


def _point(origin, axes, x, y, z):
    u, v, w = axes
    return (origin[0] + u[0]*x + v[0]*y + w[0]*z,
            origin[1] + u[1]*x + v[1]*y + w[1]*z,
            origin[2] + u[2]*x + v[2]*y + w[2]*z)


def _frame(start, end):
    """Return orthogonal axes with local Z from start to end, X level."""
    x, y, z = (b - a for a, b in zip(start, end))
    h = hypot(x, y)
    length = hypot(h, z)
    c, s = (x/h, y/h) if h else (1., 0.)
    return ((-s, c, 0.), (-c*z/length, -s*z/length, h/length),
            (x/length, y/length, z/length)), length


@lru_cache(maxsize=None)
def _ring(sides):
    return tuple((cos(2*pi*i/sides), sin(2*pi*i/sides)) for i in range(sides))


class _Batch:
    """One static mesh per assembly. Repetition uses linked mesh data."""

    def __init__(self):
        self.vertices = []
        self.faces = []
        self.slots = {}
        self.indices = []
        self.smooth = []

    def face(self, material, indices, smooth=False):
        self.faces.append(indices)
        self.indices.append(self.slots.setdefault(material, len(self.slots)))
        self.smooth.append(smooth)

    def block(self, material, center, size, axes=_XYZ):
        n = len(self.vertices)
        a, b, c = (value * .5 for value in size)
        self.vertices.extend(_point(center, axes, x*a, y*b, z*c) for x, y, z in _CORNERS)
        for i, j, k, l in _SIDES:
            self.face(material, (n+i, n+j, n+k, n+l))

    def beam(self, material, start, end, width, depth):
        axes, length = _frame(start, end)
        center = tuple((a+b)*.5 for a, b in zip(start, end))
        self.block(material, center, (width, depth, length), axes)

    def pipe(self, material, start, end, radius, sides=6):
        axes, _ = _frame(start, end)
        n = len(self.vertices)
        for center in start, end:
            self.vertices.extend(_point(center, axes, x*radius, y*radius, 0.)
                                 for x, y in _ring(sides))
        self.face(material, tuple(range(n+sides-1, n-1, -1)))
        self.face(material, tuple(range(n+sides, n+2*sides)))
        for i in range(sides):
            a, b = n+i, n+(i+1) % sides
            self.face(material, (a, b, b+sides, a+sides), sides >= 10)

    def cable(self, material, start, end, sag, radius=.018, steps=7):
        prev = start
        for i in range(1, steps+1):
            t = i/steps
            x, y, z = (a + (b-a)*t for a, b in zip(start, end))
            point = (x, y, z - 4*sag*t*(1-t))
            self.pipe(material, prev, point, radius, 5)
            prev = point

    def sheet(self, material, rows, smooth=False):
        """Grid of quads. First index runs up the sheet, second across."""
        n = len(self.vertices)
        width = len(rows[0])
        for row in rows:
            self.vertices.extend(row)
        for j in range(len(rows)-1):
            for i in range(width-1):
                a = n + j*width + i
                self.face(material, (a, a+1, a+1+width, a+width), smooth)

    def stamp(self, other, center, yaw=0.):
        """Bake a small part into this assembly without any Blender objects."""
        x, y, z = center
        c, s = cos(yaw), sin(yaw)
        n = len(self.vertices)
        self.vertices.extend((x+c*u-s*v, y+s*u+c*v, z+w) for u, v, w in other.vertices)
        remap = [self.slots.setdefault(m, len(self.slots)) for m in other.slots]
        self.indices.extend(remap[i] for i in other.indices)
        self.smooth.extend(other.smooth)
        self.faces.extend(tuple(n+i for i in face) for face in other.faces)

    def mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        for material in self.slots:
            mesh.materials.append(material)
        mesh.polygons.foreach_set('material_index', self.indices)
        if any(self.smooth):
            mesh.polygons.foreach_set('use_smooth', self.smooth)
        mesh.update()
        return mesh


def _surface(material, scale, contrast, sheen=0.):
    """Subtle local-space stock variation, independent of mesh dimensions."""
    tree = material.node_tree
    if not tree:
        return
    shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not shader:
        return
    color = shader.inputs['Base Color']
    if sheen and 'Sheen Weight' in shader.inputs:
        shader.inputs['Sheen Weight'].default_value = sheen
        shader.inputs['Sheen Tint'].default_value = (.075, .088, .125, 1.)
    coords = tree.nodes.new('ShaderNodeTexCoord')
    stretch = tree.nodes.new('ShaderNodeVectorMath')
    stretch.operation = 'MULTIPLY'
    stretch.inputs[1].default_value = scale
    noise = tree.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 1.
    noise.inputs['Detail'].default_value = 2.
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    for stop, factor in zip(ramp.color_ramp.elements, (1.-contrast, 1.+contrast)):
        stop.color = tuple(c*factor for c in color.default_value[:3]) + (1.,)
    tree.links.new(coords.outputs['Object'], stretch.inputs[0])
    tree.links.new(stretch.outputs[0], noise.inputs['Vector'])
    tree.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    tree.links.new(ramp.outputs['Color'], color)


def _materials(kind):
    timber = kind == 'timber'
    drape = kind == 'drape'
    bowl = kind == 'bowl'

    def finish(label, value, rough=.5, metal=0., emission=0.):
        return mat(kind + ' • ' + label, value, rough, metal, emission=emission)

    # The deck keys already reach the first bank. Dyed backs, matte pan
    # undersides and charcoal tread inserts leave room for a grazing edge.
    backs, pans = {
        'bowl': (('#253955', '#293d5b', '#1d304b', '#304360', '#21324a'),
                 ('#1a2838', '#233049', '#1e3045')),
        'timber': (('#735033', '#825831', '#71452b', '#61402c', '#885f3d'),
                   ('#55351f', '#61412a', '#634331')),
        'drape': (('#1e2130', '#171c29', '#222938', '#171c28', '#1b2230'),
                  ('#141923', '#171d29', '#161a25')),
    }[kind]
    optics = ('#ffad47', '#ffdc87') if timber else ('#577dff', '#bf5afd')
    p = SimpleNamespace(
        back=[finish(f'back {i}', col, .53) for i, col in enumerate(backs)],
        pan=[finish(f'pan {i}', col, .63) for i, col in enumerate(pans)],
        optic=[finish(f'wash lens {i}', col, .32, emission=3.) for i, col in enumerate(optics)],
        steel=finish('frame enamel', '#35393e' if timber else '#313947', .45, .46),
        rail=finish('brushed rail', '#7d8aa1' if bowl else '#827567' if timber else '#636c80',
                    .33 if bowl else .29, .53 if bowl else .68),
        zinc=finish('galvanised', '#717781', .42, .56),
        dark=finish('blackout paint', '#171b21', .65, .08),
        rubber=finish('EPDM', '#101217', .79),
        aluminium=finish('truss alloy', '#858a94' if not drape else '#404653', .35, .57),
        riser=finish('terrace', '#332d2a' if timber else '#20242e', .85),
        step=finish('cast treads', '#413830' if timber else '#303341', .81),
        edge=finish('aggregate nosing', '#776450' if timber else '#52586b', .73),
        panel=finish('fascia', '#694226' if timber else '#151f31', .67),
        wall=finish('acoustic lining', '#443729' if timber else '#1f2531', .83),
        ceiling=finish('deck', '#60472f' if timber else '#788498' if bowl else '#24283a', .77),
        baffle=finish('attenuator', '#333849' if not timber else '#69513b', .8),
        shadow=finish('recesses', '#0c0e14', .92),
        masking=finish('wool serge', '#12141a', .95),
        marker=finish('step marker', '#ffdd9a', emission=1.26),
        digits=finish('backlit type', '#f3f6ff', emission=.82),
        track=finish('guide light', '#ffba64' if timber else '#629fff', emission=1.87),
        box=finish('suite lining', '#91623e' if timber else '#524f5e', .71),
        screen=finish('monitor', '#7abbff', .34, emission=.63),
        exit=finish('escape light', '#7cd9b9', emission=.82),
        soffit=finish('opal recessed strip', '#ffdfae' if timber else '#dbdbef', emission=1.23),
        lens=finish('sports optic', '#f1f6ff', .3, emission=6.2),
        warm=finish('sports optic warm', '#fff0d9', .3, emission=5.6),
        idle=finish('unlit reflector', '#74797d', .36, .28),
    )
    for material in (*p.back, *p.pan, p.riser, p.step, p.edge, p.masking, p.panel):
        shader = material.node_tree.nodes.get('Principled BSDF')
        if shader and 'Specular IOR Level' in shader.inputs:
            shader.inputs['Specular IOR Level'].default_value = .2 if material in p.back else .135
    _surface(p.riser, (.6, 1., 1.7), .23)
    _surface(p.ceiling, (.41, .17, .67), .31)
    if bowl:
        p.soffit_steel = finish('gallery I-section', '#49556b', .53, .27)
        p.reflector = finish('opal high bay', '#dceaff', .24, emission=10.)
        p.show = [finish('wash core ' + str(i), col, .25, emission=9.4)
                  for i, col in enumerate(('#619aff', '#ed5bff'))]
    if timber:
        p.larch = finish('laminated larch', '#ca965c', .52)
        p.lamella = finish('larch edges', '#986338', .61)
        _surface(p.larch, (.33, 11., 12.), .39)
        _surface(p.lamella, (.48, 8.5, 11.), .32)
        _surface(p.panel, (.5, 3., 13.), .32)
    if drape:
        p.velvet = [finish('velour A', '#30334a', .94), finish('velour B', '#31344b', .94)]
        for fabric in p.velvet:
            _surface(fabric, (1.85, 1.85, .3), .18, .075)
    return p


class _Hall:
    def __init__(self, kind):
        self.bowl = kind == 'bowl'
        self.timber = kind == 'timber'
        self.drape = kind == 'drape'
        self.wash = ((1., .434, .112), (1., .715, .331)) if self.timber else (
            (.116, .253, 1.), (.494, .105, 1.))
        self.chord = .296 if self.timber else .448
        self.p = _materials(kind)
        self.collection = bpy.data.collections.new('Competition • ' + kind)
        bpy.context.scene.collection.children.link(self.collection)

    def pick_height(self, x):
        return _arch_height(x)+.14 if self.timber else 20.64

    def link(self, data, origin=(0., 0., 0.), yaw=0.):
        obj = bpy.data.objects.new(data.name, data)
        obj.location = origin
        obj.rotation_euler[2] = yaw
        self.collection.objects.link(obj)
        return obj

    def light(self, name, pos, aim, watts, color, size, cone=None, spread=115.):
        lamp = bpy.data.lights.new(name, 'SPOT' if cone else 'AREA')
        lamp.energy = watts
        lamp.color = color
        if cone:
            lamp.spot_size = radians(cone)
            lamp.spot_blend = .78
            lamp.shadow_soft_size = size
        else:
            lamp.shape = 'RECTANGLE'
            lamp.size, lamp.size_y = size
            lamp.spread = radians(spread)
        light = self.link(lamp, pos)
        light.rotation_euler = (Vector(aim)-Vector(pos)).to_track_quat('-Z', 'Y').to_euler()


def _chair(p, tint, deployed=False):
    """Formed shell and folded pan. The bright rolled edges are geometry."""
    m = _Batch()
    # z, depth, half width, curve of the back, drop at the outer corners
    for material, sections in (
        (p.back[tint], ((.329, .032, .183, .025, .000),
                        (.690, .092, .232, .043, .001),
                        (.801, .123, .231, .040, .013),
                        (.866, .138, .218, .036, .048),
                        (.872, .161, .211, .036, .047))),
        (p.pan[tint % len(p.pan)], ((.309, -.032, .177, .015, -.025),
                                    (.371, -.083, .207, .018, .000),
                                    (.636, -.175, .204, .023, .001),
                                    (.677, -.174, .197, .021, .029),
                                    (.675, -.115, .193, .020, .029))),
    ):
        n = len(m.vertices)
        m.sheet(material, [[(s*w, y-s*s*curve, z-drop*abs(s)**8)
                            for s in (-1., -.82, 0., .82, 1.)]
                           for z, y, w, curve, drop in sections], True)
        # Return flanges darken the cut edges in the oblique end plates.
        for side in (0, 4):
            i = n+side
            x, y, z = m.vertices[i]
            m.vertices.append((x, y+.044, z))
            face = (i, i+5, i+10, i+15, i+20, len(m.vertices)-1)
            m.face(material, face if side == 0 else face[::-1])
    if deployed:
        # Rotate just the pan around its hinge. Most tip up automatically.
        a = radians(62.)
        for i in range(n, len(m.vertices)):
            x, y, z = m.vertices[i]
            m.vertices[i] = (x, cos(a)*y-sin(a)*(z-.326), .326+sin(a)*y+cos(a)*(z-.326))
    return m


def _opening(tier, bank, row):
    """The cut in each tread must also be cut out of its seat mounting rail."""
    if tier == _LOWER:
        if bank == 'tunnel' and row < 8:
            return _TUNNEL
        if bank == 'sound' and row >= 5:
            return _DESK
    if tier == _UPPER and bank == 'entry' and 4 <= row < 8:
        return _PASSAGE
    return 0.


def _runs(width, gap):
    if not gap:
        return ((0., width),)
    span = (width-gap)/2
    x = (span+gap)/2
    return ((-x, span), (x, span))


def _chairs(p, prototypes, tiers, seed, bank, seats):
    upper, rng = _Batch(), Random(seed)
    for tier in tiers:
        # Keep one RNG stream so separating the lower tier leaves the
        # exact tint, tilt and deployment sequence on both tiers intact.
        m = upper if tier == _UPPER else seats
        y0, z0, rows, going, rise = tier
        for j in range(rows):
            y, z = y0 + (j+.675)*going, z0 + j*rise
            if bank == 'entry' and tier == _UPPER and j == 3:
                continue  # Level cross-aisle in front of the access tunnel.
            gap = _opening(tier, bank, j)
            for x, span in _runs(_PITCH*_SEATS, gap):
                m.block(p.dark, (x, y, z+.312), (span-.066, .118, .105))
            for i in range(_SEATS):
                x = (i-(_SEATS-1)/2)*_PITCH
                if abs(x) < gap/2:
                    continue
                if i % 2 == 0:
                    m.block(p.steel, (x, y+.025, z+.139), (.064, .123, .278))
                chair = rng.choice(prototypes[rng.random() < .047])
                m.stamp(chair, (x, y, z+rng.uniform(-.014, .011)), rng.uniform(-.029, .029))
            for x in (-3.49, 3.49):
                m.block(p.steel, (x, y-.043, z+.396), (.045, .137, .254))
                m.block(p.dark, (x, y-.098, z+.524), (.059, .268, .046))
    if upper.vertices:
        return upper.mesh('Fold seats • block ' + str(seed))


def _stair_rails(m, p, tier, x):
    y0, z0, rows, going, rise = tier
    for j in range(0, rows-1, 3):
        a = j+.35
        b = min(j+2.57, rows-.34)
        ya, yb = y0 + a*going, y0 + b*going
        za, zb = z0 + a*rise+.823, z0 + b*rise+.823
        for y, z in ((ya, za), (yb, zb)):
            m.pipe(p.rail, (x, y, z-1.006), (x, y, z-.062), .022)
        # Short returns instead of sawn-off tube ends.
        m.pipe(p.rail, (x, ya, za-.066), (x, ya+.064, za), .024)
        m.pipe(p.rail, (x, ya+.060, za), (x, yb-.060, zb), .024)
        m.pipe(p.rail, (x, yb-.064, zb), (x, yb, zb-.066), .024)


def _terrace(m, p, tier, bank, seats):
    y0, z0, rows, going, rise = tier
    base = -.12 if not y0 else z0-.76
    width = _BAY-.009
    for j in range(rows):
        y, z = y0 + j*going, z0 + j*rise
        tunnel = tier == _LOWER and bank == 'tunnel'
        gap = _TUNNEL if tunnel else _opening(tier, bank, j)
        for x, span in _runs(width, gap):
            m.block(p.riser, (x, y+going/2, (base+z)/2), (span, going, z-base))
        if tunnel and j >= 8:
            m.block(p.riser, (0., y+going/2, (3.06+z)/2), (gap, going, z-3.06))
        for side in (-1, 1):
            x = side*(_BAY/2-_AISLE/4)
            half = _AISLE/2-.004
            m.block(p.step, (x, y+going*.251, z+.008), (half, going*.498, .016))
            m.block(p.step, (x, y+going*.75, z+rise*.25), (half, going*.5, rise*.5))
            for yy, zz in ((y, z+.016), (y+going*.5, z+rise*.5)):
                m.block(p.edge, (x, yy+.027, zz+.005), (half-.045, .044, .011))
            if j % 2 == 1:
                m.block(p.dark, (x-.22*side, y-.004, z-.078), (.199, .018, .063))
                m.block(p.marker, (x-.22*side, y-.015, z-.079), (.139, .012, .023))
    rails = m if tier == _UPPER else seats
    _stair_rails(rails, p, tier, _BAY/2)
    # Kick board, shadow gap and an open balustrade in front of the first row.
    opening = _opening(tier, bank, 0)
    for x, span in _runs(width, opening):
        m.block(p.panel, (x, y0-.044, (z0+base)*.5), (span, .088, z0-base))
        m.block(p.steel, (x, y0-.049, z0-.052), (span, .122, .074))
    for x, span in _runs(_SEATS*_PITCH, opening):
        count = max(1, round(span/1.75))
        for i in range(count+1):
            xx = x + span*(i/count-.5)
            rails.pipe(p.steel, (xx, y0+.033, z0-.053), (xx, y0+.033, z0+.766), .027)
        for dz, radius in ((.37, .016), (.77, .028)):
            rails.pipe(p.steel, (x-span/2, y0+.033, z0+dz), (x+span/2, y0+.033, z0+dz), radius)
    if tier == _UPPER and bank == 'entry':
        # Recessed vomitory. Rows continue across the lintel of the tunnel.
        y, z = y0 + 4*going, z0 + 3*rise
        end, head = y + 4*going, z + 5*rise
        m.block(p.step, (0, y+2*going, (base+z)/2), (_PASSAGE, 4*going, z-base))
        m.block(p.shadow, (0, end-.04, (z+head)/2), (_PASSAGE, .08, head-z))
        m.block(p.panel, (0, end-.39, head-.06), (_PASSAGE, .78, .12))
        m.block(p.soffit, (0, end-.407, head-.131), (.884, .075, .028))
        for side in (-1, 1):
            x = side*(_PASSAGE/2+.022)
            m.pipe(p.rail, (x, y, z+.952), (x, end, head+.536), .029)
            for k in range(5):
                m.pipe(p.steel, (x, y+k*going, z+k*rise+.022),
                       (x, y+k*going, z+k*rise+.956), .023)


def _masking(m, p, x, y, z, width, height, pleats, depth):
    # Black serge across closed service spaces, and on the front of the AV riser.
    rows = []
    for t in (0., .07, .37, .72, .97, 1.):
        row = []
        for i in range(pleats*7+1):
            u = i/(pleats*7)
            a = 2*pi*pleats*u + .58*sin(16*u+1.9*t)
            fold = sin(a)+.22*sin(2*a-.3)+.57*sin(9*u+2*t)
            row.append((x+(u-.5)*width, y+depth*fold, z+t*height))
        rows.append(row)
    m.sheet(p.masking, rows, True)


def _tunnel(m, p, bowl, seats):
    """A field-level access opening with a bridge carrying the last rows."""
    _, z0, _, going, rise = _LOWER
    end, top = 8*going, z0+8*rise
    m.block(p.panel, (0., end-.316, top-.169), (_TUNNEL, .654, .338))
    m.block(p.steel, (0., end-.646, top-.06), (_TUNNEL, .069, .084))
    m.block(p.dark, (0., 9.68, 3.134), (_TUNNEL, 3.03, .148))
    m.block(p.shadow, (0., 11.14, 1.53), (_TUNNEL, .167, 3.11))
    _masking(m, p, -.72, 9.39, .018, 2.32, 3.08, 7, .047)
    for side in (-1, 1):
        x = side*(_TUNNEL/2-.058)
        m.block(p.wall, (x, 8.87, 1.55), (.144, 4.65, 3.18))
        m.block(p.steel, (x, end-.41, 1.52), (.18, .42, 3.07))
        m.beam(p.panel, (x, 0., z0), (x, end, top), .149, .373)
        seats.pipe(p.rail, (x, 0., z0+.764), (x, end, top+.764), .027)
        for i in range(5):
            z = z0+i*2*rise
            seats.pipe(p.steel, (x, i*2*going, z), (x, i*2*going, z+.778), .023)
    m.block(p.soffit, (1.63, 8.584, 2.925), (.098, 1.247, .062))
    if bowl:
        m.block(p.steel, (-1.34, 6.24, 2.986), (.622, .25, .115))
        m.block(p.soffit, (-1.34, 6.24, 2.916), (.495, .128, .032))


def _camera(p):
    """A boxed broadcast lens, fluid head and tripod on the media deck."""
    m = _Batch()
    for i in range(3):
        a = .32+i*2*pi/3
        foot = (.63*cos(a), .63*sin(a), .037)
        joint = (.31*cos(a), .31*sin(a), .874)
        hub = (.074*cos(a), .074*sin(a), 1.441)
        m.pipe(p.rubber, foot, (foot[0], foot[1], .093), .052)
        m.pipe(p.zinc, foot, joint, .025)
        m.pipe(p.steel, joint, hub, .043)
        m.pipe(p.dark, foot, (0., 0., .24), .018)
    m.pipe(p.dark, (0., 0., 1.38), (0., 0., 1.576), .146, 12)
    m.block(p.dark, (0., .046, 1.766), (.352, .737, .355))
    m.block(p.steel, (0., -.343, 1.761), (.396, .414, .386))
    m.block(p.rubber, (0., -.548, 1.761), (.369, .031, .354))
    m.pipe(p.steel, (0., -.574, 1.761), (0., -.581, 1.761), .131, 16)
    m.pipe(p.shadow, (0., -.581, 1.761), (0., -.593, 1.761), .113, 16)
    m.block(p.screen, (.034, -.594, 1.812), (.053, .012, .016))
    m.block(p.dark, (0., .32, 2.03), (.32, .129, .192))
    m.block(p.marker, (0., -.331, 1.977), (.115, .086, .039))
    for side in (-1, 1):
        m.pipe(p.steel, (side*.126, .13, 1.721), (side*.32, .569, 1.36), .024)
    m.cable(p.rubber, (.164, .22, 1.721), (.42, .74, .018), .356, .017)
    return m


def _sound_position(m, p, seats):
    """Closed sound position in a cutback of the lower bank."""
    _, z0, _, going, rise = _LOWER
    y, z = 5*going, z0+6*rise
    m.block(p.dark, (0., y+2.5*going, z/2), (_DESK, 5*going, z))
    m.block(p.steel, (0., y+.357, z+.82), (_DESK-.13, .718, .088))
    _masking(m, p, 0., y-.042, z-.27, _DESK-.08, 1.09, 15, .023)
    for side in (-1, 1):
        m.block(p.dark, (side*2.24, y+.36, z+.406), (.131, .67, .808))
        x = side*(_DESK/2-.036)
        seats.pipe(p.steel, (x, y, z+.866), (x, y+5*going, z+1.421), .031)
        for i in (0., 2.5, 5.):
            seats.pipe(p.steel, (x, y+i*going, z), (x, y+i*going, z+.881+.111*i), .027)
    for x, yaw in ((-.88, .23), (-.193, -.056)):
        # Backs of two confidence monitors with articulated stems and leads.
        axes = ((cos(yaw), sin(yaw), 0.), (-sin(yaw), cos(yaw), 0.), (0., 0., 1.))
        m.block(p.dark, (x, y+.34, z+1.139), (.636, .067, .379), axes)
        m.pipe(p.steel, (x, y+.42, z+.851), (x, y+.42, z+1.15), .029)
        m.cable(p.rubber, (x+.08, y+.36, z+1.062), (x-.118, y+.632, z+.904), .081, .009)
    m.stamp(_camera(p), (-1.35, y+1.67, z), .092)
    m.block(p.rubber, (1.466, y+.364, z+.999), (.571, .598, .287))
    for i in range(3):
        m.block(p.steel, (1.466, y+.063, z+.9+i*.092), (.516, .012, .023))
        m.block(p.screen, (1.266, y+.055, z+.9+i*.092), (.072, .008, .023))


def _concourse(m, p, timber, passage):
    """Recess under the cantilever, with service doors and acoustic returns."""
    z = _LOWER[1] + _LOWER[2]*_LOWER[4]
    m.block(p.step, (0, 9.79, z-.098), (_BAY, 3.18, .196))
    if passage:
        m.block(p.wall, (0, 11.38, 5.392), (_BAY, .29, 2.716))
    else:
        # Recessed hospitality suite. The suspended lights and back wall
        # are seen at different depths through the row of mullions.
        m.block(p.wall, (0, 11.38, z+.39), (_BAY, .29, .78))
        m.block(p.wall, (0, 11.38, z+2.49), (_BAY, .29, .46))
        for side in (-1, 1):
            m.block(p.wall, (side*3.94, 11.38, z+1.51), (1.38, .29, 1.54))
            m.block(p.steel, (side*3.277, 12.52, z+1.51), (.095, 3., 1.54))
        m.block(p.box, (0., 13.96, z+1.49), (6.55, .2, 2.27))
        m.block(p.panel, (0., 12.49, z+.733), (6.53, 3.17, .116))
        m.block(p.dark, (0., 12.49, z+2.33), (6.53, 3.17, .068))
        for x in (-2.16, -.06, 2.14):
            m.block(p.steel, (x, 12.84, z+2.084), (1.35, .35, .079))
            m.block(p.soffit, (x, 12.84, z+2.041), (1.29, .34, .012))
            m.block(p.panel, (x+.24, 13.75, z+1.395), (1.12, .177, .627))
        for k in range(7):
            m.block(p.rubber, ((k-3)*.91, 11.76, z+.927), (.617, .15, .443))
        # A cool feed reflected against the warm suite lining.
        m.block(p.shadow, (1.82, 13.61, z+1.58), (1.03, .09, .598))
        m.block(p.screen, (1.82, 13.55, z+1.58), (.948, .038, .525))
        m.block(p.panel, (1.82, 13.524, z+1.441), (.948, .019, .202))
    m.block(p.steel, (-4.01, 10.12, 5.385), (.38, .62, 2.736))
    if passage:
        m.block(p.shadow, (0, 11.144, z+1.113), (2.96, .19, 2.226))
        for side in (-1, 1):
            x = side*.664
            m.block(p.steel, (x, 11.024, z+1.035), (1.292, .062, 2.07))
            m.block(p.shadow, (x, 10.986, z+1.543), (.766, .023, .54))
            m.block(p.zinc, (x, 10.967, z+.987), (1.139, .062, .072))
        m.block(p.exit, (0, 11.012, z+2.387), (.436, .092, .153))
        m.block(p.soffit, (0, 9.552, 6.699), (1.68, .122, .048))
    else:
        m.block(p.steel, (0, 11.02, z+1.856), (6.56, .095, .049))
        for k in range(-3, 4):
            m.block(p.steel, (k*1.082, 11.017, z+1.51), (.068, .104, 1.551))
        m.block(p.panel, (0, 10.959, z+.771), (6.69, .366, .108))
        # Tucked just inside the row of baffles. A few working lights
        # in the cross aisle are visible even when its windows are dark.
        m.block(p.steel, (-1.7, 9.57, 6.64), (1.28, .26, .079))
        m.block(p.soffit, (-1.7, 9.566, 6.596), (1.23, .138, .023))
    for k in range(7 if not timber else 12):
        y = 8.44 + 2.69*k/(6 if not timber else 11)
        m.block(p.panel if timber else p.steel, (0, y, 6.718), (_BAY, .073, .069))
    # Separate the balcony lip from the overhang with a shadow reveal.
    m.block(p.dark, (0., 8.145, 6.891), (_BAY, .062, .169))
    m.block(p.steel, (0., 8.078, 6.801), (_BAY, .181, .041))
    m.block(p.track, (0., 7.981, 6.876), (_BAY-.075, .024, .023))
    m.block(p.dark, (-3.12, 9.394, 5.946), (1.116, .154, .66))
    m.block(p.track, (-3.12, 9.308, 5.661), (1.04, .018, .032))
    for x in (-3.42, -2.82):
        m.pipe(p.steel, (x, 9.39, 6.21), (x, 9.39, 6.76), .026)
    for x in (-4.18, -2.09, 0., 2.09):
        m.block(p.steel, (x, 8.154, 7.179), (.024, .031, .399))
    if timber:
        for i in range(4):
            m.block(p.lamella, (0., 8.112, 7.003+.106*i), (_BAY-.03, .11, .074))
    # Dark metal air return above the last row, then wall fins up to the eaves.
    m.block(p.wall, (0, 18.19, 14.15), (_BAY, .15, 5.36))
    m.block(p.shadow, (0, 18.057, 13.21), (_BAY-.39, .16, .73))
    for k in range(4):
        m.block(p.baffle, (0, 17.935, 12.93+.171*k), (_BAY-.45, .115, .059))
    fins = 28 if timber else 7
    for k in range(fins):
        x = (k+.5)*_BAY/fins-_BAY/2
        m.block(p.panel if timber else p.baffle, (x, 18.021, 15.181),
                (.092 if timber else .134, .236, 3.17))


def _polar(r, angle, z):
    return (r*sin(angle), r*cos(angle), z)


def _arc(r, z, a=0., b=pi/2, count=24):
    return [_polar(r, a + (b-a)*i/count, z) for i in range(count+1)]


def _fan(p, chairs):
    """Quarter-round seating with an aisle cut radially through each row."""
    m, rng = _Batch(), Random(257)
    seats = Seating(_Batch())
    for tier in (_LOWER, _UPPER):
        fittings = seats if tier == _LOWER else m
        r0, z0, rows, going, rise = tier
        for j in range(rows):
            r, z = max(.008, r0+j*going), z0+j*rise
            foot = z-rise if j else (z-.76 if r0 else -.12)
            m.sheet(p.riser, [_arc(r, z), _arc(r+going, z)])
            m.sheet(p.riser if j else p.panel, [_arc(r, foot), _arc(r, z)], True)
            rc = r + going*.675
            gap = min(.53, _AISLE*.5/rc)
            a, b = pi/4-gap, pi/4+gap
            for rr, zz in ((r, z), (r+going*.5, z+rise*.5)):
                if rr > r:
                    m.sheet(p.step, [_arc(rr, z, a, b, 4), _arc(rr, zz, a, b, 4)])
                    m.sheet(p.step, [_arc(rr, zz, a, b, 4), _arc(r+going, zz, a, b, 4)])
                m.sheet(p.edge, [_arc(rr, zz+.006, a, b, 4),
                                 _arc(rr+.068, zz+.006, a, b, 4)])
            count = int(a*rc/_PITCH)
            if not count:
                continue
            for side in (0., b):
                for i in range(count):
                    angle = side + a*(i+.5)/count
                    fittings.stamp(rng.choice(chairs), _polar(rc, angle, z), -angle)
                    pivot = _polar(rc, angle, z+.311)
                    fittings.pipe(p.dark, _polar(rc, angle-a/(2*count), z+.311),
                                  _polar(rc, angle+a/(2*count), z+.311), .062, 5)
                    if i % 2 == 0:
                        fittings.pipe(p.steel, _polar(rc, angle, z), pivot, .044, 5)
        rail = _Batch()
        _stair_rails(rail, p, tier, 0.)
        fittings.stamp(rail, (0., 0., 0.), -pi/4)
    m.sheet(p.step, [_arc(8.2, 4.07), _arc(11.3, 4.07)])
    m.sheet(p.wall, [_arc(11.3, 4.07), _arc(11.3, 6.72)])
    m.sheet(p.steel, [_arc(11.3, 6.72), _arc(8.25, 6.72)])
    m.sheet(p.wall, [_arc(18.18, 11.4), _arc(18.18, 16.83)], True)
    for i in range(13):
        a, b = i*pi/26, (i+1)*pi/26
        for z in (7.84, 8.25):
            m.pipe(p.steel, _polar(8.28, a, z), _polar(8.28, b, z), .024)
        m.pipe(p.steel, _polar(8.28, a, 7.48), _polar(8.28, a, 8.25), .023)
        m.pipe(p.baffle, _polar(18.05, a, 11.7), _polar(18.05, a, 16.8), .123)
    return m.mesh('Corner • radial aisle and seating'), seats.mesh('corner')


def _stands(hall):
    p = hall.p
    tiers = (_PORTABLE,) if hall.drape else (_LOWER, _UPPER)
    chairs = [[_chair(p, i, deployed) for i in range(len(p.back))] for deployed in (False, True)]
    # The same few mesh datablocks can serve a non-repeating run of bays.
    sections = {}
    for bank, seed in (('plain', 473), ('tunnel', 592), ('sound', 803), ('entry', 291)):
        m = _Batch()
        seats = Seating(_Batch())
        for tier in tiers:
            _terrace(m, p, tier, bank, seats)
        if hall.drape:
            m.block(p.dark, (0, 4.94, 1.29), (_BAY, .085, 2.58))
        else:
            _concourse(m, p, hall.timber, bank == 'entry')
            if bank == 'tunnel':
                _tunnel(m, p, hall.bowl, seats)
            elif bank == 'sound':
                _sound_position(m, p, seats)
        upper = _chairs(p, chairs, tiers, seed, bank, seats)
        sections[bank] = (m.mesh('Raked terrace • ' + bank), upper, seats.mesh(bank))
        if hall.drape:
            break

    banks = []

    def bay(bank, pos, yaw):
        banks.append((bank, pos, yaw))
        for part in sections[bank]:
            if part is not None:
                hall.link(part, pos, yaw)
        def local(x, y, z):
            return (pos[0]+x*cos(yaw)-y*sin(yaw), pos[1]+x*sin(yaw)+y*cos(yaw), z)

        if not hall.drape:
            label = bpy.data.curves.new('Section', 'FONT')
            label.body = str(100 + len(banks))
            label.align_x = label.align_y = 'CENTER'
            label.size = .498
            label.materials.append(p.digits)
            sign = hall.link(label, local(-3.12, 9.309, 5.962), yaw)
            sign.rotation_euler[0] = pi/2
        if not hall.drape and bank != 'entry':
            if len(banks) % 3 != 1:
                hall.light('Suite', local(.67, 12.41, 6.14), local(-.3, 13.95, 5.06),
                           47. if hall.timber else 58., (1., .621, .343), (3.76, .218))
            hall.light('Concourse strip', local(-1.7, 9.566, 6.55), local(-1.7, 10.36, 4.12),
                       47., (1., .78, .58) if hall.timber else (.78, .86, 1.), (1.21, .142))
        if bank in ('entry', 'tunnel'):
            if bank == 'entry':
                hall.light('Passage light', local(0., 9.541, 6.61), local(0., 11., 5.04),
                           74., (1., .806, .629), (1.66, .17))
            else:
                hall.light('Tunnel return', local(1.58, 8.58, 2.835), local(1.03, 9.61, .71),
                           78., (1., .723, .428) if hall.timber else (.46, .57, 1.), (.33, .98))
                if hall.bowl:
                    hall.light('Tunnel threshold', local(-1.34, 6.24, 2.86), local(-1.76, 4.12, 1.19),
                               48., (.49, .651, 1.), (.47, .14), spread=108.)

    if hall.drape:
        for i in (-3, -2, 2, 3):
            bay('plain', (i*_BAY, _REAR, 0.), 0.)
    else:
        rear = ('entry', 'plain', 'tunnel', 'sound', 'entry', 'tunnel', 'plain')
        if hall.timber:
            rear = ('plain', 'tunnel', 'entry', 'sound', 'tunnel', 'plain', 'entry')
        for i, bank in enumerate(rear):
            bay(bank, ((i-3)*_BAY, _REAR, 0.), 0.)
        for part in _fan(p, chairs[0]):
            hall.link(part, (_END, _REAR, 0.))
            hall.link(part, (-_END, _REAR, 0.), pi/2)
    for side in (-1, 1):
        end = ('entry', 'tunnel', 'plain', 'entry', 'plain')
        if hall.drape:
            end = ('plain',)*3
        for i, bank in enumerate(end[::side]):
            y = _REAR - (i+.5)*_BAY
            bay(bank, (side*_END, y, 0.), -side*pi/2)
    if not hall.drape:
        from gallery import balconies
        balconies(hall, banks, _UPPER, _PITCH, _opening)


def _arch_height(x):
    return 22.08 - 5.76*(x/48.)**2


def _laminate(m, stock, y, width, offset, depth):
    """Sweep a continuous glulam member over the clear span."""
    def edge(side, dz):
        return [(x, y+side*width*.5, _arch_height(x)+offset+dz)
                for x in (i*2. for i in range(-24, 25))]

    profile = [edge(1, 0.), edge(-1, 0.), edge(-1, depth), edge(1, depth)]
    for a, b in zip(profile, profile[1:]+profile[:1]):
        m.sheet(stock, [a, b], True)


def _timber_span(p):
    m = _Batch()
    for y in (-.296, .296):
        _laminate(m, p.larch, y, .419, 0., 1.42)
        _laminate(m, p.lamella, y, .443, .091, .052)
    for x in range(-44, 45, 4):
        z = _arch_height(x)
        m.block(p.lamella, (x, 0, z+.74), (.168, 1.075, 1.168))
        m.block(p.steel, (x, 0, z+.19), (.259, 1.096, .085))
    for side in (-1, 1):
        x = side*47.08
        z = _arch_height(x)
        m.block(p.steel, (x, 0., z/2), (.54, .824, z))
        m.block(p.zinc, (x, 0., z-.038), (1.34, 1.168, .21))
        m.beam(p.lamella, (x, 0, z-2.86), (x-side*3.95, 0, z+1.09), .364, .485)
    return m.mesh('Paired larch arches • flitch plates and bearings')


def _steel_span(p):
    m = _Batch()
    for y in (-.448, .448):
        m.block(p.steel, (0., y, 22.71), (95.8, .216, .274))
        m.block(p.steel, (0., y, 20.62), (95.8, .118, .393))
        for z in (20.41, 20.83):
            m.block(p.baffle, (0., y, z), (95.8, .371, .053))
        for i in range(32):
            x = -48. + 3.*i
            z0, z1 = (20.62, 22.71) if i % 2 else (22.71, 20.62)
            m.beam(p.steel, (x, y, z0), (x+3., y, z1), .146, .197)
            if i % 2:
                m.block(p.baffle, (x, y, z0), (.467, .221, .327))
    for x in range(-45, 46, 6):
        m.block(p.steel, (x, 0, 20.62), (.149, 1., .134))
        if x < 45:
            m.pipe(p.baffle, (x, -.448, 20.65), (x+6, .448, 20.65), .038)
    for x in (-47.11, 47.11):
        m.block(p.steel, (x, 0., 10.31), (.49, .76, 20.62))
        m.block(p.baffle, (x, 0., 20.44), (1.23, 1.45, .292))
    return m.mesh('Roof • open web girder')


def _shell(hall):
    p = hall.p
    m = _Batch()
    for side in (-1, 1):
        m.block(p.wall, (0., side*35.914, 11.83), (96., .17, 24.02))
        m.block(p.wall, (side*47.915, 0., 11.83), (.17, 72., 24.02))
    if hall.timber:
        _laminate(m, p.ceiling, 0., 72., 1.425, .226)
        for i in range(-39, 40):
            x = i*1.20
            m.block(p.lamella if i % 4 == 0 else p.wall,
                    (x, 0., _arch_height(x)+1.306), (.134, 72., .265))
        span = _timber_span(p)
    else:
        m.block(p.ceiling, (0., 0., 23.06), (96., 72., .28))
        for i in range(-30, 31):
            x = i*1.56
            m.block(p.baffle, (x, 0., 22.762), (.111, 72., .329))
            m.block(p.steel, (x, 0., 22.587), (.206, 72., .04))
            for dx in (-.52, .52):
                m.block(p.ceiling, (x+dx, 0., 22.891), (.049, 72., .076))
        span = _steel_span(p)
    for y in range(-33, 34, 6):
        hall.link(span, (0., y, 0.))
        if not hall.timber:
            for x in (-42., -18., 6., 30.):
                for side in (-1, 1):
                    m.pipe(p.steel, (x, y-3*side, 22.677),
                           (x+12, y+3*side, 22.677), .045)
    hall.link(m.mesh('Outer walls and roof decking'))


def _roof_lighting(hall):
    """Batten light across the roof bays, with small practical high bays below."""
    p, m = hall.p, _Batch()
    for j, y in enumerate(range(-9, 34, 6)):
        for i, x in enumerate((-28.5, -18., -9., 1.5, 10.5, 19.5, 30.)):
            z = hall.pick_height(x)
            yy = y-hall.chord
            m.pipe(p.dark, (x, yy, z), (x, yy, z-.52), .035)
            m.pipe(p.steel, (x, yy, z-.48), (x, yy, z-.715), .189, 10)
            m.pipe(p.rail, (x, yy, z-.694), (x, yy, z-.751), .229, 12)
            on = (i+2*j) % 5 and (not hall.drape or (i+j) % 3 == 0)
            lamp = p.warm if hall.timber or (i+j) % 4 == 0 else p.lens
            m.pipe(lamp if on else p.idle, (x, yy, z-.748), (x, yy, z-.772), .183, 12)

    # Pick individually focused bays. The dark intervals are as important
    # as the coloured ones, especially on the centreline above the apparatus.
    # X, supporting girder Y, throw direction, lateral skew, gel, output
    picks = (
        (-14.6, 3, 1, -1.2, 0, 104), (8.4, 3, 1, .8, 0, 76),
        (-9.2, 9, 1, 1.3, 1, 198), (12.9, 9, 1, -1.3, 1, 152),
        (-17.8, 15, 1, 1., 0, 141), (-5.9, 15, 1, -1.3, 1, 118),
        (6.7, 15, 1, 1.3, 1, 216), (18.1, 21, -1, -.7, 0, 184),
        (-13.3, 21, 1, 1.2, 1, 225), (4.9, 21, 1, -1.1, 0, 118),
        (-18.8, 27, 1, 1., 0, 125), (10.6, 27, 1, 1., 1, 158),
    )
    for x, y, side, skew, gel, watts in picks:
        if hall.drape and abs(x) > 14.:
            continue
        # Timber is lit from under the spring of the arch. In the steel
        # bowls the units sit on the lower flanges, raking the profiled deck.
        if hall.timber:
            z = _arch_height(x)-.76
            aim = (x+skew, y+side*5.84, _arch_height(x+skew)+.47)
        else:
            z = 20.85
            aim = (x+skew, y+side*4.07, 22.91)
        pivot = (x, y+side*1.16, z)
        axes, _ = _frame(pivot, aim)
        m.block(p.dark, pivot, (2.42, .287, .164), axes)
        for dx in (-.859, .859):
            m.pipe(p.steel, (x+dx, y+side*hall.chord, hall.pick_height(x+dx)),
                   _point(pivot, axes, dx, 0., 0.), .041)
        m.block(p.optic[gel], _point(pivot, axes, 0., 0., .085), (2.25, .157, .026), axes)
        power = watts*(.69 if hall.timber else .48 if hall.drape else 1.65)
        hall.light('Rafter uplight', _point(pivot, axes, 0., 0., .169), aim,
                   power, hall.wash[gel], (2.17, .219), spread=111.)
    if hall.bowl:
        # Broad reflected wash reaches the *underside* of the structure.
        # The higher battens alone only catch the metal deck between webs.
        for x, y, dx, dy, watts, rgb in (
            (-12., 8.57, 3., 3.8, 740, (.47, .155, 1.)),
            (6.4, 8.57, 1., 5.3, 590, (.25, .357, 1.)),
            (-17.4, 20.64, 2., -3., 930, (.227, .44, .95)),
            (-3.9, 20.64, -1., -3.3, 1150, (.595, .161, 1.)),
            (11.6, 20.64, .8, -3.6, 940, (.509, .203, 1.)),
            (-12.8, 21.48, 1.3, 5.7, 890, (.57, .175, 1.)),
            (3.2, 21.48, .7, 5.1, 1050, (.185, .393, .95)),
            (17.9, 21.48, -.8, 5., 625, (.236, .418, .98)),
        ):
            hall.light('Upper truss wash', (x, y, 18.62), (x+dx, y+dy, 22.53),
                       watts, rgb, (9.65, 2.73), spread=137.)
    hall.link(m.mesh('Roof • drop lights and asymmetric wash battens'))


def _gallery_canopy(hall):
    """Suspended acoustic ceiling above the upper bank.

    At the bake eye, a soffit at 14.53 m spanning Y 24.2–35.8 projects to
    heights 12.48–10.34 on the front plate. The 22 m roof stays in the vault.
    """
    p, m = hall.p, _Batch()
    z, depth, pitch = 14.53, 11.6, 5.6
    for i in range(-6, 7):
        x = i*pitch
        if i < 6:
            m.block(p.ceiling, (x+pitch/2, 30., z+.094), (pitch-.017, depth, .188))
        m.block(p.soffit_steel, (x, 30., z-.231), (.113, depth, .467))
        m.block(p.soffit_steel, (x, 30., z-.456), (.317, depth, .049))
        for y in (27., 33.):
            m.pipe(p.steel, (x, y, z+.15), (x, y+hall.chord, hall.pick_height(x)), .042)
            m.block(p.steel, (x, y, z+.231), (.382, .37, .102))
        if i == 6:
            continue
        # A staggered pair of downlight circuits over seats and access.
        yy = 27.37 if i % 2 else 32.16
        xx = x+pitch*.47
        m.pipe(p.dark, (xx, yy, z), (xx, yy, z-.365), .046)
        m.pipe(p.soffit_steel, (xx, yy, z-.296), (xx, yy, z-.532), .198, 12)
        m.pipe(p.rail, (xx, yy, z-.488), (xx, yy, z-.547), .232, 12)
        m.pipe(p.reflector if i != 2 else p.idle,
               (xx, yy, z-.543), (xx, yy, z-.574), .186, 12)
    for i in range(8):
        y = 24.24+i*1.64
        m.block(p.soffit_steel, (0., y, z-.092), (67.2, .086, .193))
        m.block(p.soffit_steel, (0., y, z-.181), (67.2, .154, .021))
    m.block(p.steel, (0., 24.191, z+.018), (67.2, .146, .396))
    m.pipe(p.aluminium, (-33.6, 24.085, z-.143), (33.6, 24.085, z-.143), .041)

    # Compact floods hang below the acoustic rafts. Cross-light from the
    # opposite direction keeps the beams legible between the pools of colour.
    cool, iris, violet = (.211, .399, .905), (.368, .188, 1.), (.65, .131, .91)
    for x, y, dx, target_y, power, rgb in (
        (-30., 26.6, 1.9, 30.3, 375, cool), (-21.4, 26.6, -1.2, 31., 525, iris),
        (-13.2, 26.6, 1.6, 30.7, 695, violet), (-3.1, 26.6, -1.6, 30.2, 474, iris),
        (6.9, 26.6, -1.2, 30.8, 591, violet), (15.3, 26.6, 1.6, 30.2, 558, cool),
        (26.5, 26.6, .8, 31.1, 507, iris), (-17.9, 31.4, .7, 25.9, 598, cool),
        (-1.6, 31.4, -1.4, 25.7, 637, violet), (18.1, 31.4, -1.9, 26.4, 614, cool),
    ):
        loc, aim = (x, y, 12.68), (x+dx, target_y, z)
        axes, _ = _frame(loc, aim)
        for offset in (-.665, .665):
            start = _point(loc, axes, offset, 0., 0.)
            m.pipe(p.dark, start, (start[0], start[1], z), .018)
        m.block(p.dark, loc, (1.53, .218, .159), axes)
        m.block(p.optic[int(rgb != cool)], _point(loc, axes, 0., 0., .086), (1.39, .118, .021), axes)
        m.block(p.dark, _point(loc, axes, 0., -.086, .199), (1.51, .03, .237), axes)
        # Keep shadow between the light pools behind the apex of a jump.
        # These are accent lights, separate from the competition fixtures.
        hall.light('Gallery ceiling wash', _point(loc, axes, 0., 0., .342), aim,
                   .47*power, rgb, (3.36, .59), spread=107.)
    hall.link(m.mesh('Gallery • suspended ceiling, baffles and rigging'))


def _walkway(p, length):
    m = _Batch()
    m.block(p.baffle, (0., 0., -.033), (length, 1.04, .072))
    for y in (-.526, .526):
        m.block(p.steel, (0., y, -.038), (length, .092, .245))
        for z in (.524, 1.036):
            m.pipe(p.zinc, (-length/2, y, z), (length/2, y, z), .024)
        n = round(length/2.2)
        for i in range(n+1):
            x = length*(i/n-.5)
            m.pipe(p.steel, (x, y, .029), (x, y, 1.051), .026)
    for i in range(round(length/.785)):
        m.block(p.steel, (i*.785-length/2+.30, 0., -.092), (.089, 1.05, .094))
    for y in (-.362, -.251):
        m.pipe(p.dark, (-length/2, y, -.164), (length/2, y, -.164), .047)
    return m.mesh('Service bridge • kick plates, rails and conduits')


def _plant(hall):
    p = hall.p
    cross = _walkway(p, 55.8)
    long = _walkway(p, 43.12)
    m = _Batch()
    z = 17.51

    def hang(x, y, dy):
        for side in (-1, 1):
            start = (x+side*(.513-dy), y+side*dy, z-.092)
            end = (start[0], y+side*hall.chord, hall.pick_height(start[0]))
            m.pipe(p.steel, start, end, .033)

    for side in (-1, 1):
        hall.link(cross, (0., side*21., z))
        hall.link(long, (side*28.46, 0., z), pi/2)
        for x in range(-27, 28, 6):
            hang(x, side*21., .513)
            if x < 27:
                m.cable(p.rubber, (x, side*21.39, z-.124),
                        (x+6., side*21.39, z-.124), .246, .023)
        for y in range(-21, 22, 6):
            hang(side*28.46, y, 0.)
        # Ring seams, branch boots and supply registers break up the duct.
        x = side*21.45
        m.pipe(p.baffle, (x, -35.86, 19.83), (x, 35.86, 19.83), .356, 18)
        for y in range(-33, 34, 3):
            m.pipe(p.steel, (x, y-.038, 19.83), (x, y+.038, 19.83), .39, 18)
            if y % 6:
                m.pipe(p.steel, (x, y, 20.12), (x, y+hall.chord, hall.pick_height(x)), .035)
            else:
                m.block(p.baffle, (x, y, 19.485), (.534, 1.15, .177))
                m.block(p.shadow, (x, y, 19.386), (.439, 1.042, .032))
                for i in (-1, 0, 1):
                    m.block(p.steel, (x+.11*i, y, 19.362), (.041, 1.07, .025))
    hall.link(m.mesh('HVAC • collars, supply registers and hangers'))


def _truss(p, length, width=.494):
    """Square touring truss centred on the local X axis."""
    m = _Batch()
    h = width/2
    for y in (-h, h):
        for z in (-h, h):
            m.pipe(p.aluminium, (-length/2, y, z), (length/2, y, z), .036, 8)
    count = round(length/(width*1.49))
    for i in range(count):
        x, xx = length*(i/count-.5), length*((i+1)/count-.5)
        s = h if i % 2 else -h
        for y in (-h, h):
            m.pipe(p.aluminium, (x, y, s), (xx, y, -s), .019, 5)
        m.pipe(p.aluminium, (x, s, -h), (xx, -s, -h), .018, 5)
    for i in range(round(length/3.)+1):
        x = length*(i/round(length/3.)-.5)
        for y in (-h, h):
            m.pipe(p.zinc, (x, y, -h), (x, y, h), .026)
        m.pipe(p.aluminium, (x, -h, -h), (x, h, -h), .024)
    return m


def _sports_bank(p, powered, alternating):
    """Three independently aimed luminaires on a common yoke and wireway."""
    m = _Batch()
    m.block(p.steel, (0., 0., .521), (3.772, .162, .126))
    for i in (-1, 0, 1):
        x = i*1.238
        angle = radians(26.5 + 3.5*i)
        axes = ((1., 0., 0.), (0., cos(angle), -sin(angle)), (0., sin(angle), cos(angle)))

        def panel(stock, u, v, w, size):
            m.block(stock, _point((x, 0., 0.), axes, u, v, w), size, axes)

        for dx in (-.579, .579):
            m.block(p.steel, (x+dx, 0., .241), (.048, .102, .566))
            m.pipe(p.zinc, (x+dx-.044, 0., 0.), (x+dx+.044, 0., 0.), .054)
        panel(p.steel, 0., 0., .042, (1.086, .694, .196))
        panel(p.rubber, 0., 0., -.074, (1.109, .718, .092))
        for k in range(-3, 4):
            panel(p.baffle, k*.141, 0., .164, (.02, .557, .059))
        lens = p.warm if alternating and i == 1 else p.lens
        if not powered or (alternating and i == -1):
            lens = p.idle
        panel(lens, 0., 0., -.125, (1.013, .592, .022))
        panel(p.steel, 0., 0., -.139, (1.028, .024, .023))
        for k in (-1, 0, 1):
            panel(p.steel, k*.252, 0., -.14, (.019, .612, .021))
        panel(p.steel, 0., .348, -.184, (1.115, .045, .167))
        m.cable(p.rubber, (x-.241, .138, .136), (x+.386, 0., .52), .183, .014, 5)
    return m.mesh('Sports lighting • louvred LED bank')


def _sports_rig(hall):
    p = hall.p
    m = _Batch()
    beam = _truss(p, 66.).mesh('Suspended competition gantry')
    banks = [_sports_bank(p, True, False), _sports_bank(p, True, True),
             _sports_bank(p, False, False)]
    for side in (-1, 1):
        y = side*8.5
        hall.link(beam, (0., y, 17.795))
        for i, x in enumerate((-25., -15., -5., 5., 15., 25.)):
            which = (1, 0, 0, 1, 0, 2)[i if side > 0 else 5-i]
            hall.link(banks[which], (x, y, 17.), 0. if side > 0 else pi)
            for dx in (-1.43, 1.43):
                m.block(p.zinc, (x+dx, y, 17.57), (.071, .537, .11))
        for x in range(-30, 31, 6):
            for sign in (-1, 1):
                m.pipe(p.steel, (x, y+sign*.247, 17.985),
                       (x, side*9.+sign*hall.chord, hall.pick_height(x)), .018)
            m.block(p.dark, (x, y, 18.193), (.282, .292, .391))
            m.pipe(p.steel, (x-.213, y, 18.296), (x+.213, y, 18.296), .121, 8)
            if x < 30:
                m.cable(p.rubber, (x, y-.18, 18.286), (x+6., y-.18, 18.286),
                        .32 + .09*sin(x), .033)
        m.pipe(p.dark, (-32.93, y+.131, 18.049), (32.93, y+.131, 18.049), .048)
    hall.link(m.mesh('Chain motors • bridles and power looms'))


def _drape(p, seed):
    """A six-metre drop with gathered header, loose middle and weighted hem."""
    m, rng = _Batch(), Random(seed)
    phase = rng.random()*2*pi
    turns = rng.choice((10, 11, 12))
    rows = []
    for z in (.006, .056, .155, .38, .85, 1.85, 3.6, 6.7, 9.8, 12.1, 13.7, 14.25, 14.45):
        row = []
        t = z/14.45
        for i in range(121):
            u = i/120.
            a = 2*pi*u
            f = turns*a + phase + .54*sin(a*3.+phase) + .24*sin(5*a+2.3*t)
            f += (1.-t)*(.53*sin(3.6*a+4*t)+.18*cos(2*a-t))
            fullness = (.151-.046*t)*(.96+.19*sin(4*a+phase+1.7*t))
            bottom = max(0., 1.-z/.87)
            x = (u-.5)*6.246 + .039*sin(a*3.+7*t)*(1.-t)
            y = fullness*(sin(f)+.245*sin(2*f+.47))
            y += .106*sin(a*1.7+phase+t)*sin(pi*t) + bottom*.044*cos(6.*a)
            hem = bottom*(.029+.018*cos(f)+.011*sin(a*3.))
            row.append((x, y, z+hem - .042*t**6*sin(6*a)**2))
        rows.append(row)
    m.sheet(p.velvet[seed % 2], rows, True)
    for row in (rows[1], rows[-2]):
        m.sheet(p.velvet[1-seed % 2], [
            [(x, y-.009, z+dz) for x, y, z in row] for dz in (-.022, .022)
        ], True)
    return m.mesh('Blackout velour • gathered drop')


def _wash_can(m, p, base, aim, optic, arm=(0., 0., -.399), core=None):
    """Orient the barrel, yoke and actual light source to the same focus."""
    pivot = tuple(a+b for a, b in zip(base, arm))
    axes, _ = _frame(pivot, aim)

    def axial(d):
        return _point(pivot, axes, 0., 0., d)

    m.block(p.rubber, base, (.55, .439, .167))
    for dx in (-.217, .217):
        a, b = _point(base, axes, dx, 0., 0.), _point(pivot, axes, dx, 0., 0.)
        m.beam(p.dark, a, b, .086, .116)
        m.pipe(p.steel, b, _point(pivot, axes, dx*1.18, 0., 0.), .073)
    m.pipe(p.rubber, axial(-.232), axial(.127), .193, 12)
    m.pipe(p.steel, axial(.124), axial(.235), .166, 12)
    m.pipe(optic, axial(.226), axial(.251), .128, 12)
    if core:
        m.pipe(core, axial(.249), axial(.265), .092, 12)
    m.cable(p.rubber, base, axial(-.197), .123, .013, 4)
    return axial(.448)


def _flying_bars(hall):
    """Two independently trimmed wings leave a clear opening over centre court."""
    p, m = hall.p, _Batch()
    beam = _truss(p, 15.4, .398).mesh('Touring truss • flown wing')
    for side in (-1, 1):
        yaw = side*.139
        if hall.bowl:
            centre = (-12.51, 16.845, 10.69) if side < 0 else (14.79, 16.845, 11.06)
        else:
            centre = (side*14.61, 16.845, 11.84 if side < 0 else 12.44)
        hall.link(beam, centre, yaw)

        def at(u, v, z):
            return (centre[0]+u*cos(yaw)-v*sin(yaw), centre[1]+u*sin(yaw)+v*cos(yaw),
                    centre[2]+z)

        for u in (-6.88, 0., 6.88):
            x, y, z = at(u, 0., .687)
            m.block(p.dark, (x, y, z), (.264, .273, .358))
            for sign in (-1, 1):
                m.pipe(p.steel, at(u, sign*.199, .203), (x, y, z), .017)
                m.pipe(p.steel, (x, y, z), (x+sign*.69, 15.+sign*hall.chord,
                       hall.pick_height(x+sign*.69)), .014)
            if u < 6.88:
                m.cable(p.rubber, at(u, .18, .288), at(u+6.88, .18, .288),
                        .453 if u else .337, .026)

        # The units on the inner ends pick up the last few rows. Several
        # shuttered heads stay in the rig between competition sessions.
        targets = {
            -1: {0: (-16.37, 23.49, 3.59, 1, 4580, 34.),
                 4: (-4.85, 21.66, 2.63, 0, 5930, 31.),
                 6: (-10.73, 31.8, 10.8, 0, 4020, 43.)},
            1: {1: (3.51, 20.13, 1.91, 0, 2400, 26.),
                3: (17.39, 23.1, 3.34, 1, 5040, 37.),
                5: (13.17, 33.6, 11.05, 0, 5260, 39.)},
        }[side]
        for i, u in enumerate((-6.82, -5.61, -3.15, -1.57, .54, 3.16, 4.3, 6.56)):
            m.beam(p.steel, at(u, -.208, -.211), at(u, .208, -.211), .077, .086)
            if i in targets:
                x, y, z, gel, watts, cone = targets[i]
                aim = (x, y, z)
                lens = _wash_can(m, p, at(u, 0., -.258), aim, p.optic[gel])
                power = watts*(.88 if hall.timber else 1.)
                hall.light('Raking light on folded seats', lens, aim, power, hall.wash[gel],
                           .145, cone=cone)
            elif hall.bowl and i in (0, 1, 4, 5, 7):
                # Field-facing LED apertures. Their small emitting surfaces
                # give a visible core without adding another broad field key.
                gel = 0 if i in (1, 4) else 1
                aim = (centre[0]*.61 + u*.7, -3.3, 2.8)
                _wash_can(m, p, at(u, 0., -.258), aim, p.optic[gel], core=p.show[gel])
            else:
                _wash_can(m, p, at(u, 0., -.258), (u*1.57, 6.+i, .3), p.idle)
        hall.light('Truss return', at(-side*4.83, -.61, .82), at(-side*2.47, 0., -.04),
                   125. if hall.bowl else 34., hall.wash[1 if side < 0 else 0],
                   (2.32, .37) if hall.bowl else (1.85, .27), spread=88. if hall.bowl else 86.)
    hall.link(m.mesh('Touring rig • diverging bridles, looms and moving heads'))


def _stage(hall):
    p = hall.p
    drops = [_drape(p, i) for i in (32, 45, 56, 71)]
    m = _Batch()
    for side in (-1, 1):
        # The centre masking is brought forward. Two returns hide the wings.
        for i in range(2):
            hall.link(drops[i+1+side], (side*(2.96+5.92*i), 20.31+.087*side*(-1)**i, 0.))
        for i in range(4):
            hall.link(drops[(i+side) % 4], (side*(14.8+5.92*i), 23.37+.094*(-1)**i, 0.))
        for i in range(10):
            hall.link(drops[(i+side) % 4], (side*(35.33+.094*(-1)**i), 20.52-5.92*i, 0.),
                      -side*pi/2)
        for x, y in ((11.6, 20.31), (23.35, 23.37), (35.33, 23.37)):
            m.pipe(p.steel, (side*x, y, 14.45), (side*x, 21.+hall.chord, 20.62), .033)
        m.pipe(p.steel, (side*11.72, 23.37, 14.45), (side*35.33, 23.37, 14.45), .099)
        m.pipe(p.steel, (side*35.33, -35.87, 14.45), (side*35.33, 23.37, 14.45), .099)
        for y in range(-33, 22, 6):
            m.pipe(p.steel, (side*35.33, y, 14.45), (side*35.33, y+hall.chord, 20.62), .024)
    m.pipe(p.steel, (-12., 20.31, 14.45), (12., 20.31, 14.45), .107)
    m.pipe(p.steel, (0., 20.31, 14.45), (0., 21., 17.48), .023)
    hall.link(_truss(p, 24.2, .42).mesh('Stage bridge'), (0., 18.31, 14.42))
    tower = _truss(p, 14.12, .429).mesh('Stage tower')
    for side in (-1, 1):
        x, y = side*11.87, 18.31
        column = hall.link(tower, (x, y, 7.16))
        column.rotation_euler[1] = pi/2
        m.block(p.rubber, (x, y, .052), (1.228, 1.178, .104))
        m.block(p.dark, (x, y+.17, .289), (.823, .704, .397))
        m.pipe(p.dark, (x-.139, y-.115, .325), (x-.139, y-.115, 14.34), .048)
        m.cable(p.rubber, (x-.153, y-.11, 14.273), (0., y-.11, 14.273), .254, .028)
        # Narrow masking legs add another layer in front of the backcloth.
        _masking(m, p, side*11.28, 19.87, .019, 1.42, 14.36, 4, .095)
        m.pipe(p.dark, (side*10.52, 19.87, 14.37), (side*12.04, 19.87, 14.37), .055)
        for x in (2.28, 5.68, 9.41):
            aim = (side*(x+1.83), 20.31, 8.17 if side < 0 else 6.96)
            active = x == 5.68
            lens = _wash_can(m, p, (side*x, 18.31, 14.17), aim, p.optic[0] if active else p.idle)
            if active:
                hall.light('Header light', lens, aim, 3960., (.14, .33, 1.), .17, cone=42.)
        # A staggered row of floor cans grazes the folds from below.
        for i, x in enumerate((1.63, 4.57, 7.91, 10.24)):
            aim = (side*(x-.61), 20.48, 5.96)
            gel = i%2
            lens = _wash_can(m, p, (side*x, 18.94, .104), aim, p.optic[gel], (0., 0., .391))
            hall.light('Footlight', lens, aim, 1540.+330*i, hall.wash[gel], .127, cone=45.)
        # A second truss, cabling and visible optics just below the header.
        x = side*6.14
        hall.link(_truss(p, 9.62, .347).mesh('Tormentor'), (x, 17.83, 11.47))
        for dx in (-4.27, -.408, 4.28):
            m.pipe(p.steel, (x+dx, 17.83, 11.677), (x+dx, 18.31, 14.239), .027)
        m.cable(p.dark, (x-4.27, 17.83, 11.43), (x+4.27, 17.83, 11.43), .53)
        for i in range(6):
            pos = (x+side*(i-2.5)*1.66, 17.83, 11.25)
            _wash_can(m, p, pos, (side*2., 0., 1.), p.optic[i%2] if i%3 else p.idle,
                      core=p.lens if i in (1, 4) else None)
        hall.light('Wing return', (x, 16.24, 12.37), (x+.23, 17.85, 11.42), 183.,
                   (.34, .51, 1.), (6.25, .48))
        hall.light('Backcloth', (side*4.77, 15.05, 9.76), (side*1.8, 20.4, 7.45),
                   448., (.22, .37, 1.), (5.93, 1.52))
    # Side light catches only the facing slopes of the pleats. The two
    # towers have different focuses and the central drop stays in shadow.
    for x, z, aim_x, aim_z, gel, watts, cone in (
        (-11.87, 1.42, -7.12, 4.13, 0, 2830, 32.),
        (-11.87, 7.32, -8.67, 9.73, 1, 1310, 33.),
        (11.87, 2.19, 8.36, 3.68, 1, 1360, 34.),
        (11.87, 9.18, 6.83, 6.03, 0, 3200, 38.),
    ):
        aim = (aim_x, 20.34, aim_z)
        lens = _wash_can(m, p, (x, 18.56, z), aim, p.optic[gel], (0., .446, 0.))
        hall.light('Side skim across velour', lens, aim, watts, hall.wash[gel], .12, cone=cone)
    hall.link(m.mesh('Blackout track, side lights, ballasts and suspension'))


def _line_array(p):
    m = _Batch()
    m.block(p.steel, (0, 0, .088), (1.18, .679, .103))
    for x in (-.48, .48):
        for y in (-.271, .271):
            m.pipe(p.steel, (x, y, .14), (0., 0., .718), .016)
    y, z = 0., 0.
    for i in range(7):
        # Splay gradually increases towards the down-fill boxes.
        a = radians(4. + i*i*1.305)
        axes = ((1., 0., 0.), (0., cos(a), sin(a)), (0., -sin(a), cos(a)))
        c = (0., y+.151*sin(a), z-.151*cos(a))
        m.block(p.rubber, c, (1.154, .604, .298), axes)
        m.block(p.dark, _point(c, axes, 0., -.312, 0.), (1.076, .023, .239), axes)
        for x in (-.58, .58):
            m.block(p.steel, _point(c, axes, x, -.012, .001), (.029, .243, .115), axes)
        y += .304*sin(a)
        z -= .304*cos(a)
    m.cable(p.rubber, (.36, .212, .122), (.46, y+.21, z+.194), .218, .024)
    return m.mesh('Flown PA • variable curvature array')


def _case(p):
    m = _Batch()
    for x in (-.487, .487):
        for y in (-.262, .262):
            m.pipe(p.rubber, (x-.026, y, .064), (x+.026, y, .064), .062, 8)
            m.block(p.zinc, (x, y, .111), (.089, .096, .075))
    m.block(p.dark, (0., 0., .488), (1.171, .695, .689))
    for z in (.169, .648, .824):
        m.block(p.zinc, (0., 0., z), (1.189, .712, .025))
    for x in (-.581, .581):
        for y in (-.341, .341):
            m.block(p.zinc, (x, y, .492), (.035, .035, .692))
    for x in (-.376, .376):
        m.block(p.zinc, (x, -.363, .618), (.088, .024, .136))
    m.block(p.steel, (0., -.362, .444), (.228, .031, .127))
    m.block(p.rubber, (0., -.381, .444), (.18, .015, .087))
    return m.mesh('AV case • recessed handle and castors')


def _equipment(hall):
    p = hall.p
    array, case = _line_array(p), _case(p)
    m = _Batch()
    for side in (-1, 1):
        x = side*(14.73 if hall.drape else 19.84)
        y, z = 15.26, 14.92 if not hall.drape else 13.16
        hall.link(array, (x, y, z), -atan2(x, y))
        top = hall.pick_height(x)
        m.pipe(p.steel, (x, y, z+.681), (x, 15.+hall.chord, top), .026)
        m.cable(p.rubber, (x+.16, y, z+.051), (x+.34, 15.+hall.chord, top), .563, .03)
        m.block(p.dark, (x, y, z+.87), (.266, .21, .361))
        cx, cy = (10.23, 18.55) if hall.drape else (26.89, 16.58)
        hall.link(case, (side*cx, cy, 0.), side*.079)
        if side < 0:
            hall.link(case, (side*(cx-1.38), cy+.082, 0.), -.209)
    if hall.drape:
        m.stamp(_camera(p), (8.68, 18.52, 0.), -.46)
        m.cable(p.rubber, (9.1, 18.68, .039), (11.87, 18.25, .05), .02)
    hall.link(m.mesh('PA • motor and safety bonds'))


def _house_fixture(p, active):
    m = _Batch()
    a = radians(35.)
    axes = ((1., 0., 0.), (0., cos(a), sin(a)), (0., -sin(a), cos(a)))
    m.block(p.steel, (0., 0., .314), (3.21, .093, .132))
    for side in (-1, 1):
        m.block(p.steel, (side*1.508, 0., .142), (.062, .139, .348))
    m.block(p.baffle, (0., 0., 0.), (2.89, .458, .203), axes)
    for x in (-.93, 0., .93):
        loc = _point((0., 0., 0.), axes, x, 0., -.11)
        m.block(p.soffit if active else p.idle, loc, (.868, .369, .027), axes)
    return m.mesh('House lighting • asymmetric throw')


def _lighting(hall):
    """Only the working circuits are on. The deck provides most of the fill."""
    p, frame = hall.p, _Batch()
    lamps = [_house_fixture(p, active) for active in (False, True)]
    house = (1., .798, .61) if hall.timber else (.74, .82, 1.)
    scale = .95 if hall.timber else 1.17 if hall.drape else 1.48
    for x, watts in ((-25.81, 186), (-17.08, 57), (-5.86, 0), (5.86, 68), (17.08, 141), (25.81, 0)):
        if hall.drape and abs(x) < 12.:
            continue
        hall.link(lamps[bool(watts)], (x, 14.62, 16.31))
        for dx in (-1.364, 1.364):
            frame.pipe(p.steel, (x+dx, 14.62, 16.635),
                       (x+dx, 15.-hall.chord, hall.pick_height(x+dx)), .021)
        if watts:
            hall.light('House lights', (x, 14.839, 16.02), (x+1.2, 23.4, 2.63),
                       watts*scale, house, (3.34, .72), spread=86.)
    for side in (-1, 1):
        for y, watts in ((-15., 111), (-3., 69), (9., 162)):
            if hall.drape and y < -9.:
                continue
            x = side*26.94
            hall.link(lamps[1], (x, y, 15.82), -side*pi/2)
            for sign in (-1, 1):
                frame.pipe(p.steel, (x, y+sign*1.38, 16.126),
                           (x, y+sign*hall.chord, hall.pick_height(x)), .021)
            hall.light('End rake', (x+side*.21, y, 15.54), (side*36.8, y+1.67, 4.52),
                       watts*scale, house, (4.15, 1.06))
    if not hall.drape:
        # Throw below the canopy to reach the upper seating faces.
        height = 13.41 if hall.bowl else 17.22
        for x, gel, watts in ((-23., 0, 226), (-6., 1, 144), (11., 0, 132), (24., 1, 217)):
            hall.light('Upper gallery', (x, 21.63, height), (x+2.7, 33.1, 10.14),
                       watts*scale*(2.25 if hall.bowl else 2.18), hall.wash[gel], (4.43, .842), spread=81.)
        # The under-balcony backlights graze the rolled edges of the seats.
        # Short, louvred strips keep the player out of the throw.
        for x, offset, gel, watts in ((-16.9, 2.96, 0, 87), (6.8, -1.65, 1, 62), (22.9, -2.1, 0, 113)):
            frame.block(p.dark, (x, 25.96, 6.577), (1.95, .33, .228))
            frame.block(p.steel, (x, 25.762, 6.488), (2.04, .064, .285))
            frame.block(p.optic[gel], (x, 25.96, 6.452), (1.71, .128, .027))
            hall.light('Seat rim', (x, 25.91, 6.333), (x+offset, 21.69, 2.98),
                       watts*scale*(2.92 if hall.bowl else 2.39), hall.wash[gel], (1.77, .149), spread=77.)
    if hall.timber:
        # Warm spill on the slatted return, cooler bars at the ends of
        # each bay. Recess the downlights under the acoustic fins.
        for i in range(-3, 4):
            x = i*_BAY
            frame.block(p.larch, (x, 34.97, 13.77), (_BAY-.06, .855, .112))
            frame.block(p.lamella, (x, 34.55, 13.84), (_BAY-.06, .088, .211))
            frame.block(p.soffit, (x, 34.78, 13.705), (4.78, .108, .021))
            for dx in (-3.92, 3.92):
                frame.beam(p.larch, (x+dx, 35.43, 14.04), (x+dx, 30.81, 17.96), .192, .229)
                frame.block(p.lamella, (x+dx, 35.31, 13.15), (.26, .37, 3.28))
            hall.light('Slat graze', (x, 34.73, 14.02), (x-.32, 35.74, 16.16),
                       127., (1., .61, .28), (4.3, .153), spread=110.)
            hall.light('Aisle pool', (x+2.6, 27.72, 15.65), (x+4.3, 31., 9.43),
                       223., (.56, .74, 1.), .27, cone=43.)
    hall.link(frame.mesh('House light suspension and balcony strips'))


def build_arena(kind='bowl'):
    """Add one competition hall to the current scene and return its collection."""
    if kind not in ('bowl', 'timber', 'drape'):
        raise ValueError(f'Unknown competition arena {kind!r}')
    hall = _Hall(kind)
    _shell(hall)
    _stands(hall)
    _plant(hall)
    _sports_rig(hall)
    _roof_lighting(hall)
    if hall.bowl:
        _gallery_canopy(hall)
    if hall.drape:
        _stage(hall)
    else:
        _flying_bars(hall)
    _equipment(hall)
    _lighting(hall)
    return hall.collection
