"""Ariake, 2019. Exposed short-span arches, cross aisle and finals rig.

The two rakes use the common terrace profile. The main timber ribs cross
the short dimension of the court. Looking down the long axis, the stagger
of the joists over the ribs is visible all the way to the black end wall.
"""

from math import pi

from competition import _Batch, _BAY, _truss, _wash_can
from hall_common import mat


def cross_aisle(m, p, entrance):
    """Open stair landings and steel rails interrupt the blue balcony."""
    m.block(p.step, (0, 9.2, 3.98), (_BAY, 2.02, .18))
    m.block(p.wall, (0, 10.1, 5.47), (_BAY, .16, 3.04))
    m.block(p.step, (0, 8.96, 7.12), (_BAY, 1.64, .65))
    # The lower deck rises on either side of each access stair. Black
    # reveals, concrete returns and a thin reveal under the guard rail.
    m.block(p.panel, (0, 8.04, 4.72), (_BAY, .094, 1.27))
    m.block(p.rail, (0, 8., 5.38), (_BAY, .07, .058))
    for sign in (-1, 1):
        x = sign*3.71
        for k in range(9):
            m.block(p.step, (x, 7.54+.203*k, 4.025+.16*k), (.916, .213, .16))
        for dx in (-.43, .43):
            m.pipe(p.rail, (x+dx, 7.44, 5.), (x+dx, 9.45, 6.56), .032)
            for k in range(3):
                m.pipe(p.rail, (x+dx, 7.46+k, 4.+.79*k), (x+dx, 7.46+k, 5.01+.79*k), .023)
    if entrance:
        # Dark vomitory and a landing directly over the passage.
        m.block(p.shadow, (0, 8.36, 5.469), (3.29, .23, 2.82))
        m.block(p.steel, (0, 8., 5.444), (3.37, .27, .96))
        m.block(p.shadow, (0, 7.838, 5.206), (3.23, .08, 1.94))
        for sign in (-1, 1):
            m.block(p.edge, (sign*1.67, 8.13, 5.474), (.158, 1.04, 2.93))
        m.block(p.step, (0, 8., 6.479), (4.32, .81, .568))
        m.block(p.exit, (0., 7.68, 6.055), (.49, .086, .123))
    else:
        m.block(p.step, (0., 8.53, 5.961), (6.58, .41, 1.738))
        m.block(p.dark, (0, 8.272, 6.77), (6.59, .19, .118))
    for k in range(11):
        x = (k-5)*.78
        if entrance and abs(x) < 1.66:
            continue
        m.pipe(p.rail, (x, 7.96, 5.), (x, 7.96, 5.71), .024)
    for sign in (-1, 1):
        for h in (5.48, 5.71):
            m.pipe(p.rail, (sign*(1.67 if entrance else 0.), 7.96, h), (sign*4.2, 7.96, h), .024)
    for h in (7.64, 8., 8.4):
        m.pipe(p.rail, (-4.2, 8.07, h), (4.2, 8.07, h), .025)
    for i in range(7):
        x = (i-3)*1.24
        m.pipe(p.rail, (x, 8.07, 7.29), (x, 8.07, 8.4), .027)
    m.block(p.masking, (0., 17.82, 14.33), (_BAY, .17, 5.22))


def _height(y):
    return 22.85 - .0057*y*y


