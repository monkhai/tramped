"""The training hall above the wall line, plus its load-bearing posts.

All dimensions are metres. The roof datum is the trough of the steel sheet.
The transverse frames sit *below* the longitudinal sections and the services
hang clear of the timber. Repeated assemblies share meshes, including fixings.
"""

from math import atan, cos, floor, hypot, pi, sin
from types import SimpleNamespace

import bpy

from hall_common import mat


_RIDGE = -1.5
_PITCH = (15.5 - 12.8) / 14.5
_RAKE = atan(_PITCH)
_SLOPE = hypot(1, _PITCH)
_FRAMES = tuple(-27.5 + 5 * i for i in range(12))
_POSTS = (-15.72, 12.72)
_LIGHTS = (-11.3, -4.9, 1.9, 8.3)


def _deck(y):
    return 15.5 - _PITCH * abs(y - _RIDGE)


def _soffit(y):
    # Deeper in the middle. Lay up straight courses from the lower edge.
    return 13.68 - 0.143 * abs(y - _RIDGE)


def _shader(material):
    nodes = material.node_tree.nodes
    link = material.node_tree.links.new
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")

    def node(kind, x, y):
        n = nodes.new("ShaderNode" + kind)
        n.location = (x, y)
        return n

    def op(operation, a, b, x, y):
        n = node("Math", x, y)
        n.operation = operation
        link(a, n.inputs[0])
        if isinstance(b, (float, int)):
            n.inputs[1].default_value = b
        else:
            link(b, n.inputs[1])
        return n.outputs[0]

    return bsdf, link, node, op


def _glulam():
    """Use metres along and across the laminations, including on the bevels."""
    wood = mat("Roof | planed spruce", "#CA9C67", .54)
    bsdf, link, node, op = _shader(wood)
    coords = node("Attribute", -2510, 520)
    coords.name = "Glulam coordinates"
    coords.attribute_name = "glulam_m"
    split = node("SeparateXYZ", -2300, 510)
    link(coords.outputs["Vector"], split.inputs[0])
    seed = node("ObjectInfo", -2510, 140).outputs["Random"]
    phase = op("MULTIPLY", seed, 47.2, -2300, 130)
    length = op("ADD", split.outputs[0], phase, -2080, 210)
    course = op("MULTIPLY", split.outputs[1], 1 / .042, -2080, 520)
    row = op("FLOOR", course, 0, -1880, 520)
    # Each 42 mm lamella is made of staggered, finger-jointed lengths.
    stagger = node("TexWhiteNoise", -1670, 580)
    stagger.noise_dimensions = "1D"
    link(row, stagger.inputs["W"])
    span = op("MULTIPLY", length, 1 / 3.82, -1670, 320)
    cut = op("ADD", span, stagger.outputs["Value"], -1460, 500)
    board = node("CombineXYZ", -1060, 550)
    link(op("FLOOR", cut, 0, -1260, 500), board.inputs[0])
    link(row, board.inputs[1])
    tone = node("TexWhiteNoise", -870, 560)
    tone.noise_dimensions = "2D"
    link(board.outputs[0], tone.inputs["Vector"])

    xyz = node("CombineXYZ", -1870, -70)
    link(length, xyz.inputs[0])
    link(split.outputs[1], xyz.inputs[1])
    link(split.outputs[2], xyz.inputs[2])

    def noise(scale, y):
        v = node("VectorMath", -1650, y)
        v.operation = "MULTIPLY"
        link(xyz.outputs[0], v.inputs[0])
        v.inputs[1].default_value = scale
        n = node("TexNoise", -1430, y)
        link(v.outputs[0], n.inputs["Vector"])
        n.inputs["Scale"].default_value = 1
        n.inputs["Detail"].default_value = 2
        n.inputs["Distortion"].default_value = .24
        return n.outputs["Fac"]

    fibres = noise((.83, 76, 53), -30)
    knots = noise((4.8, 12.5, 10), -540)
    resin = op("MAXIMUM", op("SUBTRACT", knots, .65, -1200, -520), 0, -990, -520)
    glue = op("LESS_THAN", op("FRACT", course, 0, -1220, -250), .035, -990, -250)
    base = op("ADD", op("MULTIPLY", fibres, .68, -830, 140),
              op("MULTIPLY", tone.outputs["Value"], .32, -660, 550), -440, 300)
    detail = op("ADD", op("MULTIPLY", glue, .105, -750, -220),
                op("MULTIPLY", resin, 1.9, -750, -510), -530, -250)
    color = node("ValToRGB", -30, 330)
    link(op("SUBTRACT", base, detail, -250, 300), color.inputs[0])
    ramp = color.color_ramp
    ramp.elements[0].color = (.233, .090, .035, 1)
    ramp.elements[1].color = (.865, .621, .347, 1)
    ramp.elements.new(.5).color = (.587, .337, .148, 1)
    bump = node("Bump", -20, -40)
    bump.inputs["Strength"].default_value = .24
    bump.inputs["Distance"].default_value = .00045
    link(fibres, bump.inputs["Height"])
    bsdf.location = (320, 250)
    link(color.outputs[0], bsdf.inputs["Base Color"])
    link(bump.outputs[0], bsdf.inputs["Normal"])
    return wood


