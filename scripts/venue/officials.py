"""One orthographic sheet shared by the competition courts.

The television side sees only a few dozen pixels across each face. Give
the figures proper occlusion, folds, hands and hair here, then carry the
light into the game on small cutouts. Render in metres, with Z up.
"""
from math import cos, pi, sin
from random import Random

import bpy
from mathutils import Vector

from competition import _Batch
from gallery import _loft, _paint, _sleeve


def head(m, base, yaw, pitch, skin, hair, eyes, style, headset):
    c, s, u, v = cos(yaw), sin(yaw), cos(pitch), sin(pitch)
    axes = ((c, s, 0), (-s*u, c*u, v), (s*v, -c*v, u))

    def at(x, y, z):
        return tuple(o+x*a+y*b+z*d for o, a, b, d in zip(base, *axes))

    _loft(m, skin, [(-.11, .026, .035, 0, -.05), (-.085, .057, .07, 0, -.023),
                    (-.031, .078, .091, 0, -.008), (.013, .081, .093, 0, -.001),
                    (.057, .08, .098, 0, .005), (.107, .062, .074, 0, .008),
                    (.12, .015, .018, 0, .008)], axes, base, 18)
    _sleeve(m, skin, at(0, -.089, .009), at(0, -.11, -.031), .011, .015)
    _sleeve(m, hair, at(-.019, -.097, -.061), at(.019, -.097, -.061), .0034, .0034)
    for s in (-1, 1):
        _sleeve(m, skin, at(s*.081, 0, .005), at(s*.077, .001, -.031), .015, .011)
        _sleeve(m, eyes, at(s*.024, -.09, -.003), at(s*.048, -.078, -.004), .005, .004)
        _sleeve(m, hair, at(s*.016, -.093, .014), at(s*.056, -.071, .01), .006, .004)
        if style == 3:
            _sleeve(m, eyes, at(s*.006, -.102, .008), at(s*.069, -.078, .01), .003, .003)
            _sleeve(m, eyes, at(s*.069, -.078, .01), at(s*.084, 0, .01), .003, .003)
    if style == 4 and not headset:
        return
    _loft(m, hair, [(-.070, .067, .058, 0., .056), (-.017, .081, .075, 0., .038),
                    (.038, .089, .095, 0., .013), (.063, .09, .106, 0., .006),
                    (.102, .082, .094, -.006, .011), (.134, .052, .069, -.011, .01),
                    (.142, .001, .005, -.009, .008)], axes, base, 16)
    if style == 0:
        _sleeve(m, hair, at(.006, .096, .072), at(.005, .129, .046), .057, .049)
    if style == 1:
        for s in (-1, 1):
            _loft(m, hair, [(-.201, .007, .017, .095*s, -.019),
                            (-.163, .029, .055, .096*s, .006),
                            (-.073, .027, .092, .082*s, .031),
                            (.038, .026, .089, .072*s, .019),
                            (.086, .024, .076, .058*s, .004),
                            (.123, .021, .052, .037*s, .008)], axes, base, 12)
    if style == 2:
        _sleeve(m, hair, at(.058, -.05, .09), at(-.072, -.065, .054), .038, .021)
    if headset:
        for s in (-1, 1):
            _sleeve(m, eyes, at(.091*s, .009, -.028), at(.091*s, .005, .02), .039, .036)
            m.pipe(eyes, at(.108*s, .005, .024), at(.082*s, .001, .127), .012)
            m.pipe(eyes, at(.082*s, .001, .127), at(0., .005, .154), .012)
        m.pipe(eyes, at(.119, .0, -.007), at(.072, -.122, -.061), .006)
        _sleeve(m, eyes, at(.079, -.113, -.059), at(.047, -.124, -.064), .012, .011)


