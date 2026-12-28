"""Seated spectators for the two rakes. Nothing here runs during play.

The upper rows are part of the room photograph. The same designs seen
square on, eight across, supply the lower tier's little cutouts. Y points
up the steps. Origin at the mounting rail, at floor level.
"""
from math import cos, pi, sin
from random import Random

import bpy
from mathutils import Vector

from hall_common import mat
from competition import _Batch, _ring, _frame

_COLUMNS = 8
_WIDTH = .80
_HEIGHT = 1.60


def _paint(name, values):
    return [mat(name, '#'+colour, .77) for colour in values.split()]


def _loft(m, material, rows, axes=None, centre=(0, 0, 0), sides=10):
    """Elliptic sections (height, radius X, radius Y, centre X, centre Y)."""
    rings = []
    for z, w, d, x, y in rows:
        ring = [(x+w*c, y+d*s, z) for c, s in _ring(sides)]
        if axes:
            ring = [tuple(a+u*b+v*c+h*f for a, b, c, f in zip(centre, *axes))
                    for u, v, h in ring]
        rings.append(ring + [ring[0]])
    m.sheet(material, rings, True)


def _sleeve(m, tone, start, end, a, b, shape=.9):
    axes, h = _frame(start, end)
    _loft(m, tone, [(t, w, w*shape, 0., 0.) for t, w in
          ((-.85*a, .13*a), (-.42*a, .89*a), (0., a), (.78*h, b*1.05),
           (h, b), (h+.59*b, .75*b), (h+.84*b, .07*b))], axes, start, 8)


