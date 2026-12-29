"""Loose equipment for the rear of the hall. All dimensions are in metres."""

from math import cos, exp, hypot, pi, sin, tau

import bpy

from hall_common import box, mat, rod


def _surface(material, scale, contrast, relief, *, strength=.35):
    """A few centimetres of grain and handling marks, sampled in world space."""
    tree = material.node_tree
    link = tree.links.new
    shader = tree.nodes["Principled BSDF"]

    def node(kind, x, y):
        result = tree.nodes.new("ShaderNode" + kind)
        result.location = (x, y)
        return result

    position = node("NewGeometry", -1210, 130)
    stretch = node("VectorMath", -990, 130)
    stretch.operation = "MULTIPLY"
    stretch.inputs[1].default_value = scale
    noise = node("TexNoise", -780, 130)
    noise.inputs["Scale"].default_value = 1.
    noise.inputs["Detail"].default_value = 2.
    link(position.outputs["Position"], stretch.inputs[0])
    link(stretch.outputs[0], noise.inputs["Vector"])

    tint = node("ValToRGB", -490, 255)
    for stop, k in zip(tint.color_ramp.elements, (1-contrast, 1+contrast)):
        stop.color = tuple(c*k for c in material.diffuse_color[:3]) + (1.,)
    link(noise.outputs["Fac"], tint.inputs["Fac"])
    link(tint.outputs["Color"], shader.inputs["Base Color"])
    bump = node("Bump", -415, -55)
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = relief
    link(noise.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], shader.inputs["Normal"])


class _Finishes:
    def __init__(self):
        self.ink = mat("Storage | marine vinyl", "#294B70", .44)
        self.blue = mat("Storage | deep blue vinyl", "#315C86", .41)
        self.faded = mat("Storage | old blue vinyl", "#39648C", .49)
        self.deck = mat("Storage | brushed mat face", "#426F9B", .64)
        self.welt = mat("Storage | binding", "#172E49", .49)
        self.wear = mat("Storage | rubbed welting", "#668099", .68)
        self.web = mat("Storage | woven handles", "#17212F", .79)
        self.canvas = mat("Storage | graphite canvas", "#34434D", .86)
        self.felt = mat("Storage | roll carpet", "#506D84", .88)
        self.foam = mat("Storage | cut foam", "#ACAFA8", .83)
        self.alloy = mat("Storage | galvanised steel", "#929DA1", .39, .72)
        self.pin = mat("Storage | bright hardware", "#BABFC0", .27, .82)
        self.paint = mat("Storage | powder coat", "#526474", .42, .19)
        self.tyre = mat("Storage | rubber", "#292E31", .66)
        self.ash = mat("Storage | bench slats", "#BF986C", .48)
        self.ply = mat("Storage | ply edges", "#A57F56", .55)
        self.linen = mat("Storage | unbleached towelling", "#BCBBB0", .93)
        self.tape = mat("Storage | athletic tape", "#D8D4C6", .81)
        self.chalk = mat("Storage | magnesia", "#E6E3D9", .96)
        self.red = mat("Storage | worn vermilion", "#984F40", .55)
        for finish in (self.ink, self.blue, self.faded, self.deck):
            _surface(finish, (22., 20., 8.), .06, .0017, strength=.12)
        _surface(self.ash, (1.7, 78., 68.), .32, .00037)
        _surface(self.linen, (31., 28., 43.), .18, .00085)


def _instance(name, data, at, yaw=0, parent=None):
    obj = bpy.data.objects.new("Storage | " + name, data)
    obj.parent = parent
    obj.location = at
    obj.rotation_euler.z = yaw
    bpy.context.collection.objects.link(obj)
    return obj


