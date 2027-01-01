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
from singlet import binding, edge_distance, garment_cage, shoulder_seam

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
        # Continue the broad U of the lower opening between the two
        # axillary folds. A local peak here would scallop the binding.
        axilla = 4.35 * bell(h - 161, 25) + 5.4 * bell(h - 149, 23) * bell(x - 2.7, 13.4)
        p[:, 1] += (2.75 * step(h, 184, 233) - axilla) * step(side, 27, 50)
    if pose != 'pike':
        # Carry the inner shoulder higher without moving the arm seam.
        collar = step(side, 48, 34) * step(h, 183, 229)
        p[:, 1] -= 3.4 * collar * step(x, -15, 2)
        p[:, 1] -= 5.1 * step(x, 23, 41) * step(side, 43, 27) * step(h, 161, 196)
        p[:, 0] -= 2.7 * collar * step(x, -12, -25) * bell(side, 23)
        # Expand the upper rib cage under the arm opening, then turn
        # the shirt inward at the obliques just above the waistband.
        ribs = 0.067 if pose == 'takeoff' else 0.017
        p[:, 2] *= 1 + ribs * bell(h - 159, 30) - 0.046 * bell(h - 90, 25)
        # One continuous chest plane. Keep the outer fold of the pec
        # up against the deltoid as the central fabric falls to the ribs.
        depth = (1.95 if pose == 'takeoff' else 2.95) * bell(h - 171, 38)
        if pose != 'takeoff':
            depth += 4.8 * step(side, 32, 51) * bell(h - 172, 28)
        p[:, 0] += depth * step(x, 12, 42)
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

    # A shallow bowl rises progressively into each strap. Tuck the two
    # corners inward as the binding turns over the trapezius. The mask
    # ends inside the straps, clear of both armholes in the flat pattern.
    nape = step(h, 192, 228) * step(x, -3, -24) * step(side, 45, 32)
    arc = (side / 34) ** 2
    if pose == 'pike':
        # On the folded back the nape faces up. Arch the centre of the
        # opening over the bowed neck and roll its ends down the sides.
        p[:, 1] += nape * (9.8 * arc - 2.7)
        turn = 3.2
    else:
        p[:, 1] += nape * (8.4 - 11.9 * arc)
        turn = 1.8
    p[:, 2] -= np.sign(z) * turn * nape * step(side, 10, 32)
    return p


def panel_cut(raw):
    """Cut the flat jersey once, before any of the four poses stretch it."""
    x, y, z = raw.T
    h = -y
    a = abs(z)
    # Follow both sides of the orange sweep around the body so its
    # visible width narrows gradually as it turns towards the hip.
    turn = np.arctan2(-z, 1.14 * x)
    level, left, right = spline(
        [
            (22, 1.53, 0.73),
            (49, 1.48, 0.58),
            (68, 1.31, 0.41),
            (89, 0.94, 0.11),
            (109, 0.46, -0.33),
            (130, -0.03, -0.82),
            (150, -0.40, -1.18),
            (169, -0.65, -1.27),
            (185, -0.76, -1.17),
            (201, -0.79, -1.13),
            (226, -1.12, -1.47),
        ],
        12,
    ).T
    sash = 37 * np.minimum(np.interp(h, level, left) - turn, turn - np.interp(h, level, right))
    # Two continuous side gores, both clear of the diagonal at the
    # belt. Their upper ends narrow to the turned edge of the armhole.
    azimuth = np.arctan2(x, a)
    fore = -0.12 + 0.19 * step(h, 67, 133) + 0.70 * step(h, 121, 182)
    aft = -0.58 + 0.12 * bell(h - 117, 34) - 0.11 * step(h, 135, 170)
    side = 46 * np.minimum(fore - azimuth, azimuth - aft)
    # The orange yoke ends obliquely on each shoulder blade.
    # Its front edge follows the pectoral as it enters the strap.
    rear = a - 48.2 + 17.6 * step(h, 182, 221)
    front = a - 48.5 + 17.8 * step(h, 178, 219)
    strap = rear + (front - rear) * step(x, -15, 15)
    panel = side + (strap - side) * step(h, 157, 189)
    # One dye boundary where the two panels meet, with a radiused join.
    fillet = np.maximum(0, 8.3 - abs(sash - panel))
    return np.maximum(sash, panel) + fillet**2 / (4 * 8.3)


def scapulae(h, z, pose):
    """The knit spans the spine and follows the rotation of each blade."""
    a = abs(z)
    reach = step(z, 0, -38) if pose == 'twist' else 0
    lift = 8 if pose == 'takeoff' else 0
    center = -3.4 * step(h, 87, 189) if pose == 'twist' else 0
    spine = -0.91 * bell(z - center, 10.4) * bell(h - 168, 62)
    trap = 1.59 * bell(a - 16 - 0.32 * (h - 193), 14.6) * bell(h - 199, 31)
    # The crossing shoulder wraps around the rib cage. Its inner border
    # moves away from the spine and the fabric bridges the depression.
    blade = a - 36 - 6.3 * reach - 0.17 * (h - 177)
    level = h - 179 - lift + 4.5 * reach
    shoulder = (2.93 - 1.03 * reach) * bell(blade, 16.9) * bell(level, 26)
    shoulder -= (0.73 - 0.47 * reach) * bell(blade + 15, 7.4) * bell(level, 18)
    lat = 1.92 * bell(a - 39 - 0.43 * (h - 142), 15.6) * bell(h - 141, 33)
    return spine + trap + shoulder + lat