def _fan(rng, fabric, skin, hair, trim, shoe, phone):
    m = _Batch()
    coat, shirt = rng.sample(fabric, 2)
    jeans = rng.choice(fabric[:5])
    face, cap = rng.choice(skin), rng.choice(hair)
    long_hair = rng.random() < .36
    zip_up = rng.random() < .37
    pose = rng.choice(('rest', 'rest', 'rest', 'clap', 'watch', 'watch', 'photo', 'chin', 'fold', 'clap'))
    # Sit on the front half of a .40 m high pan. Knees and shoes part
    # independently. Lean and the shoulder-line slope break up each row.
    w = rng.uniform(.142, .182)
    slope, lean = rng.uniform(-.08, .08), rng.uniform(.012, .177)
    neck = rng.uniform(.955, 1.083) - .28*lean
    knee = rng.uniform(.08, .148)

    def at(x, y, z):
        a = (z-.425)/(neck-.425)
        return (x+slope*a, y-.099-lean*a, z)

    def torso(weights):
        return [(z, w*r, depth, *at(0., 0., z)[:2]) for z, r, depth in weights]

    _loft(m, coat, torso([(.39, .74, .109), (.504, 1.03, .127), (.549, .96, .121),
                          (.568, 1.02, .13), (.673, .919, .123), (neck-.145, 1.06, .127),
                          (neck-.06, 1.076, .109), (neck-.01, .57, .092), (neck, .3, .068)]))
    if zip_up:
        for sign in (-1, 1):
            m.sheet(shirt, [[at(0., -d, z), at(sign*r, -d+.013, z)] for z, r, d in
                            ((.586, .015, .132), (neck-.14, .052, .133),
                             (neck-.057, .095, .117), (neck-.012, .058, .098))])
            _sleeve(m, coat, at(sign*.112, .021, neck-.027),
                    at(sign*.076, .044, neck+.012), .067, .056)
    elif rng.random() < .52:
        m.block(rng.choice(trim), at(.061, -.124, neck-.163), (.052, .018, .034))
    if rng.random() < .24:
        for s in (-1, 1):
            m.pipe(trim[1], at(s*.082, -.061, neck-.002), at(.02, -.15, neck-.225), .006)
        m.block(trim[0], at(.02, -.149, neck-.25), (.071, .02, .094))
    # The lower half of each cutout is tucked behind the seat in front.
    for s in (-1, 1):
        x, y, z = s*knee, rng.uniform(-.504, -.44), rng.uniform(.426, .494)
        ankle = (x+rng.uniform(-.075, .075), y+rng.uniform(-.04, .082), .102)
        _sleeve(m, jeans, (s*.081, -.122, .464), (x, y, z), .106, .074)
        _sleeve(m, jeans, (x, y, z), ankle, .076, .047)
        _sleeve(m, shoe, ankle, (ankle[0]+s*.021, ankle[1]-.151, .06), .058, .061, .72)
        m.block(trim[2], (ankle[0], ankle[1]-.079, .036), (.101, .212, .021))

    _sleeve(m, face, at(0., 0., neck-.04), at(0., -.024, neck+.083), .064, .056)
    yaw = rng.uniform(-.69, .69)
    nod = rng.uniform(-.21, .19)
    c, s = cos(yaw), sin(yaw)
    head = ((c, s, 0.), (-s*cos(nod), c*cos(nod), sin(nod)),
            (s*sin(nod), -c*sin(nod), cos(nod)))
    centre = at(0., -.021, neck+.139)

    def local(x, y, z):
        return tuple(a+x*b+y*d+z*f for a, b, d, f in zip(centre, *head))

    _loft(m, face, [(-.105, .029, .042, 0., -.032), (-.071, .061, .081, 0., -.014),
                    (-.018, .082, .093, 0., -.006), (.046, .085, .101, 0., .002),
                    (.098, .063, .067, 0., 0.), (.117, .02, .022, 0., .012)], head, centre, 12)
    _sleeve(m, face, local(0., -.093, .014), local(0., -.113, -.028), .011, .018)
    for sign in (-1, 1):
        _sleeve(m, face, local(sign*.082, -.001, .006), local(sign*.081, 0., -.028), .016, .012)
        m.block(cap, local(sign*.041, -.091, .009), (.046, .018, .011), head)
    # A lower crown at the back, short fringe and occasional scarf or hat.
    fringe = rng.uniform(.026, .069)
    _loft(m, cap, [(-.09 if long_hair else -.036, .069, .051, 0., .068),
                   (.006, .094, .077, 0., .046), (fringe, .097, .107, 0., .002),
                   (.085, .086, .095, 0., .006), (.123, .046, .058, 0., .014),
                   (.129, .001, .003, 0., .014)], head, centre, 12)
    if long_hair:
        for sign in (-1, 1):
            _sleeve(m, cap, local(sign*.077, .014, .029),
                    local(sign*.102, -.045, rng.uniform(-.224, -.118)), .039, .043, 1.41)
    elif rng.random() < .11:
        hat = rng.choice(fabric)
        _sleeve(m, hat, local(0., .006, .082), local(0., -.001, .114), .098, .08)
        m.block(hat, local(0., -.104, .062), (.15, .128, .013), head)
    elif rng.random() < .135:
        m.block(cap, local(0., -.099, -.005), (.143, .016, .026), head)

    # Assemblies for a lap, applause, a raised phone and crossed arms.
    bare = not zip_up and rng.random() < .5
    photo = at(.017, -.362, neck+.046)
    if pose == 'photo':
        m.block(phone, photo, (.161, .022, .083))
        m.block(trim[0], (photo[0]+.052, photo[1]-.014, photo[2]+.02), (.013, .004, .013))
    for sign in (-1, 1):
        elbow = at(sign*(w+.036), rng.uniform(-.129, -.035), neck-.312)
        hand = (sign*knee*.75, -.46, .559)
        if pose == 'photo':
            elbow = at(sign*.173, -.261, neck-.168)
            hand = (photo[0]+sign*.085, photo[1], photo[2])
        elif pose == 'clap':
            elbow = at(sign*.172, -.194, neck-.225)
            hand = at(sign*.048+.023, -.32, neck-.02+sign*.032)
        elif pose == 'fold':
            hand = at(-sign*.128, -.195, neck-.226+sign*.035)
        elif pose == 'chin' and sign > 0:
            elbow = at(.14, -.221, neck-.252)
            hand = local(.045, -.112, -.069)
        elif pose == 'watch':
            hand = at(sign*.038, -.299, .627+sign*.018)
        wrist = tuple(.19*a+.81*b for a, b in zip(elbow, hand))
        _sleeve(m, coat, at(sign*w, 0., neck-.098), elbow, .068, .051)
        _sleeve(m, face if bare else coat, elbow, wrist, .054, .035)
        _sleeve(m, face, wrist, hand, .037, .041, .76)
        if not bare and zip_up:
            _sleeve(m, coat, tuple(.13*a+.87*b for a, b in zip(elbow, wrist)), wrist, .043, .047)
    return m