class _Parts:
    """Batch the small connected and disconnected parts of one prop into a mesh."""

    def __init__(self):
        self.verts, self.faces = [], []
        self.slots, self.indices, self.smooth = {}, [], []

    def ring(self, points):
        start = len(self.verts)
        self.verts.extend(points)
        return range(start, len(self.verts))

    def face(self, indices, finish, smooth=False):
        self.faces.append(tuple(indices))
        self.indices.append(self.slots.setdefault(finish, len(self.slots)))
        self.smooth.append(smooth)

    def join(self, a, b, finish, smooth=True):
        for i in range(len(a)):
            self.face((a[i-1], a[i], b[i], b[i-1]), finish, smooth)

    def block(self, center, size, finish, yaw=0):
        x, y, z = center
        dx, dy, dz = (d * .5 for d in size)
        c, s = cos(yaw), sin(yaw)
        corners = [(-dx, -dy), (dx, -dy), (dx, dy), (-dx, dy)]
        bottom, top = [
            self.ring((x + c*u - s*v, y + s*u + c*v, h) for u, v in corners)
            for h in (z-dz, z+dz)
        ]
        self.face(bottom[::-1], finish)
        self.join(bottom, top, finish, False)
        self.face(top, finish)

    def tube(self, a, b, radius, finish, sides=10):
        dx, dy, dz = (q - p for p, q in zip(a, b))
        span = hypot(dx, dy)
        length = hypot(span, dz)
        ux, uy = (-dy/span, dx/span) if span else (1, 0)
        vx, vy, vz = -uy*dz/length, ux*dz/length, span/length
        offsets = []
        for j in range(sides):
            u, v = radius*cos(tau*j/sides), radius*sin(tau*j/sides)
            offsets.append((ux*u + vx*v, uy*u + vy*v, vz*v))
        lo, hi = [self.ring((x+i, y+j, z+k) for i, j, k in offsets) for x, y, z in (a, b)]
        self.face(lo[::-1], finish)
        self.join(lo, hi, finish)
        self.face(hi, finish)

    def turned(self, x, y, profile, n=20, hollow=False):
        """Each row gives height, radius and material on the way into that row."""
        for i, (z, r, finish) in enumerate(profile):
            ring = self.ring((x+r*cos(tau*j/n), y+r*sin(tau*j/n), z) for j in range(n))
            if i:
                self.join(prev, ring, finish, z != profile[i-1][0])
            else:
                first = ring
            prev = ring
        if hollow:
            self.join(prev, first, profile[0][2], False)
        else:
            self.face(first[::-1], profile[0][2])
            self.face(prev, profile[-1][2])

    def mesh(self, label):
        data = bpy.data.meshes.new("Storage | " + label)
        data.from_pydata(self.verts, [], self.faces)
        for finish in self.slots:
            data.materials.append(finish)
        data.polygons.foreach_set("material_index", self.indices)
        data.polygons.foreach_set("use_smooth", self.smooth)
        data.update()
        return data

    def place(self, name, at, yaw=0, parent=None):
        return _instance(name, self.mesh(name), at, yaw, parent)


def _handle(p):
    m = _Parts()
    for x in (-.145, .145):
        m.block((x, -.005, 0), (.064, .034, .084), p.welt)
        m.block((x, -.023, 0), (.041, .005, .070), p.web)
        for z in (-.025, .025):
            m.block((x, -.026, z), (.036, .002, .003), p.canvas)
    for i in range(11):
        t = i / 10
        x = .29*t - .145
        y = -.023 - .043*sin(pi*t)
        z = -.038*sin(pi*t) + .003*sin(tau*t)
        ring = m.ring((x, y+dy, z+dz) for dy, dz in (
            (-.004, -.016), (.004, -.016), (.004, .016), (-.004, .016)))
        if i:
            m.join(prev, ring, p.web, False)
        else:
            m.face(ring[::-1], p.web)
        prev = ring
    m.face(prev, p.web)
    return m.mesh("sewn loop")