def _vault(hall):
    p, roof, rib = hall.p, _Batch(), _Batch()
    for side in (-1, 1):
        roof.block(p.wall, (0., side*35.914, 10.4), (96., .17, 20.96))
        roof.block(p.masking, (side*47.915, 0., 11.83), (.17, 72., 24.02))
    # A dark soffit above a second, lighter lattice. The major ribs and
    # joists are continuous through the crown, with paired bottom chords.
    for j in range(-15, 15):
        a, b = j*2.4, (j+1)*2.4
        ha, hb = _height(a), _height(b)
        roof.beam(p.ceiling, (0., a, ha+.78), (0., b, hb+.78), 96., .164)
        for y in (a, a+1.2):
            roof.block(p.lamella, (0., y, _height(y)+.20), (96., .122, .35))
        rib.beam(p.larch, (0., a, ha-.26), (0., b, hb-.26), .35, 1.15)
        for x in (-.19, .19):
            rib.beam(p.lamella, (x, a, ha-.76), (x, b, hb-.76), .068, .14)
        for i in range(1, 5):
            x = 1.2*i
            rib.beam(p.baffle, (x, a, ha+.525), (x, b, hb+.525), .059, .186)
        if j % 3 == 0:
            rib.pipe(p.zinc, (0., a, ha-.6), (6., b, hb-.6), .022)
            rib.pipe(p.zinc, (0., b, hb-.6), (6., a, ha-.6), .022)
    arch = rib.mesh('Ariake • transverse glulam arch and purlins')
    for i in range(-8, 8):
        hall.link(arch, (i*6., 0., 0.))
    hall.link(roof.mesh('Ariake • open grid over black soffit'))


def rig(hall):
    _vault(hall)
    p, m = hall.p, _Batch()
    core = mat('Ariake • reflector', '#fff6ee', .25, emission=258.)
    steel = _truss(p, 44., .359).mesh('Ariake • lighting bridge')
    # In plan each bridge crosses both pairs. Keep the centre open for
    # the line of flags, with banks of lamps either side of it.
    for y, level in ((-6., 17.1), (6., 16.73), (17., 14.95)):
        hall.link(steel, (0., y, level))
        for k in range(-3, 4):
            x = k*6.
            for sign in (-1, 1):
                m.pipe(p.zinc, (x, y+sign*.18, level+.13),
                       (x, y+sign*.62, _height(y)-.6), .021)
            if k < 3:
                m.cable(p.rubber, (x, y, level+.24), (x+6., y, level+.24), .35)
        for sign in (-1, 1):
            for k, u in enumerate((9.43, 10.37, 11.31, 12.25, 14.7, 15.64, 16.58, 19.97)):
                x = sign*u
                aim = (x*.47, -10. if y > 0 else 11., 1.)
                _wash_can(m, p, (x, y, level-.243), aim, p.lens, core=core if k != 4 else None)
        # Spilled light on the wood stays much dimmer than the court.
        for x in (-13., 2., 15.):
            hall.light('Reflected court light', (x, y, level+.62), (x-1.3, y+1.9, _height(y)),
                       84., (.95, .82, .76), (5.1, 2.9), spread=119.)
    # The bank along the far gallery sits just above the flag cable.
    # Its longer throw needs a more horizontal aim than the court grid.
    rail = _truss(p, 49.7, .288).mesh('Ariake • balcony lighting rail')
    hall.link(rail, (0., 28.46, 14.37))
    for sign in (-1, 1):
        for x in (12.86, 13.85, 14.84, 15.83, 16.82, 22.64, 23.63):
            _wash_can(m, p, (sign*x, 28.46, 14.17), (sign*x*.36, -1., 1.21), p.lens, core=core)
        for x in (6., 11., 17., 21., 24.3):
            m.pipe(p.steel, (x*sign, 28.46, 14.47), (x*sign, 28.46, 17.94), .021)
    end = _truss(p, 23., .363).mesh('Ariake • cross bridge')
    for sign in (-1, 1):
        hall.link(end, (sign*21.79, 5.5, 16.82), pi/2)
        for y in (-4., 3., 11., 15.):
            _wash_can(m, p, (sign*21.79, y, 16.52), (0., -1., 1.), p.lens, core=core)
    for x in (-24., -12., 0., 12., 24.):
        hall.light('Open balcony', (x, 17., 12.84), (x, 26., 4.), 289.,
                   (.91, .94, 1.), (6., 1.65))
        hall.light('Finals crowd', (x, 21.63, 15.6), (x, 31., 9.5), 132.,
                   (.85, .87, 1.), (5.94, 2.2))
    hall.link(m.mesh('Ariake • yokes and luminaires'))