def designs(count=64, upper=False):
    # The balcony is in the direct beam of the house lights. Reserve
    # white for the performer and use muted club colours in those rows.
    cream, silver, grey, ochre = ('938c87', '8d9cac', '868797', 'a67b31') if upper else (
        'f2eadb', 'e4ebef', 'b1b4c8', 'e3b359')
    fabric = _paint('Team colours', f'1d2539 354562 465065 161820 273341 8e2332 {cream} 393547 '
                    f'2e5589 {silver} 1b2c6a {grey} 097270 2f2229 507698 974960 {ochre} 6f2e3c')
    skins = _paint('Skin', '804433 ac6744 d39171 edb99a c58363 df9e7c 653528')
    hair = _paint('Hair', '261c19 3d2b22 171415 100e13 896240 452b23 be996e 90887f')
    trim = _paint('Print', '9ba3af 992631 938796' if upper else 'e6ecea a12638 b4b4bc')
    shoe, phone = _paint('Accessories', '242435 181e24')
    rng = Random(45218)
    return [_fan(rng, fabric, skins, hair, trim, shoe, phone) for _ in range(count)]


def balconies(hall, banks, tier, pitch, opening):
    """Only the distant spectators are in the wall pass. Use linked data."""
    meshes = [m.mesh('Gallery') for m in designs(32, upper=True)]
    rng = Random(1804 if hall.bowl else 2560)
    y, z, rows, going, rise = tier
    # The central bank at Ariake was filled for the individual finals.
    fill, decay, gap_rate = (.96, .009, .11) if hall.timber else (.58, .026, .22)
    for bank, pos, yaw in banks:
        placed = []
        for row in range(rows):
            if bank == 'entry' and row == 3:
                continue
            gap = opening(tier, bank, row)
            for seat in range(-6, 7):
                if seat == -6 or rng.random() < .31:
                    filled = rng.random() < fill-decay*row
                dx = seat*pitch
                if abs(dx) < gap/2 or not filled or rng.random() < gap_rate:
                    continue
                dy = y+(row+.675)*going
                location = (pos[0]+dx*cos(yaw)-dy*sin(yaw),
                            pos[1]+dy*cos(yaw)+dx*sin(yaw), z+row*rise)
                # Keep identical poses out of neighbouring seats and the
                # two rows behind them without changing the occupancy.
                nearby = {person for r, s, person in placed if row-r <= 2 and abs(seat-s) <= 3}
                person = rng.randrange(len(meshes))
                while person in nearby:
                    person = (person+1) % len(meshes)
                placed.append((row, seat, person))
                obj = hall.link(meshes[person], location, yaw+rng.uniform(-.118, .118))
                obj.scale.z = rng.uniform(.918, 1.042)


def portraits(scene, out, render):
    """An isolated orthographic contact sheet with a transparent background."""
    world = bpy.data.worlds.new('Gallery')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes.get('Background').inputs[0].default_value = (.046, .062, .104, 1)
    for direction, energy, color, angle in [((.6, .83, -.58), 1.19, (1., .86, .758), .43),
                                             ((-.79, -.51, -.41), 2.74, (.5, .68, 1.), .24)]:
        lamp = bpy.data.lights.new('Rake wash', 'SUN')
        lamp.energy, lamp.color, lamp.angle = energy, color, angle
        light = bpy.data.objects.new('Rake wash', lamp)
        light.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(light)
    for i, part in enumerate(designs()):
        obj = bpy.data.objects.new('Seated', part.mesh('Seated'))
        obj.location = (((i % _COLUMNS)-3.5)*_WIDTH, 0., (3.-i//_COLUMNS)*_HEIGHT+.055)
        bpy.context.collection.objects.link(obj)
    camera = scene.camera
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = _COLUMNS*_WIDTH
    camera.location = (0., -6., 0.)
    camera.rotation_euler = (pi/2, 0., 0.)
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    render(scene, out/'gallery.png', 1024, 2048)