def fold(offset, width):
    """A shallow tuck, with the loose fabric eased over one lip."""
    t = offset / width
    return 0.79 * bell(t - 1.15, 1.27) - bell(t, 0.93)


def fit_jersey(raw, pose):
    """Drape the base cloth over the rib cage before bending the spine."""
    x, y, z = raw.T
    h = -y
    a = abs(z)
    back = step(x, -10, -30) * step(h, 50, 115)
    front = step(x, 12, 39) * step(h, 60, 98)
    d = scapulae(h, z, pose)
    if pose == 'pike':
        # Preserve the compressed chest surface fitted to the thighs.
        bust = 2.6 * bell(a - 22, 20) * bell(h - 170, 21) - 1.48 * bell(a, 7.3) * bell(h - 179, 21)
        bust -= 1.52 * bell(h - 150 - 0.011 * (a - 20) ** 2, 4.6) * bell(a - 20, 20.3)
    else:
        bust = 1.49 * bell(a - 22, 19) * bell(h - 172, 24) - 0.94 * bell(a, 9.4) * bell(h - 178, 22)
        bust -= 0.72 * bell(h - 150 - 0.009 * (a - 19) ** 2, 7.7) * bell(a - 21, 22)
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
    fitted = raw.copy()
    fitted[:, 0] += (front * bust - back * d) * upper + 0.42 * wave * (2 * step(x, -10, 10) - 1)
    fitted[:, 2] += np.sign(z) * wave * 0.73
    shaped = shape_chest(fitted, pose)
    hem(fitted, shaped, pose)
    return shaped


def tailoring(raw, edge, cut, pose):
    """Signed relief along the posed cloth normals, in drawing units."""
    x, y, z = raw.T
    h = -y
    a = abs(z)
    # Short folds of excess fabric collect against the back elastic.
    # In the twist, one longer bias pull runs from the crossing blade
    # to the opposite waist. Keep the centre of the chest taut.
    slack = 0.55 if pose in ('pike', 'takeoff') else 1.0
    gather = fold(h - 63 - 0.045 * z - 0.004 * z**2, 2.65) * bell(z + 12, 32)
    gather += 1.25 * fold(h - 71 + 0.17 * z - 0.002 * z**2, 3.3) * bell(z - 21, 24)
    gather += 0.89 * fold(h - 82 - 0.24 * z, 3.6) * bell(z + 32, 18)
    back = slack * gather
    if pose == 'twist':
        back += 1.04 * fold(h - 116 + 0.93 * z - 0.003 * z**2, 4.4) * bell(z, 36)
    relief = back * step(x, -12, -30)
    # A little compression at the front corners of the belt, then
    # tension radiating towards the arm opening above the obliques.
    front = 0.88 * fold(h - 73 + 0.18 * z - 0.003 * z**2, 3.1) * bell(z - 27, 17)
    front += 0.76 * fold(h - 61 + 0.26 * z, 2.7) * bell(z + 29, 21)
    reach = 0.34 if pose == 'takeoff' else 0.21
    strain = fold(h - 141 - reach * (a - 45) + 0.064 * z, 3.9) * bell(a - 40, 15)
    relief += (slack * front + 0.68 * strain) * step(x, 15, 35)
    # The pressed return and short shoulder join share the tuck's
    # seam allowance. Leave the binding and tucked-in hem untouched.
    seam = x - 2 + 0.35 * (a - 43)
    relief += shoulder_seam(edge, seam) * step(h, 148, 169)
    relief -= 0.13 * bell(cut, 1.84) * step(a, 27, 43)
    if pose == 'pike':
        relief *= step(x, 17, -8)
    return relief * step(edge, 1.8, 3.8) * step(h, 56, 63)


def drape(vest, pose):
    data = vest.data
    co = np.empty((len(data.vertices), 3), np.float32)
    data.vertices.foreach_get('co', co.ravel())
    raw = drawing(co) - ORIGIN
    cut = panel_cut(raw)
    attr = data.attributes.new('Panel', 'FLOAT', 'POINT')
    attr.data.foreach_set('value', np.clip(cut * 0.14, -1, 1).astype(np.float32))
    points = world(fit_jersey(raw, pose) + ORIGIN)
    data.vertices.foreach_set('co', points.astype(np.float32).ravel())
    data.update()
    relief = tailoring(raw, edge_distance(data), cut, pose)
    data.vertices.foreach_get('normal', co.ravel())
    points += co * (relief * UNIT)[:, None]
    data.vertices.foreach_set('co', points.astype(np.float32).ravel())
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


