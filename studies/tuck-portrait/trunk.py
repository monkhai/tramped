"""One singlet pattern follows the chest through flexion, reach and the twist wrap."""

import bpy
import numpy as np
from extension import WAIST_DROP, belt_frame
from forms import (
    ORIGIN,
    UNIT,
    bell,
    cos,
    drawing,
    fuse,
    mesh,
    pi,
    sin,
    spline,
    step,
    surface,
    world,
)
from head import BASE, U, head
from mathutils import Matrix, Vector
from singlet import binding, garment_cage

# Each block uses the same front, back and strap grid as the tuck. The
# flat pattern below is in the extended frame. Only the spine bends.
# fmt: off
BACK = [
    [(-42,-157,0),(-43,-157,18),(-42,-157,34),(-38,-157,47),(-31,-157,54),(-23,-157,58),(-15,-158,59)],
    [(-41,-174,0),(-42,-174,17),(-41,-174,32),(-39,-174,43),(-35,-174,50),(-32,-174,54),(-30,-174,57)],
    [(-39,-193,0),(-40,-193,15),(-40,-193,29),(-39,-193,42),(-38,-193,48),(-37,-193,51),(-36,-194,55)],
    [(-34,-214,0),(-35,-214,15),(-36,-215,29),(-35,-216,38),(-34,-216,43),(-33,-216,48),(-31.5,-216,53)],
    [(-26,-228,0),(-26,-228,14),(-25,-229,26),(-24,-230,34),(-24,-230,40),(-24,-230,46),(-23,-228,53)],
]
FRONT = [
    [(49,-152,0),(50,-152,18),(46,-153,33),(42,-153,45),(33,-153,54),(23,-153,57),(15,-154,59)],
    [(50,-164,0),(52,-164,17),(49,-166,31),(45,-166,41),(40,-167,49),(36,-168,54),(32,-170,57)],
    [(50,-177,0),(53,-177,16),(50,-179,30),(46,-181,39),(44,-183,45),(42,-185,50),(39,-187,55)],
    [(48,-187,0),(50,-189,15),(47,-193,27),(43,-199,35),(40,-202,41),(39,-204,47),(36,-206,54)],
    [(45,-195,0),(45,-197,15),(43,-204,27),(38,-215,34),(35,-217,40),(32,-218,47),(28,-217,54)],
]
STRAP = [
    [(-15,-236,33),(-15,-236,40),(-15,-235,46),(-15,-234,54)],
    [(-5,-240,33),(-5,-239,40),(-5,-238,47),(-5,-237,55)],
    [(6,-240,33),(6,-239,40),(6,-238,47),(6,-236,55)],
    [(18,-235,33),(18,-233,40),(18,-231,47),(18,-230,55)],
    [(29,-227,33),(28,-226,40),(27,-225,47),(24,-224,55)],
]

# Endpoints of the front and back of a sagittal section around the
# tucked pelvis. The section rotates progressively towards horizontal.
SPINE=spline([
    (27,44,-27,-32,-31),(43,49,-35,-31,-43),(52,53,-39,-28,-52),
    (65,58,-40,-20,-70),(81,65,-41,-8,-88),(100,76,-40,11,-104),
    (124,91,-38,40,-122),(145,108,-36,68,-131),(163,124,-34,94,-136),
    (181,140,-32.5,116,-136),(196,154,-31,137,-134),(215,174,-33,164,-128),
    (231,193,-42,190,-120),(246,212,-50,211,-112)
],8)
# fmt: on


def bodice():
    points = []
    for h, x0, x1, w in [
        (32, -32, 32, 48),
        (47, -36, 36, 53),
        (57, -37, 36.7, 54.7),
        (65, -37.4, 37.5, 55.7),
        (81, -35, 38, 54.7),
        (101, -35, 42, 56),
        (123, -38, 46, 59),
        (136, -40, 48, 60),
        (145, -41, 49, 59),
    ]:
        row = []
        for i in range(13):
            a = i * pi / 12
            x = 0.5 * (x0 + x1 - (x1 - x0) * cos(a))
            z = 0.0 if i in [0, 12] else w * sin(a) ** 0.84
            row.append((x, -h, z))
        points.append(row)
    return points


