"""Shallow fittings for the rear elevation of the training hall, in metres.

Call build_fittings() alongside build_walls(). Depth is measured from the
painted face towards the court. The wall pass sees these, the prop pass doesn't.
"""

from math import cos, sin, tau
from types import SimpleNamespace

import bpy

from hall_common import box, mat, rod


_WALL = 13.
_PREFIX = "Fittings | "


def _finishes():
    return SimpleNamespace(
        enamel=mat("Fittings | Warm grey enamel", "#C6C8C0", .44, .16),
        steel=mat("Fittings | Satin alloy", "#A1ABA9", .38, .56),
        case=mat("Fittings | Graphite", "#414B4D", .41, .18),
        black=mat("Fittings | Soft black", "#202628", .62),
        dial=mat("Fittings | Porcelain", "#F2F1E9", .56),
        red=mat("Fittings | Signal red", "#AE4032", .39),
        felt=mat("Fittings | Pin felt", "#647570", .87),
        buff=mat("Fittings | Manila", "#DFCCA7", .80),
        ink=mat("Fittings | Duplicator ink", "#878F8D", .79),
        blue=mat("Fittings | Schedule headings", "#46687B", .72),
        green=mat("Fittings | Exit diffuser", "#107754", .50, emission=1.9),
        white=mat("Fittings | Exit mask", "#E4F4DE", .50, emission=1.45),
    )


def _rect(x, z, w, h, angle=0., cut=0.):
    a, b = w / 2, h / 2
    if cut:
        points = ((-a + cut, -b), (a - cut, -b), (a, -b + cut), (a, b - cut),
                  (a - cut, b), (-a + cut, b), (-a, b - cut), (-a, -b + cut))
    else:
        points = ((-a, -b), (a, -b), (a, b), (-a, b))
    c, s = cos(angle), sin(angle)
    return [(x + c * u - s * v, z + s * u + c * v) for u, v in points]


class _Fitting:
    """One mesh per assembly. Keep markings as faces on their carriers."""

    def __init__(self):
        self.verts = []
        self.faces = []
        self.slots = {}
        self.finish = []

    def loop(self, points, depth):
        start = len(self.verts)
        self.verts.extend((x, -depth, z) for x, z in points)
        return tuple(range(start, len(self.verts)))

    def face(self, ids, paint, smooth=False):
        self.faces.append(ids)
        self.finish.append((self.slots.setdefault(paint, len(self.slots)), smooth))

    def join(self, back, front, paint, smooth=False):
        for i in range(len(back)):
            self.face((back[i-1], back[i], front[i], front[i-1]), paint, smooth)

    def panel(self, paint, x, z, w, h, depth, *, back=None, cut=0., angle=0.):
        shape = _rect(x, z, w, h, angle, cut)
        front = self.loop(shape, depth)
        if back is not None:
            rear = self.loop(shape, back)
            self.face(rear[::-1], paint)
            self.join(rear, front, paint)
        self.face(front, paint)

    def roundel(self, x, z, profile, n=12):
        """Turn a sequence of (radius, depth, finish) around the wall normal."""
        circle = [(cos(tau*i/n), sin(tau*i/n)) for i in range(n)]
        previous = None
        for r, d, paint in profile:
            ring = self.loop(((x + r*u, z + r*v) for u, v in circle), d)
            if previous is not None:
                self.join(previous, ring, paint, previous_depth != d)
            elif len(profile) > 1:
                self.face(ring[::-1], paint)
            previous, previous_depth = ring, d
        self.face(ring, paint)

    def install(self, label, *positions, depth=0., tilt=0., turn=0.):
        data = bpy.data.meshes.new(_PREFIX + label)
        data.from_pydata(self.verts, [], self.faces)
        for paint in self.slots:
            data.materials.append(paint)
        for poly, (slot, smooth) in zip(data.polygons, self.finish):
            poly.material_index = slot
            poly.use_smooth = smooth
        data.update()
        for x, z in positions:
            obj = bpy.data.objects.new(_PREFIX + label, data)
            obj.location = (x, _WALL - depth, z)
            obj.rotation_euler = (tilt, 0., turn)
            bpy.context.collection.objects.link(obj)