def upright_neck(p, v, pose):
    """Model the two clavicles and the planes turning into the nape."""
    x, y, z = p.transpose(2, 0, 1)
    h = -y
    a = abs(z)
    # Feather every plane into the inside of the binding. On the
    # raised shoulder the neck has less exposed length below the ear.
    free = step(v, 1, 1.77) * step(h, 287, 265)
    front = step(x, 0, 17) * free
    clavicle = h - 220 - 0.23 * a - 0.008 * (a - 10) ** 2
    if pose == 'takeoff':
        clavicle -= 0.19 * a
    x += (
        front
        * step(a, 1, 10)
        * step(a, 33, 25)
        * (1.55 * bell(clavicle, 5.7) - 0.68 * bell(clavicle - 7.3, 6.1))
    )
    # From the notch, the sternocleidomastoid widens and rolls out
    # towards the ear. Carry its volume round the side of the neck.
    turn = step(h, 217, 278)
    band = a - 7.4 - 15.2 * turn
    tendon = 1.38 * bell(band, 5.7 + 2.2 * turn) * bell(h - 241, 29)
    x += front * (tendon - 0.46 * bell(band - 8, 6.7) * bell(h - 235, 15))
    x += front * bell(a, 6.5) * (1.22 * bell(h - 252, 7.9) - 1.51 * bell(h - 220, 6.4))
    z += (
        np.sign(z)
        * free
        * step(a, 10, 21)
        * (
            1.12 * bell(x - 14 + 0.44 * (h - 251), 7.5) * bell(h - 258, 19)
            + 1.02 * bell(h - 248, 14) * step(x, 12, -4) * step(v, 1.2, 3.1)
        )
    )
    # Extend the jaw into the throat, with a shorter exposed span
    # between the collar and jaw when both shoulders rise.
    under = h + (13.6 if pose == 'takeoff' else 0)
    jaw = step(v, 1.3, 2.6)
    x += jaw * step(x, 3, 19) * bell(under - 268, 10.6) * (3.46 - 0.76 * step(a, 4, 16))
    z += jaw * np.sign(z) * step(a, 9, 18) * bell(under - 266, 13) * bell(x - 4, 10.7) * 1.73
    # The upper trapezius slopes down and out from the hairline.
    # Only the small central hollow continues towards the spine.
    nape = free * step(x, 1, -16)
    x -= nape * (
        1.76 * bell(a - 11 + 0.36 * (h - 255), 10.7) * bell(h - 250, 25)
        - 0.78 * bell(a, 5.4) * bell(h - 254, 19)
    )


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
    if not pike:
        # A lifted or protracted shoulder narrows its side of the
        # opening. Use the available radius instead of a circular ledge.
        radius = np.hypot((p0 - bridge) @ forward, p0[:, 2])[:, None]
        elevation = -p0[:, 1] - 236
        rise = 0.5 * (elevation + np.hypot(elevation, 4))
    for height, depth, width, weight in [
        (4, 29, 30, 0.38),
        (11, 26, 25.8, 0.79),
        (21, 25.8, 23.65, 1.0),
        (31, 25.7, 23.9, 1),
        (42, 22.6, 23.9, 1),
        (56, 15, 16, 1),
    ]:
        if pike:
            height += 7.4 * step(height, 14, 52)
            depth -= 1.8 * bell(height - 22, 18)
        else:
            # Advance from the local shoulder slope, so no section
            # doubles back where the high strap meets the low nape.
            if height <= 21:
                width = 25.4 + (radius - 25.4) * step(height, 23, -6)
            else:
                width += 1.2 * bell(height - 27, 15)
            depth += 2.55 * bell(height - 8, 12) - 1.72 * bell(height - 32, 16)
            lift = 13.6 * step(height, 17, 53) + rise * step(height, 40, 3)
            height = (height + lift)[:, None]
        target = root + axis * height + depth * f + width * lateral
        rows.append(weight * target + (1 - weight) * (p0 + axis * 3.1))
    p = spline(rows, 6)
    v = np.arange(len(p))[:, None] / 6
    if pike:
        signed = (p - root) @ forward
        across = abs(p[..., 2])
        line = signed - 2.7 * (v - 3)
        d = 0.88 * bell(line - 8.4, 4.27) - 0.82 * bell(line - 1.5, 3.13)
        d *= step(across, 6, 20) * bell(v - 3.39, 1.43)
        p[..., 2] += d * np.sign(p[..., 2])
        p -= axis * bell(v - 1.94, 0.44)[..., None] * bell(signed - 22, 10)[..., None] * 1.64
    else:
        upright_neck(p, v, pose)
    return surface('Neck and clavicles', p + ORIGIN, 'Skin', 'Head', sub=0)


def trunk(pose, block):
    jersey(pose)
    openings = edges()
    jaw = crown(pose, block)
    neck = neckline(pose, openings.pop(0))
    fuse('Head and neck', [jaw, neck], 0.96 if block else 0.69, 10, 1)
    return openings