def _outline(w, d, r, divisions):
    """Counterclockwise points and outward normals. More samples on the near side."""
    for (nx, ny), count in zip(((0, -1), (1, 0), (0, 1), (-1, 0)), divisions):
        tx, ty = -ny, nx
        span = (w if tx else d)*.5 - r
        for i in range(count+1):
            t = span*(2*i/count - 1)
            yield nx*w*.5 + tx*t, ny*d*.5 + ty*t, nx, ny
        for j in (1, 2, 3):
            a = j*pi/8
            u, v = nx*cos(a) + tx*sin(a), ny*cos(a) + ty*sin(a)
            yield nx*(w*.5-r) + tx*span + r*u, ny*(d*.5-r) + ty*span + r*v, u, v


def _pad(p, w, d, left, right, body, top, seed):
    """Loft a loaded foam core, with rolled PVC seams and slack between them."""
    m = _Parts()
    outline = list(_outline(w, d, .064, (58, 13, 16, 12)))
    # Fraction of local thickness, shoulder offset, flare, incoming panel.
    # The millimetre-sized welds stay narrow even at the tall end of the wedge.
    profile = (
        (0, 0, -.033, p.web), (0, .005, -.014, p.welt),
        (0, .015, -.003, body), (0, .019, .003, p.welt),
        (0, .024, .000, p.welt), (.33, 0, .004, body),
        (.54, 0, .007, body), (.73, 0, .003, body),
        (1, -.025, -.001, body), (1, -.021, .005, p.welt),
        (1, -.016, .001, p.welt), (1, -.005, -.012, top),
        (1, 0, -.033, top),
    )
    for row, (fraction, dz, flare, finish) in enumerate(profile):
        points = []
        for x, y, nx, ny in outline:
            h = left + (right-left)*(.5 + x/w)
            f = fraction + dz*min(1, h/.124)/h
            u = x + 1.31*y + seed
            # Broad compression, with oblique puckers at the webbing and corners.
            fold = abs(x) + .046*(f-.5)*cos(7*u)
            dent = exp(-((fold - .41*w)/.038)**2) + .72*exp(-((fold - .19*w)/.044)**2)
            ripple = .0045*sin(7*u + 3*f) + .0024*sin(21*u - 5*f) - .014*dent
            offset = flare + sin(pi*f)*ripple
            xx, yy = x + nx*offset, y + ny*offset
            height = left + (right-left)*(.5 + xx/w)
            sag = (.003*sin(9*u) + .0016*sin(17*u+f))*min(1, f*12, (1-f)*12)
            points.append((xx, yy, height*f + sag))
        ring = m.ring(points)
        if row == 0:
            m.face(ring[::-1], p.web)
        else:
            for j, (x, y, nx, ny) in enumerate(outline):
                # A little of the face coating has worn away on dragged corners.
                worn = abs(nx*ny) > .15 and sin(seed + 3*x - 4*y) > .05
                edge = p.wear if worn and row in (2, 3, 9) else finish
                m.face((prev[j-1], prev[j], ring[j], ring[j-1]), edge, True)
        prev = ring
    m.face(prev, top)
    return m


def _landing_stack(p):
    loop = _handle(p)
    z = 0
    for i, (x, y, yaw, w, d, h, body, face) in enumerate((
        (-6.25, 10.81, -.014, 3.06, 2.00, .287, p.ink, p.blue),
        (-6.20, 10.81,  .027, 3.01, 1.99, .227, p.faded, p.deck),
        (-6.27, 10.86, -.033, 3.00, 1.98, .252, p.blue, p.faded),
        (-6.15, 10.80,  .015, 2.99, 1.96, .148, p.ink, p.blue),
    )):
        pad = _pad(p, w, d, h, h, body, face, i*2.74)
        obj = pad.place("landing mat %d" % (i+1), (x, y, z), yaw)
        for dx in (-.74, .74):
            _instance("carry loop", loop, (dx, -d*.5, h*.54), parent=obj)
        _instance("end loop", loop, (w*.5, 0, h*.54), pi*.5, obj)
        z += h - .0015
    wedge = _pad(p, 1.91, 1.15, .639, .089, p.blue, p.deck, 1.83)
    obj = wedge.place("tumbling incline", (-6.53, 10.91, z), -.072)
    _instance("incline grip", loop, (-.52, -.575, .227), parent=obj)