def person(i, rng, skin, hair, shirts, slacks, white, red, ink):
    m = _Batch()
    seated = i >= 8
    coat = shirts[i] if not seated else slacks[(i+1) % 3]
    legs = slacks[i % 3]
    waist = .54 if seated else 1.
    neck = waist + rng.uniform(.51, .584)
    width = rng.uniform(.157, .197)
    lean = rng.uniform(-.06, .052)
    forward = rng.uniform(.096, .206) if seated else rng.uniform(-.04, .058)
    turn = (.52, -.64, .73, -.48, .1, .5, .53, -.34)[i % 8]
    if i == 4:  # Tripod operator, hands on the two pan handles.
        turn, lean, forward = .96, .046, .139
    if seated:
        turn *= .48
    c, s = cos(turn), sin(turn)

    def at(x, y, h):
        bend = max(-.08, min(.59, h-waist))
        return (c*x-s*y+lean*bend, s*x+c*y-forward*bend, h)

    def ring(h, w, d):
        return (waist+h, width*w, d, *at(0, 0, waist+h)[:2])

    for side in (-1, 1):
        x = side * .087
        hip = at(x, 0, waist-.067)
        knee = at(side*.112, -.425 if seated else -.048, .455 if seated else .515)
        foot = at(side*rng.uniform(.115, .189), -.36 if seated else side*.073, .093)
        _sleeve(m, legs, hip, knee, .10, .075)
        _sleeve(m, legs, knee, foot, .072, .057)
        _sleeve(m, ink, foot, (foot[0], foot[1]-.149, .048), .066, .052, .81)
        m.block(ink if seated else white, (foot[0], foot[1]-.077, .021), (.111, .225, .017))

    _loft(m, coat, [ring(-.14, .94, .132), ring(-.122, .94, .137), ring(-.101, .90, .127),
                    ring(.011, .86, .115), ring(.045, .86, .127), ring(.060, .88, .13),
                    ring(.068, .85, .119), ring(.19, .88, .127), ring(.26, .922, .135),
                    ring(.32, .979, .137), ring(.393, 1., .121),
                    ring(neck-waist-.070, .986, .099), ring(neck-waist-.029, .73, .089),
                    ring(neck-waist, .33, .066)], sides=14)
    _sleeve(m, skin, at(0, 0, neck-.06), at(0, -.016, neck+.094), .069, .055)
    head(m, at(0, -.035, neck+.136), turn+rng.uniform(-.24, .24),
         rng.uniform(-.065, .41) if seated else .071 if i == 4 else -.21,
         skin, hair, ink, (i*3) % 5, i == 4)
    # Tailored collars and a shirt triangle on the judging panel.
    for side in (-1, 1):
        _sleeve(m, coat, at(side*.064, -.013, neck+.01),
                at(side*.044, -.095, neck-.062), .026, .023)
        if seated:
            m.sheet(white, [[at(0, -d, neck-h), at(side*w, -d+.007, neck-h)]
                            for w, d, h in [(.068,.093,.027), (.053,.129,.137),
                                            (.028,.146,.235), (.005,.142,.312)]])
        else:
            m.pipe(ink, at(side*.076, -.091, neck-.02), at(side*.018, -.146, neck-.32), .005)
    if seated and i % 3:
        _sleeve(m, red if i % 2 else ink, at(0, -.12, neck-.071),
                at(0, -.149, neck-.285), .018, .02)
    if not seated:
        m.block(white, at(0, -.15, neck-.339), (.086, .011, .107))
        m.block(red, at(0, -.161, neck-.311), (.083, .009, .018))

    for side in (-1, 1):
        shoulder = at(side*width*.94, 0, neck-.093)
        elbow = at(side*(width+.041), -.052, neck-.381)
        palm = at(side*.194, -.088, waist-.18)
        if seated:
            elbow = at(side*.221, -.14, .803)
            palm = at(side*.097, -.431, .839)
            if i in [9, 13] and side == 1:
                palm = at(.041, -.155, neck+.057)
        elif i == 4:
            elbow = at(side*.176, -.11, neck-.351)
            palm = at(side*.063, -.304, neck-.214+side*.055)
        elif i in (2, 6):
            elbow = at(side*.219, -.145, neck-.36)
            palm = at(-side*.137, -.182, neck-.26+side*.03)
        elif i % 3:
            palm = at(side*.042, -.214, waist-.018)
        upper = Vector(shoulder).lerp(Vector(elbow), .67)
        wrist = Vector(elbow).lerp(Vector(palm), .81)
        _sleeve(m, coat, shoulder, elbow if seated else upper, .081, .057)
        if not seated:
            _sleeve(m, skin, upper, elbow, .049, .044)
        _sleeve(m, coat if seated else skin, elbow, wrist, .052, .032)
        _sleeve(m, skin, wrist, palm, .031, .042, .73)
    return m


def portraits(scene, out, render):
    world = bpy.data.worlds.new('Competition')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes.get('Background').inputs[0].default_value = (.185, .207, .254, 1)
    for direction, energy, tint in [((.45, .89, -.85), 2.36, (1., .91, .83)),
                                     ((-.66, -.43, -.76), 3.81, (.68, .81, 1.))]:
        lamp = bpy.data.lights.new('Spot', 'SUN')
        lamp.energy, lamp.color, lamp.angle = energy, tint, .36
        light = bpy.data.objects.new('Spot', lamp)
        light.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(light)
    rng = Random(179)
    skins = _paint('Skin', 'd39270 ecbd93 975537 ce8965 854630 663529')
    hair = _paint('Hair', '553627 221912 242121 100e13 c39c70 3e2619 8d7f73')
    shirts = _paint('Shirts', 'f1bf25 138662 28205c dce0eb 252934 c12436 2258a8 24232d')
    slacks = _paint('Suit', '172035 20222e 192944')
    white, red, ink = _paint('Accessories', 'f1f2ec b7344a 14151b')
    for i in range(16):
        m = person(i, rng, skins[(i*5) % len(skins)], rng.choice(hair), shirts, slacks, white, red, ink)
        obj = bpy.data.objects.new('Official', m.mesh('Official'))
        obj.location = ((i % 8-3.5)*.9, 0, -.216 if i < 8 else -1.666)
        bpy.context.collection.objects.link(obj)
    camera = scene.camera
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 7.2
    camera.location = (0., -6., 0.)
    camera.rotation_euler = (pi/2, 0., 0.)
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    render(scene, out/'officials.png', 1728, 816)