def shape_chest(raw, pose):
    x, y, z = raw.T
    h = -y
    side = abs(z)
    p = raw.copy()
    if pose not in ('pike', 'takeoff'):
        # Give the trapezius room above the clavicle and drop the strap
        # as it goes over the outside of the shoulder.
        p[:, 1] += step(h, 183, 237) * (8.7 * step(side, 27, 56) - 7.1)
        # Expose the front head of the deltoid. The strap sits on the
        # clavicle, then turns inward over the pectoral before the pit.
        cut = 4.94 * step(h, 157, 209) + 6.96 * bell(h - 186, 20) * step(x, 9, 39)
        p[:, 2] -= np.sign(z) * cut * step(side, 27, 54)
        p[:, 0] += step(x, 12, 42) * bell(h - 170, 27) * 4.93
    # The raised arm carries the shoulder girdle up and slightly inward.
    if pose == 'takeoff':
        lift = step(h, 133, 233)
        p[:, 1] -= lift * (5.7 + 3.5 * step(side, 22, 55))
        # The scapula rotates upward. The strap slopes from the
        # clavicle to the high, narrow inside of the raised arm.
        p[:, 1] -= 14.3 * step(side, 24, 53) * step(h, 182, 233)
        p[:, 1] += 3.9 * step(side, 35, 14) * step(x, 19, 42) * bell(h - 199, 23)
        p[:, 2] *= 1 - 0.142 * lift
        # Taper the top of the strap as the deltoid rotates toward the ear.
        ridge = step(h, 187, 235) * step(side, 22, 54)
        p[:, 2] -= 3.74 * np.sign(z) * ridge
        p[:, 1] -= 1.46 * ridge
        axilla = 9.9 * bell(h - 162, 18) + 6.92 * bell(h - 153, 17) * bell(x, 12.5)
        axilla += 7.43 * bell(h - 145.2, 12.3) * bell(x - 3.8, 11.23)
        p[:, 1] += (2.75 * step(h, 184, 233) - axilla) * step(side, 27, 50)
    if pose != 'pike':
        # Expand the upper rib cage under the arm opening, then turn
        # the shirt inward at the obliques just above the waistband.
        p[:, 2] *= 1 + (0.067 if pose == 'takeoff' else 0.017) * bell(h - 159, 30) - 0.022 * bell(h - 85, 23)
        p[:, 0] += (3.6 * bell(h - 165, 29) - 1.86 * bell(h - 139, 11)) * step(x, 13, 45)
        p[:, 0] -= 3.71 * step(x, -18, -41) * bell(h - 184, 45)
    if pose == 'twist':
        far = step(z, 0, -58) * step(h, 116, 202)
        near = step(z, 0, 58) * step(h, 120, 206)
        p[:, 0] += 16.3 * far + 1.8 * near
        p[:, 1] += 1.5 * far + 1.18 * near
        p[:, 2] += 9.2 * far - 2.4 * near
    if pose == 'pike':
        # Hold the waistband while the spine turns over the straight legs.
        f, g, b, c = (np.interp(h, SPINE[:, 0], v) for v in SPINE[:, 1:].T)
        r0 = np.interp(
            h,
            [32, 47, 65, 81, 101, 123, 145, 157, 174, 193, 214, 229, 240],
            [-32, -36, -37.4, -35, -35, -38, -41, -42, -41, -39, -34, -28, -27],
        )
        r1 = np.interp(
            h,
            [32, 47, 65, 81, 101, 123, 145, 157, 174, 193, 214, 229, 240],
            [32, 36, 37.5, 38, 42, 46, 49, 51, 52, 48, 42, 34, 31],
        )
        k = (x - r0) / (r1 - r0)
        p[:, 0] = b + (f - b) * k
        p[:, 1] = c + (g - c) * k - step(k, 0.69, 1.0) * bell(h - 118, 49) * 5.1
        p[:, 1] += step(k, 0.55, 1) * bell(h - 116, 34) * 6.23 * step(h, 90, 118)
        p[:, 2] *= 1 + 0.054 * bell(h - 59, 31)
    else:
        p[:, 1] += step(h, 103, 50) * (x * 0.108) + WAIST_DROP * step(h, 155, 73)
        p[:, 0] += 3.63 * step(x, 12, 38) * bell(h - 111, 33)
    return p