def _chalk_stand(p):
    m = _Parts()
    for i in range(3):
        a = tau*i/3 + .37
        x, y = .235*cos(a), .235*sin(a)
        m.tube((0, 0, .082), (x, y, .034), .015, p.paint)
        m.tube((x, y, 0), (x, y, .045), .023, p.tyre)
    m.turned(0, 0, (
        (.049, .035, p.paint), (.11, .035, p.paint), (.12, .025, p.paint),
        (.53, .025, p.paint), (.534, .032, p.tyre), (.565, .032, p.tyre),
        (.57, .018, p.tyre), (.762, .018, p.pin), (.783, .083, p.alloy),
    ), 12)
    m.tube((0, -.028, .55), (0, -.068, .55), .013, p.tyre)
    # Rolled lip and shallow concave interior, with a little chalk left in it.
    m.turned(0, 0, (
        (.78, .08, p.foam), (.79, .123, p.foam), (.84, .187, p.foam),
        (.909, .214, p.foam), (.923, .224, p.tape), (.935, .222, p.tape),
        (.941, .213, p.tape), (.934, .206, p.tape), (.91, .201, p.tape),
        (.858, .177, p.chalk), (.844, .158, p.chalk),
    ), 32)
    for x, y, z, yaw in ((.046, .062, .86, .2), (-.063, .02, .862, -.57)):
        m.block((x, y, z), (.077, .044, .039), p.chalk, yaw)
    m.place("magnesia bowl", (-3.87, 11.18, 0))


def _caster(p):
    """A trailing wheel, axle, pressed fork and swivel, shared by both trolleys."""
    m = _Parts()
    for r, width, finish, n in (
        (.055, .037, p.tyre, 16), (.035, .042, p.foam, 12),
        (.021, .048, p.alloy, 12), (.009, .076, p.pin, 8),
    ):
        m.tube((-.026, -width*.5, .055), (-.026, width*.5, .055), r, finish, n)
    for side in (-1, 1):
        y = side*.027
        for i, (x, z) in enumerate(((-.026, .039), (-.026, .067), (0, .11), (0, .123))):
            ring = m.ring((x+dx, y+dy, z) for dx, dy in (
                (-.016, -.004), (.016, -.004), (.016, .004), (-.016, .004)))
            if i:
                m.join(prev, ring, p.alloy, False)
            else:
                m.face(ring[::-1], p.alloy)
            prev = ring
        m.face(prev, p.alloy)
    m.tube((0, 0, .118), (0, 0, .138), .036, p.alloy, 12)
    m.block((0, 0, .141), (.081, .078, .008), p.paint)
    return m.mesh("swivel castor")


def _roll(p, radius, height, end, lean, belt, face):
    """One continuous wound sheet. Both the cut foam and the outer lap are visible."""
    m = _Parts()
    core, steps = .064, 28
    count = round(steps*((radius-core)/.033 - 1))
    pitch = (radius-core)/(count/steps + 1)

    def point(a, r, z):
        return r*cos(a) + lean*z/height, r*sin(a) + .016*z/height, z

    for i in range(count+1):
        angle = end - tau*(count-i)/steps
        inner = core + pitch*i/steps
        outer = inner + pitch - .0018
        z = height + .006*sin(2.7*i/steps) + .002*sin(5*angle)
        ring = m.ring(point(angle, r, h) for r, h in (
            (inner, 0), (inner, z), (outer-.004, z), (outer, z-.003), (outer, 0)))
        if i:
            for j, finish in enumerate((p.foam, p.foam, face, face, p.foam)):
                k = (j+1) % 5
                m.face((prev[j], prev[k], ring[k], ring[j]), finish, j in (0, 3))
        else:
            m.face(ring[::-1], p.foam)
        prev = ring
    m.face(prev, p.foam)

    # The fastening bridges the step at the free end, then hugs the outer wrap.
    for i in range(steps):
        t = i/steps
        angle = end + tau*(t-1)
        r = radius + .001 - pitch*(1-t) + pitch*max(1-4*t, 0)**2
        ring = m.ring(point(angle, r+dr, belt+dz) for dr, dz in (
            (0, -.021), (0, .021), (.005, .021), (.005, -.021)))
        if i:
            m.join(prev, ring, p.web, False)
        else:
            first = ring
        if i == steps-3:
            x, y, z = point(angle, r+.006, belt)
            m.block((x, y, z-.04), (.036, .009, .113), p.web, angle+pi/2)
            m.block((x, y, z), (.057, .013, .046), p.alloy, angle+pi/2)
            m.block((x, y, z), (.039, .015, .03), p.web, angle+pi/2)
        prev = ring
    m.join(prev, first, p.web, False)
    return m