def _galvanized():
    """A dull zinc bloom and a shallow helical lock seam on the two mains."""
    metal = mat("Roof | rolled zinc", "#A1A7A7", .42, .58)
    bsdf, link, node, op = _shader(metal)
    geo = node("NewGeometry", -1650, 230)
    noise = node("TexNoise", -960, 530)
    link(geo.outputs["Position"], noise.inputs["Vector"])
    noise.inputs["Scale"].default_value = 8.6
    noise.inputs["Detail"].default_value = 3
    tint = node("ValToRGB", -400, 510)
    tint.color_ramp.elements[0].color = (.268, .294, .297, 1)
    tint.color_ramp.elements[1].color = (.46, .48, .481, 1)
    link(noise.outputs["Fac"], tint.inputs[0])
    link(tint.outputs[0], bsdf.inputs["Base Color"])

    # Unwrap around the X axis with the interpolated normal. A full turn
    # advances 190 mm. Use the seam as relief, not a dark painted stripe.
    pos = node("SeparateXYZ", -1420, 180)
    axis = node("SeparateXYZ", -1420, -60)
    link(geo.outputs["Position"], pos.inputs[0])
    link(geo.outputs["Normal"], axis.inputs[0])
    advance = op("MULTIPLY", pos.outputs[0], 2 * pi / .19, -1210, 180)
    angle = op("ARCTAN2", axis.outputs[2], axis.outputs[1], -1210, -60)
    seam = op("COSINE", op("ADD", advance, angle, -990, 100), 0, -790, 100)
    ridge = node("MapRange", -570, 100)
    ridge.inputs["From Min"].default_value = .961
    link(seam, ridge.inputs[0])
    bump = node("Bump", -330, 100)
    bump.inputs["Distance"].default_value = .0014
    bump.inputs["Strength"].default_value = .43
    link(ridge.outputs[0], bump.inputs["Height"])
    link(bump.outputs[0], bsdf.inputs["Normal"])
    return metal


def _materials():
    return SimpleNamespace(
        timber=_glulam(),
        deck=[mat("Roof | liner %d" % i, c, .71)
              for i, c in enumerate(("#BCBEB9", "#C3C4BE", "#BFC1BB"))],
        enamel=mat("Roof | smoke white enamel", "#CACCC7", .42, .19),
        cleat=mat("Roof | steel plate", "#646C6E", .49, .50),
        bright=mat("Roof | zinc fasteners", "#A9AEAD", .35, .68),
        tube=mat("Roof | steel tube", "#AAAEA9", .47, .35),
        duct=_galvanized(),
        seal=mat("Roof | neoprene", "#353B3D", .74),
        wire=mat("Roof | cable", "#494D4C", .49, .24),
        lens=mat("Roof | opal diffuser", "#FFF7E6", .35, emission=3.6),
        lightwell=mat("Roof | milky rooflight", "#E1F0FC", .53, emission=1.25),
    )