def drape(vest, pose):
    data = vest.data
    co = np.empty((len(data.vertices), 3), np.float32)
    data.vertices.foreach_get('co', co.ravel())
    raw = drawing(co) - ORIGIN
    x, y, z = raw.T
    h = -y
    a = abs(z)
    # The diagonal across the front and the orange panels under the arms
    # are cut in pattern space, so they stay registered when it bends.
    u = -z + 0.03 * x
    stripe = 121 - 0.536 * u - 0.000211 * u**3
    sash = np.minimum((20.8 + 4.77 * bell(u - 34, 21) - abs(h - stripe)) * 0.11, (x - 2) * 0.17)
    # Unwrap the side panel around the ribs. A single curved piece
    # runs all the way from the waist into the binding. Use the lateral
    # width across the top so the panel follows the turn of the strap.
    azimuth = np.arctan2(x, a)
    curve = spline(
        [
            (31, 0.049, -0.524),
            (64, 0.078, -0.504),
            (109, 0.122, -0.433),
            (130, 0.192, -0.416),
            (145, 0.348, -0.492),
            (158, 0.532, -0.612),
            (173, 0.768, -0.708),
            (190, 0.883, -0.796),
            (209, 1.03, -0.89),
        ],
        10,
    )
    front_edge = np.interp(h, curve[:, 0], curve[:, 1])
    rear_edge = np.interp(h, curve[:, 0], curve[:, 2])
    inset = np.minimum(front_edge - azimuth, azimuth - rear_edge) * 46
    strap = a - 38.9 + 7.83 * step(h, 189, 222)
    if pose != 'pike':
        strap -= 9.4 * bell(h - 174, 27) * step(x, 2, 31)
    panel = inset + (strap - inset) * step(h, 168, 201)
    if pose != 'pike':
        # Trace the two sides of the diagonal around the ribs. Measuring
        # round the body avoids a sharp point where the stripe reaches
        # the outside of the chest.
        turn = np.arctan2(-z, 1.14 * x)
        border = spline(
            [
                (16, 1.81, 0.98),
                (40, 1.78, 0.93),
                (68, 1.58, 0.67),
                (90, 1.19, 0.29),
                (110, 0.76, -0.19),
                (130, 0.15, -0.64),
                (150, -0.33, -1.22),
                (169, -0.66, -1.43),
                (185, -0.83, -1.39),
                (199, -0.86, -1.44),
                (227, -1.18, -1.55),
            ],
            12,
        )
        left = np.interp(h, border[:, 0], border[:, 1])
        right = np.interp(h, border[:, 0], border[:, 2])
        sash = 5.2 * np.minimum(left - turn, turn - right)
        panel -= 30.2 * step(h, 146, 92) * step(z, 0, 24)
        panel -= 4.6 * step(h, 126, 66) * step(z, -12, -33)
    # One dye boundary where the two panels meet, with a radiused join.
    panel *= 0.141
    fillet = np.maximum(0, 1 - abs(sash - panel) / 1.17)
    mask = np.maximum(sash, panel) + 0.2925 * fillet**2
    attr = data.attributes.new('Panel', 'FLOAT', 'POINT')
    attr.data.foreach_set('value', np.clip(mask, -1, 1).astype(np.float32))
    # Keep fabric off the centre of the sternum and follow the raised
    # edge of the pectoral. Trace both scapulae under the stretched back.
    back = step(x, -10, -30) * step(h, 50, 115)
    front = step(x, 12, 39) * step(h, 60, 98)
    d = (
        1.85 * bell(a - 12, 7.6)
        - 1.59 * bell(a, 6)
        + 2.9 * bell(a - 38 + 0.17 * (h - 173), 16.3) * bell(h - 181, 27)
    )
    d -= 0.85 * bell(a - 25.6, 4.3) * bell(h - 182, 19)
    d += 1.27 * bell(h - 134 + 0.66 * (a - 44), 20) * bell(a - 43, 12)
    bust = 2.6 * bell(a - 22, 20) * bell(h - 170, 21) - 1.48 * bell(a, 7.3) * bell(h - 179, 21)
    bust -= 1.52 * bell(h - 150 - 0.011 * (a - 20) ** 2, 4.6) * bell(a - 20, 20.3)
    bust += 1.29 * bell(a - 16, 11) * bell(h - 116, 20) - 0.49 * bell(a, 6.6) * bell(h - 116, 24.3)
    wave = 0
    for level, slope, width, pressure in [
        (63, -0.27, 1.84, 1.05),
        (69, -0.21, 2.61, 1.32),
        (81, 0.18, 2.53, 1.11),
        (86, 0.23, 1.32, 0.81),
        (107, -0.27, 2.15, 0.89),
        (125, 0.29, 1.89, 0.49),
    ]:
        v = (h - level - slope * x - 1.7 * sin(z * 0.12 + level)) / width
        wave += pressure * (0.68 * bell(v + 1.38, 1.22) - bell(v, 1))
    wave *= step(h, 58, 72) * step(a, 20, 48)
    upper = step(h, 237, 212)
    raw[:, 0] += (front * bust - back * d) * upper + 0.42 * wave * np.sign(x)
    raw[:, 2] += np.sign(z) * wave * 0.73
    shaped = shape_chest(raw, pose)
    hem(raw, shaped, pose)
    data.vertices.foreach_set('co', world(shaped + ORIGIN).astype(np.float32).ravel())
    data.update()


