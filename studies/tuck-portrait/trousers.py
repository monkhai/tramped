"""The two trouser legs share a seat seam and meet at one waistband."""

import bpy
import numpy as np
from forms import (
    UNIT,
    arc,
    bell,
    cos,
    loft,
    mesh,
    mirror,
    pi,
    piping,
    sin,
    spline,
    step,
    strips,
    surface,
    unit,
    world,
)
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# Each half starts at the waist, follows the centre back to the crotch and
# closes underneath the folded thigh. Intermediate rings fan out around the seat.
SEAT = [
    [
        (153, 310, 68),
        (136, 323, 64),
        (119, 336, 51),
        (112, 351, 28),
        (110, 356, 0),
        (114, 371, 0),
        (126, 391, 0),
        (149, 405, 0),
        (173, 409, 0),
        (191, 400, 0),
        (198, 385, 0),
        (193, 365, 0),
        (185, 344, 0),
        (174, 324, 0),
        (164, 302, 0),
        (156, 301, 41),
    ],
    [
        (158, 310, 68),
        (146, 326, 71),
        (132, 342, 67),
        (120, 351, 55),
        (116, 361, 42),
        (119, 376, 31),
        (135, 397, 24),
        (157, 408, 18),
        (184, 412, 15),
        (206, 405, 13),
        (213, 385, 11),
        (205, 362, 9),
        (193, 339, 6),
        (181, 318, 10),
        (169, 300, 19),
        (159, 297, 43),
    ],
    [
        (162, 304, 60),
        (157, 322, 72),
        (152, 340, 77),
        (147, 360, 73),
        (142, 377, 63),
        (144, 392, 54),
        (158, 406, 44),
        (180, 414, 37),
        (205, 410, 30),
        (220, 399, 23),
        (222, 378, 16),
        (210, 357, 6),
        (197, 334, 2.6),
        (184, 313, 6),
        (172, 297, 15),
        (163, 292, 37),
    ],
    [
        (165, 294, 47),
        (168, 313, 66),
        (170, 330, 76),
        (173, 348, 82),
        (173, 365, 80),
        (178, 384, 74),
        (189, 396, 64),
        (210, 401, 53),
        (227, 396, 37),
        (236, 379, 24),
        (230.4, 364, 12),
        (213, 350, 3),
        (200, 329, 0.2),
        (187, 310, 2),
        (175, 295, 12),
        (167, 288, 29),
    ],
]

# The first two pairs of each row are the inner and outer sagittal edges.
# The sections change orientation as the fabric turns around the knee.
LEG = [
    (170, 281, 237.5, 366, 39, 43),
    (194, 253, 244.25, 325, 39, 40),
    (218, 226, 248.16, 291, 36, 37),
    (238, 207, 251.1, 278, 34, 34),
    (259, 193, 253.41, 270, 33, 33),
    (278, 189, 254.1, 265, 32, 32),
    (296, 193, 255.3, 264, 32, 31),
    (309, 207, 256.2, 265.7, 31, 30),
    (313, 225, 254.3, 271, 31, 30),
    (313, 248, 252, 278, 30, 29),
    (310, 274, 249, 290, 28, 28.7),
    (304, 303, 246, 310, 26, 26.7),
    (295, 330, 244, 332, 24, 24.1),
    (289, 353, 240, 352, 22, 22.1),
    (286, 369, 238, 368, 21, 21),
    (285, 382, 237, 378, 20, 20),
    (282, 397, 238, 390, 19, 19),
]


def fold(x, y, start, end, width, depth, bow=0, peak=0.42):
    """A curved, tapering valley with a soft ridge on its loaded side."""
    dx, dy = np.subtract(end, start)
    length = np.hypot(dx, dy)
    u = ((x - start[0]) * dx + (y - start[1]) * dy) / length**2
    v = ((x - start[0]) * dy - (y - start[1]) * dx) / length
    w = v - 4 * bow * u * (1 - u)
    r = w / (width * (0.67 + 0.5 * bell(u - peak, 0.37)))
    return (
        depth
        * (step(u, 0, peak) * step(u, 1, peak))
        * (0.52 * bell(r - 1.42, 1.16) - bell(r, 0.94) + 0.17 * bell(r + 1.45, 1.32))
    )