class _Assembly:
    """Batch little hard-surface pieces into a single reusable mesh."""

    def __init__(self):
        self.verts = []
        self.faces = []
        self.slots = {}
        self.finish = []
        self.grain = {}

    def face(self, indices, material, smooth=False):
        self.faces.append(indices)
        self.finish.append((self.slots.setdefault(material, len(self.slots)), smooth))

    def loft(self, rings, material, smooth=False, grain=None, *, caps=True):
        # Rings run counterclockwise looking back from the end of the sweep.
        first = len(self.verts)
        n = len(rings[0])
        for ring in rings:
            if grain:
                for i, point in enumerate(ring, len(self.verts)):
                    self.grain[i] = grain(*point)
            self.verts.extend(ring)
        if caps:
            self.face(tuple(reversed(range(first, first + n))), material)
        for k in range(len(rings) - 1):
            start = first + k * n
            for i in range(n):
                a, b = start + i, start + (i + 1) % n
                self.face((a, b, b + n, a + n), material, smooth)
        if caps:
            end = first + n * (len(rings) - 1)
            self.face(tuple(range(end, end + n)), material)

    def box(self, center, size, material, rake=0):
        x, y, z = center
        a, b, c = (v * .5 for v in size)
        cs, sn = cos(rake), sin(rake)
        self.loft([[(x + i, y + j * cs - k * sn, z + j * sn + k * cs)
                    for i, j in ((-a, -b), (a, -b), (a, b), (-a, b))]
                   for k in (-c, c)], material)

    def rod(self, start, end, radius, material, n=8, *, flat=False):
        x, y, z = (b - a for a, b in zip(start, end))
        length = hypot(x, y, z)
        xy = hypot(x, y)
        u, v = (-y / xy, x / xy) if xy else (1, 0)
        ring = []
        for i in range(n):
            a = radius * cos(2 * pi * i / n)
            b = radius * sin(2 * pi * i / n)
            ring.append((u * a - z * v * b / length, v * a + z * u * b / length,
                         (x * v - y * u) * b / length))
        self.loft([[(x + i, y + j, z + k) for i, j, k in ring]
                   for x, y, z in (start, end)], material, smooth=not flat)

    def install(self, name, positions=(0,), *, prefix="Roof"):
        mesh = bpy.data.meshes.new(prefix + " | " + name)
        mesh.from_pydata(self.verts, [], self.faces)
        for material in self.slots:
            mesh.materials.append(material)
        for poly, (slot, smooth) in zip(mesh.polygons, self.finish):
            poly.material_index = slot
            poly.use_smooth = smooth
        if self.grain:
            data = mesh.attributes.new("glulam_m", "FLOAT_VECTOR", "POINT").data
            for i, point in self.grain.items():
                data[i].vector = point
        mesh.update()
        for x in positions:
            obj = bpy.data.objects.new(mesh.name, mesh)
            obj.location.x = x
            bpy.context.collection.objects.link(obj)


def _corners(a, b, cut=.012):
    """Eased, rather than knife-sharp, solid timber edges. Inputs are half sizes."""
    return ((-a + cut, -b), (a - cut, -b), (a, -b + cut), (a, b - cut),
            (a - cut, b), (-a + cut, b), (-a, b - cut), (-a, -b + cut))


def _bolt(g, m, x, y, z):
    """Washer and exposed hex end on a plate normal to X."""
    s = 1 if x > 0 else -1
    g.rod((x, y, z), (x + s * .005, y, z), .030, m.bright, 10)
    g.rod((x + s * .005, y, z), (x + s * .023, y, z), .020, m.cleat, 6, flat=True)


def _shoe(g, m, y):
    rear = y > _RIDGE
    # Recessed plinth, welded box pedestal and a pair of through-bolted cheeks.
    g.box((0, y, .019), (.456, .50, .038), m.cleat)
    g.box((0, y, .069), (.30, .32, .062), m.cleat)
    g.box((0, y, .108), (.410, .437, .016), m.bright)
    for s in (-1, 1):
        g.box((s * .198, y, .299), (.016, .325, .522), m.cleat)
        for d in (-.108, .108):
            for z in (.206, .462):
                if rear:
                    # One hex head per fixing keeps the twelve live shoes
                    # inside the storage mesh's 16-bit split-vertex budget.
                    g.rod((s * .206, y + d, z), (s * .229, y + d, z),
                          .023, m.bright, 6, flat=True)
                else:
                    _bolt(g, m, s * .206, y + d, z)
        for d in (-.205, .205):
            g.rod((s * .164, y + d, .038), (s * .164, y + d, .071),
                  .023, m.bright, 6, flat=True)
    if rear:
        # The wall projection loses the foot of the post at steep angles.
        # Overlap the intact timber by 10 cm, 1 mm proud with no top lip.
        # The prop bake drops glulam_m, so use the spruce's base colour.
        toe = mat("Roof | spruce at shoe", m.timber.diffuse_color, .54)
        g.loft([[(x, y + d, z) for x, d in _corners(.191, .211)]
                for z in (.116, .216)], toe, caps=False)