def _roll_cart(p, wheel):
    m = _Parts()
    for x in (-1.1, 1.1):
        for y in (-.339, .339):
            m.tube((x, y, .158), (x, y, 1.186), .019, p.alloy)
            m.tube((x, y, 1.18), (x, y, 1.198), .020, p.tyre)
            m.block((x, y, .17), (.075, .089, .059), p.tyre)
        for z in (.436, 1.164):
            m.tube((x, -.339, z), (x, .339, z), .016, p.alloy)
    for y, z in ((-.339, .427), (.339, .427), (.339, 1.164)):
        m.tube((-1.1, y, z), (1.1, y, z), .016, p.alloy)
    for y in (-.288, .288):
        m.tube((1.1, y, 1.164), (1.243, y, 1.045), .016, p.alloy)
    m.tube((1.243, -.303, 1.045), (1.243, .303, 1.045), .016, p.alloy)
    # Detachable webbing across the open side of the trolley.
    for i in range(13):
        x = -1.1 + 2.2*i/12
        z = 1.108 - .047*sin(i*pi/12)
        ring = m.ring((x, y, z+dz) for y, dz in (
            (-.361, -.025), (-.353, -.025), (-.353, .025), (-.361, .025)))
        if i:
            m.join(prev, ring, p.canvas, False)
        else:
            m.face(ring[::-1], p.canvas)
        prev = ring
    m.face(prev, p.canvas)
    m.block((.964, -.36, 1.099), (.101, .021, .065), p.tyre)
    m.block((.97, -.373, 1.099), (.046, .007, .042), p.alloy)
    cart = m.place("carpet trolley", (8.79, 11.12, 0), -.057)
    box("Storage | trolley tray", (0, 0, .164), (2.256, .744, .04), p.paint, .007).parent = cart
    box("Storage | plywood base", (0, 0, .19), (2.215, .709, .014), p.ply, .003).parent = cart
    rod("Storage | push grip", (1.243, -.19, 1.045), (1.243, .19, 1.045), .023, p.tyre).parent = cart
    for x, y, a in ((-1, -.284, .32), (1, -.284, -.6), (-1, .284, 1.2), (1, .284, -.16)):
        _instance("castor", wheel, (x, y, 0), a, cart)
    for x, y, r, h, end, lean, belt, finish in (
        (-.808, -.035, .257, 1.80, -1.25, -.016, 1.19, p.felt),
        (-.249,  .003, .282, 2.01, -.72,  -.022, 1.31, p.ink),
        ( .325, -.023, .262, 1.82, -1.58,  .009, 1.21, p.faded),
        ( .818,  .018, .207, 1.49, -.94,   .014,  .99, p.felt),
    ):
        roll = _roll(p, r, h, end, lean, belt, finish)
        roll.place("bound carpet roll", (x, y, .197), parent=cart)