def _clock(p):
    # Above the folded frame, angled down and right towards the training bay.
    x, z = -9.86, 3.68
    box(_PREFIX + "Clock shoe", (x, _WALL - .033, z), (.135, .066, .122), p.case)
    g = _Fitting()
    g.roundel(0, 0, (
        (.246, 0., p.case), (.265, .009, p.case), (.269, .047, p.case),
        (.264, .058, p.case), (.244, .058, p.case), (.239, .054, p.steel),
        (.237, .046, p.black), (.235, .046, p.dial),
    ), 48)

    def hand(paint, turns, a, b, width, d):
        theta = tau * turns
        mid = (a + b) * .5
        g.panel(paint, mid*sin(theta), mid*cos(theta), width, b-a, d, angle=-theta)

    for i in range(60):
        length, width = (.013, .0045)
        if i % 5 == 0:
            length, width = (.039, .014) if i % 15 else (.047, .019)
        hand(p.black, i/60, .222 - length, .222, width, .0464)
    # The minute and second hands clear the raised centre of the hour hand.
    minute = 37 + 11/60
    hand(p.black, (3 + minute/60)/12, -.020, .128, .022, .048)
    hand(p.black, minute/60, -.023, .189, .015, .050)
    hand(p.red, 11/60, -.045, .198, .0055, .052)
    g.roundel(0, 0, ((.017, .046, p.case), (.017, .054, p.black),
                     (.007, .054, p.black), (.006, .056, p.steel)))
    g.install("Training clock", (x, z), depth=.044, tilt=.066, turn=.101)


def _exits(p):
    g = _Fitting()
    g.panel(p.steel, 0, 0, .416, .150, .016, back=0., cut=.009)
    g.panel(p.enamel, 0, 0, .476, .204, .057, back=.014, cut=.012)
    g.panel(p.green, 0, 0, .449, .178, .061, back=.057, cut=.006)
    # A door ajar and a broad down arrow stay legible in the wall atlas.
    for x in (-.149, -.047):
        g.panel(p.white, x, 0., .014, .134, .0615)
    g.panel(p.white, -.098, .061, .088, .012, .0615)
    g.face(g.loop(((-.138, -.064), (-.087, -.049),
                   (-.087, .043), (-.138, .050)), .0615), p.white)
    arrow = ((.092, -.068), (.155, -.005), (.136, .014), (.106, -.016),
             (.106, .064), (.078, .064), (.078, -.016), (.048, .014), (.029, -.005))
    g.face(g.loop(arrow, .0615), p.white)
    g.install("Exit light", (-14.40, 2.43), (10.96, 2.63))


def _noticeboard(p):
    g = _Fitting()
    g.panel(p.case, 0, 0, 1.17, .764, .015, back=0.)
    g.panel(p.steel, 0, 0, 1.225, .816, .043, back=.014, cut=.008)
    g.panel(p.felt, 0, 0, 1.180, .771, .0435)
    for z in (-.397, .397):
        g.panel(p.enamel, 0, z, 1.193, .009, .048, back=.043)
    for x in (-.601, .601):
        for z in (-.376, .376):
            g.roundel(x, z, ((.004, .044, p.case),), 6)

    def sheet(x, z, w, h, angle, stock, pin):
        # A single loose lower edge catches a narrow shadow. The markings
        # are print blocks, without text, fonts or a separate texture sheet.
        c, s = cos(angle), sin(angle)

        def at(u, v):
            return x + c*u - s*v, z + s*u + c*v

        corners = _rect(x, z, w, h, angle)
        g.face(g.loop(corners, .045), stock)
        a, b = corners[:2]
        g.face(g.loop((at(-w/2, -h/2-.010), at(w/2, -h/2-.010)), .050)
               + g.loop((b, a), .045), stock)
        px, pz = at(.07*w, h/2-.012)
        g.roundel(px, pz, ((.007, .045, pin), (.006, .051, pin)), 8)

        def print_block(ink, u, v, width, height):
            g.panel(ink, *at(u, v), width, height, .0454, angle=angle)

        return print_block

    rules = sheet(-.377, .095, .297, .420, -.014, p.dial, p.red)
    rules(p.blue, 0., .156, .254, .033)
    for i, length in enumerate((.201, .164, .192, .153, .182)):
        v = .092 - .060*i
        rules(p.red, -.112, v, .016, .016)
        rules(p.ink, -.085 + length/2, v, length, .009)
        rules(p.ink, -.085 + .38*length, v-.015, .76*length, .006)

    roster = sheet(-.040, .118, .210, .297, .042, p.dial, p.steel)
    roster(p.blue, 0., .099, .175, .018)
    for i in range(6):
        roster(p.ink, 0., .072 - i*.034, .170, .005)
    for i in range(3):
        roster(p.ink, -.042 + i*.042, -.013, .004, .170)

    record = sheet(.309, .104, .297, .210, .017, p.enamel, p.case)
    record(p.blue, -.081, .005, .083, .136)
    for i in range(5):
        record(p.ink, .056, .045 - .021*i, .128, .008)
    note = sheet(.147, -.177, .210, .148, -.075, p.buff, p.red)
    note(p.ink, 0., .019, .155, .010)
    note(p.ink, -.022, -.004, .111, .008)
    g.install("Rules and training rota", (-15.91, 1.57))