def _post(g, m, y):
    inside = -1 if y > _RIDGE else 1
    seat = _soffit(y) - .054
    g.loft([[(x, y + d, z) for x, d in _corners(.19, .21)]
            for z in (.115, seat)], m.timber,
           grain=lambda x, v, z: (z + y, x + .19, v - y))
    # A bearing plate and a shallow pitched packer carry the rafter heel.
    g.box((0, y, seat + .009), (.419, .457, .018), m.cleat)
    g.loft([[(x, y - .209, seat + .018), (x, y + .209, seat + .018),
             (x, y + .209, _soffit(y + .209)), (x, y - .209, _soffit(y - .209))]
            for x in (-.169, .169)], m.bright)
    for s in (-1, 1):
        g.box((s * .198, y, seat - .17), (.016, .332, .34), m.cleat)
        g.box((s * .179, y, seat + .23), (.018, .345, .442), m.cleat)
        for d in (-.098, .098):
            for z in (-.252, -.092, .16, .361):
                _bolt(g, m, s * (.206 if z < 0 else .188), y + d, seat + z)
    # Face of the shoe visible from the court, folded around the timber.
    g.box((0, y + inside * .217, seat - .067), (.395, .014, .15), m.cleat)
    for x in (-.125, .125):
        g.rod((x, y + inside * .224, seat - .064),
              (x, y + inside * .243, seat - .064), .020, m.bright, 6, flat=True)


def _frame(m):
    g = _Assembly()
    shoes = _Assembly()
    for y in _POSTS:
        _post(g, m, y)
        _shoe(shoes if y > _RIDGE else g, m, y)
    for y0, y1 in ((-15.982, _RIDGE - .004), (_RIDGE + .004, 12.982)):
        rings = []
        for y in (y0, y1):
            lo, hi = _soffit(y), _deck(y) - .24
            rings.append([(x, y, (lo + hi) / 2 + z)
                          for x, z in reversed(_corners(.17, (hi - lo) / 2))])
        g.loft(rings, m.timber, grain=lambda x, y, z: (
            (y - _RIDGE) * _SLOPE, z - _soffit(y), x))
    # Crown splice with two cropped corners on each half of the steel fishplate.
    for s in (-1, 1):
        profile = ((-.64, -.28), (0, -.19), (.64, -.28), (.64, .17),
                   (.47, .32), (0, .40), (-.47, .32), (-.64, .17))
        g.loft([[(x, _RIDGE + d, 14.43 + z) for d, z in profile]
                for x in sorted((s * .170, s * .185))], m.cleat)
        for d in (-.50, -.30, -.105, .105, .30, .50):
            for z in (14.34, 14.67):
                _bolt(g, m, s * .185, _RIDGE + d, z - abs(d) * _PITCH)
    g.install("Spruce frame and post shoes", _FRAMES)
    # The wall camera skips Storage objects but keeps their cast shadows.
    shoes.install("Rear post shoe", _FRAMES, prefix="Storage")


def _sloped_box(g, material, x, y, width, run, offset, thickness):
    """Offset along the roof normal. Run is measured in plan, along Y."""
    a = _RAKE if y < _RIDGE else -_RAKE
    g.box((x, y - offset * sin(a), _deck(y) + offset * cos(a)),
          (width, run * _SLOPE, thickness), material, a)


def _sheet(g, m, x0, x1, y0, y1):
    # One continuous pressed profile, 250 mm centres. The broad pans are
    # higher than the flats that actually bear on the top flanges.
    start = len(g.verts)
    for y in (y0, y1):
        g.verts.append((x0, y, _deck(y)))
    for rib in range(round(4 * (x1 - x0))):
        x = x0 + rib * .25
        paint = m.deck[(2, 1, 2, 0, 2)[floor(x + 2.5) % 5]]
        for dx, rise in ((.031, 0), (.059, .056), (.191, .056), (.219, 0), (.25, 0)):
            for y in (y0, y1):
                g.verts.append((x + dx, y, _deck(y) + rise))
            g.face((start, start + 1, start + 3, start + 2), paint)
            start += 2