def _duffel(p):
    m = _Parts()
    angles = sorted([tau*j/20 for j in range(20)] + [pi/2-.015, pi/2+.015])
    # Squashed end panels and two cinched-in webbing bands.
    sections = (
        (-.312, .67), (-.305, .82), (-.289, .94), (-.268, .99),
        (-.225, 1), (-.183, .997), (-.171, .976), (-.135, .977),
        (-.116, .995), (-.068, 1), (-.015, .998), (.041, 1),
        (.103, .99), (.135, .966), (.171, .972), (.193, .995),
        (.233, 1), (.265, .975), (.286, .914), (.302, .74),
    )
    for i, (x, scale) in enumerate(sections):
        points = []
        for a in angles:
            c, s = cos(a), sin(a)
            y = (1 if c >= 0 else -1)*abs(c)**.66
            z = (1 if s >= 0 else -1)*abs(s)**.66
            wrinkle = .004*sin(38*x + 3*a) - .003*cos(59*x - 4*a)
            half = .133 - .01*cos(12*x + .5)
            points.append((x, y*(.15*scale + wrinkle), (1 + z*scale)*half))
        ring = m.ring(points)
        if i:
            for j, a in enumerate(angles):
                finish = p.canvas
                if abs(x) > .27 or (pi < a < pi*1.19 and abs(x) < .126):
                    finish = p.ink
                if x in (-.135, .171) or sin(a) < -.58 or abs(a-pi/2-.0075) < .009:
                    finish = p.web
                m.face((prev[j-1], prev[j], ring[j], ring[j-1]), finish, True)
        else:
            m.face(ring[::-1], p.ink)
        prev = ring
    m.face(prev, p.ink)
    # Handles have fallen to different sides of the bag.
    for side in (-1, 1):
        for i in range(13):
            t = i/12
            x = .306*(t-.5)
            y = side*(.113 + .067*sin(pi*t)**.56)
            z = .208 - (.126 if side < 0 else .093)*sin(pi*t)
            ring = m.ring((x, y+dy, z+dz) for dy, dz in (
                (-.004, -.013), (.004, -.013), (.004, .013), (-.004, .013)))
            if i:
                m.join(prev, ring, p.web, False)
            else:
                m.face(ring[::-1], p.web)
            prev = ring
        m.face(prev, p.web)
    m.block((.184, 0, .284), (.024, .014, .011), p.pin)
    m.block((.204, -.003, .288), (.032, .009, .004), p.red, -.21)
    return m


def _bench(p):
    m = _Parts()
    for x in (-.846, .846):
        for y in (-.166, .166):
            m.block((x, y, .214), (.033, .033, .42), p.paint)
            m.block((x, y, .009), (.037, .037, .018), p.tyre)
        m.block((x, 0, .407), (.046, .397, .034), p.paint)
    for y in (-.166, .166):
        m.block((0, y, .398), (1.67, .027, .046), p.paint)
    m.block((0, .18, .283), (1.62, .012, .276), p.ply)
    for x in (-.813, -.271, .271, .813):
        m.block((x, 0, .283), (.022, .344, .276), p.ash)
    # Two folded towels pushed into just one of the open cubbies.
    for layer, finish in enumerate((p.felt, p.linen)):
        for i, (h, flare) in enumerate(((0, -.009), (.008, .002), (.024, .006), (.041, -.009))):
            points = []
            for x, y, nx, ny in _outline(.372, .307, .03, (12, 4, 5, 4)):
                u = x + nx*flare
                v = y + ny*flare + .008*sin(19*x + layer)
                z = .145 + .04*layer + h + .0025*sin(19*x + 12*y)
                points.append((.512 + u + .021*layer, -.04 + v + .071*u, z))
            ring = m.ring(points)
            if i:
                m.join(prev, ring, finish)
            else:
                m.face(ring[::-1], finish)
            prev = ring
        m.face(prev, finish)

    # Squeeze bottle, a slightly crooked wrap of tape and the rest of the roll.
    x, y, seat = .535, -.005, .46
    m.turned(x, y, (
        (seat, .031, p.canvas), (.469, .038, p.canvas), (.602, .038, p.canvas),
        (.618, .034, p.canvas), (.637, .034, p.canvas), (.649, .037, p.canvas),
        (.657, .036, p.canvas), (.661, .031, p.canvas), (.663, .038, p.web),
        (.684, .038, p.web), (.69, .033, p.web), (.696, .015, p.web),
        (.707, .012, p.tyre), (.71, .014, p.red), (.714, .013, p.red),
    ))
    for i in range(25):
        t = i/24
        a = 2.32*pi*t
        r = .0386 + .0008*t
        z = .548 + .013*t
        ring = m.ring((x+(r+dr)*cos(a), y+(r+dr)*sin(a), z+dz) for dr, dz in (
            (-.0007, -.022), (-.0007, .022), (0, .022), (0, -.022)))
        if i:
            m.join(prev, ring, p.tape)
        else:
            m.face(ring[::-1], p.tape)
        prev = ring
    m.face(prev, p.tape)
    m.turned(.33, -.075, (
        (seat, .045, p.tape), (seat+.036, .045, p.tape),
        (seat+.036, .023, p.tape), (seat, .023, p.ply),
    ), hollow=True)

    seat_unit = m.place("changing bench", (4.69, 11.5, 0), .018)
    box("Storage | cubby shelf", (0, 0, .132), (1.65, .374, .026), p.ply, .003).parent = seat_unit
    for y in (-.143, 0, .143):
        box("Storage | ash slat", (0, y, .442), (1.89, .136, .036), p.ash, .005).parent = seat_unit
    _duffel(p).place("training bag", (-.478, -.025, seat), .135, seat_unit)