def _services(p):
    # The narrow strip of masonry between the right-hand post and wall pads.
    x, z = 3.19, 1.52
    g = _Fitting()
    g.panel(p.steel, 0, 0, .358, .492, .076, back=0., cut=.009)
    g.panel(p.case, 0, 0, .350, .485, .082, back=.076, cut=.007)
    g.panel(p.enamel, 0, 0, .343, .478, .097, back=.081, cut=.007)
    for h in (-.158, .158):
        g.panel(p.steel, -.172, h, .013, .051, .103, back=.070, cut=.003)
    for h in (-.188, -.169, -.150):
        g.panel(p.ink, -.063, h, .119, .007, .0975)
    g.roundel(.129, .009, ((.019, .097, p.steel), (.016, .104, p.steel)))
    g.panel(p.black, .129, .009, .005, .017, .1045, angle=-.31)
    g.panel(p.dial, -.089, .161, .090, .031, .098)
    g.panel(p.ink, -.094, .161, .059, .007, .0985)

    top = 5.20 - z
    rod(_PREFIX + "Service drop", (x-.092, _WALL-.015, z+.246),
        (x-.092, _WALL-.015, 5.20), .0105, p.enamel, 10)
    g.panel(p.steel, -.092, .261, .034, .031, .032, back=0., cut=.003)
    for h in (.46, 1.44, 2.42, top-.21):
        g.panel(p.enamel, -.092, h, .052, .018, .029, back=0., cut=.003)
    g.install("Service cabinet", (x, z))

    g = _Fitting()
    g.panel(p.case, 0, 0, .166, .088, .014, back=0., cut=.008)
    for u in (-.039, .039):
        g.roundel(u, 0., ((.028, .014, p.steel), (.025, .019, p.case),
                          (.021, .019, p.case), (.019, .0145, p.black)))
        for dx in (-.009, .009):
            g.roundel(u+dx, 0, ((.003, .015, p.ink),), 6)
    g.install("Twin sockets", (-16.71, .334), (-13.49, .334), (3.26, .334))


def _alarm(p):
    g = _Fitting()
    g.panel(p.red, 0, 0, .115, .124, .042, back=0., cut=.007)
    g.panel(p.case, 0, .003, .086, .061, .044)
    g.panel(p.dial, 0, .003, .076, .051, .045)
    g.panel(p.red, 0, .003, .026, .021, .0454)
    g.panel(p.black, 0, -.045, .022, .006, .0424)
    g.install("Alarm call point", (-13.49, 1.31))

    g = _Fitting()
    g.roundel(0, 0, (
        (.076, 0., p.enamel), (.078, .022, p.enamel), (.073, .028, p.red),
        (.068, .037, p.case), (.075, .042, p.red), (.075, .049, p.red),
        (.068, .054, p.case), (.075, .059, p.red), (.072, .074, p.red),
        (.047, .084, p.red), (.032, .084, p.red),
    ), 20)
    g.install("Alarm sounder", (-13.49, 2.94))


def build_fittings():
    """Attach the rear-wall equipment and signage to the active collection."""
    p = _finishes()
    _clock(p)
    _exits(p)
    _noticeboard(p)
    _services(p)
    _alarm(p)