def hem(raw, shaped, pose):
    """Turn the fabric beneath the elastic along its actual rolled edge."""
    edge, up, out = belt_frame(pose == 'pike')
    x, y, z = raw.T
    width = np.clip(abs(z) / 55.5, 0, 1) ** (1 / 0.84)
    a = np.arctan2(np.sign(z) * width, x / 37.0)
    index = a * len(edge) / (2 * pi)
    j = np.floor(index).astype(int)

    def at(p):
        if p.ndim == 1:
            return p
        return p[j] + (index - j)[:, None] * (p[j + 1] - p[j])

    t = -y - 51.4
    inset = 1.04 + 3.46 * step(t, 3, -13)
    target = at(edge) + t[:, None] * at(up) - inset[:, None] * at(out)
    if pose == 'pike':
        # Ease the hem tangentially out of the turned band. The back of
        # the shirt must travel much farther than its compressed front.
        s = step(t, 8.7, 46.1)
        tangent = at(up)
        v = step(tangent[:, 0], 0.42, 0.87)
        gain = 0.5 - 0.23 * v
        length = np.maximum(t - 10.2, 0)
        target -= (length * gain)[:, None] * tangent
        shaped += (target - shaped) * (1 - s)[:, None]
    else:
        shaped += (target - shaped) * step(t, 28.5, 11.05)[:, None]


def jersey(pose):
    body = bodice()
    points, faces = garment_cage(body, BACK, FRONT, STRAP)
    vest = mesh('Competition singlet', np.asarray(points) + ORIGIN, faces, 'Shell', 'Kit', sub=3)
    if vest.data.polygons[0].normal.x > 0:
        vest.data.flip_normals()
    bpy.context.view_layer.objects.active = vest
    vest.modifiers[0].levels = 3
    bpy.ops.object.modifier_apply(modifier=vest.modifiers[0].name)
    drape(vest, pose)
    sub = vest.modifiers.new('Tailoring', 'SUBSURF')
    sub.levels, sub.render_levels = 1, 1
    binding(vest, cutoff=207 if pose == 'pike' else 160)
    edge = vest.modifiers.new('Folded fabric', 'SOLIDIFY')
    edge.thickness = 0.95 * UNIT
    edge.offset = -1
    edge.use_even_offset = True
    return vest


def edges():
    # Reuse the sewn edge exactly where the neckline meets the skin.
    splits = {}
    for path in bpy.data.objects['Bound edges'].data.splines:
        p = drawing(np.array([pt.co.xyz[:] for pt in path.points])) - ORIGIN
        key = 1 if np.min(p[:, 2]) > 0 else -1 if np.max(p[:, 2]) < 0 else 0
        splits[key] = p
    return splits


def crown(pose, block):
    pike = pose == 'pike'
    origin = np.array((255.9, -62.23, 0.0) if pike else (11.1, -316.1, 0.0))
    if pose == 'takeoff':
        origin += (4.76, 13.6, 0)
    tilt = np.radians(94 if pike else -1.2 if pose == 'takeoff' else -4.4)
    aim = Matrix.Rotation(tilt - np.arctan2(U[1], U[0]), 4, 'Y')
    # Scale in the head's axes. The ear and every curl share this frame.
    proportions = (0.843, 0.805, 0.89) if pike else (0.932, 0.83, 0.917)
    frame = Matrix.Rotation(tilt, 4, 'Y')
    gyro = (
        Matrix.Translation(Vector(world(origin + ORIGIN)))
        @ frame
        @ Matrix.Diagonal((*proportions, 1.0))
        @ frame.inverted()
        @ aim
        @ Matrix.Translation(-Vector(world(BASE)))
    )
    # The flexed neck meets the back of the head higher in pike.
    drop = 0 if pike else 5.14 if pose == 'takeoff' else 10.6
    jaw = head(block, cropped=True, nape=drop, upright=not pike)
    # A non-uniform scale in a rotated frame contains shear. Setting
    # matrix_world would decompose it and move the hair through the skull.
    for ob in bpy.data.collections['Head'].objects:
        ob.data.transform(gyro)
    return jaw