def _folded_bed(m, p):
    """The bed turns away from the viewer at both folds of the stored frame."""
    xs = (-1.065, -1.031, -.752, -.736, -.436, -.136, -.008, .008, .136,
          .436, .736, .752, 1.031, 1.065)
    zs = (0, .023, .064, .112, .236, .38, .581, .754, .882, .898, 1.026,
          1.23, 1.42, 1.56, 1.67, 1.72, 1.757, 1.78)
    edges = []
    for rear in (False, True):
        rows = []
        for i, z in enumerate(zs):
            turn = max(0, 1 - min(z, 1.78-z)/.116)**2
            row = []
            for x in xs:
                slack = 1 - (x/1.065)**2
                y = .116 - .095*turn if rear else -.12 + .125*turn
                y += slack*(.018*sin(7*z + x) + .009*sin(4*x - 12*z))
                h = .255 + z - slack*(.019 - .014*z/1.78)
                row.append((x, y, h))
            rows.append(m.ring(row))
            if i:
                a, b = rows[i-1], rows[i]
                for j in range(1, len(xs)):
                    u = abs((xs[j-1]+xs[j])*.5)
                    v = abs((zs[i-1]+z)*.5 - .89)
                    finish = p.tape if u > 1.03 else p.linen
                    if .736 < u < .752 or (u < .136 and v < .0081) or (v < .136 and u < .0081):
                        finish = p.red
                    quad = (a[j-1], a[j], b[j], b[j-1])
                    m.face(quad[::-1] if rear else quad, finish, True)
        edges.append([*rows[0], *(r[-1] for r in rows[1:-1]), *rows[-1][::-1],
                      *(r[0] for r in rows[-2:0:-1])])
    m.join(edges[1], edges[0], p.tape)