def finish(p, t, a):
    x, y, z = p.transpose(2, 0, 1)
    # Flatten the compressed outer gusset. The fabric spans the crook of
    # the knee between the thigh and the calf, with space beneath it.
    knee = step(t, 4.8, 8.0) * step(t, 14.4, 11.0) * step(a, 1.21, 2.11) * step(a, 3.22, 2.51)
    z += 26.7 * knee * (np.maximum(sin(a), 0.02) ** 0.39 - np.maximum(sin(a), 0.02))
    y += 3.5 * knee * bell(arc(a - 2.42), 0.56)
    # In a tight tuck the thigh presses against the calf. Round out the
    # fold toward its lateral edge and leave clearance in the middle.
    crook = 1.93 * bell(y - 268, 18) * bell(z - 42, 7.5)
    seat = (1.15 * bell(y - 332, 13) + 1.22 * bell(y - 369, 8.5)) * step(z, 25, 34)
    x += (crook + seat) * step(t, 9.43, 8.19) * bell(arc(a - pi), 0.79)
    outer = step(sin(a), -0.035, 0.70)
    # Tension at the hip runs out rapidly on the broad face of the thigh.
    gathers = [
        ((182, 299), (119, 378), 2.3, 2.98, -9, 0.57),
        ((179, 300), (140, 392), 1.69, 2.9, -9.22, 0.57),
        ((183, 302), (156, 390), 2.67, 4.81, -8.5, 0.47),
        ((181, 301), (175, 390), 1.87, 2.57, -9, 0.56),
        ((187, 304), (195, 375), 2.32, 3.55, -5, 0.39),
        ((185, 304), (218, 380), 2.42, 3.47, -3.92, 0.41),
        ((182, 302), (236, 365), 2.24, 1.85, -3, 0.43),
        ((158, 312), (122, 370), 2.37, 2.46, -5, 0.37),
        ((144, 316), (119, 349), 1.37, 1.86, -2, 0.46),
        ((133, 338), (196, 334), 1.72, 2.72, 2.11, 0.56),
    ]
    d = sum(fold(x, y, *row) for row in gathers) * outer * step(t, 6.3, 4.5) * step(t, 0.1, 0.87)
    d += fold(x, y, (187, 299), (216, 376), 1.59, 1.2, -3.61, 0.56) * outer * step(t, 6, 4) * step(t, 0.3, 1.4)
    # Draw the fabric into the back of the knee and let it fan out
    # toward the outside. The thigh and shin have different grain.
    u, v = 10 * (t - 9), 32 * arc(a - pi / 2)
    creases = [
        ((21, 16), (-6, -19), 2.36, 1.57, 1.81, 0.40),
        ((21, 15), (2, -19), 1.76, 2.39, 1.97, 0.41),
        ((21, 17), (10, -24), 1.78, 2.54, 1.44, 0.35),
        ((20, 16), (16, -28), 1.58, 3.32, 1.54, 0.37),
        ((20, 17), (22, -30), 1.62, 2.16, 0.88, 0.46),
        ((23, 17), (32, -24), 2.52, 2.06, 1.67, 0.53),
        ((23, 18), (37, -18), 1.76, 1.18, 0.98, 0.66),
        ((21, 16), (-17, 7), 2.08, 1.21, -3.51, 0.69),
        ((19, 13), (-11, -8), 1.33, 1.01, -2.27, 0.60),
    ]
    d += sum(fold(u, v, *row) for row in creases)
    d += fold(u, v, (17, 15), (2, -18), 1.49, 1.78, 1.56, 0.59)
    d += fold(u, v, (27, 17), (17, -18), 1.59, 1.63, 1.86, 0.38)
    d += fold(u, v, (25, 14), (33, -26), 2.41, 2.34, 1.92, 0.48)
    d += fold(u, v, (37, 15), (28, -11), 1.63, 1.25, 0.72, 0.39)
    d -= 2.16 * bell(t - 11.32, 1.53) * bell(v - 14, 7.48)
    d += 0.79 * bell(t - 12.5, 1.64) * bell(v - 3, 14)
    d *= 1.0 - 0.49 * step(t, 11.07, 11.99) * step(t, 15.0, 12.8)
    # Fabric breaks at the ankle and pools on the stiffer turned cuff.
    w = 22 * arc(a - 0.46)
    breaks = [
        ((35, 365), (-6, 306), 3.8, 3.74, 5.04, 0.43),
        ((41, 383), (-1, 321), 5.1, 4.04, 5.87, 0.38),
        ((42, 373), (1, 316), 2.6, 2.69, 2.18, 0.58),
        ((40, 376), (6, 337), 2.32, 3.59, 5.31, 0.52),
        ((41, 356), (15, 374), 2.32, 4.16, -2.61, 0.43),
        ((29, 377), (45, 361), 1.97, 2.92, 2.25, 0.50),
        ((39, 370), (15, 386), 2.24, 3.95, 1.26, 0.48),
        ((27, 386), (-17, 369), 3.14, 3.13, -3.95, 0.42),
        ((26, 380), (-16, 364), 3.17, 1.75, 1.97, 0.45),
        ((14, 381), (-32, 376), 1.74, 2.68, -1.62, 0.48),
        ((-30, 371), (-6, 386), 2.2, 3.1, 1.72, 0.44),
        ((-49, 377), (-21, 366), 2.2, 2.8, 4.4, 0.61),
        ((-19, 360), (-52, 344), 2.7, 2.99, -4.7, 0.55),
        ((-7, 370), (-40, 359), 2.18, 2.81, 1.16, 0.62),
        ((-10, 339), (-53, 358), 4.58, 3.13, 3.11, 0.65),
    ]
    d += 0.73 * sum(fold(w, y, *row) for row in breaks) * step(t, 15, 16) * step(t, 19.28, 19.05)
    # The side seam changes direction over the patella and runs down to
    # the outside of the ankle. A narrow channel each side catches light.
    seam = side_seam(t)
    seam_dist = arc(a - seam) * np.interp(t, [0, 5, 10, 15, 20], [57, 43, 32, 28, 20])
    d += (0.24 * bell(seam_dist, 1.1) - 0.32 * bell(abs(seam_dist) - 1.39, 0.83)) * step(t, 0.45, 1.92)
    d += (0.15 * bell(seam_dist - 2.67, 0.93) - 0.19 * bell(seam_dist - 3.93, 0.85)) * step(t, 0.2, 1.6)
    d += 0.41 * bell(arc(a - 0.12), 0.085) * step(t, 9, 11) * step(t, 19.3, 18.5)
    d -= 0.66 * bell(t - 18.04 + 0.23 * sin(a), 0.143) * bell(arc(a - 1.86), 0.57)
    d += fold(w, y, (12, 362), (53, 374), 2.36, 2.45, 2.15, 0.69) * step(t, 17, 18)
    # A tilted hem turns over the heel.
    p[..., 1] += 2.59 * cos(a) * step(t, 17.8, 19.81)
    d *= 1.0 - step(a, 1.78, 2.14) * step(t, 4.8, 7) * step(t, 14.5, 12)
    n = unit(np.cross(np.gradient(p, axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    p += d[..., None] * n
    return p


def side_seam(t):
    return (
        1.63
        - 0.65 * bell(t - 1.12, 2.2)
        - 0.39 * bell(t - 3.04, 0.86)
        - 0.34 * bell(t - 11, 2.76)
        - 0.47 * step(t, 11.6, 16.5)
        + 0.06 * sin(t * 0.87)
    )


def stitch(p, t, side):
    at = side_seam(t[:, 0]) * p.shape[1] / (2 * pi)
    j = np.floor(at).astype(int)
    k = np.arange(len(j))
    f = (at - j)[:, None]
    line = (1 - f) * p[k, j] + f * p[k, j + 1]
    gauge = 0.205 * step(t[:, 0], 1.32, 3.0) * step(t[:, 0], 19.1, 18.75)
    piping('Outseam', [np.column_stack((line, gauge))], 'Welt', 'Kit', side, bevel=1)


def compression(p, arm):
    """Drape the inside of the grip over the final arm surface.

    Move the trousers inward along the section radius under the hand and
    laterally under the forearm. Each contact imposes a minimum displacement.
    Relax the rest of the fabric onto that envelope with a screened Laplacian.
    """
    arm_tree = BVHTree.FromObject(arm, bpy.context.evaluated_depsgraph_get())
    x, y, z = p.transpose(2, 0, 1)
    palm = step(x, 252, 276)
    forward = x - 279 + 0.16 * (y - 278)
    calf = unit(np.stack([forward, 0.147 * forward, z - 27.7 + 0.057 * (y - 277)], axis=-1))
    direction = -unit(palm[..., None] * calf + (1 - palm)[..., None] * [0, 0, 1])
    sample = (x > 143) & (y > 221) & (y < 334) & (z > 1)
    limit = np.zeros_like(x)
    for i, j in zip(*np.nonzero(sample), strict=True):
        point = Vector(world(p[i, j]))
        nearest, normal, _, _ = arm_tree.find_nearest(point, 0.034)
        if nearest is None:
            continue
        gap = (point - nearest).dot(normal) / UNIT
        if gap >= 0.21:
            continue
        dx, dy, dz = direction[i, j]
        incidence = normal.dot(Vector((dx, dz, -dy)))
        if incidence > 0.36:
            limit[i, j] = (0.21 - gap) / incidence
    pull = limit.copy()
    tension = 0.944 - 0.085 * palm
    for _ in range(62):
        q = 0.25 * (np.roll(pull, 1, 0) + np.roll(pull, -1, 0) + np.roll(pull, 1, 1) + np.roll(pull, -1, 1))
        pull = np.maximum(limit, tension * q)
        pull[[0, -1]] = 0
    p += direction * pull[..., None]


def pattern(block):
    samples = 6 if block else 14
    sides = 16 * samples
    stations = [[0.5 * (x + u), 0.5 * (y + v), w, 0.5 * (x - u), 0.5 * (y - v), r] for x, y, u, v, w, r in LEG]
    knee, _, a = loft(stations, 1, sides)
    seat = np.array([spline(row, samples, True) for row in SEAT])
    p = spline(np.concatenate([seat, knee]), samples)
    t = np.arange(len(p))[:, None] / samples
    if not block:
        finish(p, t, a)
    return p, t, a, samples


def trousers(block, cloth, arm):
    p, t, a, samples = cloth
    if not block:
        compression(p, arm)
    # Weld the centre seam. Ease the inside of the leg into a compressed,
    # nearly flat contact where the two knees meet.
    z = p[..., 2]
    z[:] = 0.09 + 0.5 * (z + np.sqrt(z * z + 2.3))
    rear = np.arange(4 * samples, 14 * samples + 1)
    z[0, rear] = 0
    n, m = p.shape[:2]
    faces = strips(n, m, caps=False)
    other = np.arange(n * m).reshape(n, m) + n * m
    other[0, rear] = rear
    faces += other.ravel()[np.array(faces)[:, ::-1]].tolist()
    both = np.concatenate((p, mirror(p, -1))).reshape(-1, 3)
    used, index = np.unique(np.array(faces).ravel(), return_inverse=True)
    mesh('Competition trousers', both[used], index.reshape(-1, 4).tolist(), 'Pearl', 'Kit', 1)
    band(p, samples)
    for side in [-1, 1]:
        if not block:
            stitch(p, t, side)
        cuff(p, t, a, side)


def cuff(p, t, a, side):
    centre = p.mean(axis=1, keepdims=True)
    normal = unit(p - centre)
    level = t[:, 0]
    rows = []
    for at, amount in [
        (18.99, -1.1),
        (18.98, 0.15),
        (19.015, 0.88),
        (19.071, 1.39),
        (19.123, 0.78),
        (19.17, 0.42),
        (19.24, 1.24),
        (19.33, 1.19),
        (19.49, 0.44),
        (19.72, 0.54),
        (19.81, 0.8),
        (19.87, 1.12),
        (19.92, 0.62),
        (19.96, 0.36),
        (20, 0.58),
        (20, -1.82),
    ]:
        i = min(len(level) - 2, int(at * (len(level) - 1) / 20))
        f = (at - level[i]) / (level[i + 1] - level[i])
        point = (1 - f) * p[i] + f * p[i + 1]
        n = (1 - f) * normal[i] + f * normal[i + 1]
        ripple = 0.09 * cos(55 * a[0]) + 0.31 * cos(4 * a[0] + (at - 19) * 4.0)
        rim = point + n * (amount + ripple)[:, None]
        rim[:, 1] += 0.63 * sin(2 * a[0] + 0.45) * step(at, 19.11, 19.74)
        rim[:, 2] = np.maximum(0.06, rim[:, 2])
        rows.append(rim)
    surface('Ankle binding', np.array(rows), 'Pearl', 'Kit', sub=1, side=side, caps=False)


def band(p, k):
    # Raised fabric at the elasticated waist.
    indices = np.arange(-2 * k, 4 * k + 1)
    edge = p[0, indices].copy()
    edge[[0, -1], 2] = 0
    # Ease the middle of the back into a curve across the centre seam.
    edge[:, 1] = edge[:, 1] + (356.0 - 0.0063 * edge[:, 2] ** 2 - edge[:, 1]) * step(edge[:, 0], 122, 112)
    path = np.vstack((edge, mirror(edge[-2:0:-1], -1)))
    # The webbing follows the waist, never the thigh. Curve its profile
    # around the edge of the trousers and recess the top under the vest.
    side = np.clip(path[:, 2] / 65.0, -1.0, 1.0)
    back = step(path[:, 0], 150.0, 106.0)
    n = unit(np.column_stack((1.0 - 2 * back, 0.57 * (1.0 - back), side * 1.4)))
    n[:, 0] -= 0.39 * bell(path[:, 0] - 137, 25)
    up = np.column_stack((-4.08 * back, -6.75 + 1.35 * back, 2.18 * side))
    drop = step(path[:, 0], 150, 116)
    down = np.column_stack((1.89 * drop, 7.93 * drop, side * drop * 3.8))
    rows = []
    for f, amount in [
        (1.0, -6.1),
        (1.0, 0.31),
        (0.96, 1.21),
        (0.87, 1.43),
        (0.77, 0.79),
        (0.68, 1.34),
        (0.21, 1.47),
        (0.14, 1.08),
        (0.08, 1.72),
        (-0.07, 1.77),
        (-0.13, 0.53),
        (-0.13, -2.6),
    ]:
        loop = path + f * up + n * amount + (1 - f) * down
        for _ in range(12):
            loop = 0.23 * np.roll(loop, 1, 0) + 0.54 * loop + 0.23 * np.roll(loop, -1, 0)
        rows.append(loop)
    loop = np.array(rows)
    mesh('Waistband', loop, strips(*loop.shape[:2], caps=False), 'Pearl', 'Kit', 2)
    # A single, fine welt runs down the back and under the folded seat.
    line = p[0, 4 * k : 9 * k + 1].copy()
    distance = np.arange(len(line)) / k
    line[:, 0] -= 0.18 * step(distance, 3, 1.5)
    line[:, 1] += 0.16 * step(distance, 1, 3)
    gauge = 0.25 * step(distance, 0.56, 0.77) * step(distance, 5, 4)
    piping('Centre seam', [np.column_stack((line, gauge))], 'Welt', 'Kit', bevel=1)


def sock(side, block):
    # Heel, instep, ball and a tapered toe box stretched over the pointed foot.
    p, t, a = loft(
        [
            (261, 378, 18, 16, 2, 16),
            (258, 387, 18, 21, 5, 17),
            (253, 395, 18, 29, 6, 19),
            (250, 404, 18, 30, 5, 19),
            (252, 412, 18, 27, 3, 18),
            (256, 421, 17.5, 21.95, 1, 17.8),
            (259, 431, 16.75, 19.6, 0, 17.15),
            (259.6, 444, 15.63, 17.62, 0, 16.4),
            (258, 453, 15.5, 15.94, 0, 16.25),
            (256.2, 463, 14.32, 13.67, 0, 14.32),
            (255, 470, 12.56, 11.47, 0, 12.52),
            (253.6, 475, 10.44, 9.58, 0, 10.23),
            (252.38, 480, 8.91, 6.46, 0, 7.4),
            (252, 482.8, 7.12, 1.79, 0, 2.82),
        ],
        6 if block else 10,
        80 if block else 224,
    )
    n = unit(np.cross(np.gradient(p, axis=0), np.roll(p, -1, 1) - np.roll(p, 1, 1)))
    # Long ribs break around the reinforced heel. At the tips the knit
    # bridges the gaps between the toes and retains only shallow valleys.
    leg = step(t, 1, 1.8) * step(t, 10, 7.3)
    d = 0.076 * cos(a * 46 + 0.62 * sin(t * 0.85)) * leg
    d += 0.65 * bell(t - 7.91, 0.92) * bell(arc(a - 1.4), 0.64)
    d -= 0.74 * bell(t - 5.3, 0.86) * bell(arc(a - 2.08), 0.51)
    d += 1.05 * bell(t - 3.5, 0.88) * bell(arc(a - 3.0), 0.91)
    diagonal = t - 4.67 - 1.55 * cos(a)
    d += (0.39 * bell(diagonal, 0.096) - 0.315 * bell(diagonal + 0.16, 0.11)) * bell(arc(a - 1.98), 1.07)
    d += 0.22 * bell(t - 7.41 + 0.47 * cos(a), 0.12) * bell(arc(a - 2.04), 1.1)
    d += 0.23 * bell(t - 7.84 + 0.45 * cos(a), 0.18) * bell(arc(a - 2.45), 0.8)
    d -= 0.28 * bell(t - 7.59 + 0.4 * cos(a), 0.15) * bell(arc(a - 2.28), 1.4)
    # Toe pads pull the knit into a sequence of shallow scallops.
    line = t - 11.45 - 0.34 * cos(a) + 0.19 * sin(a)
    d += 0.17 * bell(line, 0.115) - 0.22 * bell(line + 0.12, 0.11)
    for j in range(4):
        toe = -0.46 + 0.46 * j + 0.113 * (t - 8.7)
        d -= (1.01 - 0.069 * j) * bell(arc(a - toe), 0.183) * bell(t - 11.8 + 0.59 * j, 1.72)
        d += 0.43 * bell(arc(a - toe - 0.18), 0.252) * bell(t - 11.3 + 0.56 * j, 1.61)
    for j in range(4):
        line = t - 8.82 - 0.97 * j - 0.62 * cos(a - 2.34) - 0.41 * sin(1.65 * a - 0.3)
        d -= 1.09 * bell(line, 0.194) * bell(arc(a - 2.02), 0.835)
        d += 0.71 * bell(line - 0.341, 0.273) * bell(arc(a - 2.08), 0.764)
    d -= 0.13 * bell(t - 5.4 - 0.67 * cos(a), 0.14) * bell(arc(a + 0.08), 0.87)
    d -= 0.16 * bell(t - 4.95 - 0.66 * cos(a), 0.16) * bell(arc(a - 0.14), 0.86)
    p += d[..., None] * n
    z = p[..., 2]
    z[:] = 0.051 + 0.5 * (z + np.sqrt(z * z + 0.18))
    surface('Ribbed sock', p, 'Sock', 'Kit', sub=0, side=side)