def _rooflight(g, m):
    # A closed translucent cassette on an insulated upstand. No opening to
    # the world shader and no lamp behind it.
    y = _RIDGE + 1.28
    _sloped_box(g, m.lightwell, 0, y, 3.02, 2.25, .145, .028)
    for s in (-1, 1):
        _sloped_box(g, m.enamel, s * 1.5, y, .105, 2.35, .058, .227)
        _sloped_box(g, m.enamel, 0, y + s * 1.12, 2.895, .106, .058, .227)
        _sloped_box(g, m.cleat, s * 1.437, y, .026, 2.14, .118, .028)
        _sloped_box(g, m.cleat, 0, y + s * 1.057, 2.88, .027, .118, .028)
        _sloped_box(g, m.enamel, s * .48, y, .052, 2.16, .095, .077)


def _deck_bay(m, width, positions, glazed=False):
    g = _Assembly()
    edge = width / 2
    _sheet(g, m, -edge, edge, -16, _RIDGE)
    if glazed:
        a, b = _RIDGE + .16, _RIDGE + 2.4
        _sheet(g, m, -edge, edge, _RIDGE, a)
        _sheet(g, m, -edge, -1.5, a, b)
        _sheet(g, m, 1.5, edge, a, b)
        _sheet(g, m, -edge, edge, b, 13)
        _rooflight(g, m)
    else:
        _sheet(g, m, -edge, edge, _RIDGE, 13)
    g.install("Glazed deck" if glazed else "Profiled deck", positions)


def _lattice(g, m, y, x0, x1):
    """Warren web between adjacent glulam faces at the service runs."""
    top = _deck(y) - .046
    low = top - .51
    mid = (x1 + x0) / 2
    for z in (top, low):
        g.box((mid, y, z), (x1 - x0, .091, .075), m.tube)
    for x in (x0 + .011, x1 - .011):
        g.box((x, y, (top + low) / 2), (.022, .16, .566), m.cleat)
    start = x0 + .029
    step = (x1 - x0 - .058) / 8
    for i in range(8):
        z0, z1 = (top, low) if i % 2 == 0 else (low, top)
        g.rod((start + i * step, y, z0), (start + (i + 1) * step, y, z1),
              .024, m.tube, 8)


def _secondary(m):
    g, bay = _Assembly(), _Assembly()
    g.box((0, _RIDGE, 15.476), (64, .23, .053), m.enamel)
    for s in (-1, 1):
        # Close the flutes where the liner meets the top of the wall.
        g.box((0, _RIDGE + s * 14.475, 12.827), (64, .05, .09), m.enamel)
        for d in (.16, 2.4, 4.8, 9.6, 12, 14.34):
            y = _RIDGE + s * d
            depth = .24 / _SLOPE
            # Painted I sections. Both flanges track the fall of the deck.
            for h in (-.008, -depth + .008):
                _sloped_box(g, m.enamel, 0, y, 64, .126, h, .016)
            _sloped_box(g, m.tube, 0, y, 64, .013, -depth / 2, depth - .032)
        y = _RIDGE + s * 7.2
        _lattice(bay, m, y, -2.33, 2.33)
        _lattice(g, m, y, -31.989, -27.67)
        _lattice(g, m, y, 27.67, 31.989)
    g.install("Purlins and end trusses")
    bay.install("Lattice purlins", range(-25, 26, 5))

    ties = _Assembly()
    for s in (-1, 1):
        for d0, d1 in ((.40, 7.01), (7.39, 14.1)):
            y0, y1 = _RIDGE + s * d0, _RIDGE + s * d1
            for end in (-1, 1):
                # The ties pass one another on different levels.
                drop = .363 + end * .033

                def point(t):
                    y = y0 + (y1 - y0) * t
                    return (end * 2.33 * (1 - 2 * t), y, _deck(y) - drop)

                for t in (0, 1):
                    x, y, z = point(t)
                    ties.box((x, y, z), (.034, .14, .14), m.cleat)
                ties.rod(point(0), point(1), .012, m.bright)
                ties.rod(point(.19), point(.232), .026, m.cleat, 6, flat=True)
    ties.install("Roof-plane bracing", (-25, -5, 20))


def _register(g, m, x, y, z, radius, inward):
    # Tilt the whole outlet down towards the court, then cant the vanes
    # separately. The black throat is recessed behind the front return.
    angle = .34
    cs, sn = cos(angle), sin(angle)

    def part(d, h, size, material, extra=0):
        g.box((x, y + inward * (d * cs + h * sn), z - d * sn + h * cs),
              size, material, -inward * (angle + extra))

    part(radius + .012, 0, (.826, .19, .235), m.tube)
    part(radius + .109, 0, (.89, .032, .267), m.enamel)
    part(radius + .128, 0, (.789, .012, .192), m.seal)
    for h in (-.055, 0, .055):
        part(radius + .15, h, (.79, .047, .016), m.tube, .31)