def _folded_leg(m, p, y, pivot, foot):
    """One U-leg bent in the plane of the frame, with two rubber floor sleeves."""
    direction = 1 if foot > pivot else -1
    path = [(-1.475, pivot), (-1.287, foot-direction*.119),
            (-1.271, foot-direction*.064), (-1.244, foot-direction*.027),
            (-1.201, foot-direction*.006), (-1.16, foot)]
    path += [(-x, z) for x, z in reversed(path)]
    for i, (x, z) in enumerate(path):
        x0, z0 = path[max(0, i-1)]
        x1, z1 = path[min(len(path)-1, i+1)]
        length = hypot(x1-x0, z1-z0)
        dx, dz = (x1-x0)/length, (z1-z0)/length
        ring = m.ring((x - dz*.024*sin(j*tau/12), y + .024*cos(j*tau/12),
                       z + dx*.024*sin(j*tau/12)) for j in range(12))
        if i:
            m.join(prev, ring, p.alloy)
        else:
            m.face(ring[::-1], p.alloy)
        prev = ring
    m.face(prev, p.alloy)
    for s in (-1, 1):
        m.tube((s*.782, y, foot), (s*1.077, y, foot), .029, p.tyre, 12)
        m.tube((s*1.389, y, pivot + direction*.46), (s*.717, y, foot), .012, p.alloy)
        m.block((s*1.475, (y-.12)*.5, pivot), (.071, -y-.081, .092), p.paint)
        m.tube((s*1.475, y-.033, pivot), (s*1.475, -.112, pivot), .022, p.pin)


def _parked_frame(p, wheel):
    m = _Parts()
    _folded_bed(m, p)
    _folded_leg(m, p, -.205, .312, 1.412)
    _folded_leg(m, p, -.274, 1.969, .869)
    m.tube((-1.607, .225, .174), (1.607, .225, .174), .016, p.alloy)
    for s in (-1, 1):
        x = s*1.607
        m.block((x, 0, .172), (.072, .774, .056), p.paint)
        for y in (-.29, .29):
            m.tube((x, y, .194), (x, 0, .563), .016, p.alloy)
        m.tube((x, 0, .198), (x, 0, .883), .033, p.alloy)
        m.tube((x, 0, .879), (x, 0, 1.173), .024, p.pin)
        m.tube((x, 0, .832), (x, 0, .889), .039, p.paint)
        m.tube((x, -.029, .86), (x, -.078, .86), .018, p.red)
        m.tube((s*1.646, 0, 1.143), (s*1.458, 0, 1.143), .034, p.pin)
        m.tube((x, -.139, 1.181), (x, .139, 1.181), .015, p.tyre)
        for y in (-.12, .033, .183):
            m.tube((s*1.49, y, .263), (s*1.49, y, 2.023), .027, p.alloy)
        for z in (.266, 2.021):
            m.tube((s*1.491, -.122, z), (s*1.491, .188, z), .038, p.paint)
        for i in range(14):
            z = .387 + i*.116
            for dz in (-.034, .034):
                m.tube((s*1.058, -.12, z+dz), (s*1.102, -.12, z), .004, p.pin, 6)
            m.tube((s*1.098, -.12, z), (s*1.484, -.12, z), .005, p.pin, 6)
            m.tube((s*1.14, -.12, z), (s*1.397, -.12, z), .014, p.alloy, 8)
    for y, z in ((.033, 2.021), (.183, .266)):
        m.tube((-1.49, y, z), (1.49, y, z), .027, p.alloy, 12)

    frame = m.place("folded competition frame", (-10.38, 11.41, 0), -.041)
    for s in (-1, 1):
        for y, a in ((-.3, .31*s), (.3, -.76*s)):
            _instance("stand wheel", wheel, (s*1.607, y, 0), a, frame)
        for y, depth, finish in ((-.008, .094, p.blue), (.111, .107, p.ink)):
            box("Storage | folded side pad", (s*1.295, y, 1.144),
                (.472, depth, 1.82), finish, .026).parent = frame
    for z in (.484, 1.804):
        box("Storage | folded end pad", (0, .159, z), (2.124, .078, .445),
            p.blue, .023).parent = frame


def build_storage():
    """Dress the back wall only, leaving the sightline behind the athlete empty."""
    finishes = _Finishes()
    wheel = _caster(finishes)
    _landing_stack(finishes)
    _chalk_stand(finishes)
    _bench(finishes)
    _roll_cart(finishes, wheel)
    _parked_frame(finishes, wheel)