def neckline(pose, edge):
    pike = pose == 'pike'
    if pike:
        bridge = np.array([192, -81, 0.0])
        axis = np.array([1.0, 0.247, 0.0])
        forward = np.array([-0.247, 1.0, 0.0])
        root = np.array([200, -80, 0.0])
    else:
        bridge = np.array([3, -232, 0.0])
        axis = np.array([0.126, -1.0, 0.0])
        forward = np.array([1.0, 0.035, 0.0])
        root = np.array([0, -239, 0.0])
    r = edge - bridge
    a = np.unwrap(np.arctan2(r[:, 2], r @ forward))
    # Match the neckline tangents, then ease toward a regular neck section.
    lateral = np.zeros_like(r)
    lateral[:, 2] = sin(a)
    f = forward[None, :] * cos(a)[:, None]
    p0 = edge - 0.68 * f - 0.86 * lateral
    rows = [p0 * 0.89 + bridge * 0.11 - axis * 4, p0]
    for height, depth, width, weight in [
        (4, 29, 30, 0.38),
        (11, 26, 25.8, 0.79),
        (21, 25.8, 23.65, 1.0),
        (31, 25.7, 23.9, 1),
        (42, 22.6, 23.9, 1),
        (56, 15, 16, 1),
    ]:
        if not pike:
            height += 13.6 * step(height, 17, 53)
            depth -= 2.2 * bell(height - 32, 17)
            width += 1.25 * bell(height - 26, 17)
        else:
            height += 7.4 * step(height, 14, 52)
            depth -= 1.8 * bell(height - 22, 18)
        target = root + axis * height + depth * f + width * lateral
        rows.append(weight * target + (1 - weight) * (p0 + axis * 3.1))
    p = spline(rows, 6)
    v = np.arange(len(p))[:, None] / 6
    signed = (p - root) @ forward
    across = abs(p[..., 2])
    d = 0.88 * bell(signed - 2.7 * (v - 3) - 8.4, 4.27) - 0.82 * bell(signed - 2.7 * (v - 3) - 1.5, 3.13)
    d *= step(across, 6, 20) * bell(v - 3.39, 1.43)
    p[..., 2] += d * np.sign(p[..., 2])
    p -= axis * bell(v - 1.94, 0.44)[..., None] * bell(signed - 22, 10)[..., None] * 1.64
    if not pike:
        # The sternocleidomastoid runs from behind the jaw to the
        # sternum. The inner tips of the clavicles flank the notch.
        x, y, z = p.transpose(2, 0, 1)
        h = -y
        line = across - 10.5 - 0.338 * (h - 224)
        along = step(h, 197, 222) * step(h, 283, 260)
        turn = step(signed, 0, 16)
        x += turn * along * (2.02 * bell(line, 4.5) - 0.94 * bell(line + 6.1, 4))
        x += turn * bell(across, 6.1) * (1.28 * bell(h - 253, 7.6) - 1.86 * bell(h - 217, 6.2))
        plane = h - 216.2 - 0.15 * across
        x += (
            turn
            * step(across, 2, 9)
            * step(across, 32, 22)
            * (1.98 * bell(plane, 4.3) - 0.93 * bell(plane - 5.2, 4.1))
        )
        trapezius = step(v, 1, 2.62) * step(h, 268, 233)
        z += np.sign(z) * trapezius * step(across, 13, 29) * 1.5
        # Fan out gradually from the side of the neck into the strap.
        weight = step(v, 0.83, 1.98) * step(v, 5.1, 3.8) * step(across, 18, 28)
        for _ in range(42):
            p[1:-1] += 0.32 * weight[1:-1, ..., None] * (p[2:] + p[:-2] - 2 * p[1:-1])
    return surface('Neck and clavicles', p + ORIGIN, 'Skin', 'Head', sub=0)


def trunk(pose, block):
    jersey(pose)
    openings = edges()
    jaw = crown(pose, block)
    neck = neckline(pose, openings.pop(0))
    fuse('Head and neck', [jaw, neck], 0.96 if block else 0.69, 10, 1)
    return openings