def _ventilation(m):
    mains, station = _Assembly(), _Assembly()
    for y, radius, inward in ((10.87, .315, -1), (-13.8, .276, 1)):
        z = _soffit(y) - radius - .182

        def band(g, x, width, extra, material):
            g.rod((x - width / 2, y, z), (x + width / 2, y, z),
                  radius + extra, material, 32)

        band(mains, 0, 64, 0, m.duct)
        for x in (-31.93, 31.93):
            band(mains, x, .13, .052, m.cleat)
        for x in range(-30, 31, 5):
            band(mains, x, .145, .010, m.bright)
            band(mains, x + .057, .017, .016, m.cleat)
        band(station, 0, .064, .019, m.tube)
        for s in (-1, 1):
            band(station, s * 1.25, .022, .006, m.tube)
            hang = y + s * (radius + .019)
            top = _soffit(hang)
            station.box((0, hang, top - .013), (.208, .114, .035), m.cleat)
            station.rod((0, hang, z), (0, hang, top), .012, m.bright)
            station.box((0, hang, z), (.089, .083, .055), m.cleat)
        _register(station, m, inward * 1.76, y, z, radius, inward)
    mains.install("Air supply and sleeve joints")
    station.install("Duct saddles and registers", _FRAMES)


def _lighting(m):
    rows, fixture, feed = _Assembly(), _Assembly(), _Assembly()
    for y in _LIGHTS:
        rail = _soffit(y) - .53
        rows.box((0, y, rail), (58.72, .082, .064), m.tube)
        fixture.box((0, y, rail + .045), (.115, .111, .036), m.cleat)
        for s in (-1, 1):
            anchor = y + s * .225
            fixture.box((0, anchor, _soffit(anchor) - .013),
                        (.113, .082, .036), m.cleat)
            fixture.rod((0, anchor, _soffit(anchor) - .024),
                        (0, y + s * .033, rail + .05), .0075, m.bright, 6)
        # Pressed tray with sloping shoulders, gasket, twin opal strips and
        # rolled-over ends. The diffuser faces sit below the metal return.
        tray = ((-.157, -.133), (.157, -.133), (.157, -.105),
                (.085, -.031), (-.085, -.031), (-.157, -.105))
        fixture.loft([[(x, y + d, rail + h) for d, h in tray]
                      for x in (-1.337, 1.337)], m.enamel)
        fixture.box((0, y, rail - .136), (2.625, .279, .012), m.wire)
        for s in (-1, 1):
            fixture.box((0, y + s * .067, rail - .151), (2.595, .116, .024), m.lens)
            fixture.box((s * 1.337, y, rail - .096), (.04, .318, .126), m.tube)
        fixture.box((0, y, rail - .154), (.027, .288, .025), m.enamel)

        # Flex drops only at feeder frames. The loop joins the driver to a
        # junction box on the side of the timber, clear of the suspension.
        top = _soffit(y) + .16
        feed.box((.218, y, top), (.106, .23, .196), m.cleat)
        feed.box((.276, y, top), (.014, .217, .184), m.tube)
        feed.box((.62, y, rail + .067), (.237, .113, .07), m.enamel)
        previous = (.243, y, top - .092)
        for k in range(1, 11):
            t = k / 10
            point = (.243 + .377 * t, y + .113 * sin(pi * t),
                     top - .092 + (rail + .19 - top) * t - .183 * sin(pi * t))
            feed.rod(previous, point, .009, m.wire, 6)
            previous = point
    for a, b in ((-15.72, _RIDGE), (_RIDGE, 12.72)):
        feed.rod((.191, a, _soffit(a) + .16),
                 (.191, b, _soffit(b) + .16), .019, m.tube)
    rows.install("High-bay busbars")
    fixture.install("Suspended high bays", _FRAMES)
    feed.install("Conduits, drivers and flex", (-22.5, -7.5, 12.5, 27.5))


def build_roof():
    """Add the hall's roof, its posts and suspended plant to the active collection."""
    m = _materials()
    _frame(m)
    _deck_bay(m, 4.5, (-29.75, 29.75))
    _deck_bay(m, 5, range(-20, 21, 10))
    _deck_bay(m, 5, range(-25, 26, 10), glazed=True)
    _secondary(m)
    _ventilation(m)
    _lighting(m)
